import {equipment, makeWorkbook, migrateProductCodes, monthLength, months, products, weekday, weekdays} from "./workbook.js";
import {shiftWeights, splitDailyQuantity} from "./split.js";
import template from "./report-template.js";
import {getMonthlyMeta, syncMonthlyBalances, syncMonthlyPlanChange, syncWatchMonth} from "./firebase-sync.js";
import {isLastDayOfMonthCairo, maybeAutoArchiveMonth, uploadWorkbookToDrive} from "./drive-archive.js";

const $ = id => document.getElementById(id);
const format = new Intl.NumberFormat("ar-EG-u-nu-latn",{maximumFractionDigits:8});
const storageKey = "kbs-production-v1";
const now = new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Cairo",day:"numeric",month:"numeric",year:"numeric"}).formatToParts();
const today = Object.fromEntries(now.map(({type,value}) => [type,Number(value)]));
let month = today.month, year = today.year, editing = null;
let selectedDays = new Set(), selectedShifts = new Set(), previousSelection = null;
let workdays = [], dayChoices = new Map(), shiftChoices = new Map();
let exportUrl = "";
let data = {};
try { data = migrateProductCodes(JSON.parse(localStorage.getItem(storageKey)) || {}); } catch {
  $("status").textContent = "تعذّر قراءة السجلات المحفوظة في المتصفح.";
}
const monthKey = () => year + "-" + String(month).padStart(2,"0");
const entries = () => data[monthKey()] || [];
const balances = () => data._balances?.[monthKey()] || {};
const undoEntry = () => data._undo?.[monthKey()];
const productFor = code => products.find(item => item.code === code);
const equipKeys = row => [row.mixer,row.machine].filter(Boolean);
const option = (select, value, label) => select.add(new Option(label,value));
const icon = name => '<svg aria-hidden="true"><use href="#' + name + '"/></svg>';
const shiftName = shift => "وردية " + (shift + 1);
const selected = choices => [...choices].sort((a,b) => a-b);
const shortDays = ["أحد","اثنين","ثلاثاء","أربعاء","خميس","جمعة","سبت"];
const balanceInputs = new Map();

months.forEach((name,index) => option($("month"),index+1,name));
$("productCount").textContent = products.length + " أصناف";
products.forEach(product => {
  option($("product"),product.code,product.name + " · " + product.code);
  const balanceLabel = document.createElement("label");
  const balanceName = document.createElement("span");
  balanceName.textContent = product.name + " ";
  const balanceCode = document.createElement("bdi");
  balanceCode.textContent = product.code;
  balanceName.append(balanceCode);
  const balanceInput = document.createElement("input");
  balanceInput.type = "number";
  balanceInput.min = "0";
  balanceInput.step = "any";
  balanceInput.dir = "ltr";
  balanceInput.inputMode = "decimal";
  balanceInput.placeholder = "كجم";
  balanceLabel.append(balanceName,balanceInput);
  $("balanceFields").append(balanceLabel);
  balanceInputs.set(product.code,balanceInput);
  const item = document.createElement("div");
  item.textContent = product.name + " ";
  const code = document.createElement("bdi");
  code.textContent = product.code;
  item.append(code);
  $("catalog").append(item);
});
for (const key of ["plasmec","promixon"]) option($("mixer"),key,equipment[key].name);
for (const key of ["krauss2","krauss1"]) option($("machine"),key,equipment[key].name);

function makeChoice(container, value, label, detail, fullLabel, disabled, onChange) {
  const choice = document.createElement("label");
  choice.className = disabled ? "choice holiday" : "choice";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = value;
  input.disabled = disabled;
  input.setAttribute("aria-label", fullLabel);
  const face = document.createElement("span");
  face.textContent = label;
  const note = document.createElement("small");
  note.textContent = detail;
  face.append(note);
  choice.append(input, face);
  container.append(choice);
  input.addEventListener("change", () => onChange(input.checked));
  return {choice,input,fullLabel};
}

function changeSelection(choices, value, checked) {
  if (editing) choices.clear();
  if (checked) choices.add(value);
  else choices.delete(value);
  showError("");
  paintSelection();
}

