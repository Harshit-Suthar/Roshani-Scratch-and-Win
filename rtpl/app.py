"""Roshani Technologies Pvt. Ltd. - Scratch & Win server.

Flow
  POST /api/register  validates the inquiry form and reserves a scratch session
  POST /api/scratch   draws the prize on the server, creates a unique coupon code
                      and writes the full row (form + coupon) to data/coupons.xlsx

Rules enforced here (not in the browser, so they cannot be bypassed):
  * one coupon per person across ALL courses (matched on e-mail OR mobile number)
  * every coupon code is unique across all courses
  * the prize is drawn on the server with a weighted random draw
"""
import atexit
import io
import json
import logging
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from flask import Flask, jsonify, request, send_file, send_from_directory
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

BASE = Path(__file__).resolve().parent
STATIC = BASE / "static"
IS_VERCEL = bool(os.environ.get("VERCEL"))
_DEFAULT_DATA = Path("/tmp/rtpl-data") if IS_VERCEL else (BASE / "data")
DATA_DIR = Path(os.environ.get("RTPL_DATA_DIR", _DEFAULT_DATA))
DATA_DIR.mkdir(parents=True, exist_ok=True)
XLSX_PATH = DATA_DIR / "coupons.xlsx"
PENDING_PATH = DATA_DIR / "pending.json"
KEY_PATH = DATA_DIR / "admin_key.txt"
GSHEET_ID = os.environ.get("RTPL_GSHEET_ID", "16ewkh62N9juX6iblNMn3mZexMv34GyczTPCQHEw-dt0").strip()
GSHEET_WEBHOOK_PATH = DATA_DIR / "gsheet_webhook.txt"
GSHEET_QUEUE_PATH = DATA_DIR / "gsheet_queue.json"
EXCEL_QUEUE_PATH = DATA_DIR / "excel_queue.json"

# Capacity settings (all can be overridden with environment variables)
THREADS = int(os.environ.get("RTPL_THREADS", 64))               # simultaneous requests served
REG_LIMIT = int(os.environ.get("RTPL_REG_LIMIT", 60))            # /api/register per IP per minute
SCRATCH_LIMIT = int(os.environ.get("RTPL_SCRATCH_LIMIT", 120))   # /api/scratch per IP per minute

CONFIG = json.loads((BASE / "courses.json").read_text(encoding="utf-8"))
COMPANY = CONFIG["company"]
COURSES = {c["id"]: c for c in CONFIG["courses"]}
CATEGORIES = {c["id"]: c for c in CONFIG.get("categories", [])}
PRIZES = CONFIG["prizes"]


def validate_prizes(prizes):
    """Ensure prize probability weights are valid and sum to exactly 100."""
    if not prizes:
        raise ValueError("Prize configuration cannot be empty.")
    total = 0.0
    for p in prizes:
        w = p.get("weight")
        if not isinstance(w, (int, float)) or isinstance(w, bool) or w < 0:
            raise ValueError(f"Invalid weight for prize {p.get('label')!r}: {w!r}")
        total += float(w)
    if abs(total - 100.0) > 1e-6:
        raise ValueError(f"Prize weights must sum to 100, got {total}.")


validate_prizes(PRIZES)

SHEET = "Coupons"
HEADERS = [
    "Coupon Code", "Registered At (IST)", "Scratched At (IST)", "Full Name", "Email",
    "Mobile", "City", "Qualification", "Course ID", "Course", "Course Fee",
    "Prize", "Result", "Discount %", "Message", "Consent", "Category",
]
WIDTHS = [20, 20, 20, 24, 30, 14, 16, 22, 30, 34, 12, 24, 10, 11, 40, 9, 36]
COL = {h: i for i, h in enumerate(HEADERS)}

QUALIFICATIONS = [
    "School student", "Undergraduate", "Graduate", "Postgraduate",
    "Working professional", "Other",
]
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I confusion
PENDING_TTL = 6 * 3600     # an unscratched session lives 6 hours
DONE_TTL = 24 * 3600       # finished sessions are kept briefly so retries are idempotent
IST = timezone(timedelta(hours=5, minutes=30))

