import {initializeApp} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js";
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js";

const OperationType = {
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write",
};

const MONTHLY_STORAGE_KEY = "kbs-production-v1";
const FOLLOWUP_STORAGE_KEY = "kbs-followup-v1";
const MONTH_KEY_RE = /^\d{4}-\d{2}$/;
const ID_RE = /^[a-zA-Z0-9_\-]+$/;
const CODE_RE = /^[A-Z0-9_\-]+$/;
const TARGET_RE = /^(line|machine):[a-z0-9]+$/;

let app = null;
let auth = null;
let db = null;
let currentUser = null;
let authReady = false;
let initPromise = null;
let unsubs = [];
let activeMonthKey = "";
let monthRecordsUnsub = null;
let cloudKnownMonths = new Set();
let hasCloudFollowupData = false;
let syncState = {
  connected: false,
  busy: false,
  user: null,
  monthlyMeta: new Map(),
};

export const SCOPES = ["https://www.googleapis.com/auth/drive.file"];

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) provider.addScope(scope);

// Access token cached strictly in memory (never localStorage/sessionStorage)
let cachedDriveAccessToken = null;
let isSigningIn = false;

const $ = id => document.getElementById(id);

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map(p => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function setBarStatus(text, kind = "idle") {
  const statusEl = $("syncStatusText");
  const dotEl = $("syncDot");
  if (statusEl) statusEl.textContent = text;
  if (dotEl) {
    dotEl.className = "sync-dot" + (kind === "online" ? " is-online" : kind === "busy" ? " is-busy" : kind === "error" ? " is-error" : "");
  }
}

function renderSyncControls() {
  const signInBtn = $("syncSignIn");
  const signOutBtn = $("syncSignOut");
  const uploadBtn = $("syncUploadLocal");
  const userEl = $("syncUserLabel");
  if (!signInBtn) return;
  if (currentUser) {
    signInBtn.hidden = true;
    signOutBtn.hidden = false;
    uploadBtn.hidden = false;
    userEl.hidden = false;
    userEl.textContent = currentUser.displayName || currentUser.email || "حساب Google";
  } else {
    signInBtn.hidden = false;
    signOutBtn.hidden = true;
    uploadBtn.hidden = true;
    userEl.hidden = true;
    userEl.textContent = "";
    setBarStatus("وضع محلي — سجّل الدخول بـ Google لمزامنة Firebase", "idle");
  }
}

function stopListeners() {
  for (const unsub of unsubs) {
    try { unsub(); } catch {}
  }
  unsubs = [];
  if (monthRecordsUnsub) {
    try { monthRecordsUnsub(); } catch {}
    monthRecordsUnsub = null;
  }
  cloudKnownMonths.clear();
  hasCloudFollowupData = false;
}

function safeId(value) {
  const clean = String(value || "").replace(/[^a-zA-Z0-9_\-]/g, "");
  return clean.slice(0, 128) || crypto.randomUUID();
}

function sanitizeCode(code) {
  const raw = String(code || "").trim().toUpperCase();
  const normalized = raw === "CFM000309" ? "CFM000314" : raw;
  return CODE_RE.test(normalized) ? normalized.slice(0, 32) : "";
}

function sanitizeMonthlyRecord(row, uid, monthKey) {
  const code = sanitizeCode(row.code);
  const mixer = ["", "plasmec", "promixon"].includes(row.mixer || "") ? (row.mixer || "") : "";
  const machine = ["", "krauss2", "krauss1"].includes(row.machine || "") ? (row.machine || "") : "";
  const day = Math.trunc(Number(row.day));
  const shift = Math.trunc(Number(row.shift));
  const quantity = Number(row.quantity);
  if (!code || (!mixer && !machine) || day < 1 || day > 31 || shift < 0 || shift > 2 || !Number.isFinite(quantity) || quantity <= 0) {
    return null;
  }
  return {
    ownerId: uid,
    monthKey,
    day,
    shift,
    code,
    mixer,
    machine,
    quantity: Math.min(quantity, 10000000),
  };
}

function sanitizeFollowupRecord(row, uid, monthKey, targetKey) {
  const code = sanitizeCode(row.code);
  const day = Math.trunc(Number(row.day));
  if (!MONTH_KEY_RE.test(monthKey) || !TARGET_RE.test(targetKey) || !code || day < 1 || day > 31) {
    return null;
  }
  const planned = row.planned === null || row.planned === "" || row.planned === undefined
    ? null
    : Math.max(0, Math.min(Number(row.planned), 10000000));
  const actual = row.actual === null || row.actual === "" || row.actual === undefined
    ? null
    : Math.max(0, Math.min(Number(row.actual), 10000000));
  const downtimeHours = Number.isFinite(Number(row.downtimeHours))
    ? Math.max(0, Math.min(Number(row.downtimeHours), 24))
    : 0;
  return {
    ownerId: uid,
    monthKey,
    targetKey,
    day,
    code,
    planned: Number.isFinite(planned) ? planned : null,
    actual: Number.isFinite(actual) ? actual : null,
    downtimeHours,
    faultCode: String(row.faultCode || "").trim().slice(0, 32),
    faultReason: String(row.faultReason || "").trim().slice(0, 240),
    order: Number.isFinite(Number(row.order)) ? Math.max(0, Math.min(Number(row.order), 1000000)) : 0,
  };
}

function dispatchSync(detail) {
  window.dispatchEvent(new CustomEvent("kbs:cloud-sync", {detail}));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
      setBarStatus("تعذّر الاتصال بـ Firebase (غير متصل)", "error");
    }
  }
}