for (const [shift, weight] of shiftWeights.entries()) {
  const name = shiftName(shift);
  shiftChoices.set(shift, makeChoice($("shifts"),shift,name,weight + "٪",name,false,
    checked => changeSelection(selectedShifts,shift,checked)));
}

function occupiedSlots() {
  const keys = [$("mixer").value,$("machine").value].filter(Boolean);
  const byDay = new Map();
  for (const row of entries()) {
    if (row.id === editing) continue;
    const matching = equipKeys(row).filter(key => keys.includes(key));
    if (!matching.length) continue;
    if (!byDay.has(row.day)) byDay.set(row.day,[]);
    byDay.get(row.day).push({shift:row.shift, matching});
  }
  return byDay;
}

function conflictingDays(occupied) {
  return selected(selectedDays).filter(day => occupied.get(day)?.some(slot => selectedShifts.has(slot.shift)));
}

function paintSelection() {
  const occupied = occupiedSlots();
  const conflicts = new Set(conflictingDays(occupied));
  $("dayCount").textContent = selectedDays.size + " يوم محدد";
  $("shiftCount").textContent = selectedShifts.size + " وردية محددة";
  $("allDays").textContent = selectedDays.size === workdays.length ? "إلغاء تحديد الأيام" : "اختيار كل أيام العمل";
  $("allShifts").textContent = selectedShifts.size === shiftWeights.length ? "إلغاء تحديد الورديات" : "اختيار كل الورديات";
  for (const [day,{choice,input,fullLabel}] of dayChoices) {
    input.checked = selectedDays.has(day);
    choice.classList.toggle("booked",occupied.has(day));
    choice.classList.toggle("overlap",conflicts.has(day));
    const label = fullLabel + (occupied.has(day) ? "، فيه تسجيل للمعدة" : "");
    input.setAttribute("aria-label",label);
    choice.title = label;
  }
  for (const [shift,{input}] of shiftChoices) input.checked = selectedShifts.has(shift);

  $("availability").hidden = !occupied.size;
  $("availabilityTitle").textContent = "الأيام المسجّلة للمعدات المختارة (" + occupied.size + ")";
  $("occupiedDays").replaceChildren(...selected(occupied.keys()).map(day => {
    const line = document.createElement("div");
    const slots = occupied.get(day).sort((a,b) => a.shift-b.shift);
    line.textContent = day + " · " + slots.map(slot =>
      shiftName(slot.shift) + " (" + slot.matching.map(key => equipment[key].name).join("، ") + ")"
    ).join(" · ");
    return line;
  }));
  $("conflict").hidden = !conflicts.size;
  $("conflict").textContent = "الوردية والمعدة مسجلتان بالفعل في الأيام: " + [...conflicts].join("، ");
  $("excludeConflicts").hidden = editing !== null || !conflicts.size;
  paintSplit();
}

function paintSplit() {
  const shifts = selected(selectedShifts);
  const amounts = splitDailyQuantity(Number($("quantity").value),shifts);
  $("splitPreview").hidden = editing !== null || !amounts.length;
  $("splitPreview").replaceChildren(...amounts.map((amount,index) => {
    const chip = document.createElement("span");
    chip.textContent = shiftName(shifts[index]) + " · " + format.format(amount) + " كجم";
    return chip;
  }));
}

