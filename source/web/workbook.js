export const products = [
  {code:"CFM000314",name:"حبيبات وصلات بيضاء عراق"},
  {code:"CFM000304",name:"حبيبات أبيض سوبر"},
  {code:"CFM000310",name:"حبيبات وصلات رمادى ك ابيض"},
  {code:"CFM000301",name:"حبيبات PVC طري 40"},
  {code:"CFM000311",name:"حبيبات أسود ضغط"},
  {code:"CFM000315",name:"حبيبات وصلات أبيض بلس"},
];
export const normalizeProductCode = code => code === "CFM000309" ? "CFM000314" : code;

export function migrateProductCodes(data) {
  const recordLists = Object.values(data).filter(Array.isArray);
  for (const undo of Object.values(data._undo || {})) recordLists.push(undo.records || []);
  for (const records of recordLists) {
    for (const record of records) record.code = normalizeProductCode(record.code);
  }
  for (const balances of Object.values(data._balances || {})) {
    if (Object.hasOwn(balances,"CFM000309")) {
      balances.CFM000314 ??= balances.CFM000309;
      delete balances.CFM000309;
    }
  }
  return data;
}
export const equipment = {
  plasmec:{name:"خلاط بلازميك",column:6},
  krauss2:{name:"كراوس 2",column:15},
  promixon:{name:"خلاط برومكسون",column:24},
  krauss1:{name:"كراوس 1",column:33},
};
export const months = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
export const weekdays = ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
export const monthLength = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const weekday = (year, month, day) => new Date(Date.UTC(year, month - 1, day)).getUTCDay();

const columnName = (col) => col <= 26 ? String.fromCharCode(64 + col) : "A" + String.fromCharCode(64 + col - 26);
const escapeXml = (value) => value.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const numeric = (value) => String(Number(value.toPrecision(15)));
const sheetPart = "xl/worksheets/sheet1.xml";

