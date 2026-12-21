import {
  FORM_META,
  FOLLOWUP_STORAGE_KEY,
  LINE_OPTIONS,
  MACHINE_OPTIONS,
  MONTHLY_STORAGE_KEY,
  buildSheetRows,
  calcAchievement,
  countMonthlyRecordsForTarget,
  describeAvailableMonthlyData,
  formatDateText,
  formatFaultText,
  formatMonthKey,
  getFaultCodes,
  getMonthTargetRecords,
  getMonthlyPlanSummary,
  getPlannedTotalsList,
  getTargetInfo,
  getUndoEntry,
  loadFollowupStore,
  loadMonthlyData,
  monthLength,
  months,
  productFor,
  products,
  saveFollowupStore,
  setMonthTargetRecords,
  weekday,
  weekdays,
} from "./followup-data.js";
import {makeFollowupWorkbook} from "./followup-xlsx.js";
import {companyLogoDataUrl} from "./pd03f05-logo.js";
import {
  syncFollowupRecordDelete,
  syncFollowupRecordSave,
  syncFollowupTargetReplace,
  syncPreferences,
  syncWatchMonth,
} from "./firebase-sync.js";

const $ = id => document.getElementById(id);
if (!$("followupView")) {
  throw new Error("Missing #followupView container");
}

const fmtNum = new Intl.NumberFormat("ar-EG-u-nu-latn", {maximumFractionDigits: 2});
const fmtPct = new Intl.NumberFormat("ar-EG-u-nu-latn", {maximumFractionDigits: 1});
const nowParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Cairo",
  day: "numeric",
  month: "numeric",
  year: "numeric",
}).formatToParts();
const today = Object.fromEntries(nowParts.map(({type, value}) => [type, Number(value)]));

let store = loadFollowupStore();
let monthlyData = loadMonthlyData();
let mode = "line";
let selectedTargetId = "line1";
let year = today.year;
let month = today.month;
let editingId = null;
let exportUrl = "";

const target = () => getTargetInfo(mode, selectedTargetId);
const records = () => getMonthTargetRecords(store, year, month, target());
const monthlyByDay = () => getMonthlyPlanSummary(monthlyData, year, month, target());
const faultCodes = () => getFaultCodes(store);
const engineerName = () => typeof store._engineer === "string" ? store._engineer : "";

const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;

function setStatus(message, isError = false) {
  $("fuStatus").textContent = message;
  $("fuStatus").hidden = !message;
  $("fuStatus").style.color = isError ? "#9f2424" : "";
}

function setFormError(message) {
  $("fuError").textContent = message;
  $("fuError").hidden = !message;
}

function setExportNotice(message) {
  $("fuExportStatus").textContent = message;
  $("fuExportStatus").hidden = !message;
}

function saveStore(next) {
  saveFollowupStore(next);
  store = next;
}

function fillSelectOptions() {
  $("fuMonth").replaceChildren();
  months.forEach((name, index) => $("fuMonth").add(new Option(name, index + 1)));
  $("fuMonth").value = month;
  $("fuYear").value = year;

  $("fuProduct").replaceChildren(new Option("اختر الصنف من الخطة الشهرية", ""));
  products.forEach(item => {
    $("fuProduct").add(new Option(`${item.name} · ${item.code}`, item.code));
  });

  $("fuEngineer").value = engineerName();
  $("fuLogo").src = companyLogoDataUrl;
}

function fillFaultSelect(keepValue = null) {
  const select = $("fuFaultCode");
  const current = keepValue !== null ? keepValue : select.value;
  const list = faultCodes();
  select.replaceChildren(new Option("بدون عطل", ""));
  const groups = new Map();
  for (const item of list) {
    const cat = item.category || "أعطال أخرى";
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(item);
  }
  for (const [cat, items] of groups.entries()) {
    const group = document.createElement("optgroup");
    group.label = cat;
    for (const item of items) {
      group.append(new Option(`${item.code} — ${item.label}`, item.code));
    }
    select.append(group);
  }
  if (current && !list.some(item => item.code === current)) {
    select.add(new Option(current, current));
  }
  select.value = current || "";
}