function render() {
  const records = entries();
  if (exportUrl) URL.revokeObjectURL(exportUrl);
  exportUrl = "";
  $("export").href = "#reports";
  exportNotice("");
  const undo = undoEntry();
  $("openDelete").disabled = !records.length;
  $("undo").disabled = !undo;
  $("undo").textContent = undo ? "تراجع عن " + undo.label : "تراجع عن آخر عملية";
  $("monthLabel").textContent = months[month - 1] + " " + year;
  $("total").textContent = format.format(records.reduce((sum, row) => sum + row.quantity,0));
  $("count").textContent = records.length;
  $("fridays").textContent = monthLength(year,month) - workdays.length;
  $("empty").hidden = records.length > 0;
  $("tableWrap").hidden = records.length === 0;
  $("rows").replaceChildren();
  for (const row of [...records].sort((a,b) => a.day-b.day || a.shift-b.shift)) {
    const tr = document.createElement("tr");
    for (const [main,sub] of [
      [row.day + " " + weekdays[weekday(year,month,row.day)], "وردية " + (row.shift+1)],
      [productFor(row.code).name, row.code],
      [equipKeys(row).map(key => equipment[key].name).join(" · "), ""],
      [format.format(row.quantity), ""],
    ]) {
      const td = tr.insertCell();
      td.textContent = main;
      if (sub) {
        const detail = document.createElement("small");
        detail.textContent = sub;
        td.append(detail);
      }
    }
    const controls = tr.insertCell();
    controls.innerHTML = '<div class="row-buttons"><button class="row-button" type="button" aria-label="تعديل السجل" title="تعديل السجل">' + icon("edit") + '</button><button class="row-button danger" type="button" aria-label="حذف السجل" title="حذف السجل">' + icon("trash") + '</button></div>';
    const [edit,remove] = controls.querySelectorAll("button");
    edit.addEventListener("click", () => editRow(row));
    remove.addEventListener("click", () => {
      if (persist(entries().filter(item => item.id !== row.id),"حذف السجل")) {
        if (editing === row.id) reset();
        render();
        $("status").textContent = "تم حذف السجل.";
      }
    });
    $("rows").append(tr);
  }
  paintSelection();
}

function showError(message) {
  $("error").textContent = message;
  $("error").hidden = !message;
}

function saveData(updated) {
  localStorage.setItem(storageKey,JSON.stringify(updated));
  data = updated;
}

function persist(records, action) {
  const key = monthKey();
  const history = {...data._undo};
  if (action) history[key] = {label:action,records:entries()};
  else delete history[key];
  const updated = {...data,[key]:records,_undo:history};
  try {
    saveData(updated);
    window.dispatchEvent(new CustomEvent("kbs:monthly-updated", {detail: {monthKey: key}}));
    syncMonthlyPlanChange(key, records, balances());
    return true;
  } catch {
    const message = "تعذّر حفظ السجل. تحقّق من إتاحة التخزين في المتصفح.";
    showError(message);
    $("status").textContent = message;
    return false;
  }
}

function renderBalances() {
  const current = balances();
  $("balanceMonth").textContent = months[month - 1] + " " + year;
  $("balanceStatus").textContent = "";
  for (const [code,input] of balanceInputs) input.value = current[code] ?? "";
}

$("balanceForm").addEventListener("submit",event => {
  event.preventDefault();
  const values = Object.fromEntries([...balanceInputs].filter(([,input]) => input.value !== "")
    .map(([code,input]) => [code,input.valueAsNumber]));
  try {
    const key = monthKey();
    saveData({...data,_balances:{...data._balances,[key]:values}});
    syncMonthlyBalances(key, values);
    render();
    $("balanceStatus").textContent = "تم حفظ الرصيد بالكيلو للشهر المحدد.";
  } catch {
    $("balanceStatus").textContent = "تعذّر حفظ الرصيد في المتصفح.";
  }
});

function reset() {
  if (previousSelection) {
    ({days:selectedDays, shifts:selectedShifts} = previousSelection);
    previousSelection = null;
  }
  editing = null;
  $("formTitle").textContent = "إضافة سجل إنتاج";
  $("save").querySelector("span").textContent = "إضافة السجل";
  $("cancel").hidden = true;
  $("allDays").hidden = false;
  $("allShifts").hidden = false;
  $("quantityLabel").textContent = "الكمية المنتجة لليوم الواحد (كجم)";
  $("quantity").step = "1";
  $("quantity").min = "1";
  $("quantity").inputMode = "numeric";
  $("splitHint").textContent = "تتكرر الكمية لكل يوم مختار، وتتوزع على الورديات المحددة. عند اختيار معداتَين تُسجّل الكمية لكلتيهما.";
  $("quantity").value = "";
  showError("");
  paintSelection();
}