# LOCK only guards the in-memory state below and is held for microseconds (never during
# file or network work), so many visitors can be served at once.
LOCK = threading.RLock()
RNG = secrets.SystemRandom()
EMAIL_RE = re.compile(r"^[A-Za-z0-9][^@\s]*@[^@\s]+\.[^@\s]{2,}$")

app = Flask(__name__, static_folder=str(STATIC), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 120   # browsers re-use css/js for 2 minutes
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = app.logger


class StorageBusy(Exception):
    """The Excel file could not be opened or replaced (usually open in Excel)."""


# --------------------------------------------------------------------------- helpers
def now_ist():
    return datetime.now(IST).strftime("%Y-%m-%d %H:%M:%S")


def clean(value, limit):
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def norm_phone(value):
    """Reduce any mobile number format to its 10 digits."""
    if value is None:
        return ""
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    digits = re.sub(r"\D", "", str(value))
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    return digits


def safe_cell(value):
    """Stop spreadsheet formula injection from user-typed text (Excel file only)."""
    if isinstance(value, str) and value[:1] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


def error(message, status=400, field=None, **extra):
    body = {"error": message}
    if field:
        body["field"] = field
    body.update(extra)
    return jsonify(body), status


_hits = {}
_hits_lock = threading.Lock()


def limited(key, limit, window):
    now = time.time()
    with _hits_lock:
        if len(_hits) > 5000:
            _hits.clear()
        recent = [t for t in _hits.get(key, []) if now - t < window]
        if len(recent) >= limit:
            _hits[key] = recent
            return True
        recent.append(now)
        _hits[key] = recent
        return False


def write_json_atomic(path, data):
    tmp = path.with_name(f"{path.name}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(data), encoding="utf-8")
    for attempt in range(3):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if attempt == 2:
                raise
            time.sleep(0.02)


def read_json(path, default):
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, type(default)) else default
    except (FileNotFoundError, ValueError, OSError):
        return default


# --------------------------------------------------------------------------- in-memory state
STATE = {"codes": set(), "by_email": {}, "by_phone": {}, "prizes": {}}   # uniqueness index
PENDING = {}                                                              # token -> session
_pending_dirty = threading.Event()

# Durable outboxes. A finished coupon goes into BOTH queues (saved to disk straight away);
# background workers then copy it to Excel and to Google Sheets and retry until it works.
QUEUE_LOCK = threading.Lock()
EXCEL_QUEUE = []
GSHEET_QUEUE = []
EXCEL_IO_LOCK = threading.RLock()     # only one thread touches coupons.xlsx at a time
EXCEL_WAKE = threading.Event()
GS_WAKE = threading.Event()
_xlsx_seen = None                      # mtime of coupons.xlsx the index was last built from
GS_STATUS = {"configured": False, "last_ok": "", "last_error": "", "sent": 0}


def _queue_add(queue, path, row):
    with QUEUE_LOCK:
        queue.append(list(row))
        write_json_atomic(path, queue)


# --------------------------------------------------------------------------- excel
def atomic_save(wb):
    tmp = XLSX_PATH.with_suffix(".tmp")
    wb.save(tmp)
    try:
        os.replace(tmp, XLSX_PATH)
    except PermissionError as exc:
        tmp.unlink(missing_ok=True)
        raise StorageBusy from exc


def ensure_workbook():
    if XLSX_PATH.exists():
        return
    wb = Workbook()
    ws = wb.active
    ws.title = SHEET
    ws.append(HEADERS)
    fill = PatternFill("solid", fgColor="0B1B30")
    for i, _ in enumerate(HEADERS, 1):
        cell = ws.cell(row=1, column=i)
        cell.font = Font(bold=True, color="FFC857")
        cell.fill = fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        ws.column_dimensions[get_column_letter(i)].width = WIDTHS[i - 1]
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(HEADERS))}1"
    atomic_save(wb)


def open_wb(read_only=False):
    ensure_workbook()
    try:
        return load_workbook(XLSX_PATH, read_only=read_only)
    except PermissionError as exc:
        raise StorageBusy from exc


