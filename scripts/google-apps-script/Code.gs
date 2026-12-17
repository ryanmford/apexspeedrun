/**
 * APEX SPEED RUN — Google Apps Script Sheet Writer & Approval Bridge
 *
 * Setup Instructions:
 * 1. Open the master APEX SPEED RUN Google Workbook:
 *    https://docs.google.com/spreadsheets/d/1DcLZyAO2QZij_176vsC7_rWWTVbxwt8X9Jw7YWM_7j4/edit
 * 2. Click Extensions → Apps Script, paste this file into `Code.gs`, and save.
 * 3. (Recommended) Run `applyApprovalDropdowns` once from the toolbar to add:
 *      - `⏳ / ✅ / ❌` dropdowns + `Status` / `Review Note` headers on LIVE FEED Cols V–W
 *      - `PENDING / YES / NO` dropdowns on COURSE STATS Cols AG–AH + `Run ID` header on Col AM
 *    Then run `verifySetup` to confirm all tabs and GIDs match.
 * 4. Add an Installable On-Edit Trigger (Triggers clock icon on left):
 *      - Function to run: `onApprovalEdit`
 *      - Deployment: Head
 *      - Event source: From spreadsheet
 *      - Event type: On edit
 * 5. Optional Script Properties (Project Settings → Script Properties):
 *      - `APPS_SCRIPT_SECRET`: Shared secret verified against Express `/api/submit/*`
 *        (leave blank ONLY if posting directly from static GitHub Pages without a server relay).
 *      - `SITE_ORIGIN`: Defaults to `https://apexspeedrun.com`
 *      - `ADMIN_REFRESH_TOKEN`: Optional bearer token for `/api/snapshot?refresh=1`
 *      - `DISCORD_WEBHOOK_URL`: Optional Discord webhook for instant moderation alerts
 *      - `ADMIN_NOTIFY_EMAIL`: Optional email address for moderation alerts
 * 6. Click Deploy → New deployment → Type: Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone
 *    Copy the Web App `/exec` URL into `APPS_SCRIPT_WEBHOOK_URL` on the server (or `VITE_APPS_SCRIPT_WEBHOOK_URL` for direct mode).
 */

var EXPECTED_SPREADSHEET_ID = "1DcLZyAO2QZij_176vsC7_rWWTVbxwt8X9Jw7YWM_7j4";
var LIVE_SHEET_GID = 623600169;
var LIVE_SHEET_NAME = "LIVE FEED";
var SETS_SHEET_GID = 1961325686;
var SETS_SHEET_NAME = "COURSE STATS";
var MENS_SHEET_GID = 595214914;
var WOMENS_SHEET_GID = 566627843;

// LIVE FEED column indices (1-indexed)
var LIVE_DATE_COL = 2;         // Col B: Date
var LIVE_COURSE_COL = 3;       // Col C: Course
var LIVE_PLAYER_COL = 4;       // Col D: Player
var LIVE_TIME_COL = 5;         // Col E: Time (numeric when ✅; "⏳ 14.20" text while pending)
var LIVE_POINTS_COL = 6;       // Col F: Points formula (preserved!)
var LIVE_RUN_ID_COL = 17;      // Col Q: Run ID (RUN-XXXXXX / CRS-XXXXXX)
var LIVE_STATUS_COL = 22;      // Col V: Status (⏳ / ✅ / ❌)
var LIVE_REVIEW_NOTE_COL = 23; // Col W: Review Note

// COURSE STATS column indices (1-indexed)
var SETS_NUM_COL = 2;          // Col B: #
var SETS_COURSE_COL = 3;       // Col C: Course
var SETS_FORMULA_START_COL = 18; // Col R: Top Male (start of 12 live leaderboard formula cols R..AC)
var SETS_FORMULA_COL_COUNT = 12; // Cols R..AC (18..29) — NEVER overwrite with empty strings!
var SETS_LEADS_COL = 30;       // Col AD: Leads
var SETS_RULES_VIDEO_COL = 32; // Col AF: Course rules (Demo / Walkthrough video URL)
var SETS_ALL_TIME_COL = 33;    // Col AG: All-time?
var SETS_2026_COL = 34;        // Col AH: 2026?
var DEFAULT_SETS_RUN_ID_COL = 39; // Col AM: Run ID (immediately after Col AL: Sponsor link)

var PENDING_ROW_BG = "#FEF3C7";

var US_CA_REGION_MAP_ = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  DC: "District of Columbia",
  AB: "Alberta", BC: "British Columbia", MB: "Manitoba", NB: "New Brunswick",
  NL: "Newfoundland and Labrador", NS: "Nova Scotia", NT: "Northwest Territories",
  NU: "Nunavut", ON: "Ontario", PE: "Prince Edward Island", QC: "Quebec",
  SK: "Saskatchewan", YT: "Yukon"
};

function getSheetByIdOrName_(ss, gid, fallbackName) {
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === gid) return sheets[i];
  }
  var targetLower = String(fallbackName || "").trim().toLowerCase();
  for (var j = 0; j < sheets.length; j++) {
    if (String(sheets[j].getName() || "").trim().toLowerCase() === targetLower) {
      return sheets[j];
    }
  }
  return null;
}

function getProp_(key, fallback) {
  var val = PropertiesService.getScriptProperties().getProperty(key);
  return val && String(val).trim() ? String(val).trim() : (fallback || "");
}

function sanitizeCell_(val, maxLen) {
  if (val === null || val === undefined) return "";
  var s = String(val)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (maxLen && s.length > maxLen) s = s.slice(0, maxLen);
  if (/^[=+\-@]/.test(s)) return "'" + s;
  return s;
}

function sanitizeOptionalNumber_(val, allowSigned, maxDigits) {
  if (val === null || val === undefined || val === "") return "";
  var raw = String(val).trim();
  if (!raw) return "";
  var num = parseFloat(raw.replace(/[^0-9.+\-]/g, ""));
  if (isNaN(num)) return sanitizeCell_(raw, maxDigits || 16);
  if (!allowSigned && num < 0) return "";
  return num;
}

function sanitizeStartType_(val) {
  var s = String(val || "").trim().toLowerCase();
  if (s === "closed") return "closed";
  if (s === "open") return "open";
  return "";
}

function sanitizeCourseRating_(val) {
  var raw = String(val === null || val === undefined ? "" : val).trim();
  if (!raw) return 50;
  var lower = raw.toLowerCase();
  var isMinus =
    lower.indexOf("-") !== -1 ||
    lower.indexOf("➖") !== -1 ||
    lower.indexOf("−") !== -1 ||
    lower.indexOf("minus") !== -1;
  var isPlus =
    lower.indexOf("+") !== -1 ||
    lower.indexOf("➕") !== -1 ||
    lower.indexOf("plus") !== -1;
  if (lower.indexOf("green") !== -1 || lower.indexOf("🟢") !== -1) {
    return isMinus ? 10 : isPlus ? 35 : 25;
  }
  if (lower.indexOf("blue") !== -1 || lower.indexOf("🔵") !== -1) {
    return isMinus ? 45 : isPlus ? 65 : 55;
  }
  if (lower.indexOf("black") !== -1 || lower.indexOf("⚫") !== -1) {
    return isMinus ? 75 : isPlus ? 96 : 88;
  }
  var numStr = raw.replace(/^lvl\s*/i, "").trim();
  var parsed = parseFloat(numStr);
  if (isNaN(parsed) || parsed <= 0) return 50;
  return Math.min(100, Math.max(1, Math.round(parsed)));
}