function writeWorksheet(xml, year, month, entries, balances, stringIndex) {
  const stylesByRow = new Map();
  for (const [,address,style] of xml.matchAll(/<c r="([A-Z]+(?:24|29))"(?: s="(\d+)")?/g)) {
    stylesByRow.set(address, style);
  }
  const data = new Map();
  const worksheetTitle = "خطة تشغيل شهرية لقسم خلط الوصلات - شهر " + months[month - 1];
  for (const address of ["F19","X19"]) data.set(address, worksheetTitle);
  const weeks = products.map(() => [0,0,0,0,0]);
  const days = monthLength(year, month);
  for (let day=1; day<=days; day++) {
    const row = day + 23;
    data.set("D" + row, Date.UTC(year, month-1, day) / 86400000 + 25569);
    data.set("E" + row, weekdays[weekday(year,month,day)]);
  }
  for (const entry of entries) {
    const code = normalizeProductCode(entry.code);
    const productIndex = products.findIndex(product => product.code === code);
    const row = entry.day + 23;
    // The template weeks run from Saturday through Friday.
    const weekIndex = Math.min(4, Math.floor((entry.day - 1 + (weekday(year,month,1) + 1) % 7) / 7));
    weeks[productIndex][weekIndex] += entry.quantity;
    for (const key of [entry.mixer,entry.machine].filter(Boolean)) {
      const column = equipment[key].column + entry.shift * 3;
      data.set(columnName(column) + row, products[productIndex].name);
      data.set(columnName(column + 1) + row, code);
      data.set(columnName(column + 2) + row, entry.quantity);
    }
  }
  weeks.forEach((amounts, index) => {
    const row = index + 9;
    data.set("H" + row,products[index].code);
    data.set("I" + row,products[index].name);
    const balance = balances[products[index].code] ?? (index === 0 ? balances.CFM000309 : undefined);
    if (typeof balance === "number" && Number.isFinite(balance)) data.set("N" + row, balance);
    data.set("P" + row, amounts.reduce((sum,amount) => sum + amount, 0));
    ["Q","R","S","T","V"].forEach((column, week) => data.set(column + row, amounts[week]));
  });

  return xml.replace(/<c r="(([A-Z]+)(\d+))"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    (original, address, column, rowText, attributes) => {
      const row = Number(rowText);
      const daily = row >= 24 && row <= 54 && (column.length === 1 ? column >= "D" : column <= "AO");
      if (!daily && !data.has(address)) return original;
      let style = / s="(\d+)"/.exec(attributes)?.[1];
      if (daily) {
        const friday = row - 23 <= days && weekday(year,month,row-23) === 5;
        const originalFriday = [29,36,43,50].includes(row);
        if (friday !== originalFriday || (row === 54 && days === 31)) {
          style = stylesByRow.get(column + (friday ? 29 : 24));
        }
      }
      const value = data.get(address);
      if (daily && typeof value === "number" && column !== "D") {
        // The last Krauss 1 quantity cells inherit a date format in the template.
        if (style === "37") style = "36";
        if (style === "79" && !Number.isInteger(value)) style = "10";
      }
      const start = '<c r="' + address + '"' + (style ? ' s="' + style + '"' : "");
      if (typeof value === "number") return start + "><v>" + numeric(value) + "</v></c>";
      if (typeof value === "string") return start + ' t="s"><v>' + stringIndex(value) + "</v></c>";
      return start + "/>";
    });
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const crcTable = Uint32Array.from({length:256}, (_, index) => {
  let result = index;
  for (let bit=0; bit<8; bit++) result = (result >>> 1) ^ ((result & 1) ? 0xedb88320 : 0);
  return result;
});
function crc32(bytes) {
  let result = 0xffffffff;
  for (const byte of bytes) result = (result >>> 8) ^ crcTable[(result ^ byte) & 255];
  return (result ^ 0xffffffff) >>> 0;
}

export function zipParts(parts) {
  const locals = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [path, bytes] of Object.entries(parts)) {
    const name = encoder.encode(path);
    const crc = crc32(bytes);
    const local = new Uint8Array(30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const localView = new DataView(local.buffer);
    const centralView = new DataView(central.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(12, 33, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, bytes.length, true);
    localView.setUint32(22, bytes.length, true);
    localView.setUint16(26, name.length, true);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(14, 33, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, bytes.length, true);
    centralView.setUint32(24, bytes.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    local.set(name, 30);
    central.set(name, 46);
    locals.push(local, bytes);
    directory.push(central);
    offset += local.length + bytes.length;
    directorySize += central.length;
  }
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, directory.length, true);
  endView.setUint16(10, directory.length, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);
  const result = new Uint8Array(offset + directorySize + end.length);
  let position = 0;
  for (const part of [...locals,...directory,end]) {
    result.set(part, position);
    position += part.length;
  }
  return result;
}

export function makeWorkbook(template, year, month, entries, balances = {}) {
  const parts = Object.fromEntries(Object.entries(template).map(([name, value]) =>
    [name, Uint8Array.from(atob(value), char => char.charCodeAt(0))]));
  const stringPart = "xl/sharedStrings.xml";
  const strings = decoder.decode(parts[stringPart]);
  const originalCount = [...strings.matchAll(/<si>/g)].length;
  const newStrings = new Map();
  const sheet = writeWorksheet(decoder.decode(parts[sheetPart]),year,month,entries,balances,value => {
    if (!newStrings.has(value)) newStrings.set(value,originalCount + newStrings.size);
    return newStrings.get(value);
  });
  const items = [...newStrings.keys()].map(value => "<si><t>" + escapeXml(value) + "</t></si>").join("");
  const referenceCount = [...sheet.matchAll(/<c\b[^>]* t="s"/g)].length;
  parts[sheetPart] = encoder.encode(sheet);
  parts[stringPart] = encoder.encode(strings.replace(/\bcount="\d+"/,'count="' + referenceCount + '"')
    .replace(/\buniqueCount="\d+"/,'uniqueCount="' + (originalCount + newStrings.size) + '"')
    .replace("</sst>",items + "</sst>"));
  return zipParts(parts);
}