def _mtime():
    try:
        return XLSX_PATH.stat().st_mtime_ns
    except OSError:
        return None


def rebuild_index():
    """Rebuild the uniqueness index from the Excel file plus rows still waiting to be written.
    Caller must hold EXCEL_IO_LOCK."""
    global _xlsx_seen, _LAST_PRIZE_LABEL
    seen = _mtime()
    idx = {"codes": set(), "by_email": {}, "by_phone": {}, "prizes": {}, "last_prize": None}

    def add(row):
        row = tuple(row) + (None,) * len(HEADERS)
        if not row[0]:
            return
        code = str(row[0]).strip()
        idx["codes"].add(code)
        email = str(row[COL["Email"]] or "").strip().lower()
        phone = norm_phone(row[COL["Mobile"]])
        if email:
            idx["by_email"][email] = code
        if phone:
            idx["by_phone"][phone] = code
        prize = row[COL["Prize"]]
        if prize:
            idx["prizes"][prize] = idx["prizes"].get(prize, 0) + 1
            idx["last_prize"] = prize

    wb = open_wb(read_only=True)
    try:
        for row in wb[SHEET].iter_rows(min_row=2, values_only=True):
            if row:
                add(row)
    finally:
        wb.close()
    with QUEUE_LOCK:
        for row in EXCEL_QUEUE:
            add(row)
    with LOCK:
        STATE.update(idx)
        if idx.get("last_prize") and _LAST_PRIZE_LABEL is None:
            _LAST_PRIZE_LABEL = idx["last_prize"]
    _xlsx_seen = seen


def refresh_index():
    """If someone edited coupons.xlsx by hand (e.g. deleted a row), pick that up. Cheap: one stat()."""
    if _mtime() == _xlsx_seen:
        return
    if not EXCEL_IO_LOCK.acquire(blocking=False):
        return
    try:
        rebuild_index()
    except StorageBusy:
        pass
    except Exception:
        log.exception("Could not refresh the index from Excel")
    finally:
        EXCEL_IO_LOCK.release()


def append_rows(rows):
    """Write many rows with ONE open/save of the workbook. Caller must hold EXCEL_IO_LOCK."""
    global _xlsx_seen
    wb = open_wb()
    ws = wb[SHEET]
    last = len(HEADERS)
    if ws.cell(row=1, column=last).value is None:  # file made by an older version: add new header
        from copy import copy
        head = ws.cell(row=1, column=last)
        head.value = HEADERS[-1]
        head._style = copy(ws.cell(row=1, column=last - 1)._style)
        ws.column_dimensions[get_column_letter(last)].width = WIDTHS[-1]
    for values in rows:
        ws.append([safe_cell(v) for v in values])
        ws.cell(row=ws.max_row, column=COL["Mobile"] + 1).number_format = "@"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(HEADERS))}{ws.max_row}"
    atomic_save(wb)
    _xlsx_seen = _mtime()


def flush_excel():
    """Move everything waiting in the Excel queue into coupons.xlsx. Returns True when empty."""
    with EXCEL_IO_LOCK:
        with QUEUE_LOCK:
            batch = list(EXCEL_QUEUE)
        if not batch:
            return True
        try:
            append_rows(batch)
        except StorageBusy:
            return False
        with QUEUE_LOCK:
            del EXCEL_QUEUE[:len(batch)]
            write_json_atomic(EXCEL_QUEUE_PATH, EXCEL_QUEUE)
        return True


def excel_worker():
    warned = False
    while True:
        EXCEL_WAKE.wait(timeout=5)
        EXCEL_WAKE.clear()
        time.sleep(0.4)          # let a burst of visitors pile up so they share one save
        try:
            ok = flush_excel()
            if not ok and not warned:
                log.warning("coupons.xlsx is busy (open in Excel?). Coupons are safe in "
                            "data/excel_queue.json and will be written when the file is free.")
            warned = not ok
        except Exception:
            log.exception("Excel writer error (will retry)")
            time.sleep(3)


