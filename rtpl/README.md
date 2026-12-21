# Roshani Technologies Pvt. Ltd. - Scratch & Win

Landing page with courses -> course page -> inquiry form -> scratch coupon.
Every scratched coupon (form + prize) is saved to an Excel file **and** to your Google Sheet.

## Run it

```bash
pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000 . To let phones on your Wi-Fi open it: `RTPL_HOST=0.0.0.0 python app.py`
(on Windows PowerShell: `$env:RTPL_HOST="0.0.0.0"; python app.py`).

The start-up message prints two private links (keep the key secret, or set your own with `RTPL_ADMIN_KEY`):

* `/admin/download?key=...`  - download the Excel file
* `/admin/status?key=...`    - coupons so far, and whether Google Sheets is keeping up

## Send the data to Google Sheets (one-time setup)

The website cannot write into a Google Sheet by itself - it needs a small "web app" that lives inside your sheet.

1. Open your Google Sheet -> **Extensions -> Apps Script**.
2. Delete the old code, paste everything from `google_apps_script.gs`, click **Save**.
3. **Deploy -> New deployment -> Web app**. Execute as: **Me**. Who has access: **Anyone**
   (it must be "Anyone", not "Anyone with Google account"). Click Deploy, allow permissions.
4. Copy the Web app URL (ends in `/exec`) and save it as the only line in `data/gsheet_webhook.txt`
   (or set the `RTPL_GSHEET_WEBHOOK` environment variable). No restart needed.
5. Opening that URL in a browser should show `{"ok":true,"service":"rtpl-sheet"}`.

Coupons already in Excel but missing from the sheet: open `/admin/gsheet-resync?key=...` once.
The script skips coupon codes it already has, so nothing is duplicated.

If you edit the Apps Script later, use Deploy -> Manage deployments -> Edit -> **New version**.
Check `/admin/status?key=...` any time: `waiting_for_google_sheets` should be 0, and
`google_sheets.last_error` explains what is wrong if it is not.

## Change the courses and the prizes

Edit `courses.json` (no code changes needed), then restart:

* `categories` - the three tabs on the landing page (PDM, AEC and PRO / Professional Courses).
* `courses` - each has `id` (used in the URL, letters/dashes only), `category` (pdm / aec / pro) and `title`.
  Every course now has a 5-7 line `description`. Optional extras: `duration`, `mode`, `fee`,
  `highlights` (a list), `short` (one line on the card), `icon`. Anything left out is simply not shown.
* `prizes` - `weight` is the relative chance, `win` true/false, `discount` (stored in Excel), and optional
  `limit` (e.g. `"limit": 5` stops giving that prize after 5 have been won).
  Current setup (weights add up to 106):
  5% OFF 29 (~27.36%), 6% OFF 26 (~24.53%), 7% OFF 24 (~22.64%), 8% OFF 15 (~14.15%), 9% OFF 9 (~8.49%), 10% OFF 3 (~2.83%).
  Change the weights to change the odds.

## Rules enforced on the server

* One coupon per person across ALL courses (same email OR same mobile number is refused).
* Every coupon code (`RTPL-XXXX-XXXX`) is unique across all courses.
* The prize is drawn on the server, only when the coupon is scratched - it can't be seen
  or changed from the browser, and refreshing the page cannot re-roll the luck.

## Capacity (many visitors at once)

Tested with 30 people registering and scratching at the same instant: all served in well under a second,
no failures, no duplicate coupons. How it stays fast:

* The server keeps the "who already has a coupon" list in memory, instead of re-reading Excel on every click.
* The slow work (writing Excel, sending to Google) happens in the background in batches. A coupon is saved to
  a small queue file first (`data/excel_queue.json`, `data/gsheet_queue.json`), so it survives a crash or restart
  and is retried until it succeeds.
* 32 requests are handled at the same time (`RTPL_THREADS` to change). Per-visitor limits are generous
  (`RTPL_REG_LIMIT`, `RTPL_SCRATCH_LIMIT` per IP per minute) so a whole classroom on one Wi-Fi is not blocked.
* `/healthz` can be used as a health-check URL on hosting platforms.

## Important notes

* Run ONE server process (the default `python app.py` does). The uniqueness list lives in that process.
* Excel can stay open while people play: new rows wait in the queue and are added as soon as the file is free.
  Saving the file from Excel does not lose anything. If you delete a row in Excel, that person can play again.
* Put the site behind HTTPS (Nginx/Caddy, or a host like Render/Railway) before using it publicly -
  it collects names, emails and phone numbers. If you use a proxy, keep it in front of this single process.
* Back up the `data/` folder.

## Excel columns

Coupon Code, Registered At, Scratched At, Full Name, Email, Mobile, City, Qualification,
Course ID, Course, Course Fee, Prize, Result (WIN / NO WIN), Discount %, Message, Consent, Category.