function startMonthRecordsListener(monthKey) {
  if (monthRecordsUnsub) {
    monthRecordsUnsub();
    monthRecordsUnsub = null;
  }
  if (!authReady || !currentUser || !MONTH_KEY_RE.test(monthKey)) return;
  activeMonthKey = monthKey;
  const uid = currentUser.uid;
  const recordsPath = `users/${uid}/monthlyPlans/${monthKey}/records`;
  const q = query(
    collection(db, recordsPath),
    where("ownerId", "==", uid),
    where("monthKey", "==", monthKey),
    limit(250),
  );
  monthRecordsUnsub = onSnapshot(
    q,
    snap => {
      const records = snap.docs.map(d => {
        const x = d.data();
        return {
          id: d.id,
          day: x.day,
          shift: x.shift,
          code: x.code,
          mixer: x.mixer || "",
          machine: x.machine || "",
          quantity: x.quantity,
        };
      });
      // Merge into localStorage cache safely without wiping unsynced local records on an empty initial cloud snapshot
      let effectiveRecords = records;
      try {
        const local = JSON.parse(localStorage.getItem(MONTHLY_STORAGE_KEY)) || {};
        const localRows = Array.isArray(local[monthKey]) ? local[monthKey] : [];
        if (records.length > 0) {
          cloudKnownMonths.add(monthKey);
          local[monthKey] = records;
          localStorage.setItem(MONTHLY_STORAGE_KEY, JSON.stringify(local));
        } else if (cloudKnownMonths.has(monthKey) || localRows.length === 0) {
          local[monthKey] = [];
          localStorage.setItem(MONTHLY_STORAGE_KEY, JSON.stringify(local));
        } else {
          effectiveRecords = localRows;
          setBarStatus("توجد بيانات محلية للشهر غير مرفوعة — اضغط «رفع البيانات المحلية»", "busy");
        }
      } catch {}
      dispatchSync({type: "monthly-records", monthKey, records: effectiveRecords});
    },
    error => {
      try {
        handleFirestoreError(error, OperationType.LIST, recordsPath);
      } catch {
        setBarStatus("تعذّرت مزامنة سجلات الخطة الشهرية", "error");
      }
    },
  );
}

