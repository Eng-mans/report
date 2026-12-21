import {clearDriveAccessToken, getDriveAccessToken, getMonthlyMeta, isFirebaseReady, markMonthlyDriveArchived, reconnectDrive} from "./firebase-sync.js";
import {monthLength} from "./workbook.js";

const DRIVE_FOLDER_NAME = "KBS Production Reports";
const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const FOLDER_MIME = "application/vnd.google-apps.folder";

const autoAttemptedMonths = new Set();

function getCairoToday() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Cairo",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts();
  return Object.fromEntries(parts.map(({type, value}) => [type, Number(value)]));
}

export function isLastDayOfMonthCairo(year, month) {
  const today = getCairoToday();
  if (today.year > year || (today.year === year && today.month > month)) {
    return true;
  }
  if (today.year === year && today.month === month) {
    return today.day === monthLength(year, month);
  }
  return false;
}

async function driveFetch(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  if (res.status === 401) {
    clearDriveAccessToken();
    const err = new Error("انتهت صلاحية ربط Google Drive — أعد تسجيل الدخول بـ Google.");
    err.status = 401;
    throw err;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const err = new Error(`Google Drive error (${res.status}): ${text.slice(0, 160)}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

async function ensureAppFolder(token) {
  const q = encodeURIComponent(`name = '${DRIVE_FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and trashed = false`);
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5`,
    token,
  );
  const listData = await listRes.json();
  if (Array.isArray(listData.files) && listData.files.length > 0) {
    return listData.files[0].id;
  }
  const createRes = await driveFetch("https://www.googleapis.com/drive/v3/files?fields=id,name", token, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: FOLDER_MIME,
    }),
  });
  const created = await createRes.json();
  return created.id;
}

function buildMultipartBody(metadata, fileBytes, contentType) {
  const boundary = "kbs_drive_" + crypto.randomUUID().replaceAll("-", "");
  const encoder = new TextEncoder();
  const metaPart = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const closing = encoder.encode(`\r\n--${boundary}--`);
  const combined = new Uint8Array(metaPart.length + fileBytes.length + closing.length);
  combined.set(metaPart, 0);
  combined.set(fileBytes, metaPart.length);
  combined.set(closing, metaPart.length + fileBytes.length);
  return {boundary, body: combined};
}

export async function uploadWorkbookToDrive({monthKey, fileName, bytes, existingFileId = "", interactive = false}) {
  let token = getDriveAccessToken();
  if (!token) {
    if (!interactive) return null;
    token = await reconnectDrive();
  }

  let fileId = "";
  let fileInfo = null;

  if (existingFileId) {
    // Update existing archived file content (caller already obtained explicit user confirmation)
    const {boundary, body} = buildMultipartBody({name: fileName, mimeType: XLSX_MIME}, bytes, XLSX_MIME);
    const res = await driveFetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,name,webViewLink`,
      token,
      {
        method: "PATCH",
        headers: {"Content-Type": `multipart/related; boundary=${boundary}`},
        body,
      },
    );
    fileInfo = await res.json();
    fileId = fileInfo.id;
  } else {
    const folderId = await ensureAppFolder(token);
    const {boundary, body} = buildMultipartBody(
      {name: fileName, mimeType: XLSX_MIME, parents: [folderId]},
      bytes,
      XLSX_MIME,
    );
    const res = await driveFetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
      token,
      {
        method: "POST",
        headers: {"Content-Type": `multipart/related; boundary=${boundary}`},
        body,
      },
    );
    fileInfo = await res.json();
    fileId = fileInfo.id;
  }

  const archivedAt = new Date().toISOString();
  await markMonthlyDriveArchived(monthKey, {fileId, archivedAt});
  return {...fileInfo, archivedAt};
}

export async function maybeAutoArchiveMonth({year, month, monthKey, records, buildBytes, onStatus}) {
  if (!isFirebaseReady()) return false;
  if (!records || records.length === 0) return false;
  if (!isLastDayOfMonthCairo(year, month)) return false;

  const meta = getMonthlyMeta(monthKey);
  if (meta?.driveArchived) return false;
  if (autoAttemptedMonths.has(monthKey)) return false;

  const token = getDriveAccessToken();
  if (!token) {
    onStatus?.("اليوم آخر يوم في الشهر ولم تُحفظ نسخة على Drive بعد — اضغط «حفظ على Drive» الآن.");
    return false;
  }

  autoAttemptedMonths.add(monthKey);
  try {
    onStatus?.("جارٍ الحفظ التلقائي لنسخة الخطة الشهرية على Google Drive...");
    const fileName = `KBS-production-${monthKey}.xlsx`;
    const bytes = buildBytes();
    const result = await uploadWorkbookToDrive({
      monthKey,
      fileName,
      bytes,
      existingFileId: "",
      interactive: false,
    });
    if (result) {
      onStatus?.(`تم الحفظ التلقائي لنسخة الخطة الشهرية (${fileName}) على Google Drive.`);
      return true;
    }
    return false;
  } catch (err) {
    autoAttemptedMonths.delete(monthKey);
    console.error("Auto-archive to Drive failed:", err);
    onStatus?.("تعذّر الحفظ التلقائي على Google Drive. جرّب زر «حفظ على Drive».");
    return false;
  }
}