function editRow(row) {
  if (!editing) previousSelection = {days:selectedDays,shifts:selectedShifts};
  editing = row.id;
  selectedDays = new Set([row.day]);
  selectedShifts = new Set([row.shift]);
  for (const key of ["mixer","machine","quantity"]) $(key).value = row[key];
  $("product").value = row.code;
  $("formTitle").textContent = "تعديل سجل إنتاج";
  $("save").querySelector("span").textContent = "حفظ التعديل";
  $("cancel").hidden = false;
  $("allDays").hidden = true;
  $("allShifts").hidden = true;
  $("quantityLabel").textContent = "كمية الوردية (كجم)";
  $("quantity").step = "any";
  $("quantity").min = "0";
  $("quantity").inputMode = "decimal";
  $("splitHint").textContent = "التعديل ينطبق على السجل المحدد فقط.";
  $("entry").scrollIntoView({behavior:"smooth",block:"nearest"});
  $("quantity").focus({preventScroll:true});
  showError("");
  paintSelection();
}

function changeMonth() {
  if (!$("year").validity.valid || !$("year").value) {
    $("year").value = year;
    return;
  }
  month = Number($("month").value);
  year = Number($("year").value);
  reset();
  $("days").replaceChildren();
  dayChoices.clear();
  workdays = [];
  for (let day=1;day<=monthLength(year,month);day++) {
    const index = weekday(year,month,day);
    const friday = index === 5;
    const name = day + " " + weekdays[index] + (friday ? " (عطلة)" : "");
    dayChoices.set(day,makeChoice($("days"),day,day,shortDays[index],name,friday,
      checked => changeSelection(selectedDays,day,checked)));
    if (!friday) workdays.push(day);
  }
  const defaultDay = year === today.year && month === today.month && workdays.includes(today.day) ? today.day : workdays[0];
  selectedDays = new Set([defaultDay]);
  selectedShifts = new Set(shiftWeights.keys());
  $("status").textContent = "";
  syncWatchMonth(monthKey());
  renderBalances();
  render();
  updateDriveArchiveStatus();
  checkAutoDriveArchive();
}

$("record").addEventListener("submit", event => {
  event.preventDefault();
  const fields = {code:$("product").value,mixer:$("mixer").value,machine:$("machine").value};
  const quantity = Number($("quantity").value);
  const days = selected(selectedDays);
  const shifts = selected(selectedShifts);
  if (!productFor(fields.code) || !days.length || !days.every(day => workdays.includes(day))) return showError("اختر صنفًا ويوم عمل واحدًا على الأقل.");
  if (!shifts.length) return showError("اختر وردية واحدة على الأقل.");
  if (!Number.isFinite(quantity) || quantity <= 0) return showError("أدخل كمية أكبر من صفر.");
  if (!equipKeys(fields).length) return showError("اختر خلاطًا أو ماكينة واحدة على الأقل.");
  const wasEditing = Boolean(editing);
  const amounts = wasEditing ? [quantity] : splitDailyQuantity(quantity,shifts);
  if (!amounts.length) return showError("أدخل كمية صحيحة بالكيلو لا تقل عن عدد الورديات المختارة.");
  if (conflictingDays(occupiedSlots()).length) return showError("راجع الأيام المتعارضة قبل الحفظ أو عدّل السجلات الموجودة.");
  const newRows = days.flatMap(day => shifts.map((shift,index) => ({
    ...fields, id:editing || crypto.randomUUID(), day, shift, quantity:amounts[index],
  })));
  if (!persist([...entries().filter(item => item.id !== editing),...newRows],wasEditing ? "التعديل" : "الإضافة")) return;
  reset();
  render();
  $("status").textContent = wasEditing ? "تم حفظ التعديل." : "تم تسجيل " + days.length + " يوم عمل بإجمالي " + format.format(quantity * days.length) + " كجم.";
});