function renderFaultManager() {
  const list = faultCodes();
  $("fuFaultCount").textContent = list.length ? `${list.length} رمز` : "لم تُضف رموز بعد";
  $("fuFaultEmpty").hidden = list.length > 0;
  $("fuFaultList").replaceChildren(...list.map(item => {
    const chip = document.createElement("span");
    chip.className = "fu-fault-item";
    const code = document.createElement("bdi");
    code.textContent = item.code;
    const text = document.createElement("span");
    text.textContent = item.label;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.setAttribute("aria-label", `حذف رمز العطل ${item.code}`);
    remove.title = "حذف الرمز";
    remove.innerHTML = icon("trash");
    remove.addEventListener("click", () => {
      const nextList = faultCodes().filter(entry => entry.code !== item.code);
      try {
        saveStore({...store, _faultCodes: nextList});
        syncPreferences({engineerName: engineerName(), customFaultCodes: nextList});
        renderFaultManager();
        fillFaultSelect();
      } catch {
        setStatus("تعذّر حفظ رموز الأعطال في المتصفح.", true);
      }
    });
    chip.append(code, " · ", text, remove);
    return chip;
  }));
}

function renderModeAndTargets() {
  $("fuModeLine").setAttribute("aria-pressed", String(mode === "line"));
  $("fuModeMachine").setAttribute("aria-pressed", String(mode === "machine"));
  const grid = $("fuTargetGrid");
  grid.classList.toggle("is-lines", mode === "line");
  grid.classList.toggle("is-machines", mode === "machine");
  const options = mode === "line" ? LINE_OPTIONS : MACHINE_OPTIONS;
  if (!options.some(item => item.key === selectedTargetId)) {
    selectedTargetId = options[0].key;
  }
  grid.replaceChildren(...options.map(item => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "fu-target-btn";
    btn.setAttribute("aria-pressed", String(item.key === selectedTargetId));
    const title = document.createElement("strong");
    title.textContent = item.name;
    btn.append(title);
    const targetInfo = getTargetInfo(mode, item.key);
    const planCount = countMonthlyRecordsForTarget(monthlyData, year, month, targetInfo);
    if (mode === "line") {
      const sub = document.createElement("small");
      sub.textContent = planCount > 0
        ? `مرتبط بالخطة الشهرية (${planCount} سجل)`
        : "لا توجد سجلات له في الخطة لهذا الشهر";
      btn.append(sub);
    } else {
      const sub = document.createElement("small");
      if (!item.monthlyKey) {
        sub.textContent = "إدخال مخطط يدوي (غير مدرج في قالب الشهر)";
      } else {
        sub.textContent = planCount > 0
          ? `مرتبط بالخطة الشهرية (${planCount} سجل)`
          : "لا توجد سجلات لها في الخطة لهذا الشهر";
      }
      btn.append(sub);
    }
    btn.addEventListener("click", () => {
      if (selectedTargetId === item.key) return;
      selectedTargetId = item.key;
      resetForm();
      renderAll();
    });
    return btn;
  }));
}

function fillDayOptions(keepDay = null) {
  const days = monthLength(year, month);
  const select = $("fuDay");
  const preferred = keepDay ?? (year === today.year && month === today.month ? today.day : 1);
  const nextDay = Math.min(Math.max(1, Number(preferred) || 1), days);
  select.replaceChildren();
  for (let day = 1; day <= days; day++) {
    const wd = weekday(year, month, day);
    const label = `${day} ${weekdays[wd]}${wd === 5 ? " (جمعة)" : ""}`;
    select.add(new Option(label, day));
  }
  select.value = nextDay;
}