function startUserListeners() {
  stopListeners();
  if (!authReady || !currentUser) return;
  const uid = currentUser.uid;
  setBarStatus("جارٍ مزامنة البيانات مع Firebase...", "busy");

  // 1. Listen to monthly plan metadata (balances & Drive archive state)
  const plansPath = `users/${uid}/monthlyPlans`;
  const plansQuery = query(
    collection(db, plansPath),
    where("ownerId", "==", uid),
    limit(36),
  );
  unsubs.push(
    onSnapshot(
      plansQuery,
      snap => {
        const nextMeta = new Map();
        const local = (() => {
          try { return JSON.parse(localStorage.getItem(MONTHLY_STORAGE_KEY)) || {}; } catch { return {}; }
        })();
        const nextBalances = {...(local._balances || {})};
        for (const d of snap.docs) {
          const item = d.data();
          nextMeta.set(d.id, item);
          if (item.balances && typeof item.balances === "object") {
            nextBalances[d.id] = item.balances;
          }
        }
        syncState.monthlyMeta = nextMeta;
        try {
          local._balances = nextBalances;
          localStorage.setItem(MONTHLY_STORAGE_KEY, JSON.stringify(local));
        } catch {}
        dispatchSync({type: "monthly-meta", balances: nextBalances, meta: nextMeta});
        setBarStatus("متصل ومتزامن مع Firebase", "online");
      },
      error => {
        try {
          handleFirestoreError(error, OperationType.LIST, plansPath);
        } catch {
          setBarStatus("تعذّرت قراءة الخطط الشهرية من Firebase", "error");
        }
      },
    ),
  );

  // 2. Listen to active month's records subcollection
  const nowMonth = activeMonthKey || `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  startMonthRecordsListener(nowMonth);

  // 3. Listen to PD-03-F-05 follow-up records
  const followupPath = `users/${uid}/followupRecords`;
  const followupQuery = query(
    collection(db, followupPath),
    where("ownerId", "==", uid),
    limit(500),
  );
  unsubs.push(
    onSnapshot(
      followupQuery,
      snap => {
        const grouped = {};
        for (const d of snap.docs) {
          const x = d.data();
          if (!grouped[x.monthKey]) grouped[x.monthKey] = {};
          if (!grouped[x.monthKey][x.targetKey]) grouped[x.monthKey][x.targetKey] = [];
          grouped[x.monthKey][x.targetKey].push({
            id: d.id,
            day: x.day,
            code: x.code,
            planned: x.planned ?? null,
            actual: x.actual ?? null,
            downtimeHours: x.downtimeHours ?? 0,
            faultCode: x.faultCode || "",
            faultReason: x.faultReason || "",
            order: x.order ?? 0,
          });
        }
        try {
          const local = JSON.parse(localStorage.getItem(FOLLOWUP_STORAGE_KEY)) || {};
          const hasLocalFollowup = Object.keys(local).some(key => MONTH_KEY_RE.test(key));
          if (snap.docs.length > 0 || hasCloudFollowupData || !hasLocalFollowup) {
            if (snap.docs.length > 0) hasCloudFollowupData = true;
            for (const key of Object.keys(local)) {
              if (MONTH_KEY_RE.test(key)) delete local[key];
            }
            for (const [mKey, bucket] of Object.entries(grouped)) {
              local[mKey] = bucket;
            }
            localStorage.setItem(FOLLOWUP_STORAGE_KEY, JSON.stringify(local));
          }
        } catch {}
        dispatchSync({type: "followup-records", grouped});
      },
      error => {
        try {
          handleFirestoreError(error, OperationType.LIST, followupPath);
        } catch {
          setBarStatus("تعذّرت مزامنة تقارير المتابعة", "error");
        }
      },
    ),
  );

  // 4. Listen to preferences (engineer name & custom fault codes)
  const prefPath = `users/${uid}/settings/preferences`;
  unsubs.push(
    onSnapshot(
      doc(db, prefPath),
      snap => {
        if (!snap.exists()) return;
        const data = snap.data();
        try {
          const local = JSON.parse(localStorage.getItem(FOLLOWUP_STORAGE_KEY)) || {};
          if (typeof data.engineerName === "string") local._engineer = data.engineerName;
          if (Array.isArray(data.customFaultCodes) && data.customFaultCodes.length > 0) {
            local._faultCodes = data.customFaultCodes;
          }
          localStorage.setItem(FOLLOWUP_STORAGE_KEY, JSON.stringify(local));
        } catch {}
        dispatchSync({type: "preferences", data});
      },
      error => {
        try {
          handleFirestoreError(error, OperationType.GET, prefPath);
        } catch {
          // non-fatal
        }
      },
    ),
  );
}

async function ensureMonthlyPlanDoc(uid, monthKey, balances = null) {
  const planPath = `users/${uid}/monthlyPlans/${monthKey}`;
  const ref = doc(db, planPath);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        monthKey,
        balances: balances && typeof balances === "object" ? balances : {},
        driveArchived: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (balances && typeof balances === "object") {
      await setDoc(
        ref,
        {
          ownerId: uid,
          monthKey,
          balances,
          driveArchived: Boolean(snap.data().driveArchived),
          updatedAt: serverTimestamp(),
        },
        {merge: true},
      );
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, planPath);
  }
}

export async function syncWatchMonth(monthKey) {
  if (!MONTH_KEY_RE.test(monthKey)) return;
  if (monthRecordsUnsub && activeMonthKey === monthKey) return;
  activeMonthKey = monthKey;
  if (authReady && currentUser && db) {
    startMonthRecordsListener(monthKey);
  }
}

export async function syncMonthlyPlanChange(monthKey, records, balances = null) {
  if (!authReady || !currentUser || !db || !MONTH_KEY_RE.test(monthKey)) return;
  const uid = currentUser.uid;
  setBarStatus("جارٍ حفظ الخطة الشهرية...", "busy");
  try {
    await ensureMonthlyPlanDoc(uid, monthKey, balances);
    const recordsPath = `users/${uid}/monthlyPlans/${monthKey}/records`;
    const existingSnap = await getDocs(
      query(
        collection(db, recordsPath),
        where("ownerId", "==", uid),
        where("monthKey", "==", monthKey),
        limit(250),
      ),
    );
    const existingIds = new Set(existingSnap.docs.map(d => d.id));
    const nextMap = new Map();
    for (const row of records) {
      const id = safeId(row.id);
      const payload = sanitizeMonthlyRecord(row, uid, monthKey);
      if (payload) nextMap.set(id, payload);
    }

    const batch = writeBatch(db);
    let ops = 0;
    for (const oldId of existingIds) {
      if (!nextMap.has(oldId)) {
        batch.delete(doc(db, recordsPath, oldId));
        ops++;
      }
    }
    for (const [id, payload] of nextMap.entries()) {
      const ref = doc(db, recordsPath, id);
      if (existingIds.has(id)) {
        const oldData = existingSnap.docs.find(d => d.id === id)?.data();
        const same =
          oldData &&
          oldData.day === payload.day &&
          oldData.shift === payload.shift &&
          oldData.code === payload.code &&
          oldData.mixer === payload.mixer &&
          oldData.machine === payload.machine &&
          oldData.quantity === payload.quantity;
        if (!same) {
          batch.update(ref, {
            day: payload.day,
            shift: payload.shift,
            code: payload.code,
            mixer: payload.mixer,
            machine: payload.machine,
            quantity: payload.quantity,
            updatedAt: serverTimestamp(),
          });
          ops++;
        }
      } else {
        batch.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        ops++;
      }
    }
    if (ops > 0) await batch.commit();
    cloudKnownMonths.add(monthKey);
    setBarStatus("تمت مزامنة الخطة الشهرية مع Firebase", "online");
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/monthlyPlans/${monthKey}`);
    } catch {
      setBarStatus("تعذّر حفظ الخطة في Firebase (محفوظ محليًا)", "error");
    }
  }
}