const deleteInputs = () => [...$("deleteDays").querySelectorAll("input")];
function updateDeleteCount() {
  const inputs = deleteInputs();
  const count = inputs.filter(input => input.checked).length;
  $("deleteCount").textContent = count + " يوم محدد";
  $("confirmDelete").disabled = count === 0;
  $("allDelete").textContent = count === inputs.length ? "إلغاء تحديد الأيام" : "تحديد كل الأيام";
}
$("openDelete").addEventListener("click", () => {
  const dates = new Map();
  for (const {day} of entries()) dates.set(day,(dates.get(day) || 0) + 1);
  $("deleteDays").replaceChildren();
  for (const day of selected(dates.keys())) {
    const name = day + " " + weekdays[weekday(year,month,day)];
    makeChoice($("deleteDays"),day,day,dates.get(day) + " سجل",name,false,updateDeleteCount);
  }
  updateDeleteCount();
  $("deleteError").hidden = true;
  $("deleteDialog").showModal();
});
$("allDelete").addEventListener("click", () => {
  const inputs = deleteInputs();
  const selectAll = inputs.some(input => !input.checked);
  for (const input of inputs) input.checked = selectAll;
  updateDeleteCount();
});
$("cancelDelete").addEventListener("click", () => $("deleteDialog").close());
$("deleteForm").addEventListener("submit", event => {
  event.preventDefault();
  const dates = new Set(deleteInputs().filter(input => input.checked).map(input => Number(input.value)));
  if (!dates.size) return;
  const remaining = entries().filter(row => !dates.has(row.day));
  if (!persist(remaining,"حذف الأيام")) {
    $("deleteError").hidden = false;
    return;
  }
  if (editing && !remaining.some(row => row.id === editing)) reset();
  $("deleteDialog").close();
  render();
  $("status").textContent = "تم حذف سجلات " + dates.size + " يوم. تقدر ترجعها بزر التراجع.";
  $("undo").focus();
});
$("undo").addEventListener("click", () => {
  const undo = undoEntry();
  if (!undo || !persist(undo.records)) return;
  reset();
  render();
  $("status").textContent = "تم التراجع عن " + undo.label + ".";
});

const workbookType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const exportName = () => "KBS-production-" + monthKey() + ".xlsx";
function exportNotice(message) {
  $("exportStatus").textContent = message;
  $("exportStatus").hidden = !message;
}
$("export").addEventListener("click", event => {
  try {
    if (!exportUrl) {
      const workbook = new Blob([makeWorkbook(template,year,month,entries(),balances())],{type:workbookType});
      exportUrl = URL.createObjectURL(workbook);
    }
    const link = event.currentTarget;
    link.download = exportName();
    link.href = exportUrl;
    exportNotice("التقرير جاهز. لو التنزيل ما ظهرش، استخدم زر مشاركة الملف لو ظاهر أو افتح الصفحة في Chrome.");
  } catch {
    event.preventDefault();
    exportNotice("تعذّر تجهيز ملف Excel. جرّب إعادة تحميل الصفحة.");
  }
});
if (navigator.share && navigator.canShare?.({files:[new File([""],"report.xlsx",{type:workbookType})]})) {
  $("shareExport").hidden = false;
  $("shareExport").addEventListener("click", async () => {
    try {
      const file = new File([makeWorkbook(template,year,month,entries(),balances())],exportName(),{type:workbookType});
      await navigator.share({files:[file]});
      exportNotice("");
    } catch (error) {
      if (error.name !== "AbortError") exportNotice("تعذّرت مشاركة الملف. جرّب زر تصدير Excel.");
    }
  });
}
$("month").value = month;
$("year").value = year;
$("month").addEventListener("change",changeMonth);
$("year").addEventListener("change",changeMonth);
$("cancel").addEventListener("click",reset);
$("allDays").addEventListener("click", () => {
  selectedDays = new Set(selectedDays.size === workdays.length ? [] : workdays);
  showError("");
  paintSelection();
});
$("allShifts").addEventListener("click", () => {
  selectedShifts = new Set(selectedShifts.size === shiftWeights.length ? [] : shiftWeights.keys());
  showError("");
  paintSelection();
});
$("excludeConflicts").addEventListener("click", () => {
  for (const day of conflictingDays(occupiedSlots())) selectedDays.delete(day);
  showError("");
  paintSelection();
});
for (const key of ["mixer","machine"]) $(key).addEventListener("change", () => {
  showError("");
  paintSelection();
});
$("quantity").addEventListener("input",paintSplit);
window.addEventListener("storage", event => {
  if (event.key !== storageKey && event.key !== null) return;
  try { data = migrateProductCodes(JSON.parse(event.newValue) || {}); } catch { return; }
  if ($("deleteDialog").open) $("deleteDialog").close();
  if (editing && !entries().some(row => row.id === editing)) reset();
  renderBalances();
  render();
});
const driveStatusEl = $("driveArchiveStatus");
function updateDriveArchiveStatus() {
  if (!driveStatusEl) return;
  const meta = getMonthlyMeta(monthKey());
  const rowCount = entries().length;
  if (meta?.driveArchived) {
    const dt = meta.driveArchivedAt ? new Date(meta.driveArchivedAt).toLocaleDateString("ar-EG") : "";
    const base = dt ? `تم حفظ نسخة على Drive (${dt})` : "تم حفظ نسخة على Drive";
    driveStatusEl.textContent = rowCount === 0
      ? `${base} — تنبيه: لا توجد سجلات إنتاج مضافة لهذا الشهر حاليًا.`
      : `${base}.`;
  } else if (isLastDayOfMonthCairo(year, month) && rowCount > 0) {
    driveStatusEl.textContent = "اليوم آخر يوم في الشهر ولم تُحفظ نسخة على Drive بعد — اضغط «حفظ على Drive».";
  } else {
    driveStatusEl.textContent = "سيتم الحفظ التلقائي على Drive في آخر يوم بالشهر عند فتح الموقع.";
  }
}