function updateAutoDateAndPlan({prefill = false} = {}) {
  const day = Number($("fuDay").value) || 1;
  const wd = weekday(year, month, day);
  $("fuAutoDayName").textContent = weekdays[wd];
  $("fuAutoDate").textContent = formatDateText(year, month, day);

  const info = target();
  const byDay = monthlyByDay();
  const plannedItems = getPlannedTotalsList(byDay, day);
  const hint = $("fuPlanHint");

  if (!info.monthlyKeys.length) {
    hint.className = "fu-plan-hint is-empty wide";
    hint.textContent = `معدة (${info.name}) غير مدرجة كعمود منفصل في الخطة الشهرية؛ يمكنك اختيار الصنف وإدخال الإنتاج المخطط يدويًا.`;
    updateRatioPreview();
    return;
  }

  if (!plannedItems.length) {
    hint.className = "fu-plan-hint is-empty wide";
    hint.textContent = byDay.size === 0
      ? describeAvailableMonthlyData(monthlyData, year, month, info)
      : "لا توجد كمية مسجّلة في الخطة الشهرية لهذا اليوم والمعدة. يمكنك اختيار أي صنف وإدخال الكمية المخططة يدويًا.";
    updateRatioPreview();
    return;
  }

  hint.className = "fu-plan-hint wide";
  const parts = plannedItems.map(item => {
    const p = productFor(item.code);
    return `${p ? p.name : item.code} (${fmtNum.format(item.quantity)} كجم)`;
  });
  hint.textContent = `من الخطة الشهرية لهذا اليوم: ${parts.join(" · ")}`;

  if (prefill && !editingId) {
    const currentCode = $("fuProduct").value;
    const match = plannedItems.find(item => item.code === currentCode) || plannedItems[0];
    $("fuProduct").value = match.code;
    $("fuPlanned").value = match.quantity;
  }
  updateRatioPreview();
}

function updateRatioPreview() {
  const ratioBox = $("fuRatioBox");
  const ratio = calcAchievement($("fuPlanned").value, $("fuActual").value);
  if (ratio === null) {
    ratioBox.hidden = true;
    return;
  }
  const pct = ratio * 100;
  ratioBox.hidden = false;
  ratioBox.classList.toggle("is-low", pct < 100);
  $("fuRatioValue").textContent = `${fmtPct.format(pct)}%`;
}

function resetForm() {
  editingId = null;
  $("fuFormTitle").textContent = "إضافة سجل متابعة يومي";
  $("fuSave").querySelector("span").textContent = "حفظ السجل";
  $("fuCancel").hidden = true;
  $("fuActual").value = "";
  $("fuDowntime").value = "";
  $("fuFaultCode").value = "";
  $("fuFaultReason").value = "";
  setFormError("");
  updateAutoDateAndPlan({prefill: true});
}

function startEdit(row) {
  editingId = row.id;
  $("fuDay").value = row.day;
  $("fuProduct").value = row.code || "";
  $("fuPlanned").value = row.planned ?? "";
  $("fuActual").value = row.actual ?? "";
  $("fuDowntime").value = row.downtimeHours ?? "";
  fillFaultSelect(row.faultCode || "");
  $("fuFaultReason").value = row.faultReason || "";
  $("fuFormTitle").textContent = "تعديل سجل متابعة";
  $("fuSave").querySelector("span").textContent = "حفظ التعديل";
  $("fuCancel").hidden = false;
  setFormError("");
  updateAutoDateAndPlan({prefill: false});
  $("fuEntryCard").scrollIntoView({behavior: "smooth", block: "nearest"});
  $("fuActual").focus({preventScroll: true});
}

function renderStats(list) {
  const totalPlanned = list.reduce((sum, r) => sum + (Number(r.planned) || 0), 0);
  const totalActual = list.reduce((sum, r) => sum + (Number(r.actual) || 0), 0);
  const totalHours = list.reduce((sum, r) => sum + (Number(r.downtimeHours) || 0), 0);
  const ratio = calcAchievement(totalPlanned, totalActual);
  $("fuStatPlanned").textContent = fmtNum.format(totalPlanned);
  $("fuStatActual").textContent = fmtNum.format(totalActual);
  $("fuStatRatio").textContent = ratio !== null ? `${fmtPct.format(ratio * 100)}%` : "—";
  $("fuStatHours").textContent = fmtNum.format(totalHours);
}

