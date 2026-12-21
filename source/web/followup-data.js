import {migrateProductCodes, monthLength, months, normalizeProductCode, products, weekday, weekdays} from "./workbook.js";

export const FORM_META = {
  code: "PD-03-F-05",
  title: "تقرير متابعة إنتاج قسم خلط الوصلات",
  issueNumber: "2",
  issueDate: "25 مارس 2024",
  revisionNumber: "0",
  revisionDate: "25 مارس 2024",
  roleTitle: "مهندس انتاج خامات الوصلات",
};

export const MONTHLY_STORAGE_KEY = "kbs-production-v1";
export const FOLLOWUP_STORAGE_KEY = "kbs-followup-v1";

/**
 * دليل رموز الأعطال الرسمي لقسم خلط الوصلات (PD-03-F-07)
 * الإصدار # 2 — تاريخ الإصدار: 25 مارس 2024
 */
export const DEFAULT_FAULT_CODES = [
  // ميكانيكا
  {code: "M-BS", label: "كسر حلزونه التغذيه", category: "ميكانيكا"},
  {code: "M-BC", label: "طلمبه التبريد للماكينه", category: "ميكانيكا"},
  {code: "M-EM", label: "تغيير فلاتر الخلاط", category: "ميكانيكا"},
  {code: "M-EC", label: "تغيير فلاتر المبرد", category: "ميكانيكا"},
  {code: "M-CM", label: "تغيير سيور الخلاط", category: "ميكانيكا"},
  {code: "M-CB", label: "فصل موتور السكاكين", category: "ميكانيكا"},
  {code: "M-SM", label: "فصل متوتر الهزاز", category: "ميكانيكا"},
  {code: "M-BF", label: "كسر كعب التغذيه", category: "ميكانيكا"},
  {code: "M-ML", label: "انتظار فنى ميكانيكا", category: "ميكانيكا"},
  {code: "M-MS", label: "انتظار قطع غيار", category: "ميكانيكا"},
  // الكهرباء
  {code: "E-PM", label: "برنامج الخلاط", category: "الكهرباء"},
  {code: "E-PP", label: "برنامج ماكينه", category: "الكهرباء"},
  {code: "E-SM", label: "اشارات البوابات", category: "الكهرباء"},
  {code: "E-LH", label: "حمل ماكينه", category: "الكهرباء"},
  {code: "E-HE", label: "تغيير سخان", category: "الكهرباء"},
  {code: "E-EL", label: "انتظار فنى كهرباء", category: "الكهرباء"},
  {code: "E-ES", label: "انتظار قطع غيار", category: "الكهرباء"},
  // الانتاج
  {code: "P-DE", label: "تغيير رأس التحبيب", category: "الانتاج"},
  {code: "P-DH", label: "تسخيين بعد تغيير رأس التحبيب", category: "الانتاج"},
  {code: "P-LA", label: "غياب عامل", category: "الانتاج"},
  {code: "P-LV", label: "اجازات عامل", category: "الانتاج"},
  {code: "P-VC", label: "تنظيف فاكيوم", category: "الانتاج"},
  {code: "P-PS", label: "تلزيق حبيبات", category: "الانتاج"},
  {code: "P-PA", label: "ضبط انتاج", category: "الانتاج"},
  // مستلزمات
  {code: "A-RW", label: "انتظار خامات اوليه", category: "مستلزمات"},
  {code: "A-AW", label: "انتظار مستلزمات", category: "مستلزمات"},
  // الجوده
  {code: "Q-LW", label: "انتظار فنى الجوده", category: "الجوده"},
  {code: "Q-PR", label: "انتاج غير مطابق", category: "الجوده"},
  // خامات
  {code: "R-RE", label: "تجارب خامه للبحوث", category: "خامات"},
  {code: "R-RT", label: "تجارب خامه لحل مشكله", category: "خامات"},
  // اعطال المحطه
  {code: "W-CW", label: "نقص مياه التبريد", category: "اعطال المحطه"},
  {code: "W-AW", label: "نقص دفع الهواء", category: "اعطال المحطه"},
  // اعطال مخططه
  {code: "SH", label: "تسخين بدايه التشغيل", category: "اعطال مخططه"},
  {code: "SD", label: "تنظيف نهايه التشغيل", category: "اعطال مخططه"},
  {code: "ST", label: "تغيير صنف انتاج", category: "اعطال مخططه"},
  {code: "PM", label: "تكدس انتاج", category: "اعطال مخططه"},
  {code: "WW", label: "عدم وجود مساحه تخزين", category: "اعطال مخططه"},
];