async function performDriveSave(existingFileId = "") {
  const btn = $("saveDrive");
  if (!btn) return;
  btn.disabled = true;
  exportNotice("جارٍ رفع نسخة الخطة الشهرية إلى Google Drive...");
  try {
    const fileName = exportName();
    const rowCount = entries().length;
    const bytes = makeWorkbook(template, year, month, entries(), balances());
    const result = await uploadWorkbookToDrive({
      monthKey: monthKey(),
      fileName,
      bytes,
      existingFileId,
      interactive: true,
    });
    if (result) {
      exportNotice(
        rowCount === 0
          ? `تم حفظ الملف (${fileName}) على Google Drive — تنبيه: الملف فارغ لأنه لا توجد سجلات إنتاج مضافة لهذا الشهر بعد.`
          : `تم حفظ الملف (${fileName}) في مجلد KBS Production Reports على Google Drive.`,
      );
      updateDriveArchiveStatus();
    }
  } catch (error) {
    exportNotice(error?.status === 401 ? error.message : "تعذّر الحفظ على Google Drive. تأكّد من تسجيل الدخول بـ Google وإعادة المحاولة.");
  } finally {
    btn.disabled = false;
  }
}

$("saveDrive")?.addEventListener("click", () => {
  const meta = getMonthlyMeta(monthKey());
  if (meta?.driveArchived && meta?.driveFileId) {
    $("driveOverwriteText").textContent = `توجد نسخة محفوظة مسبقًا لملف ${exportName()} على Google Drive. هل تريد استبدالها بالبيانات الحالية؟`;
    $("driveOverwriteDialog").showModal();
    return;
  }
  performDriveSave("");
});

$("cancelDriveOverwrite")?.addEventListener("click", () => $("driveOverwriteDialog").close());
$("driveOverwriteForm")?.addEventListener("submit", event => {
  event.preventDefault();
  $("driveOverwriteDialog").close();
  const meta = getMonthlyMeta(monthKey());
  performDriveSave(meta?.driveFileId || "");
});

function checkAutoDriveArchive() {
  maybeAutoArchiveMonth({
    year,
    month,
    monthKey: monthKey(),
    records: entries(),
    buildBytes: () => makeWorkbook(template, year, month, entries(), balances()),
    onStatus: msg => {
      if (driveStatusEl) driveStatusEl.textContent = msg;
      exportNotice(msg);
    },
  });
}

window.addEventListener("kbs:cloud-sync", event => {
  const type = event.detail?.type;
  if (type === "monthly-records" || type === "monthly-meta") {
    try { data = migrateProductCodes(JSON.parse(localStorage.getItem(storageKey)) || {}); } catch { return; }
    if (editing && !entries().some(row => row.id === editing)) reset();
    renderBalances();
    render();
    updateDriveArchiveStatus();
    checkAutoDriveArchive();
  }
  if (type === "drive-token" || type === "auth") {
    updateDriveArchiveStatus();
    checkAutoDriveArchive();
  }
});
changeMonth();