function renderLogTable(list) {
  const sorted = list.slice().sort((a, b) => a.day - b.day || (a.order || 0) - (b.order || 0));
  $("fuEmpty").hidden = sorted.length > 0;
  $("fuTableWrap").hidden = sorted.length === 0;
  $("fuRows").replaceChildren(...sorted.map(row => {
    const tr = document.createElement("tr");
    const product = productFor(row.code);
    const ratio = calcAchievement(row.planned, row.actual);
    const cells = [
      [`${row.day} ${weekdays[weekday(year, month, row.day)]}`, formatDateText(year, month, row.day)],
      [product ? product.name : "—", row.code || ""],
      [row.planned !== null && row.planned !== "" ? fmtNum.format(row.planned) : "—", ""],
      [row.actual !== null && row.actual !== "" ? fmtNum.format(row.actual) : "—", ""],
      [ratio !== null ? `${fmtPct.format(ratio * 100)}%` : "—", ""],
      [row.downtimeHours > 0 ? `${fmtNum.format(row.downtimeHours)} س` : "—", formatFaultText(row)],
    ];
    for (const [main, sub] of cells) {
      const td = tr.insertCell();
      td.textContent = main;
      if (sub) {
        const sm = document.createElement("small");
        sm.textContent = sub;
        td.append(sm);
      }
    }
    const actionsTd = tr.insertCell();
    actionsTd.innerHTML = `<div class="row-buttons"><button class="row-button" type="button" aria-label="تعديل السجل" title="تعديل السجل">${icon("edit")}</button><button class="row-button danger" type="button" aria-label="حذف السجل" title="حذف السجل">${icon("trash")}</button></div>`;
    const [editBtn, delBtn] = actionsTd.querySelectorAll("button");
    editBtn.addEventListener("click", () => startEdit(row));
    delBtn.addEventListener("click", () => {
      const next = records().filter(item => item.id !== row.id);
      try {
        saveStore(setMonthTargetRecords(store, year, month, target(), next, "حذف السجل"));
        syncFollowupRecordDelete(row.id);
        if (editingId === row.id) resetForm();
        renderAll();
        setStatus("تم حذف السجل.");
      } catch {
        setStatus("تعذّر حفظ الحذف في المتصفح.", true);
      }
    });
    return tr;
  }));

  const undo = getUndoEntry(store, year, month, target());
  $("fuUndo").disabled = !undo;
  $("fuUndo").textContent = undo ? `تراجع عن ${undo.label}` : "تراجع عن آخر عملية";
}

function renderSheetPreview(list) {
  const info = target();
  $("fuSheetMonth").textContent = `شهر : ${months[month - 1]} ${year}`;
  $("fuSheetLine").textContent = info.sheetLabel;
  const eng = engineerName().trim();
  $("fuSheetEngineer").textContent = eng ? `مهندس/ ${eng}` : "مهندس/";

  const sheetRows = buildSheetRows(year, month, list);
  $("fuSheetBody").replaceChildren(...sheetRows.map(item => {
    const tr = document.createElement("tr");
    if (item.isFriday) tr.className = "is-friday";
    const addCell = (text, cls = "") => {
      const td = tr.insertCell();
      if (cls) td.className = cls;
      td.textContent = text;
    };
    addCell(item.dayName);
    addCell(item.dateText, "col-date");
    addCell(item.productName, "col-product");
    addCell(item.code, "col-code");
    addCell(item.planned !== null ? fmtNum.format(item.planned) : "", "col-num");
    addCell(item.actual !== null ? fmtNum.format(item.actual) : "", "col-num");
    addCell(item.ratio !== null ? `${fmtPct.format(item.ratio * 100)}%` : "", "col-num");
    addCell(item.downtimeHours !== null ? fmtNum.format(item.downtimeHours) : "", "col-hrs col-num");
    addCell(item.faultText, "col-reason");
    return tr;
  }));
}

function invalidateExport() {
  if (exportUrl) {
    URL.revokeObjectURL(exportUrl);
    exportUrl = "";
  }
  $("fuExport").href = "#followupView";
  setExportNotice("");
}

function renderAll() {
  invalidateExport();
  $("fuMonthLabel").textContent = `${months[month - 1]} ${year}`;
  renderModeAndTargets();
  renderFaultManager();
  fillFaultSelect();
  const list = records();
  renderStats(list);
  renderLogTable(list);
  renderSheetPreview(list);
  const info = target();
  $("fuSyncPlan").disabled = !info.monthlyKeys.length;
  $("fuActiveTargetBadge").textContent = info.name;
}

function changeMonth() {
  if (!$("fuYear").validity.valid || !$("fuYear").value) {
    $("fuYear").value = year;
    return;
  }
  month = Number($("fuMonth").value);
  year = Number($("fuYear").value);
  editingId = null;
  fillDayOptions();
  setStatus("");
  syncWatchMonth(formatMonthKey(year, month));
  renderAll();
  resetForm();
}