# --------------------------------------------------------------------------- google sheets sync
def gsheet_webhook():
    url = os.environ.get("RTPL_GSHEET_WEBHOOK", "").strip()
    if url:
        return url
    for path in (GSHEET_WEBHOOK_PATH, BASE / "data" / "gsheet_webhook.txt"):
        if path.exists():
            return path.read_text(encoding="utf-8").strip()
    return ""


def gsheet_secret():
    return os.environ.get("RTPL_GSHEET_SECRET", "harshit4416").strip()


def _push_gsheet_rows(rows):
    """Send rows to Google Sheets. Returns True only when Google CONFIRMS it stored them;
    False when nothing is configured; raises when something went wrong."""
    webhook = gsheet_webhook()
    if webhook:
        payload = json.dumps({
            "sheet": SHEET, "headers": HEADERS, "rows": rows,
            "spreadsheetId": GSHEET_ID, "secret": gsheet_secret(),
        }).encode("utf-8")
        req = urllib.request.Request(
            webhook, data=payload, headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = resp.read().decode("utf-8", "replace")
        # Apps Script answers 200 even for errors / login pages, so the reply must be checked.
        try:
            reply = json.loads(body)
        except ValueError:
            raise RuntimeError(
                "Google did not return JSON - the web app is probably not deployed with "
                "'Who has access: Anyone'. Reply started with: " + body[:120].replace("\n", " "))
        if not reply.get("ok"):
            raise RuntimeError("Apps Script refused the rows: %s" % reply.get("error", reply))
        return True

    gsheets_bin = shutil.which("gsheets")
    if GSHEET_ID and gsheets_bin:
        rd = subprocess.run(
            [gsheets_bin, "readonly", "read", GSHEET_ID, f"{SHEET}!A:A", "--json"],
            capture_output=True, text=True, timeout=30,
        )
        if rd.returncode != 0:
            raise RuntimeError((rd.stderr or rd.stdout or "gsheets read failed").strip())
        col_a = json.loads(rd.stdout or "null") or []
        seen = {str(r[0]).strip() for r in col_a if r and r[0]}
        fresh = []
        for r in rows:
            code = str(r[0]).strip()
            if code and code not in seen:
                seen.add(code)
                fresh.append(r)
        if not fresh:
            return True
        start_row = max(len(col_a), 1) + 1
        end_row = start_row + len(fresh) - 1
        tmp_batch = DATA_DIR / f".gsheet_batch_{secrets.token_hex(6)}.json"
        try:
            ops = [{
                "op": "write",
                "range": f"{SHEET}!A{start_row}:{get_column_letter(len(HEADERS))}{end_row}",
                "value_input": "RAW",
                "data": fresh,
            }]
            tmp_batch.write_text(json.dumps(ops), encoding="utf-8")
            proc = subprocess.run(
                [gsheets_bin, "mutate", "batch", GSHEET_ID, "-f", str(tmp_batch)],
                capture_output=True, text=True, timeout=60,
            )
            if proc.returncode != 0:
                raise RuntimeError((proc.stderr or proc.stdout or "gsheets batch failed").strip())
            subprocess.run(
                [gsheets_bin, "mutate", "update-table", GSHEET_ID, SHEET,
                 f"{SHEET}!A1:{get_column_letter(len(HEADERS))}{end_row}"],
                capture_output=True, text=True, timeout=30,
            )
            return True
        finally:
            tmp_batch.unlink(missing_ok=True)

    return False


def gsheet_worker():
    """Background loop: sends queued rows to Google Sheets, retrying with back-off.
    Nothing is removed from the queue until Google confirms it."""
    backoff = 0
    while True:
        GS_WAKE.wait(timeout=20)
        GS_WAKE.clear()
        with QUEUE_LOCK:
            batch = list(GSHEET_QUEUE[:100])
        if not batch:
            continue
        try:
            ok = _push_gsheet_rows(batch)
        except Exception as exc:
            GS_STATUS["last_error"] = f"{now_ist()}  {exc}"
            log.warning("Google Sheets sync failed (will retry): %s", exc)
            backoff = min(backoff * 2 + 3, 60)
            time.sleep(backoff)
            GS_WAKE.set()            # try again straight after the pause
            continue
        GS_STATUS["configured"] = ok
        if not ok:
            GS_STATUS["last_error"] = ("No Google Sheets webhook set. Put the Apps Script web-app URL in "
                                       "data/gsheet_webhook.txt or RTPL_GSHEET_WEBHOOK.")
            time.sleep(30)
            GS_WAKE.set()
            continue
        with QUEUE_LOCK:
            del GSHEET_QUEUE[:len(batch)]
            write_json_atomic(GSHEET_QUEUE_PATH, GSHEET_QUEUE)
            more = bool(GSHEET_QUEUE)
        backoff = 0
        GS_STATUS.update(last_ok=now_ist(), last_error="", sent=GS_STATUS["sent"] + len(batch))
        if more:
            GS_WAKE.set()


# --------------------------------------------------------------------------- pending sessions
def _purge_pending():
    now = time.time()
    for k in [k for k, v in PENDING.items()
              if now - v["created"] >= (DONE_TTL if v.get("result") else PENDING_TTL)]:
        del PENDING[k]


def save_pending_now():
    with LOCK:
        _purge_pending()
        snapshot = json.loads(json.dumps(PENDING))
    write_json_atomic(PENDING_PATH, snapshot)


def pending_worker():
    while True:
        _pending_dirty.wait()
        time.sleep(1)                 # at most one disk write per second, however busy
        _pending_dirty.clear()
        try:
            save_pending_now()
        except Exception:
            log.exception("Could not save pending sessions")


def mark_pending():
    _pending_dirty.set()


# --------------------------------------------------------------------------- luck + codes
_LAST_PRIZE_LABEL = None


def draw_prize(counts):
    """Fair weighted draw using deficit balancing with no back-to-back repeats.

    Tracks each eligible prize's actual count against its expected share
    (N + 1) * (weight / total_weight). Only prizes currently behind their fair
    share (deficit > 0) are eligible to be drawn, weighted by their deficit,
    and the immediately preceding prize is excluded when alternatives exist.
    This keeps the order unpredictable while ensuring smooth, fair distribution
    even in small batches (e.g. 10 draws) and exact proportions over time.
    """
    global _LAST_PRIZE_LABEL
    eligible = [
        p for p in PRIZES
        if p.get("limit") is None or counts.get(p["label"], 0) < p["limit"]
    ]
    if not eligible:
        eligible = [p for p in PRIZES if not p["win"]] or PRIZES[-1:]

    if len(eligible) == 1:
        _LAST_PRIZE_LABEL = eligible[0]["label"]
        return eligible[0]

    weights = [max(0.0, float(p.get("weight", 1))) for p in eligible]
    total_weight = sum(weights)
    if total_weight <= 0:
        weights = [1.0] * len(eligible)
        total_weight = float(len(eligible))

    total_drawn = sum(counts.get(p["label"], 0) for p in eligible)
    target_total = total_drawn + 1

    # Compute how far behind each prize is from its fair share
    deficits = [
        (p, (target_total * w / total_weight) - counts.get(p["label"], 0))
        for p, w in zip(eligible, weights)
    ]

    # Prefer prizes that are currently under-represented (deficit > 0)
    behind = [(p, d) for p, d in deficits if d > 0]
    pool = behind if behind else [(p, max(d, 0.001)) for p, d in deficits]

    # Avoid giving the exact same prize twice in a row whenever possible
    non_repeat = [(p, d) for p, d in pool if p["label"] != _LAST_PRIZE_LABEL]
    if non_repeat:
        pool = non_repeat

    # Weighted random pick among the under-represented candidates
    total_d = sum(d for _, d in pool)
    r = RNG.random() * total_d
    acc = 0.0
    chosen = pool[-1][0]
    for p, d in pool:
        acc += d
        if r <= acc:
            chosen = p
            break

    _LAST_PRIZE_LABEL = chosen["label"]
    return chosen


def new_code(existing):
    while True:
        raw = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
        code = f"RTPL-{raw[:4]}-{raw[4:]}"
        if code not in existing:
            return code


def mask(code):
    return "RTPL-••••-" + code[-4:]


# --------------------------------------------------------------------------- start-up
_started = False


def init():
    """Load everything into memory and start the background workers (runs once)."""
    global _started, EXCEL_QUEUE, GSHEET_QUEUE
    if _started:
        return
    _started = True
    ensure_workbook()
    EXCEL_QUEUE = read_json(EXCEL_QUEUE_PATH, [])
    GSHEET_QUEUE = read_json(GSHEET_QUEUE_PATH, [])
    with EXCEL_IO_LOCK:
        rebuild_index()
    PENDING.update(read_json(PENDING_PATH, {}))
    GS_STATUS["configured"] = bool(gsheet_webhook() or (GSHEET_ID and shutil.which("gsheets")))
    if not IS_VERCEL:
        for fn in (excel_worker, gsheet_worker, pending_worker):
            threading.Thread(target=fn, daemon=True, name=fn.__name__).start()
        EXCEL_WAKE.set()
        GS_WAKE.set()                                  # push anything left over from last time
        atexit.register(_shutdown)


def _shutdown():
    try:
        save_pending_now()
        flush_excel()
    except Exception:
        pass


# --------------------------------------------------------------------------- routes
@app.get("/")
def index():
    return send_from_directory(STATIC, "index.html")


@app.get("/healthz")
def healthz():
    return jsonify(ok=True)


_courses_payload = None


@app.get("/api/courses")
def courses():
    global _courses_payload
    if _courses_payload is None:       # the course list never changes while running: build it once
        _courses_payload = json.dumps(dict(
            company=COMPANY, tagline=CONFIG.get("tagline", ""),
            categories=CONFIG.get("categories", []),
            courses=CONFIG["courses"], qualifications=QUALIFICATIONS))
    return app.response_class(_courses_payload, mimetype="application/json")


@app.post("/api/register")
def register():
    if limited(f"reg:{request.remote_addr}", REG_LIMIT, 60):
        return error("Too many attempts. Please wait a minute and try again.", 429)
    d = request.get_json(silent=True) or {}

    course = COURSES.get(str(d.get("courseId", "")))
    if not course:
        return error("Please choose a valid course.", field="courseId")
    name = clean(d.get("name"), 80)
    email = clean(d.get("email"), 120).lower()
    phone = norm_phone(d.get("phone"))
    city = clean(d.get("city"), 60)
    qual = clean(d.get("qualification"), 40)
    message = clean(d.get("message"), 500)

    if len(name) < 2:
        return error("Please enter your full name.", field="name")
    if not EMAIL_RE.match(email):
        return error("Please enter a valid email address.", field="email")
    if not re.fullmatch(r"[6-9]\d{9}", phone):
        return error("Please enter a valid 10-digit mobile number.", field="phone")
    if len(city) < 2:
        return error("Please enter your city.", field="city")
    if qual not in QUALIFICATIONS:
        return error("Please choose your qualification.", field="qualification")
    if d.get("consent") is not True:
        return error("Please tick the consent box to continue.", field="consent")

    refresh_index()
    with LOCK:
        email_dup = STATE["by_email"].get(email)
        phone_dup = STATE["by_phone"].get(phone)
        if email_dup and phone_dup:
            return error(
                "This email ID and mobile number have already been used to claim a coupon. "
                "Please use a unique email ID and mobile number.",
                409, field="email", fields=["email", "phone"])
        if email_dup:
            return error(
                "This email ID has already been used to claim a coupon. "
                "Please use a unique email ID.",
                409, field="email", fields=["email"])
        if phone_dup:
            return error(
                "This mobile number has already been used to claim a coupon. "
                "Please use a unique mobile number.",
                409, field="phone", fields=["phone"])

        token = None
        for tok, p in PENDING.items():
            if p.get("result"):
                continue
            same_email, same_phone = p["email"] == email, p["phone"] == phone
            if same_email and same_phone:
                token = tok  # same person coming back before scratching: resume
            elif same_email:
                return error("This email ID is already in use for a coupon that has not been "
                             "scratched yet. Please use a unique email ID.",
                             409, field="email", fields=["email"])
            elif same_phone:
                return error("This mobile number is already in use for a coupon that has not been "
                             "scratched yet. Please use a unique mobile number.",
                             409, field="phone", fields=["phone"])

        if token is None:
            token = secrets.token_urlsafe(24)
            PENDING[token] = {"created": time.time(), "registered_at": now_ist()}
        PENDING[token].update({
            "courseId": course["id"], "name": name, "email": email, "phone": phone,
            "city": city, "qualification": qual, "message": message,
        })
    mark_pending()
    return jsonify(token=token, course=course["title"])


@app.post("/api/scratch")
def scratch():
    if limited(f"scr:{request.remote_addr}", SCRATCH_LIMIT, 60):
        return error("Too many attempts. Please wait a minute and try again.", 429)
    token = str((request.get_json(silent=True) or {}).get("token", ""))

    refresh_index()
    with LOCK:
        p = PENDING.get(token)
        if not p:
            return error("Your session expired. Please fill the form again.", 410)
        if p.get("result"):
            return jsonify(p["result"])  # repeat call: same coupon, never a second one

        if p["email"] in STATE["by_email"] or p["phone"] in STATE["by_phone"]:
            return error("A coupon has already been claimed with these details.", 409)

        # Draw once and remember it, so a retry can never be used to re-roll the luck.
        prize = next((x for x in PRIZES if x["label"] == p.get("prize")), None)
        if prize is None:
            prize = draw_prize(STATE["prizes"])
            p["prize"] = prize["label"]
        course = COURSES[p["courseId"]]
        code = new_code(STATE["codes"])
        scratched_at = now_ist()

        row_values = [
            code, p["registered_at"], scratched_at, p["name"], p["email"], p["phone"],
            p["city"], p["qualification"], course["id"], course["title"], course.get("fee", ""),
            prize["label"], "WIN" if prize["win"] else "NO WIN", prize.get("discount", 0),
            p["message"], "Yes",
            CATEGORIES.get(course.get("category"), {}).get("title", ""),
        ]
        # Reserve the person + code + prize in memory immediately (this is what keeps
        # "one coupon per person" and "unique code" true under heavy traffic).
        STATE["codes"].add(code)
        STATE["by_email"][p["email"]] = code
        STATE["by_phone"][p["phone"]] = code
        STATE["prizes"][prize["label"]] = STATE["prizes"].get(prize["label"], 0) + 1

        result = {
            "code": code, "name": p["name"], "course": course["title"],
            "scratchedAt": scratched_at,
            "prize": {"label": prize["label"], "detail": prize["detail"],
                      "win": prize["win"], "discount": prize.get("discount", 0)},
        }
        p["result"] = result

    # Save to disk (tiny files) and let the background workers do the slow Excel / Google part.
    _queue_add(EXCEL_QUEUE, EXCEL_QUEUE_PATH, row_values)
    _queue_add(GSHEET_QUEUE, GSHEET_QUEUE_PATH, row_values)
    if IS_VERCEL:
        try:
            with QUEUE_LOCK:
                batch = list(GSHEET_QUEUE[:100])
            if batch and _push_gsheet_rows(batch):
                with QUEUE_LOCK:
                    del GSHEET_QUEUE[:len(batch)]
                    write_json_atomic(GSHEET_QUEUE_PATH, GSHEET_QUEUE)
                GS_STATUS.update(last_ok=now_ist(), last_error="", sent=GS_STATUS["sent"] + len(batch))
        except Exception as exc:
            GS_STATUS["last_error"] = f"{now_ist()}  {exc}"
            log.warning("Sync Google Sheets write failed on Vercel: %s", exc)
    else:
        EXCEL_WAKE.set()
        GS_WAKE.set()
    mark_pending()
    return jsonify(result)


def admin_key():
    key = os.environ.get("RTPL_ADMIN_KEY")
    if key:
        return key
    if KEY_PATH.exists():
        return KEY_PATH.read_text(encoding="utf-8").strip()
    key = secrets.token_urlsafe(18)
    KEY_PATH.write_text(key, encoding="utf-8")
    return key


def _admin_ok():
    supplied = request.args.get("key", "")
    return secrets.compare_digest(supplied.encode(), admin_key().encode())


@app.get("/admin/download")
def admin_download():
    if not _admin_ok():
        return error("Not found.", 404)
    flush_excel()                       # include coupons that are still in the queue
    with EXCEL_IO_LOCK:
        ensure_workbook()
        try:
            blob = XLSX_PATH.read_bytes()
        except PermissionError:
            return error("The file is busy. Try again in a moment.", 503)
    return send_file(io.BytesIO(blob), as_attachment=True, download_name="roshani-coupons.xlsx",
                     mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


@app.get("/admin/status")
def admin_status():
    """Quick health check: how many coupons, and is Google Sheets keeping up?"""
    if not _admin_ok():
        return error("Not found.", 404)
    with QUEUE_LOCK:
        waiting_excel, waiting_gs = len(EXCEL_QUEUE), len(GSHEET_QUEUE)
    with LOCK:
        total = len(STATE["codes"])
    return jsonify(coupons=total, waiting_for_excel=waiting_excel,
                   waiting_for_google_sheets=waiting_gs,
                   google_sheets=dict(GS_STATUS, webhook_set=bool(gsheet_webhook())))


@app.get("/admin/gsheet-resync")
def admin_gsheet_resync():
    """Queue EVERY row of coupons.xlsx for Google Sheets (the Apps Script skips codes it already has)."""
    if not _admin_ok():
        return error("Not found.", 404)
    flush_excel()
    with EXCEL_IO_LOCK:
        wb = open_wb(read_only=True)
        try:
            rows = [list(r)[:len(HEADERS)] for r in wb[SHEET].iter_rows(min_row=2, values_only=True)
                    if r and r[0]]
        finally:
            wb.close()
    with QUEUE_LOCK:
        queued = {str(r[0]) for r in GSHEET_QUEUE}
        add = [r for r in rows if str(r[0]) not in queued]
        GSHEET_QUEUE.extend(add)
        write_json_atomic(GSHEET_QUEUE_PATH, GSHEET_QUEUE)
    GS_WAKE.set()
    return jsonify(queued=len(add), total_rows=len(rows))


@app.after_request
def headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "same-origin"
    if request.path == "/api/courses":
        resp.headers["Cache-Control"] = "public, max-age=30"
    elif request.path.startswith(("/api/", "/admin/")):
        resp.headers["Cache-Control"] = "no-store"
    elif request.path.endswith((".png", ".jpg", ".jpeg", ".svg", ".webp", ".ico")):
        resp.headers["Cache-Control"] = "public, max-age=3600"
    elif request.path.endswith((".css", ".js")):
        resp.headers["Cache-Control"] = "public, max-age=600"
    return resp


@app.errorhandler(413)
def too_big(_):
    return error("Request too large.", 413)


@app.errorhandler(Exception)
def unexpected(exc):
    from werkzeug.exceptions import HTTPException
    if isinstance(exc, HTTPException):
        return error(exc.description or "Error", exc.code or 500)
    app.logger.exception("Unhandled error")
    return error("Something went wrong on our side. Please try again.", 500)


init()

if __name__ == "__main__":
    host = os.environ.get("RTPL_HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", 5000))
    print(f"\n  {COMPANY} - Scratch & Win")
    print(f"  Site:        http://{host}:{port}")
    print(f"  Excel file:  {XLSX_PATH}")
    print(f"  Admin download: http://{host}:{port}/admin/download?key={admin_key()}")
    print(f"  Admin status:   http://{host}:{port}/admin/status?key={admin_key()}")
    print(f"  Google Sheets:  {'webhook set' if gsheet_webhook() else 'NOT SET - see README (data/gsheet_webhook.txt)'}")
    print(f"  Capacity:       {THREADS} simultaneous requests\n")
    try:
        from waitress import serve
        # ONE process (keeps the in-memory uniqueness index valid), many threads.
        serve(app, host=host, port=port, threads=THREADS, connection_limit=2000,
              backlog=1024, channel_timeout=45)
    except ImportError:
        app.run(host=host, port=port, threaded=True)