export async function syncMonthlyBalances(monthKey, balances) {
  if (!authReady || !currentUser || !db || !MONTH_KEY_RE.test(monthKey)) return;
  const uid = currentUser.uid;
  try {
    await ensureMonthlyPlanDoc(uid, monthKey, balances || {});
    setBarStatus("تم حفظ الأرصدة في Firebase", "online");
  } catch {
    setBarStatus("تعذّر حفظ الأرصدة في Firebase", "error");
  }
}

export async function syncFollowupRecordSave(monthKey, targetKey, row) {
  if (!authReady || !currentUser || !db) return;
  const uid = currentUser.uid;
  const id = safeId(row.id);
  const payload = sanitizeFollowupRecord(row, uid, monthKey, targetKey);
  if (!payload || !ID_RE.test(id)) return;
  const path = `users/${uid}/followupRecords/${id}`;
  setBarStatus("جارٍ حفظ سجل المتابعة...", "busy");
  try {
    const ref = doc(db, path);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await setDoc(
        ref,
        {
          monthKey: payload.monthKey,
          targetKey: payload.targetKey,
          day: payload.day,
          code: payload.code,
          planned: payload.planned,
          actual: payload.actual,
          downtimeHours: payload.downtimeHours,
          faultCode: payload.faultCode,
          faultReason: payload.faultReason,
          order: payload.order,
          updatedAt: serverTimestamp(),
        },
        {merge: true},
      );
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    hasCloudFollowupData = true;
    setBarStatus("متصل ومتزامن مع Firebase", "online");
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      setBarStatus("تعذّر حفظ المتابعة في Firebase (محفوظ محليًا)", "error");
    }
  }
}