function formatRunTimeFixed2_(val) {
  var n = typeof val === "number" ? val : parseFloat(String(val || "").trim());
  if (isNaN(n) || n <= 0) return "";
  return n.toFixed(2);
}

function extractNumericTimeFromCell_(rawVal) {
  if (typeof rawVal === "number") {
    return !isNaN(rawVal) && rawVal > 0 ? rawVal : null;
  }
  var s = String(rawVal || "")
    .replace(/[⏳❌✅]/g, "")
    .replace(/\b(?:PENDING|REJECTED)\b/gi, "")
    .trim();
  if (!s) return null;
  var n = parseFloat(s);
  return !isNaN(n) && n > 0 ? n : null;
}

function toSmartTitleCase_(raw) {
  var s = String(raw || "").trim();
  if (!s) return "";
  var hasLower = /\p{Ll}/u.test(s);
  var hasUpper = /\p{Lu}/u.test(s);
  if (hasLower && hasUpper) return s;
  return s.toLowerCase().replace(/(^|[\s\-'/(])(\p{Ll})/gu, function (_m, sep, ch) {
    return sep + ch.toUpperCase();
  });
}

function timingSafeEqualStrings_(a, b) {
  var strA = String(a || "");
  var strB = String(b || "");
  var maxLen = Math.max(strA.length, strB.length);
  var diff = strA.length ^ strB.length;
  for (var i = 0; i < maxLen; i++) {
    var codeA = i < strA.length ? strA.charCodeAt(i) : 0;
    var codeB = i < strB.length ? strB.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

function normalizeLocationFields_(city, state, country) {
  var cleanCity = toSmartTitleCase_(sanitizeCell_(city, 60));

  var rawState = sanitizeCell_(state, 60);
  var cleanState = rawState;
  if (rawState) {
    var upperState = rawState.toUpperCase();
    if (US_CA_REGION_MAP_[upperState]) {
      cleanState = US_CA_REGION_MAP_[upperState];
    } else {
      cleanState = toSmartTitleCase_(rawState);
    }
  }

  var rawCountry = sanitizeCell_(country, 60);
  var cleanCountry = rawCountry;
  if (rawCountry) {
    var upperCountry = rawCountry.toUpperCase();
    if (
      upperCountry === "USA" ||
      upperCountry === "US" ||
      upperCountry === "UNITED STATES" ||
      upperCountry === "UNITED STATES OF AMERICA"
    ) {
      cleanCountry = "USA";
    } else if (upperCountry === "UK" || upperCountry === "UNITED KINGDOM") {
      cleanCountry = "UK";
    } else if (upperCountry === "UAE") {
      cleanCountry = "UAE";
    } else {
      cleanCountry = toSmartTitleCase_(rawCountry);
    }
  }

  return {
    city: cleanCity,
    state: cleanState,
    country: cleanCountry
  };
}

function findHeaderRow_(sheet, matchColIndex, matchLower) {
  var maxScan = Math.min(12, Math.max(1, sheet.getLastRow()));
  var colVals = sheet.getRange(1, matchColIndex, maxScan, 1).getDisplayValues();
  for (var i = 0; i < colVals.length; i++) {
    if (String(colVals[i][0] || "").trim().toLowerCase() === matchLower) {
      return i + 1;
    }
  }
  return 1;
}

function findSetsRunIdCol_(setsSheet, headerRow, createIfMissing) {
  var scanCols = Math.max(DEFAULT_SETS_RUN_ID_COL, setsSheet.getLastColumn());
  var headerVals = setsSheet.getRange(headerRow, 1, 1, scanCols).getDisplayValues()[0];
  for (var c = 0; c < headerVals.length; c++) {
    var h = String(headerVals[c] || "").trim().toLowerCase();
    if (h === "run id" || h === "send id" || h === "submission id") {
      return c + 1;
    }
  }
  if (!createIfMissing) return DEFAULT_SETS_RUN_ID_COL;

  var targetCol = DEFAULT_SETS_RUN_ID_COL;
  if (targetCol <= headerVals.length && String(headerVals[targetCol - 1] || "").trim()) {
    targetCol = headerVals.length + 1;
  }
  setsSheet.getRange(headerRow, targetCol).setValue("Run ID");
  return targetCol;
}

function ensureLiveStatusHeaders_(feedSheet, headerRow) {
  var statusHeader = String(feedSheet.getRange(headerRow, LIVE_STATUS_COL).getDisplayValue() || "").trim();
  if (!statusHeader) {
    feedSheet.getRange(headerRow, LIVE_STATUS_COL).setValue("Status");
  }
  var noteHeader = String(feedSheet.getRange(headerRow, LIVE_REVIEW_NOTE_COL).getDisplayValue() || "").trim();
  if (!noteHeader) {
    feedSheet.getRange(headerRow, LIVE_REVIEW_NOTE_COL).setValue("Review Note");
  }
}

function isApprovedDivisionFlag_(val) {
  var s = String(val || "").trim().toUpperCase();
  return s === "YES" || s === "TRUE";
}

function isRejectedDivisionFlag_(val) {
  var s = String(val || "").trim().toUpperCase();
  return s === "NO" || s === "FALSE" || s === "REJECTED";
}

function isProvisionalCourseName_(name) {
  var s = String(name || "").trim();
  if (!s) return true;
  return /\(PENDING\)\s*$/i.test(s);
}

function stripPendingSuffix_(name) {
  return String(name || "")
    .replace(/\s*\(PENDING\)\s*$/i, "")
    .trim()
    .toUpperCase();
}

function hasExistingRunIdInLive_(feedSheet, headerRow, runId) {
  if (!runId) return false;
  var lastRow = feedSheet.getLastRow();
  if (lastRow <= headerRow) return false;
  var vals = feedSheet
    .getRange(headerRow + 1, LIVE_RUN_ID_COL, lastRow - headerRow, 1)
    .getDisplayValues();
  var target = String(runId).trim().toUpperCase();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || "").trim().toUpperCase() === target) return true;
  }
  return false;
}

function hasExistingRunIdInSets_(setsSheet, headerRow, runId) {
  if (!runId || !setsSheet) return false;
  var lastRow = setsSheet.getLastRow();
  if (lastRow <= headerRow) return false;
  var runIdCol = findSetsRunIdCol_(setsSheet, headerRow, false);
  if (runIdCol > setsSheet.getLastColumn()) return false;
  var vals = setsSheet
    .getRange(headerRow + 1, runIdCol, lastRow - headerRow, 1)
    .getDisplayValues();
  var target = String(runId).trim().toUpperCase();
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0] || "").trim().toUpperCase() === target) return true;
  }
  return false;
}