// Mode switch
$("fuModeLine").addEventListener("click", () => {
  if (mode === "line") return;
  mode = "line";
  selectedTargetId = LINE_OPTIONS[0].key;
  resetForm();
  renderAll();
});

$("fuModeMachine").addEventListener("click", () => {
  if (mode === "machine") return;
  mode = "machine";
  selectedTargetId = MACHINE_OPTIONS[0].key;
  resetForm();
  renderAll();
});

// Month & Year
$("fuMonth").addEventListener("change", changeMonth);
$("fuYear").addEventListener("change", changeMonth);

// Engineer name (saved locally immediately & synced to Firebase with 1.2s debounce)
let engineerSyncTimer = null;
$("fuEngineer").addEventListener("input", () => {
  try {
    saveStore({...store, _engineer: $("fuEngineer").value});
    const eng = $("fuEngineer").value.trim();
    $("fuSheetEngineer").textContent = eng ? `مهندس/ ${eng}` : "مهندس/";
    invalidateExport();
    clearTimeout(engineerSyncTimer);
    engineerSyncTimer = setTimeout(() => {
      syncPreferences({
        engineerName: $("fuEngineer").value,
        customFaultCodes: Array.isArray(store._faultCodes) ? store._faultCodes : [],
      });
    }, 1200);
  } catch {
    // keep live preview updated
  }
});

// Day, Product, Planned, Actual, Fault Code
$("fuDay").addEventListener("change", () => {
  setFormError("");
  updateAutoDateAndPlan({prefill: !editingId});
});

$("fuProduct").addEventListener("change", () => {
  setFormError("");
  if (!editingId) {
    const day = Number($("fuDay").value) || 1;
    const match = getPlannedTotalsList(monthlyByDay(), day).find(item => item.code === $("fuProduct").value);
    if (match) $("fuPlanned").value = match.quantity;
  }
  updateRatioPreview();
});

$("fuPlanned").addEventListener("input", updateRatioPreview);
$("fuActual").addEventListener("input", updateRatioPreview);

$("fuFaultCode").addEventListener("change", () => {
  const selectedCode = $("fuFaultCode").value;
  if (!selectedCode) {
    $("fuFaultReason").value = "";
    return;
  }
  const def = faultCodes().find(item => item.code === selectedCode);
  if (def) {
    $("fuFaultReason").value = `${def.code} - ${def.label}`;
  } else {
    $("fuFaultReason").value = selectedCode;
  }
});

// Form submit
$("fuForm").addEventListener("submit", event => {
  event.preventDefault();
  setFormError("");
  const day = Number($("fuDay").value);
  const code = $("fuProduct").value;
  const plannedRaw = $("fuPlanned").value.trim();
  const actualRaw = $("fuActual").value.trim();
  const downtimeRaw = $("fuDowntime").value.trim();
  const faultCode = $("fuFaultCode").value.trim();
  const faultReason = $("fuFaultReason").value.trim();

  if (!Number.isInteger(day) || day < 1 || day > monthLength(year, month)) {
    return setFormError("اختَر يومًا صحيحًا من الشهر.");
  }
  if (!productFor(code)) {
    return setFormError("اختَر الصنف من القائمة.");
  }

  const planned = plannedRaw === "" ? null : Number(plannedRaw);
  const actual = actualRaw === "" ? null : Number(actualRaw);
  const downtimeHours = downtimeRaw === "" ? 0 : Number(downtimeRaw);

  if (planned !== null && (!Number.isFinite(planned) || planned < 0)) {
    return setFormError("أدخل قيمة صحيحة للإنتاج المخطط.");
  }
  if (actual !== null && (!Number.isFinite(actual) || actual < 0)) {
    return setFormError("أدخل قيمة صحيحة للإنتاج الفعلي.");
  }
  if (!Number.isFinite(downtimeHours) || downtimeHours < 0) {
    return setFormError("أدخل ساعات أعطال صحيحة (صفر أو أكثر).");
  }
  if (actual === null && downtimeHours <= 0 && !faultCode && !faultReason) {
    return setFormError("أدخل كمية الإنتاج الفعلي أو بيانات العطل وساعات التوقف.");
  }

  const currentList = records();
  const maxOrder = currentList.reduce((max, r) => Math.max(max, Number(r.order) || 0), 0);
  const existing = editingId ? currentList.find(item => item.id === editingId) : null;
  const newRow = {
    id: editingId || crypto.randomUUID(),
    day,
    code,
    planned,
    actual,
    downtimeHours,
    faultCode,
    faultReason,
    order: existing ? existing.order : maxOrder + 1,
  };

  const nextList = editingId
    ? currentList.map(item => (item.id === editingId ? newRow : item))
    : [...currentList, newRow];

  try {
    const info = target();
    saveStore(setMonthTargetRecords(store, year, month, info, nextList, editingId ? "التعديل" : "الإضافة"));
    syncFollowupRecordSave(formatMonthKey(year, month), info.key, newRow);
    const wasEdit = Boolean(editingId);
    resetForm();
    renderAll();
    setStatus(wasEdit ? "تم حفظ تعديل السجل." : "تم حفظ سجل المتابعة اليومي بنجاح.");
  } catch {
    setFormError("تعذّر الحفظ في المتصفح. تحقّق من مساحة التخزين.");
  }
});

