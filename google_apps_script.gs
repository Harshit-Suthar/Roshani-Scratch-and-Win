// Roshani Scratch & Win -> Google Sheets webhook   (v2)
//
// SETUP (5 minutes, once):
//  1. Open your Google Sheet -> Extensions -> Apps Script.
//  2. Delete everything there, paste this whole file, click Save.
//  3. (Optional but recommended) change SECRET below to any password, and set the same
//     value on the server:  RTPL_GSHEET_SECRET=thatpassword
//  4. Deploy -> New deployment -> type "Web app"
//        Execute as:      Me
//        Who has access:  Anyone          <-- must be "Anyone", NOT "Anyone with Google account"
//     Click Deploy, allow the permissions, and copy the Web app URL (ends with /exec).
//  5. Put that URL in the file  data/gsheet_webhook.txt  (one line, nothing else)
//     or set the environment variable RTPL_GSHEET_WEBHOOK, then restart the server.
//  After changing this code later: Deploy -> Manage deployments -> Edit -> New version -> Deploy.
//
// Opening the /exec URL in a browser should show {"ok":true,"service":"rtpl-sheet"}.

var SECRET = "harshit4416";   // leave "" to disable the password check

function doGet() {
  return json_({ ok: true, service: "rtpl-sheet" });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);                       // many visitors at once -> take turns safely
  } catch (err) {
    return json_({ ok: false, error: "busy, retry" });
  }
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (SECRET && body.secret !== SECRET) {
      return json_({ ok: false, error: "wrong secret" });
    }

    var ss = body.spreadsheetId
      ? SpreadsheetApp.openById(body.spreadsheetId)
      : SpreadsheetApp.getActiveSpreadsheet();
    var name = body.sheet || "Coupons";
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    var headers = body.headers || [];
    var rows = body.rows || (body.row ? [body.row] : []);

    if (sheet.getLastRow() === 0 && headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
      sheet.setFrozenRows(1);
    }

    // Skip coupons that are already in the sheet (so retries never create duplicates).
    var seen = {};
    var last = sheet.getLastRow();
    if (last > 1) {
      sheet.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) { seen[String(r[0])] = true; });
    }
    var fresh = rows.filter(function (r) {
      var code = String(r[0]);
      if (!code || seen[code]) return false;
      seen[code] = true;
      return true;
    });

    if (fresh.length) {
      var width = Math.max.apply(null, fresh.map(function (r) { return r.length; }));
      var data = fresh.map(function (r) {
        var out = r.slice();
        while (out.length < width) out.push("");
        return out;
      });
      var start = Math.max(sheet.getLastRow(), 1) + 1;
      var range = sheet.getRange(start, 1, data.length, width);
      range.setNumberFormat("@");                              // plain text: keeps 0s, blocks formulas
      var discountCol = headers.indexOf("Discount %") + 1;
      if (discountCol > 0 && discountCol <= width) {
        sheet.getRange(start, discountCol, data.length, 1).setNumberFormat("0");   // numbers stay numbers
      }
      range.setValues(data);
      SpreadsheetApp.flush();
    }
    return json_({ ok: true, added: fresh.length, skipped: rows.length - fresh.length });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