export const EQUIPMENT_ITEMS = {
  promixon: {key: "promixon", name: "خلاط برومكسون", shortName: "خلاط برومكسون", monthlyKey: "promixon"},
  krauss1: {key: "krauss1", name: "ماكينة كراوس 1", shortName: "كراوس 1", monthlyKey: "krauss1"},
  shaker1: {key: "shaker1", name: "هزاز 1", shortName: "هزاز 1", monthlyKey: null},
  plasmec: {key: "plasmec", name: "خلاط بلازميك", shortName: "خلاط بلازميك", monthlyKey: "plasmec"},
  krauss2: {key: "krauss2", name: "ماكينة كراوس 2", shortName: "كراوس 2", monthlyKey: "krauss2"},
  shaker2: {key: "shaker2", name: "هزاز 2", shortName: "هزاز 2", monthlyKey: null},
};

export const MACHINE_OPTIONS = [
  "promixon",
  "krauss1",
  "shaker1",
  "plasmec",
  "krauss2",
  "shaker2",
].map(key => EQUIPMENT_ITEMS[key]);

export const LINE_OPTIONS = [
  {
    key: "line1",
    name: "خط رقم 1 (برومكسون - كراوس 1 - هزاز 1)",
    sheetLabel: "خط رقم 1 (برومكسون - كراوس 1 - هزاز 1)",
    machines: ["promixon", "krauss1", "shaker1"],
    monthlyKeys: ["promixon", "krauss1"],
  },
  {
    key: "line2",
    name: "خط رقم 2 (بلازميك - كراوس 2 - هزاز 2)",
    sheetLabel: "خط رقم 2 (بلازميك - كراوس 2 - هزاز 2)",
    machines: ["plasmec", "krauss2", "shaker2"],
    monthlyKeys: ["plasmec", "krauss2"],
  },
];

export const targetKey = (mode, id) => `${mode}:${id}`;

export function getTargetInfo(mode, id) {
  if (mode === "line") {
    const line = LINE_OPTIONS.find(item => item.key === id) || LINE_OPTIONS[0];
    return {
      mode: "line",
      id: line.key,
      key: targetKey("line", line.key),
      name: line.name,
      sheetLabel: line.sheetLabel,
      components: line.machines.map(m => EQUIPMENT_ITEMS[m].name),
      monthlyKeys: line.monthlyKeys,
    };
  }
  const machine = EQUIPMENT_ITEMS[id] || EQUIPMENT_ITEMS.promixon;
  return {
    mode: "machine",
    id: machine.key,
    key: targetKey("machine", machine.key),
    name: machine.name,
    sheetLabel: machine.name,
    components: [machine.name],
    monthlyKeys: machine.monthlyKey ? [machine.monthlyKey] : [],
  };
}

export const formatMonthKey = (year, month) => `${year}-${String(month).padStart(2, "0")}`;