$("fuCancel").addEventListener("click", resetForm);

// Sync planned quantities from Monthly Production Report
$("fuSyncPlan").addEventListener("click", () => {
  monthlyData = loadMonthlyData();
  const info = target();
  if (!info.monthlyKeys.length) return;
  const byDay = monthlyByDay();
  if (!byDay.size) {
    return setStatus(describeAvailableMonthlyData(monthlyData, year, month, info), true);
  }
  const currentList = records().slice();
  let updatedCount = 0;
  let addedCount = 0;
  let maxOrder = currentList.reduce((max, r) => Math.max(max, Number(r.order) || 0), 0);

  for (const [day, productMap] of [...byDay.entries()].sort((a, b) => a[0] - b[0])) {
    for (const [code, plannedQty] of productMap.entries()) {
      const idx = currentList.findIndex(item => item.day === day && item.code === code);
      if (idx >= 0) {
        if (currentList[idx].planned !== plannedQty) {
          currentList[idx] = {...currentList[idx], planned: plannedQty};
          updatedCount++;
        }
      } else {
        currentList.push({
          id: crypto.randomUUID(),
          day,
          code,
          planned: plannedQty,
          actual: null,
          downtimeHours: 0,
          faultCode: "",
          faultReason: "",
          order: ++maxOrder,
        });
        addedCount++;
      }
    }
  }

  if (!updatedCount && !addedCount) {
    return setStatus("الإنتاج المخطط متطابق بالفعل مع الخطة الشهرية.");
  }

  try {
    saveStore(setMonthTargetRecords(store, year, month, info, currentList, "مزامنة الخطة"));
    syncFollowupTargetReplace(formatMonthKey(year, month), info.key, currentList);
    renderAll();
    setStatus(`تمت المزامنة: إضافة ${addedCount} صنف/يوم وتحديث ${updatedCount} مخطط من الخطة الشهرية.`);
  } catch {
    setStatus("تعذّر حفظ المزامنة في المتصفح.", true);
  }
});

// Undo last change
$("fuUndo").addEventListener("click", () => {
  const undo = getUndoEntry(store, year, month, target());
  if (!undo) return;
  try {
    const info = target();
    saveStore(setMonthTargetRecords(store, year, month, info, undo.records, null));
    syncFollowupTargetReplace(formatMonthKey(year, month), info.key, undo.records);
    resetForm();
    renderAll();
    setStatus(`تم التراجع عن ${undo.label}.`);
  } catch {
    setStatus("تعذّر التراجع عن العملية.", true);
  }
});