export async function syncFollowupRecordDelete(recordId) {
  if (!authReady || !currentUser || !db) return;
  const uid = currentUser.uid;
  const id = safeId(recordId);
  const path = `users/${uid}/followupRecords/${id}`;
  try {
    await deleteDoc(doc(db, path));
    setBarStatus("متصل ومتزامن مع Firebase", "online");
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, path);
    } catch {
      setBarStatus("تعذّر حذف السجل من Firebase", "error");
    }
  }
}

export async function syncFollowupTargetReplace(monthKey, targetKey, records) {
  if (!authReady || !currentUser || !db || !MONTH_KEY_RE.test(monthKey) || !TARGET_RE.test(targetKey)) return;
  const uid = currentUser.uid;
  const path = `users/${uid}/followupRecords`;
  setBarStatus("جارٍ مزامنة سجلات المتابعة...", "busy");
  try {
    const snap = await getDocs(
      query(
        collection(db, path),
        where("ownerId", "==", uid),
        where("monthKey", "==", monthKey),
        where("targetKey", "==", targetKey),
        limit(250),
      ),
    );
    const existingIds = new Set(snap.docs.map(d => d.id));
    const nextMap = new Map();
    for (const row of records) {
      const id = safeId(row.id);
      const payload = sanitizeFollowupRecord(row, uid, monthKey, targetKey);
      if (payload) nextMap.set(id, payload);
    }
    const batch = writeBatch(db);
    for (const oldId of existingIds) {
      if (!nextMap.has(oldId)) batch.delete(doc(db, path, oldId));
    }
    for (const [id, payload] of nextMap.entries()) {
      const ref = doc(db, path, id);
      if (existingIds.has(id)) {
        batch.update(ref, {
          monthKey: payload.monthKey,
          targetKey: payload.targetKey,
          day: payload.day,
          code: payload.code,
          planned: payload.planned,
          actual: payload.actual,
          downtimeHours: payload.downtimeHours,
          faultCode: payload.faultCode,
          faultReason: payload.faultReason,
          order: payload.order,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
    setBarStatus("متصل ومتزامن مع Firebase", "online");
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      setBarStatus("تعذّرت مزامنة المتابعة في Firebase", "error");
    }
  }
}

export async function syncPreferences({engineerName = "", customFaultCodes = []}) {
  if (!authReady || !currentUser || !db) return;
  const uid = currentUser.uid;
  const path = `users/${uid}/settings/preferences`;
  const cleanCodes = Array.isArray(customFaultCodes)
    ? customFaultCodes.slice(0, 100).map(item => ({
        code: String(item.code || "").slice(0, 32),
        label: String(item.label || "").slice(0, 200),
        category: String(item.category || "أعطال أخرى").slice(0, 60),
      }))
    : [];
  try {
    const ref = doc(db, path);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await setDoc(
        ref,
        {
          engineerName: String(engineerName || "").slice(0, 120),
          customFaultCodes: cleanCodes,
          updatedAt: serverTimestamp(),
        },
        {merge: true},
      );
    } else {
      await setDoc(ref, {
        ownerId: uid,
        engineerName: String(engineerName || "").slice(0, 120),
        customFaultCodes: cleanCodes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // non-fatal
    }
  }
}

export async function uploadLocalDataToCloud() {
  if (!authReady || !currentUser || !db) return;
  setBarStatus("جارٍ رفع البيانات المحلية إلى Firebase...", "busy");
  try {
    const monthlyLocal = JSON.parse(localStorage.getItem(MONTHLY_STORAGE_KEY)) || {};
    for (const [mKey, rows] of Object.entries(monthlyLocal)) {
      if (!MONTH_KEY_RE.test(mKey) || !Array.isArray(rows)) continue;
      const balances = monthlyLocal._balances?.[mKey] || {};
      await syncMonthlyPlanChange(mKey, rows, balances);
    }
    const followupLocal = JSON.parse(localStorage.getItem(FOLLOWUP_STORAGE_KEY)) || {};
    for (const [mKey, bucket] of Object.entries(followupLocal)) {
      if (!MONTH_KEY_RE.test(mKey) || !bucket || typeof bucket !== "object") continue;
      for (const [tKey, rows] of Object.entries(bucket)) {
        if (TARGET_RE.test(tKey) && Array.isArray(rows)) {
          await syncFollowupTargetReplace(mKey, tKey, rows);
        }
      }
    }
    await syncPreferences({
      engineerName: followupLocal._engineer || "",
      customFaultCodes: Array.isArray(followupLocal._faultCodes) ? followupLocal._faultCodes : [],
    });
    setBarStatus("تم رفع جميع البيانات المحلية ومزامنتها بنجاح", "online");
  } catch {
    setBarStatus("تعذّر رفع بعض البيانات المحلية", "error");
  }
}

export function getDriveAccessToken() {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken() {
  cachedDriveAccessToken = null;
}

export async function reconnectDrive() {
  if (!auth) throw new Error("Firebase not initialized");
  isSigningIn = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("Missing Google Drive access token");
    }
    cachedDriveAccessToken = credential.accessToken;
    dispatchSync({type: "drive-token", hasToken: true});
    return cachedDriveAccessToken;
  } finally {
    isSigningIn = false;
  }
}

export async function markMonthlyDriveArchived(monthKey, {fileId, archivedAt}) {
  if (!authReady || !currentUser || !db || !MONTH_KEY_RE.test(monthKey)) return;
  const uid = currentUser.uid;
  const local = (() => {
    try { return JSON.parse(localStorage.getItem(MONTHLY_STORAGE_KEY)) || {}; } catch { return {}; }
  })();
  const balances = local._balances?.[monthKey] || {};
  await ensureMonthlyPlanDoc(uid, monthKey, balances);
  const planPath = `users/${uid}/monthlyPlans/${monthKey}`;
  try {
    await setDoc(
      doc(db, planPath),
      {
        driveArchived: true,
        driveFileId: String(fileId || "").slice(0, 128),
        driveArchivedAt: String(archivedAt || "").slice(0, 40),
        updatedAt: serverTimestamp(),
      },
      {merge: true},
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, planPath);
  }
}

export function getFirebaseUser() {
  return currentUser;
}

export function isFirebaseReady() {
  return Boolean(authReady && currentUser && db);
}

export function getMonthlyMeta(monthKey) {
  return syncState.monthlyMeta.get(monthKey) || null;
}

export async function initFirebaseSync() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      const res = await fetch("/firebase-applet-config.json", {cache: "no-store"});
      if (!res.ok) throw new Error("Missing firebase-applet-config.json");
      const cfg = await res.json();
      app = initializeApp(cfg);
      auth = getAuth(app);
      db = getFirestore(app, cfg.firestoreDatabaseId);
      testConnection();

      onAuthStateChanged(auth, user => {
        currentUser = user;
        authReady = true;
        if (!user && !isSigningIn) {
          cachedDriveAccessToken = null;
        }
        renderSyncControls();
        if (user) {
          startUserListeners();
        } else {
          stopListeners();
        }
        dispatchSync({type: "auth", user, hasDriveToken: Boolean(cachedDriveAccessToken)});
      });

      $("syncSignIn")?.addEventListener("click", async () => {
        $("syncSignIn").disabled = true;
        try {
          await reconnectDrive();
        } catch (err) {
          console.error("Google sign-in failed:", err);
          setBarStatus("تم إلغاء تسجيل الدخول أو حُجبت النافذة المنبثقة", "error");
        } finally {
          $("syncSignIn").disabled = false;
        }
      });

      $("syncSignOut")?.addEventListener("click", async () => {
        try {
          cachedDriveAccessToken = null;
          stopListeners();
          await signOut(auth);
        } catch (err) {
          console.error("Sign-out failed:", err);
        }
      });

      $("syncUploadLocal")?.addEventListener("click", () => {
        uploadLocalDataToCloud();
      });
    } catch (err) {
      console.error("Firebase init failed:", err);
      setBarStatus("وضع محلي — تعذّر تهيئة Firebase", "error");
    }
  })();
  return initPromise;
}

// Auto-initialize in browser
if (typeof window !== "undefined") {
  initFirebaseSync();
}