export const formatDateText = (year, month, day) =>
  `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;

export const productFor = code => {
  const normalized = normalizeProductCode(code);
  return products.find(item => item.code === normalized) || null;
};

export function loadMonthlyData() {
  try {
    const raw = JSON.parse(localStorage.getItem(MONTHLY_STORAGE_KEY)) || {};
    return migrateProductCodes(raw);
  } catch {
    return {};
  }
}

/**
 * قراءة الإنتاج المخطط من الخطة الشهرية (kbs-production-v1) ليوم ومعدة أو خط محدد.
 * عند اختيار خط (خلاط + ماكينة)، يُحسب كل سجل مرة واحدة فقط لمنع التكرار.
 */
export function getMonthlyPlanSummary(monthlyData, year, month, target) {
  const key = formatMonthKey(year, month);
  const allRows = Array.isArray(monthlyData?.[key]) ? monthlyData[key] : [];
  const byDay = new Map();
  if (!target.monthlyKeys.length) return byDay;

  for (const row of allRows) {
    const equips = [row.mixer, row.machine].filter(Boolean);
    if (!equips.some(item => target.monthlyKeys.includes(item))) continue;
    const day = Number(row.day);
    if (!Number.isInteger(day) || day < 1 || day > monthLength(year, month)) continue;
    const code = normalizeProductCode(row.code);
    const qty = Number(row.quantity);
    if (!Number.isFinite(qty) || qty <= 0) continue;
    if (!byDay.has(day)) byDay.set(day, new Map());
    const perProduct = byDay.get(day);
    perProduct.set(code, (perProduct.get(code) || 0) + qty);
  }
  return byDay;
}

export function getPlannedTotalsList(byDay, day) {
  const map = byDay.get(day);
  if (!map) return [];
  return [...map.entries()].map(([code, quantity]) => ({code, quantity}));
}

export function countMonthlyRecordsForTarget(monthlyData, year, month, target) {
  const key = formatMonthKey(year, month);
  const allRows = Array.isArray(monthlyData?.[key]) ? monthlyData[key] : [];
  if (!target.monthlyKeys.length) return 0;
  return allRows.filter(row => [row.mixer, row.machine].filter(Boolean).some(item => target.monthlyKeys.includes(item))).length;
}

export function describeAvailableMonthlyData(monthlyData, year, month, target) {
  const key = formatMonthKey(year, month);
  const monthLabel = `${months[month - 1]} ${year}`;
  const otherLines = LINE_OPTIONS.filter(line => {
    if (target.mode === "line" && line.key === target.id) return false;
    const rows = Array.isArray(monthlyData?.[key]) ? monthlyData[key] : [];
    return rows.some(row => [row.mixer, row.machine].filter(Boolean).some(item => line.monthlyKeys.includes(item)));
  });
  if (otherLines.length) {
    return `لا توجد سجلات لـ (${target.name}) في ${monthLabel} — السجلات الموجودة في الخطة الشهرية تخص: ${otherLines.map(l => l.name).join("، ")}.`;
  }
  const otherMonths = Object.keys(monthlyData || {})
    .filter(k => /^\d{4}-\d{2}$/.test(k) && k !== key && Array.isArray(monthlyData[k]) && monthlyData[k].length > 0)
    .sort()
    .reverse()
    .map(k => {
      const [y, m] = k.split("-").map(Number);
      return `${months[(m || 1) - 1]} ${y}`;
    });
  if (otherMonths.length) {
    return `لا توجد سجلات في الخطة الشهرية لشهر ${monthLabel} — الشهور التي بها خطة مسجّلة: ${otherMonths.slice(0, 4).join("، ")}.`;
  }
  return "لا توجد سجلات محفوظة في الخطة الشهرية حتى الآن. أضف سجلات في «تقرير انتاج شهري» (أو اضغط «رفع البيانات المحلية» لو كانت محفوظة على جهازك قبل تسجيل الدخول).";
}

export function calcAchievement(planned, actual) {
  const p = Number(planned);
  const a = Number(actual);
  if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(a) || a < 0) return null;
  return a / p;
}

export function formatFaultText(record) {
  const code = (record.faultCode || "").trim();
  const reason = (record.faultReason || "").trim();
  if (code && reason) {
    if (
      reason.startsWith(`[${code}]`) ||
      reason.startsWith(`${code} -`) ||
      reason.startsWith(`${code} —`) ||
      reason.startsWith(`${code}:`)
    ) {
      return reason;
    }
    return `${code} - ${reason}`;
  }
  return code || reason;
}

/**
 * تجهيز صفوف النموذج الرسمي (PD-03-F-05) لكل أيام الشهر بالترتيب.
 * إذا كان هناك أكثر من سجل في نفس اليوم، تظهر كصفوف إضافية بنفس اليوم والتاريخ
 * حتى لا يضيع أي سجل في المعاينة أو الطباعة أو Excel.
 */
export function buildSheetRows(year, month, records) {
  const days = monthLength(year, month);
  const grouped = new Map();
  for (const row of records) {
    const day = Number(row.day);
    if (!grouped.has(day)) grouped.set(day, []);
    grouped.get(day).push(row);
  }
  const sheetRows = [];
  for (let day = 1; day <= days; day++) {
    const wd = weekday(year, month, day);
    const dayName = weekdays[wd];
    const dateText = formatDateText(year, month, day);
    const isFriday = wd === 5;
    const dayRecords = (grouped.get(day) || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    if (!dayRecords.length) {
      sheetRows.push({
        day,
        dayName,
        dateText,
        isFriday,
        isFirstOfDay: true,
        record: null,
        productName: "",
        code: "",
        planned: null,
        actual: null,
        ratio: null,
        downtimeHours: null,
        faultText: "",
      });
    } else {
      dayRecords.forEach((record, index) => {
        const product = productFor(record.code);
        const planned = Number.isFinite(Number(record.planned)) && record.planned !== "" && record.planned !== null
          ? Number(record.planned) : null;
        const actual = Number.isFinite(Number(record.actual)) && record.actual !== "" && record.actual !== null
          ? Number(record.actual) : null;
        const downtimeHours = Number.isFinite(Number(record.downtimeHours)) && Number(record.downtimeHours) > 0
          ? Number(record.downtimeHours) : null;
        sheetRows.push({
          day,
          dayName,
          dateText,
          isFriday,
          isFirstOfDay: index === 0,
          record,
          productName: product ? product.name : "",
          code: product ? product.code : (record.code || ""),
          planned,
          actual,
          ratio: calcAchievement(planned, actual),
          downtimeHours,
          faultText: formatFaultText(record),
        });
      });
    }
  }
  return sheetRows;
}

export function loadFollowupStore() {
  try {
    const parsed = JSON.parse(localStorage.getItem(FOLLOWUP_STORAGE_KEY));
    if (parsed && typeof parsed === "object") {
      return parsed;
    }
  } catch {
    // ignore corrupted data
  }
  return {};
}

export function saveFollowupStore(store) {
  localStorage.setItem(FOLLOWUP_STORAGE_KEY, JSON.stringify(store));
}

export function getFaultCodes(store) {
  if (Array.isArray(store._faultCodes) && store._faultCodes.length > 0) {
    return store._faultCodes;
  }
  return DEFAULT_FAULT_CODES.slice();
}

export function getMonthTargetRecords(store, year, month, target) {
  const mKey = formatMonthKey(year, month);
  const rows = store[mKey]?.[target.key];
  return Array.isArray(rows) ? rows : [];
}

export function setMonthTargetRecords(store, year, month, target, records, undoLabel = null) {
  const mKey = formatMonthKey(year, month);
  const prevRecords = getMonthTargetRecords(store, year, month, target);
  const monthBucket = {...(store[mKey] || {}), [target.key]: records};
  const nextUndo = {...(store._undo || {})};
  const uKey = `${mKey}|${target.key}`;
  if (undoLabel) {
    nextUndo[uKey] = {label: undoLabel, records: prevRecords};
  } else {
    delete nextUndo[uKey];
  }
  return {...store, [mKey]: monthBucket, _undo: nextUndo};
}

export function getUndoEntry(store, year, month, target) {
  const uKey = `${formatMonthKey(year, month)}|${target.key}`;
  return store._undo?.[uKey] || null;
}

export {products, months, weekdays, monthLength, weekday, normalizeProductCode} from "./workbook.js";