// Fault code manager add
$("fuFaultAddForm").addEventListener("submit", event => {
  event.preventDefault();
  const code = $("fuNewFaultCode").value.trim();
  const label = $("fuNewFaultLabel").value.trim();
  if (!code || !label) return;
  const list = faultCodes();
  const existingIndex = list.findIndex(item => item.code.toLowerCase() === code.toLowerCase());
  const nextList = existingIndex >= 0
    ? list.map((item, idx) => (idx === existingIndex ? {code, label} : item))
    : [...list, {code, label}];
  try {
    saveStore({...store, _faultCodes: nextList});
    syncPreferences({engineerName: engineerName(), customFaultCodes: nextList});
    $("fuNewFaultCode").value = "";
    $("fuNewFaultLabel").value = "";
    renderFaultManager();
    fillFaultSelect(code);
    setStatus(`تم حفظ رمز العطل ${code}.`);
  } catch {
    setStatus("تعذّر حفظ رمز العطل في المتصفح.", true);
  }
});

// Print / Save PDF (matching exact attached PD-03-F-05 form)
$("fuPrint").addEventListener("click", () => {
  document.body.classList.add("printing-pd03");
  const cleanup = () => {
    document.body.classList.remove("printing-pd03");
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  setTimeout(cleanup, 1200);
});

// Excel export & share
const workbookType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const exportFileName = () => `PD-03-F-05-${target().id}-${formatMonthKey(year, month)}.xlsx`;

$("fuExport").addEventListener("click", event => {
  try {
    if (!exportUrl) {
      const bytes = makeFollowupWorkbook({
        year,
        month,
        target: target(),
        records: records(),
        engineerName: engineerName(),
      });
      exportUrl = URL.createObjectURL(new Blob([bytes], {type: workbookType}));
    }
    const link = event.currentTarget;
    link.download = exportFileName();
    link.href = exportUrl;
    setExportNotice("ملف Excel مطابق لنموذج PD-03-F-05 جاهز للتنزيل.");
  } catch {
    event.preventDefault();
    setExportNotice("تعذّر تجهيز ملف Excel. جرّب إعادة تحميل الصفحة.");
  }
});

if (navigator.share && navigator.canShare?.({files: [new File([""], "pd03.xlsx", {type: workbookType})]})) {
  $("fuShareExport").hidden = false;
  $("fuShareExport").addEventListener("click", async () => {
    try {
      const bytes = makeFollowupWorkbook({
        year,
        month,
        target: target(),
        records: records(),
        engineerName: engineerName(),
      });
      const file = new File([bytes], exportFileName(), {type: workbookType});
      await navigator.share({files: [file]});
      setExportNotice("");
    } catch (error) {
      if (error.name !== "AbortError") {
        setExportNotice("تعذّرت مشاركة الملف. جرّب زر تصدير Excel.");
      }
    }
  });
}

// Refresh monthly plan & stored data when navigating to this view or when storage changes in another tab
window.addEventListener("kbs:route", event => {
  if (event.detail?.active === "followupView") {
    syncWatchMonth(formatMonthKey(year, month));
    monthlyData = loadMonthlyData();
    renderModeAndTargets();
    updateAutoDateAndPlan({prefill: !editingId && !$("fuActual").value});
    renderSheetPreview(records());
  }
});

window.addEventListener("storage", event => {
  if (event.key === MONTHLY_STORAGE_KEY || event.key === null) {
    monthlyData = loadMonthlyData();
    renderModeAndTargets();
    updateAutoDateAndPlan({prefill: false});
  }
  if (event.key === FOLLOWUP_STORAGE_KEY || event.key === null) {
    store = loadFollowupStore();
    $("fuEngineer").value = engineerName();
    renderAll();
  }
});

window.addEventListener("kbs:monthly-updated", () => {
  monthlyData = loadMonthlyData();
  renderModeAndTargets();
  updateAutoDateAndPlan({prefill: !editingId && !$("fuActual").value});
});

window.addEventListener("kbs:cloud-sync", event => {
  const type = event.detail?.type;
  if (type === "monthly-records" || type === "monthly-meta") {
    monthlyData = loadMonthlyData();
    renderModeAndTargets();
    updateAutoDateAndPlan({prefill: !editingId && !$("fuActual").value});
  }
  if (type === "followup-records") {
    store = loadFollowupStore();
    renderAll();
  }
  if (type === "preferences") {
    store = loadFollowupStore();
    if (document.activeElement !== $("fuEngineer")) {
      $("fuEngineer").value = engineerName();
    }
    renderFaultManager();
    fillFaultSelect();
    renderSheetPreview(records());
  }
});

// Initialize
fillSelectOptions();
fillDayOptions();
renderAll();
resetForm();