/**
 * Inserts a new pending run row right below the LIVE FEED header row while strictly
 * preserving sheet formulas in Col F (Points), Cols M–N (+/- sec, +/- %), and Cols T–U (new CR?, former CR holder?).
 */
function insertAtTopOfLiveFeed_(feedSheet, rowFields) {
  var headerRow = findHeaderRow_(feedSheet, LIVE_DATE_COL, "date");
  ensureLiveStatusHeaders_(feedSheet, headerRow);
  var targetRow = headerRow + 1;
  feedSheet.insertRowAfter(headerRow);

  var lastCol = Math.max(LIVE_REVIEW_NOTE_COL, feedSheet.getLastColumn());
  if (feedSheet.getLastRow() >= targetRow + 1) {
    var templateRowIdx = targetRow + 1;
    var templateRange = feedSheet.getRange(templateRowIdx, 1, 1, lastCol);
    var destRange = feedSheet.getRange(targetRow, 1, 1, lastCol);
    templateRange.copyTo(destRange, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    templateRange.copyTo(destRange, SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION, false);

    // Copy formula columns from the row below (Col F = 6, Cols M..N = 13..14, Cols T..U = 20..21)
    feedSheet
      .getRange(templateRowIdx, 6, 1, 1)
      .copyTo(feedSheet.getRange(targetRow, 6, 1, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    feedSheet
      .getRange(templateRowIdx, 13, 1, 2)
      .copyTo(feedSheet.getRange(targetRow, 13, 1, 2), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    feedSheet
      .getRange(templateRowIdx, 20, 1, 2)
      .copyTo(feedSheet.getRange(targetRow, 20, 1, 2), SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
  }

  // Write non-formula slices so formulas in F, M..N, and T..U remain intact
  // Cols A..E (1..5): Spacer, Date, Course, Player, "⏳ 14.20"
  feedSheet.getRange(targetRow, 1, 1, 5).setValues([[
    "",
    rowFields.date,
    rowFields.course,
    rowFields.player,
    "⏳ " + rowFields.formattedTime
  ]]);

  // Cols G..L (7..12): Division, Event, Video proof, Filmer, Camera, Shoes
  feedSheet.getRange(targetRow, 7, 1, 6).setValues([[
    rowFields.division,
    rowFields.event,
    rowFields.videoUrl,
    rowFields.filmer,
    rowFields.camera,
    rowFields.shoes
  ]]);

  // Cols O..S (15..19): Course ID, Player ID, Run ID, Country, Flag
  feedSheet.getRange(targetRow, 15, 1, 5).setValues([[
    "",
    "",
    rowFields.runId,
    rowFields.country,
    rowFields.flag
  ]]);

  // Cols V..W (22..23): Status ("⏳"), Review Note ("")
  feedSheet.getRange(targetRow, LIVE_STATUS_COL, 1, 2).setValues([[
    "⏳",
    ""
  ]]);

  return targetRow;
}

/**
 * Inserts a new PENDING course row at the top of COURSE STATS (directly below header row)
 * while strictly copying and preserving all 12 live leaderboard lookup formulas in Cols R–AC (18..29).
 */
function insertIntoCourseStats_(setsSheet, leftColsAtoQ, rightColsADtoAL, runId) {
  var headerRow = findHeaderRow_(setsSheet, SETS_COURSE_COL, "course");
  var runIdCol = findSetsRunIdCol_(setsSheet, headerRow, true);
  var targetRow = headerRow + 1;
  setsSheet.insertRowAfter(headerRow);

  var lastCol = Math.max(runIdCol, setsSheet.getLastColumn());
  if (setsSheet.getLastRow() >= targetRow + 1) {
    var templateRowIdx = targetRow + 1;
    var templateRange = setsSheet.getRange(templateRowIdx, 1, 1, lastCol);
    var destRange = setsSheet.getRange(targetRow, 1, 1, lastCol);
    templateRange.copyTo(destRange, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    templateRange.copyTo(destRange, SpreadsheetApp.CopyPasteType.PASTE_DATA_VALIDATION, false);

    // Strictly copy the 12 leaderboard lookup formulas across Cols R..AC (18..29)
    setsSheet
      .getRange(templateRowIdx, SETS_FORMULA_START_COL, 1, SETS_FORMULA_COL_COUNT)
      .copyTo(
        setsSheet.getRange(targetRow, SETS_FORMULA_START_COL, 1, SETS_FORMULA_COL_COUNT),
        SpreadsheetApp.CopyPasteType.PASTE_FORMULA,
        false
      );
  }

  // Write Cols A..Q (1..17)
  setsSheet.getRange(targetRow, 1, 1, leftColsAtoQ.length).setValues([leftColsAtoQ]);
  // Write Cols AD..AL (30..38) — skipping Cols R..AC (18..29)!
  setsSheet.getRange(targetRow, SETS_LEADS_COL, 1, rightColsADtoAL.length).setValues([rightColsADtoAL]);
  if (runId) {
    setsSheet.getRange(targetRow, runIdCol).setValue(runId);
  }

  // Highlight pending row across Cols B..AJ so officials spot unapproved courses immediately
  setsSheet.getRange(targetRow, 2, 1, 35).setBackground(PENDING_ROW_BG);
  return targetRow;
}

/**
 * Computes the next sequential integer `#` (Col B) strictly from approved courses
 * (All-time? or 2026? === YES/TRUE).
 */
function computeNextApprovedCourseNumber_(setsSheet, excludeRow) {
  var headerRow = findHeaderRow_(setsSheet, SETS_COURSE_COL, "course");
  var lastRow = setsSheet.getLastRow();
  var maxNum = 0;

  if (lastRow > headerRow) {
    // Read Cols B (2) through AH (34): offset 0 = #, offset 1 = Course, offset 31 = All-time? (33), offset 32 = 2026? (34)
    var vals = setsSheet
      .getRange(headerRow + 1, 2, lastRow - headerRow, 33)
      .getDisplayValues();
    for (var i = 0; i < vals.length; i++) {
      var rowNum = headerRow + 1 + i;
      if (excludeRow && rowNum === excludeRow) continue;
      var course = String(vals[i][1] || "").trim();
      if (!course) continue;
      if (!isApprovedDivisionFlag_(vals[i][31]) && !isApprovedDivisionFlag_(vals[i][32])) {
        continue;
      }
      var n = parseInt(String(vals[i][0] || "").trim(), 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }

  return maxNum + 1;
}

function findLiveFeedRowByRunIdOrCourse_(feedSheet, runId, fallbackCourseName) {
  var headerRow = findHeaderRow_(feedSheet, LIVE_DATE_COL, "date");
  var lastRow = feedSheet.getLastRow();
  if (lastRow <= headerRow) return -1;

  var targetId = String(runId || "").trim().toUpperCase();
  var targetCourse = String(fallbackCourseName || "").trim().toUpperCase();
  var maxReadCol = Math.max(LIVE_STATUS_COL, feedSheet.getLastColumn());
  // Read Cols C (3) through Col V (22): offset 0 = Course (3), offset 14 = Run ID (17), offset 19 = Status (22)
  var width = Math.max(20, maxReadCol - 2);
  var vals = feedSheet
    .getRange(headerRow + 1, 3, lastRow - headerRow, width)
    .getDisplayValues();

  if (targetId) {
    for (var i = 0; i < vals.length; i++) {
      if (String(vals[i][14] || "").trim().toUpperCase() === targetId) {
        return headerRow + 1 + i;
      }
    }
  }

  if (targetCourse) {
    for (var j = 0; j < vals.length; j++) {
      var cName = String(vals[j][0] || "").trim().toUpperCase();
      var status = String(vals[j][19] || "").trim();
      var rowRunId = String(vals[j][14] || "").trim().toUpperCase();
      if (cName === targetCourse && (status === "⏳" || rowRunId.indexOf("CRS-") === 0)) {
        return headerRow + 1 + j;
      }
    }
  }

  return -1;
}

function findCourseRowByRunIdOrName_(setsSheet, runId, fallbackCourseName) {
  var headerRow = findHeaderRow_(setsSheet, SETS_COURSE_COL, "course");
  var lastRow = setsSheet.getLastRow();
  if (lastRow <= headerRow) return -1;

  var targetId = String(runId || "").trim().toUpperCase();
  var targetCourse = String(fallbackCourseName || "").trim().toUpperCase();
  var runIdCol = findSetsRunIdCol_(setsSheet, headerRow, false);

  if (targetId && runIdCol <= setsSheet.getLastColumn()) {
    var idVals = setsSheet
      .getRange(headerRow + 1, runIdCol, lastRow - headerRow, 1)
      .getDisplayValues();
    for (var i = 0; i < idVals.length; i++) {
      if (String(idVals[i][0] || "").trim().toUpperCase() === targetId) {
        return headerRow + 1 + i;
      }
    }
  }

  if (targetCourse) {
    var cleanTarget = stripPendingSuffix_(targetCourse);
    var courseVals = setsSheet
      .getRange(headerRow + 1, SETS_COURSE_COL, lastRow - headerRow, 1)
      .getDisplayValues();
    for (var j = 0; j < courseVals.length; j++) {
      var cellUpper = String(courseVals[j][0] || "").trim().toUpperCase();
      if (cellUpper === targetCourse || stripPendingSuffix_(cellUpper) === cleanTarget) {
        return headerRow + 1 + j;
      }
    }
  }

  return -1;
}

function convertLiveRowTimeToNumeric_(feedSheet, liveRowIdx) {
  var timeCell = feedSheet.getRange(liveRowIdx, LIVE_TIME_COL);
  var rawTime = timeCell.getValue();
  var parsed = extractNumericTimeFromCell_(rawTime);
  if (parsed !== null && parsed > 0) {
    timeCell.setValue(Number(parsed.toFixed(2)));
    timeCell.setNumberFormat("0.00");
  }
}

function convertLiveRowTimeToPrefixedText_(feedSheet, liveRowIdx, prefixEmoji) {
  var timeCell = feedSheet.getRange(liveRowIdx, LIVE_TIME_COL);
  var rawTime = timeCell.getValue();
  var parsed = extractNumericTimeFromCell_(rawTime);
  if (parsed !== null && parsed > 0) {
    timeCell.setValue(prefixEmoji + " " + parsed.toFixed(2));
  }
}

function bustSnapshotCache_() {
  var origin = getProp_("SITE_ORIGIN", "https://apexspeedrun.com").replace(/\/+$/, "");
  var token = getProp_("ADMIN_REFRESH_TOKEN", "");
  var headers = token ? { Authorization: "Bearer " + token } : {};
  try {
    UrlFetchApp.fetch(origin + "/api/snapshot?refresh=1", {
      method: "get",
      headers: headers,
      muteHttpExceptions: true
    });
  } catch (_err) {
    // non-fatal; snapshot refreshes on normal TTL
  }
}

function notifyAdmin_(subject, message) {
  var discordUrl = getProp_("DISCORD_WEBHOOK_URL", "");
  if (discordUrl) {
    try {
      UrlFetchApp.fetch(discordUrl, {
        method: "post",
        contentType: "application/json",
        payload: JSON.stringify({ content: "**" + subject + "**\n" + message }),
        muteHttpExceptions: true
      });
    } catch (_err) {
      // ignore webhook notification failure
    }
  }
  var email = getProp_("ADMIN_NOTIFY_EMAIL", "");
  if (email) {
    try {
      MailApp.sendEmail(email, subject, message);
    } catch (_err) {
      // ignore Gmail quota failure
    }
  }
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function normalizeKey_(str) {
  var raw = String(str || "");
  if (typeof raw.normalize === "function") {
    raw = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  return raw.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isKnownRosterPlayer_(ss, playerName) {
  var target = normalizeKey_(playerName);
  if (!target) return true;

  var cacheKey = "asr_speed_roster_keys_v1";
  var cache = null;
  try {
    cache = CacheService.getScriptCache();
    var cached = cache.get(cacheKey);
    if (cached) {
      return cached.indexOf("|" + target + "|") !== -1;
    }
  } catch (_err) {
    cache = null;
  }

  var seen = {};
  var keys = [];
  var gids = [MENS_SHEET_GID, WOMENS_SHEET_GID];
  for (var g = 0; g < gids.length; g++) {
    var sheet = getSheetByIdOrName_(ss, gids[g], g === 0 ? "MENS" : "WOMENS");
    if (!sheet) continue;
    var lastRow = sheet.getLastRow();
    if (lastRow < 2) continue;
    var maxCols = Math.min(5, sheet.getLastColumn());
    var vals = sheet.getRange(2, 1, lastRow - 1, maxCols).getDisplayValues();
    for (var r = 0; r < vals.length; r++) {
      for (var c = 0; c < vals[r].length; c++) {
        var norm = normalizeKey_(vals[r][c]);
        if (norm && norm.length >= 2 && !seen[norm]) {
          seen[norm] = true;
          keys.push(norm);
        }
      }
    }
  }

  var serialized = "|" + keys.join("|") + "|";
  if (cache && serialized.length < 95000) {
    try {
      cache.put(cacheKey, serialized, 300);
    } catch (_err) {
      // ignore cache quota error
    }
  }
  return Boolean(seen[target]);
}

function doGet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var feed = getSheetByIdOrName_(ss, LIVE_SHEET_GID, LIVE_SHEET_NAME);
  var sets = getSheetByIdOrName_(ss, SETS_SHEET_GID, SETS_SHEET_NAME);
  return jsonResponse_({
    status: "ok",
    app: "APEX SPEED RUN",
    workbookMatch: ss.getId() === EXPECTED_SPREADSHEET_ID,
    hasLiveTab: Boolean(feed),
    hasSetsTab: Boolean(sets)
  });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var lockHeld = false;
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ status: "error", message: "Missing request body." });
    }

    var payload = JSON.parse(e.postData.contents);
    var expectedSecret = getProp_("APPS_SCRIPT_SECRET", "");
    if (expectedSecret) {
      var providedSecret = String(payload.secret || "");
      if (!timingSafeEqualStrings_(providedSecret, expectedSecret)) {
        return jsonResponse_({ status: "error", message: "Unauthorized webhook secret." });
      }
    }

    var submissionType = String(payload.submissionType || "run").toLowerCase();
    var isNewCourse = submissionType === "new_course";
    var courseRunMode = String(payload.courseRunMode || "official").toLowerCase() === "demo"
      ? "demo"
      : "official";

    var videoUrl = String(payload.videoUrl || "").trim();
    if (!/^https?:\/\/\S+/i.test(videoUrl)) {
      return jsonResponse_({ status: "error", message: "Valid video proof URL is required." });
    }

    var formattedTime = formatRunTimeFixed2_(payload.runTimeSec);
    if (!isNewCourse || courseRunMode === "official") {
      var numTime = parseFloat(formattedTime);
      if (!formattedTime || isNaN(numTime) || numTime < 0.5 || numTime > 600) {
        return jsonResponse_({
          status: "error",
          message: "Valid run time between 0.50s and 600.00s is required."
        });
      }
    }

    var runId = sanitizeCell_(payload.runId || payload.sendId, 32).toUpperCase();
    lock.waitLock(25000);
    lockHeld = true;

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var feed = getSheetByIdOrName_(ss, LIVE_SHEET_GID, LIVE_SHEET_NAME);
    if (!feed) {
      return jsonResponse_({
        status: "error",
        message: "Sheet tab '" + LIVE_SHEET_NAME + "' (gid=" + LIVE_SHEET_GID + ") not found."
      });
    }
    var sets = isNewCourse ? getSheetByIdOrName_(ss, SETS_SHEET_GID, SETS_SHEET_NAME) : null;
    if (isNewCourse && !sets) {
      return jsonResponse_({
        status: "error",
        message: "Sheet tab '" + SETS_SHEET_NAME + "' (gid=" + SETS_SHEET_GID + ") not found."
      });
    }

    var feedHeaderRow = findHeaderRow_(feed, LIVE_DATE_COL, "date");
    var setsHeaderRow = sets ? findHeaderRow_(sets, SETS_COURSE_COL, "course") : 1;

    // Retry-safe idempotency guard across both LIVE FEED and COURSE STATS
    if (
      runId &&
      (hasExistingRunIdInLive_(feed, feedHeaderRow, runId) ||
        (sets && hasExistingRunIdInSets_(sets, setsHeaderRow, runId)))
    ) {
      var cleanDupName = stripPendingSuffix_(sanitizeCell_(payload.courseName || payload.course, 100));
      return jsonResponse_({
        status: "ok",
        duplicate: true,
        runId: runId,
        courseName: cleanDupName,
        courseRunMode: courseRunMode
      });
    }

    var normLoc = normalizeLocationFields_(payload.city, payload.state, payload.country);
    var requestedCourseName = stripPendingSuffix_(
      sanitizeCell_(payload.courseName || payload.course, 100)
    );
    if (!requestedCourseName) {
      return jsonResponse_({ status: "error", message: "Course name is required." });
    }

    var assignedCourseName = requestedCourseName;
    var insertedSetsRow = -1;

    // 1. New Course: insert amber PENDING row at the top of COURSE STATS (preserving R..AC formulas)
    if (isNewCourse && sets) {
      assignedCourseName = requestedCourseName + " (PENDING)";
      var leftColsAtoQ = [
        "",                                                       // A: spacer
        "",                                                       // B: # (auto-assigned on approval)
        assignedCourseName,                                       // C: Course ("<NAME> (PENDING)")
        sanitizeOptionalNumber_(payload.lengthM, false, 12),      // D: Length (m)
        sanitizeOptionalNumber_(payload.elevationM, true, 12),    // E: Elevation (m)
        sanitizeCourseRating_(payload.rating),                    // F: Rating (1..100)
        sanitizeCell_(payload.type, 40),                          // G: Type (Street / Park / Campus)
        sanitizeCell_(payload.textures, 160),                     // H: Textures
        sanitizeCell_(payload.interfaces, 160),                   // I: Interfaces
        sanitizeCell_(payload.shape, 40),                         // J: Shape
        normLoc.city,                                             // K: City
        normLoc.state,                                            // L: State/Province
        normLoc.country,                                          // M: Country
        sanitizeCell_(payload.flag, 12),                          // N: Flag
        String(payload.coordinates || "").trim(),                 // O: Coordinates
        sanitizeCell_(payload.googleMapsUrl, 240),                // P: Google Maps
        sanitizeCell_(payload.date, 20)                           // Q: Date set
      ];
      var rightColsADtoAL = [
        sanitizeCell_(payload.leadSetters, 120),                  // AD: Leads
        sanitizeCell_(payload.assistantSetters, 120),             // AE: Assistants
        videoUrl,                                                 // AF: Course rules (Walkthrough / Demo video)
        "PENDING",                                                // AG: All-time?
        "PENDING",                                                // AH: 2026?
        "",                                                       // AI: Open?
        sanitizeStartType_(payload.startType),                    // AJ: Start (open / closed)
        "",                                                       // AK: Sponsor
        ""                                                        // AL: Sponsor link
      ];
      insertedSetsRow = insertIntoCourseStats_(sets, leftColsAtoQ, rightColsADtoAL, runId);
    }

    // 2. Insert Run row at top of LIVE FEED for standard runs AND "official" 1st runs
    //    ("demo" 50% jog-throughs write ONLY to COURSE STATS so career LQ & CR wins are never polluted)
    var shouldInsertLiveRun = !isNewCourse || courseRunMode === "official";
    var submittedPlayer = sanitizeCell_(payload.player || payload.leadSetters, 80);
    var division = String(payload.division || "M").trim().toUpperCase().indexOf("F") === 0 ? "F" : "M";
    var insertedLiveRow = -1;

    if (shouldInsertLiveRun) {
      insertedLiveRow = insertAtTopOfLiveFeed_(feed, {
        date: sanitizeCell_(payload.date, 20),
        course: assignedCourseName,
        player: sanitizeCell_(payload.player, 80),
        formattedTime: formattedTime,
        division: division,
        event: sanitizeCell_(payload.event, 40),
        videoUrl: videoUrl,
        filmer: sanitizeCell_(payload.filmer, 80),
        camera: sanitizeCell_(payload.camera, 60),
        shoes: sanitizeCell_(payload.shoes, 60),
        runId: runId,
        country: normLoc.country || sanitizeCell_(payload.country, 60),
        flag: sanitizeCell_(payload.flag, 12)
      });
    }

    var sheetUrl = ss.getUrl();
    var isNewPlayer = shouldInsertLiveRun && submittedPlayer && !isKnownRosterPlayer_(ss, submittedPlayer);
    var newPlayerFlag = isNewPlayer
      ? "\n⚠️ NEW PLAYER — add '" + submittedPlayer + "' (" + division + ") to MENS/WOMENS roster"
      : "";

    // Release Sheet lock before external notifications & snapshot refresh
    lock.releaseLock();
    lockHeld = false;

    // Refresh server snapshot so `submissionStatuses` immediately reflects the new pending RUN-* / CRS-* ID
    bustSnapshotCache_();

    if (isNewCourse) {
      var locDisplay = [normLoc.city, normLoc.state, normLoc.country].filter(Boolean).join(", ");
      var modeLabel = courseRunMode === "demo"
        ? "UNOFFICIAL DEMO (COURSE STATS only — course starts UNRUN)"
        : "OFFICIAL 1ST RUN (" + formattedTime + "s queued in LIVE FEED)";
      notifyAdmin_(
        "ASR New Course Queued: " + requestedCourseName,
        "ID: " + runId +
          "\nMode: " + modeLabel +
          "\nCOURSE STATS Row: #" + insertedSetsRow + " (flip Col AG All-time? → YES to publish)" +
          "\nLead Setter(s): " + sanitizeCell_(payload.leadSetters, 120) +
          (shouldInsertLiveRun ? "\n1st Runner: " + submittedPlayer + " (" + division + ") — " + formattedTime + "s" : "") +
          (courseRunMode === "demo" && formattedTime ? "\nDemo Jog Time (not ranked): " + formattedTime + "s" : "") +
          newPlayerFlag +
          "\nLocation: " + locDisplay +
          "\nGPS: " + String(payload.coordinates || "") +
          "\nRating: LVL " + sanitizeCourseRating_(payload.rating) +
          "\nVideo: " + videoUrl +
          "\nSheet: " + sheetUrl
      );
    } else {
      notifyAdmin_(
        "ASR Run Queued: " + submittedPlayer + " — " + requestedCourseName + " (" + formattedTime + "s)",
        "ID: " + runId +
          newPlayerFlag +
          "\nTime: " + formattedTime + "s (" + division + ")" +
          "\nDate: " + sanitizeCell_(payload.date, 20) +
          "\nVideo: " + videoUrl +
          "\nSheet: " + sheetUrl
      );
    }

    return jsonResponse_({
      status: "ok",
      runId: runId,
      courseName: requestedCourseName,
      provisionalCourseName: assignedCourseName,
      courseRunMode: courseRunMode,
      setsRow: insertedSetsRow > 0 ? insertedSetsRow : undefined,
      liveRow: insertedLiveRow > 0 ? insertedLiveRow : undefined
    });
  } catch (err) {
    return jsonResponse_({
      status: "error",
      message: err && err.message ? String(err.message) : String(err)
    });
  } finally {
    if (lockHeld) {
      lock.releaseLock();
    }
  }
}

/**
 * Installable On-Edit Trigger:
 * 1. COURSE STATS Col AG (All-time?) or Col AH (2026?) → YES:
 *    - Auto-assigns next sequential # (Col B) & strips " (PENDING)" from Col C (Course)
 *    - Flips paired PENDING division flag to YES
 *    - Clears amber highlight
 *    - Syncs final Course Name + ✅ + numeric Time (0.00) to any linked CRS-* row in LIVE FEED
 *    - Busts /api/snapshot?refresh=1
 * 2. COURSE STATS Col AG/AH → NO / REJECTED:
 *    - Clears highlight & flips any linked CRS-* row in LIVE FEED to ❌
 * 3. COURSE STATS Col C manual rename:
 *    - Syncs updated Course Name to any linked CRS-* row in LIVE FEED
 * 4. LIVE FEED Col V (Status) → ✅ / ❌ / ⏳, OR Col E (Time) edited to a positive number while Col V === ⏳:
 *    - Guards against approving a CRS-* run while its course is still PENDING in COURSE STATS
 *    - Converts "⏳ 14.20" in Col E to pure numeric 14.20 on approval (or prefixes "❌ 14.20" / "⏳ 14.20" on rejection/pending so sheet formulas ignore unapproved rows)
 *    - Busts /api/snapshot?refresh=1
 */
function onApprovalEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  var ss = sheet.getParent();
  var sheetId = sheet.getSheetId();
  var nameLower = String(sheet.getName() || "").trim().toLowerCase();
  var row = e.range.getRow();
  var col = e.range.getColumn();
  if (e.range.getNumRows() > 1 || e.range.getNumColumns() > 1) return;

  var isSetsSheet =
    sheetId === SETS_SHEET_GID || nameLower === SETS_SHEET_NAME.toLowerCase();
  var isLiveSheet =
    sheetId === LIVE_SHEET_GID || nameLower === LIVE_SHEET_NAME.toLowerCase();
  if (!isSetsSheet && !isLiveSheet) return;

  var val = String(e.range.getDisplayValue() || "").trim();

  // --- CASE 1: COURSE STATS EDIT ---
  if (isSetsSheet && (col === SETS_COURSE_COL || col === SETS_ALL_TIME_COL || col === SETS_2026_COL)) {
    var setsHeaderRow = findHeaderRow_(sheet, SETS_COURSE_COL, "course");
    if (row <= setsHeaderRow) return;

    var lock = LockService.getScriptLock();
    var locked = lock.tryLock(15000);
    try {
      var runIdCol = findSetsRunIdCol_(sheet, setsHeaderRow, false);
      var rowRunId =
        runIdCol <= sheet.getLastColumn()
          ? String(sheet.getRange(row, runIdCol).getDisplayValue() || "").trim().toUpperCase()
          : "";
      var courseCell = String(sheet.getRange(row, SETS_COURSE_COL).getDisplayValue() || "").trim();
      var allTimeVal = String(sheet.getRange(row, SETS_ALL_TIME_COL).getDisplayValue() || "").trim().toUpperCase();
      var y2026Val = String(sheet.getRange(row, SETS_2026_COL).getDisplayValue() || "").trim().toUpperCase();
      var feed = getSheetByIdOrName_(ss, LIVE_SHEET_GID, LIVE_SHEET_NAME);

      // 1A. Manual course name edit in Col C -> sync to any linked CRS-* row in LIVE FEED
      if (col === SETS_COURSE_COL) {
        var cleanRenamed =
          (isApprovedDivisionFlag_(allTimeVal) || isApprovedDivisionFlag_(y2026Val))
            ? stripPendingSuffix_(courseCell)
            : courseCell.toUpperCase();
        if (cleanRenamed && cleanRenamed !== courseCell) {
          sheet.getRange(row, SETS_COURSE_COL).setValue(cleanRenamed);
        }
        if (feed && cleanRenamed && (rowRunId || e.oldValue)) {
          var renameLiveRow = findLiveFeedRowByRunIdOrCourse_(
            feed,
            rowRunId,
            String(e.oldValue || "")
          );
          if (renameLiveRow > 0) {
            feed.getRange(renameLiveRow, LIVE_COURSE_COL).setValue(cleanRenamed);
          }
        }
        if (isApprovedDivisionFlag_(allTimeVal) || isApprovedDivisionFlag_(y2026Val)) {
          bustSnapshotCache_();
        }
        return;
      }

      // 1B. Official approved course (Col AG or Col AH → YES)
      if (isApprovedDivisionFlag_(val)) {
        if (col === SETS_ALL_TIME_COL && (!y2026Val || y2026Val === "PENDING")) {
          sheet.getRange(row, SETS_2026_COL).setValue("YES");
        } else if (col === SETS_2026_COL && (!allTimeVal || allTimeVal === "PENDING")) {
          sheet.getRange(row, SETS_ALL_TIME_COL).setValue("YES");
        }

        // Auto-assign sequential # (Col B) if blank
        var currentNum = String(sheet.getRange(row, SETS_NUM_COL).getDisplayValue() || "").trim();
        var assignedNum = currentNum;
        if (!currentNum) {
          assignedNum = String(computeNextApprovedCourseNumber_(sheet, row));
          sheet.getRange(row, SETS_NUM_COL).setValue(Number(assignedNum));
        }

        // Strip " (PENDING)" from Col C while keeping the setter's custom course name
        var finalCourseName = stripPendingSuffix_(courseCell) || "NEW COURSE";
        if (finalCourseName !== courseCell) {
          sheet.getRange(row, SETS_COURSE_COL).setValue(finalCourseName);
        }

        // Clear amber pending highlight across Cols B..AJ
        sheet.getRange(row, 2, 1, 35).setBackground(null);

        // If an Official 1st Run row exists in LIVE FEED (CRS-*), sync final course name + ✅ + numeric time
        var syncedLive = false;
        if (feed && (rowRunId || courseCell)) {
          var liveRowIdx = findLiveFeedRowByRunIdOrCourse_(feed, rowRunId, courseCell);
          if (liveRowIdx > 0) {
            feed.getRange(liveRowIdx, LIVE_COURSE_COL).setValue(finalCourseName);
            var currentLiveStatus = String(
              feed.getRange(liveRowIdx, LIVE_STATUS_COL).getDisplayValue() || ""
            ).trim();
            if (!currentLiveStatus || currentLiveStatus === "⏳") {
              feed.getRange(liveRowIdx, LIVE_STATUS_COL).setValue("✅");
            }
            convertLiveRowTimeToNumeric_(feed, liveRowIdx);
            syncedLive = true;
          }
        }

        try {
          ss.toast(
            "Published " +
              finalCourseName +
              " (#" +
              assignedNum +
              ")" +
              (syncedLive
                ? " & auto-approved 1st run in LIVE FEED."
                : " (Demo video live — course ready for 1st run)."),
            "Course Published",
            6
          );
        } catch (_toastErr) {
          // ignore headless/mobile toast errors
        }

        bustSnapshotCache_();
        return;
      }

      // 1C. Official rejected course (Col AG or Col AH → NO / REJECTED)
      if (isRejectedDivisionFlag_(val)) {
        var pairedCol = col === SETS_ALL_TIME_COL ? SETS_2026_COL : SETS_ALL_TIME_COL;
        var pairedVal = pairedCol === SETS_2026_COL ? y2026Val : allTimeVal;
        if (!pairedVal || pairedVal === "PENDING") {
          sheet.getRange(row, pairedCol).setValue("NO");
        }

        var nowAG = String(sheet.getRange(row, SETS_ALL_TIME_COL).getDisplayValue() || "").trim().toUpperCase();
        var nowAH = String(sheet.getRange(row, SETS_2026_COL).getDisplayValue() || "").trim().toUpperCase();
        if (!isApprovedDivisionFlag_(nowAG) && !isApprovedDivisionFlag_(nowAH)) {
          sheet.getRange(row, 2, 1, 35).setBackground(null);
          if (feed && (rowRunId || courseCell)) {
            var rejLiveRow = findLiveFeedRowByRunIdOrCourse_(feed, rowRunId, courseCell);
            if (rejLiveRow > 0) {
              var curSt = String(feed.getRange(rejLiveRow, LIVE_STATUS_COL).getDisplayValue() || "").trim();
              if (!curSt || curSt === "⏳") {
                feed.getRange(rejLiveRow, LIVE_STATUS_COL).setValue("❌");
                convertLiveRowTimeToPrefixedText_(feed, rejLiveRow, "❌");
              }
            }
          }
        }
        bustSnapshotCache_();
      }
    } finally {
      if (locked) lock.releaseLock();
    }
    return;
  }

  // --- CASE 2: LIVE FEED EDIT ---
  if (isLiveSheet && (col === LIVE_STATUS_COL || col === LIVE_TIME_COL)) {
    var liveHeaderRow = findHeaderRow_(sheet, LIVE_DATE_COL, "date");
    if (row <= liveHeaderRow) return;

    var liveRunId = String(sheet.getRange(row, LIVE_RUN_ID_COL).getDisplayValue() || "").trim().toUpperCase();
    var liveCourse = String(sheet.getRange(row, LIVE_COURSE_COL).getDisplayValue() || "").trim();
    var currentStatus = String(sheet.getRange(row, LIVE_STATUS_COL).getDisplayValue() || "").trim();

    // Helper: check if this row belongs to an unapproved new course in COURSE STATS
    var checkPendingNewCourseRow_ = function () {
      if (liveRunId.indexOf("CRS-") !== 0 && !isProvisionalCourseName_(liveCourse)) {
        return -1;
      }
      var setsSheet = getSheetByIdOrName_(ss, SETS_SHEET_GID, SETS_SHEET_NAME);
      if (!setsSheet) return -1;
      var matchRow = findCourseRowByRunIdOrName_(setsSheet, liveRunId, liveCourse);
      if (matchRow <= 0) return -1;
      var agVal = String(setsSheet.getRange(matchRow, SETS_ALL_TIME_COL).getDisplayValue() || "").trim();
      var ahVal = String(setsSheet.getRange(matchRow, SETS_2026_COL).getDisplayValue() || "").trim();
      if (!isApprovedDivisionFlag_(agVal) && !isApprovedDivisionFlag_(ahVal)) {
        return matchRow;
      }
      return -1;
    };

    // 2A. Official edited Col V (Status)
    if (col === LIVE_STATUS_COL) {
      if (val.indexOf("✅") !== -1) {
        var blockingSetsRow = checkPendingNewCourseRow_();
        if (blockingSetsRow > 0) {
          sheet.getRange(row, LIVE_STATUS_COL).setValue("⏳");
          convertLiveRowTimeToPrefixedText_(sheet, row, "⏳");
          try {
            ss.toast(
              "New course is still PENDING on COURSE STATS row " +
                blockingSetsRow +
                ". Review it there & flip Col AG (All-time?) to YES — LIVE FEED will auto-approve!",
              "Approve Course First",
              9
            );
          } catch (_toastErr) {
            // ignore
          }
          return;
        }
        convertLiveRowTimeToNumeric_(sheet, row);
        bustSnapshotCache_();
        return;
      }

      if (val.indexOf("❌") !== -1) {
        convertLiveRowTimeToPrefixedText_(sheet, row, "❌");
        bustSnapshotCache_();
        return;
      }

      if (val.indexOf("⏳") !== -1) {
        convertLiveRowTimeToPrefixedText_(sheet, row, "⏳");
        bustSnapshotCache_();
        return;
      }
    }

    // 2B. Official typed a pure numeric time (e.g. +0.10s penalty adjustment) directly into Col E while pending
    if (col === LIVE_TIME_COL && currentStatus === "⏳") {
      if (val && val.indexOf("⏳") === -1 && val.indexOf("❌") === -1) {
        var rawEdited = e.range.getValue();
        var editedNum = extractNumericTimeFromCell_(rawEdited);
        if (editedNum !== null && editedNum > 0) {
          var pendingSetsRow = checkPendingNewCourseRow_();
          if (pendingSetsRow > 0) {
            // Keep adjusted penalty time prefixed with ⏳ until the course itself is approved in COURSE STATS
            sheet.getRange(row, LIVE_TIME_COL).setValue("⏳ " + editedNum.toFixed(2));
            try {
              ss.toast(
                "Saved adjusted time (" +
                  editedNum.toFixed(2) +
                  "s). Flip Col AG (All-time?) to YES on COURSE STATS row " +
                  pendingSetsRow +
                  " to publish!",
                "Pending Course Time Updated",
                8
              );
            } catch (_toastErr) {
              // ignore
            }
            return;
          }
          sheet.getRange(row, LIVE_TIME_COL).setValue(Number(editedNum.toFixed(2)));
          sheet.getRange(row, LIVE_TIME_COL).setNumberFormat("0.00");
          sheet.getRange(row, LIVE_STATUS_COL).setValue("✅");
          bustSnapshotCache_();
        }
      }
    }
  }
}

/**
 * Read-only self-check. Run `verifySetup` in the Apps Script editor before deploying
 * to confirm workbook ID, sheet tabs, formula columns, and headers.
 */
function verifySetup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var ssId = ss.getId();
  var isExpectedWorkbook = ssId === EXPECTED_SPREADSHEET_ID;
  var feed = getSheetByIdOrName_(ss, LIVE_SHEET_GID, LIVE_SHEET_NAME);
  var sets = getSheetByIdOrName_(ss, SETS_SHEET_GID, SETS_SHEET_NAME);
  var secretConfigured = Boolean(getProp_("APPS_SCRIPT_SECRET", ""));

  Logger.log("Workbook Name: " + ss.getName());
  Logger.log(
    "Workbook ID: " +
      ssId +
      (isExpectedWorkbook
        ? " (OK: matches APEX SPEED RUN)"
        : " (WARNING: does NOT match expected APEX SPEED RUN ID " + EXPECTED_SPREADSHEET_ID + ")")
  );
  Logger.log(
    "LIVE tab: " +
      (feed
        ? "'" + feed.getName() + "' (gid=" + feed.getSheetId() + ", headerRow=" + findHeaderRow_(feed, LIVE_DATE_COL, "date") + ")"
        : "NOT FOUND")
  );
  if (feed) {
    var liveHeaderRow = findHeaderRow_(feed, LIVE_DATE_COL, "date");
    var colQ = String(feed.getRange(liveHeaderRow, LIVE_RUN_ID_COL).getDisplayValue() || "").trim();
    var colV = String(feed.getRange(liveHeaderRow, LIVE_STATUS_COL).getDisplayValue() || "").trim();
    var colW = String(feed.getRange(liveHeaderRow, LIVE_REVIEW_NOTE_COL).getDisplayValue() || "").trim();
    Logger.log("LIVE Col Q (17) header: '" + colQ + "' (expected 'Run ID')");
    Logger.log("LIVE Col V (22) header: '" + (colV || "(will auto-create 'Status')") + "'");
    Logger.log("LIVE Col W (23) header: '" + (colW || "(will auto-create 'Review Note')") + "'");
  }
  if (sets) {
    var setsHeaderRow = findHeaderRow_(sets, SETS_COURSE_COL, "course");
    var runIdCol = findSetsRunIdCol_(sets, setsHeaderRow, false);
    var runIdHeader = String(sets.getRange(setsHeaderRow, runIdCol).getDisplayValue() || "").trim();
    var formulaSample = sets.getRange(setsHeaderRow + 1, SETS_FORMULA_START_COL, 1, SETS_FORMULA_COL_COUNT).getFormulas()[0];
    var nonEmptyFormulas = formulaSample.filter(function (f) { return Boolean(f); }).length;
    Logger.log(
      "SETS tab: '" +
        sets.getName() +
        "' (gid=" +
        sets.getSheetId() +
        ", headerRow=" +
        setsHeaderRow +
        ", Run ID col=" +
        runIdCol +
        (runIdHeader ? " '" + runIdHeader + "'" : " (will auto-create 'Run ID' header at Col AM)") +
        ", live R..AC formulas detected on top row=" +
        nonEmptyFormulas +
        "/12)"
    );
  } else {
    Logger.log("SETS tab: NOT FOUND");
  }
  Logger.log(
    "APPS_SCRIPT_SECRET set: " +
      (secretConfigured ? "YES" : "NO — leave blank ONLY for direct GitHub Pages mode")
  );
}

/**
 * 1-click setup helper: adds mobile-friendly approval dropdowns
 * (`⏳ / ✅ / ❌` on LIVE FEED Col V, and `PENDING / YES / NO` on COURSE STATS Cols AG–AH)
 * and ensures `Status`, `Review Note`, and `Run ID` trailing headers exist.
 */
function applyApprovalDropdowns() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var feed = getSheetByIdOrName_(ss, LIVE_SHEET_GID, LIVE_SHEET_NAME);
  if (feed) {
    var feedHeaderRow = findHeaderRow_(feed, LIVE_DATE_COL, "date");
    ensureLiveStatusHeaders_(feed, feedHeaderRow);
    var feedRows = Math.max(500, feed.getMaxRows() - feedHeaderRow);
    var feedRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(["⏳", "✅", "❌"], true)
      .setAllowInvalid(true)
      .build();
    feed.getRange(feedHeaderRow + 1, LIVE_STATUS_COL, feedRows, 1).setDataValidation(feedRule);
    Logger.log("Applied ⏳/✅/❌ dropdown to " + feed.getName() + " Col V and verified Status/Review Note headers.");
  }

  var sets = getSheetByIdOrName_(ss, SETS_SHEET_GID, SETS_SHEET_NAME);
  if (sets) {
    var setsHeaderRow = findHeaderRow_(sets, SETS_COURSE_COL, "course");
    var runIdCol = findSetsRunIdCol_(sets, setsHeaderRow, true);
    var setsRows = Math.max(250, sets.getMaxRows() - setsHeaderRow);
    var setsRule = SpreadsheetApp.newDataValidation()
      .requireValueInList(["PENDING", "YES", "NO"], true)
      .setAllowInvalid(true)
      .build();
    sets.getRange(setsHeaderRow + 1, SETS_ALL_TIME_COL, setsRows, 2).setDataValidation(setsRule);
    Logger.log(
      "Applied PENDING/YES/NO dropdown to " +
        sets.getName() +
        " Cols AG–AH and verified 'Run ID' header at Col " +
        runIdCol +
        "."
    );
  }
}
