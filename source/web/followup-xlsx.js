import {zipParts, months} from "./workbook.js";
import {FORM_META, buildSheetRows} from "./followup-data.js";
import {companyLogoBytes} from "./pd03f05-logo.js";

const encoder = new TextEncoder();

const escapeXml = value =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const numeric = value => String(Number(Number(value).toPrecision(15)));

const excelDateSerial = (year, month, day) => Date.UTC(year, month - 1, day) / 86400000 + 25569;

const base64ToBytes = b64 => Uint8Array.from(atob(b64), ch => ch.charCodeAt(0));

/**
 * Style indices in xl/styles.xml:
 * 0: default
 * 1: top metadata text (right aligned, 9.5pt bold)
 * 2: form title (center, 13pt bold)
 * 3: form code PD-03-F-05 (center, 13pt bold, Arial)
 * 4: month banner (right aligned, 11pt bold, outer border)
 * 5: line/machine banner (center, 11pt bold, outer border)
 * 6: column header (center, 10pt bold, wrap, fill #CFE2F3, bordered)
 * 7: data text center (white)
 * 8: data text center (gray #E6E6E6)
 * 9: data date dd/mm/yyyy (white)
 * 10: data date dd/mm/yyyy (gray)
 * 11: data text right wrap (white) - product name & fault reason
 * 12: data text right wrap (gray)
 * 13: data number #,##0.## (white)
 * 14: data number #,##0.## (gray)
 * 15: data percent 0.0% (white)
 * 16: data percent 0.0% (gray)
 * 17: data hours 0.## (white, medium left/right borders matching PDF)
 * 18: data hours 0.## (gray, medium left/right borders matching PDF)
 * 19: footer signature (center, 11pt bold)
 * 20: data code center LTR (white)
 * 21: data code center LTR (gray)
 * 22: column header hours (same as 6 with medium left/right borders)
 */
function buildStylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="dd/mm/yyyy"/>
    <numFmt numFmtId="165" formatCode="#,##0.##"/>
    <numFmt numFmtId="166" formatCode="0.##"/>
  </numFmts>
  <fonts count="6">
    <font><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font>
    <font><b/><sz val="9.5"/><color rgb="FF000000"/><name val="Arial"/></font>
    <font><b/><sz val="13"/><color rgb="FF000000"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FF000000"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font>
    <font><sz val="9.5"/><color rgb="FF000000"/><name val="Arial"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFCFE2F3"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE6E6E6"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="6">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="medium"><color rgb="FF000000"/></left>
      <right style="medium"><color rgb="FF000000"/></right>
      <top style="medium"><color rgb="FF000000"/></top>
      <bottom style="thin"><color rgb="FF000000"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="medium"><color rgb="FF000000"/></left>
      <right style="medium"><color rgb="FF000000"/></right>
      <top style="thin"><color rgb="FF000000"/></top>
      <bottom style="medium"><color rgb="FF000000"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF000000"/></left>
      <right style="thin"><color rgb="FF000000"/></right>
      <top style="medium"><color rgb="FF000000"/></top>
      <bottom style="medium"><color rgb="FF000000"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FF000000"/></left>
      <right style="thin"><color rgb="FF000000"/></right>
      <top style="thin"><color rgb="FF000000"/></top>
      <bottom style="thin"><color rgb="FF000000"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="medium"><color rgb="FF000000"/></left>
      <right style="medium"><color rgb="FF000000"/></right>
      <top style="thin"><color rgb="FF000000"/></top>
      <bottom style="thin"><color rgb="FF000000"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="23">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2" indent="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="4" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="5" fillId="3" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="164" fontId="5" fillId="0" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="5" fillId="3" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="4" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="5" fillId="3" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1" readingOrder="2"/></xf>
    <xf numFmtId="165" fontId="5" fillId="0" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="5" fillId="3" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="10" fontId="5" fillId="0" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="10" fontId="5" fillId="3" borderId="4" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="166" fontId="5" fillId="0" borderId="5" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="166" fontId="5" fillId="3" borderId="5" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="5" fillId="0" borderId="4" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="3" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="2" borderId="5" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

function buildDrawingXml() {
  // Anchored over visual top-left block (cols H-I, rows 1-4 in RTL sheet)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <xdr:twoCellAnchor editAs="oneCell">
    <xdr:from><xdr:col>7</xdr:col><xdr:colOff>120000</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>60000</xdr:rowOff></xdr:from>
    <xdr:to><xdr:col>8</xdr:col><xdr:colOff>1650000</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>95000</xdr:rowOff></xdr:to>
    <xdr:pic>
      <xdr:nvPicPr>
        <xdr:cNvPr id="2" name="Alamal Alsharif Logo"/>
        <xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>
      </xdr:nvPicPr>
      <xdr:blipFill>
        <a:blip r:embed="rId1"/>
        <a:stretch><a:fillRect/></a:stretch>
      </xdr:blipFill>
      <xdr:spPr>
        <a:xfrm><a:off x="0" y="0"/><a:ext cx="1950000" cy="500000"/></a:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      </xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
</xdr:wsDr>`;
}

export function makeFollowupWorkbook({year, month, target, records, engineerName = ""}) {
  const stringList = [];
  const stringMap = new Map();
  let refCount = 0;

  const strCell = (ref, style, value) => {
    const text = String(value ?? "");
    if (!text) return `<c r="${ref}" s="${style}"/>`;
    if (!stringMap.has(text)) {
      stringMap.set(text, stringList.length);
      stringList.push(text);
    }
    refCount++;
    return `<c r="${ref}" s="${style}" t="s"><v>${stringMap.get(text)}</v></c>`;
  };

  const numCell = (ref, style, value) => {
    if (value === null || value === undefined || value === "" || !Number.isFinite(Number(value))) {
      return `<c r="${ref}" s="${style}"/>`;
    }
    return `<c r="${ref}" s="${style}"><v>${numeric(value)}</v></c>`;
  };

  const formulaCell = (ref, style, formula, cachedValue) => {
    const valTag = typeof cachedValue === "number" && Number.isFinite(cachedValue)
      ? `<v>${numeric(cachedValue)}</v>`
      : `<v></v>`;
    return `<c r="${ref}" s="${style}"><f>${formula}</f>${valTag}</c>`;
  };

  const sheetRows = buildSheetRows(year, month, records);
  const rowsXml = [];
  const merges = [
    "A1:B1", "A2:B2", "A3:B3", "A4:B4",
    "C1:G2", "C3:G4",
    "H1:I4",
    "A5:I5",
    "A6:I6",
  ];

  // Rows 1-4: official PD-03-F-05 document header
  rowsXml.push(`<row r="1" ht="18" customHeight="1">${strCell("A1", 1, "الإصدار # " + FORM_META.issueNumber)}<c r="B1" s="1"/>${strCell("C1", 2, FORM_META.title)}<c r="D1" s="2"/><c r="E1" s="2"/><c r="F1" s="2"/><c r="G1" s="2"/><c r="H1" s="0"/><c r="I1" s="0"/></row>`);
  rowsXml.push(`<row r="2" ht="18" customHeight="1">${strCell("A2", 1, "تاريخ الإصدار: " + FORM_META.issueDate)}<c r="B2" s="1"/><c r="C2" s="2"/><c r="D2" s="2"/><c r="E2" s="2"/><c r="F2" s="2"/><c r="G2" s="2"/><c r="H2" s="0"/><c r="I2" s="0"/></row>`);
  rowsXml.push(`<row r="3" ht="18" customHeight="1">${strCell("A3", 1, "التعديل # " + FORM_META.revisionNumber)}<c r="B3" s="1"/>${strCell("C3", 3, FORM_META.code)}<c r="D3" s="3"/><c r="E3" s="3"/><c r="F3" s="3"/><c r="G3" s="3"/><c r="H3" s="0"/><c r="I3" s="0"/></row>`);
  rowsXml.push(`<row r="4" ht="18" customHeight="1">${strCell("A4", 1, "تاريخ التعديل: " + FORM_META.revisionDate)}<c r="B4" s="1"/><c r="C4" s="3"/><c r="D4" s="3"/><c r="E4" s="3"/><c r="F4" s="3"/><c r="G4" s="3"/><c r="H4" s="0"/><c r="I4" s="0"/></row>`);

  // Row 5: month header
  rowsXml.push(`<row r="5" ht="24" customHeight="1">${strCell("A5", 4, `شهر : ${months[month - 1]} ${year}`)}${["B","C","D","E","F","G","H","I"].map(c => `<c r="${c}5" s="4"/>`).join("")}</row>`);

  // Row 6: line / machine header
  rowsXml.push(`<row r="6" ht="24" customHeight="1">${strCell("A6", 5, target.sheetLabel)}${["B","C","D","E","F","G","H","I"].map(c => `<c r="${c}6" s="5"/>`).join("")}</row>`);

  // Row 7: column headers
  const headers = [
    ["A7", 6, "اليوم"],
    ["B7", 6, "التاريخ"],
    ["C7", 6, "اسم الصنف"],
    ["D7", 6, "كود الصنف"],
    ["E7", 6, "الأنتاج المخطط"],
    ["F7", 6, "الأنتاج الفعلى"],
    ["G7", 6, "نسبة التحقق"],
    ["H7", 22, "ساعات الأعطال"],
    ["I7", 6, "سبب العطل"],
  ];
  rowsXml.push(`<row r="7" ht="30" customHeight="1">${headers.map(([ref, s, label]) => strCell(ref, s, label)).join("")}</row>`);

  // Data rows (8+)
  sheetRows.forEach((item, index) => {
    const r = 8 + index;
    const gray = item.isFriday;
    const sText = gray ? 8 : 7;
    const sDate = gray ? 10 : 9;
    const sWrap = gray ? 12 : 11;
    const sCode = gray ? 21 : 20;
    const sNum = gray ? 14 : 13;
    const sPct = gray ? 16 : 15;
    const sHrs = gray ? 18 : 17;
    const formula = `IF(AND(ISNUMBER(E${r}),E${r}&gt;0,ISNUMBER(F${r})),F${r}/E${r},"")`;
    rowsXml.push(
      `<row r="${r}" ht="20" customHeight="1">` +
      strCell("A" + r, sText, item.dayName) +
      numCell("B" + r, sDate, excelDateSerial(year, month, item.day)) +
      strCell("C" + r, sWrap, item.productName) +
      strCell("D" + r, sCode, item.code) +
      numCell("E" + r, sNum, item.planned) +
      numCell("F" + r, sNum, item.actual) +
      formulaCell("G" + r, sPct, formula, item.ratio) +
      numCell("H" + r, sHrs, item.downtimeHours) +
      strCell("I" + r, sWrap, item.faultText) +
      `</row>`
    );
  });

  // Footer signature rows matching PD-03-F-05
  const lastDataRow = 7 + sheetRows.length;
  const spacerRow = lastDataRow + 1;
  const sigRoleRow = lastDataRow + 2;
  const sigNameRow = lastDataRow + 3;
  merges.push(`A${sigRoleRow}:C${sigRoleRow}`, `A${sigNameRow}:C${sigNameRow}`);

  rowsXml.push(`<row r="${spacerRow}" ht="12" customHeight="1"/>`);
  rowsXml.push(`<row r="${sigRoleRow}" ht="22" customHeight="1">${strCell("A" + sigRoleRow, 19, FORM_META.roleTitle)}<c r="B${sigRoleRow}" s="19"/><c r="C${sigRoleRow}" s="19"/></row>`);
  const engLine = engineerName.trim() ? `مهندس/ ${engineerName.trim()}` : "مهندس/";
  rowsXml.push(`<row r="${sigNameRow}" ht="22" customHeight="1">${strCell("A" + sigNameRow, 19, engLine)}<c r="B${sigNameRow}" s="19"/><c r="C${sigNameRow}" s="19"/></row>`);

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
           xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <dimension ref="A1:I${sigNameRow}"/>
  <sheetViews>
    <sheetView rightToLeft="1" workbookViewId="0"/>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>
    <col min="1" max="1" width="11" customWidth="1"/>
    <col min="2" max="2" width="12.5" customWidth="1"/>
    <col min="3" max="3" width="23" customWidth="1"/>
    <col min="4" max="4" width="13.5" customWidth="1"/>
    <col min="5" max="5" width="12" customWidth="1"/>
    <col min="6" max="6" width="12" customWidth="1"/>
    <col min="7" max="7" width="12" customWidth="1"/>
    <col min="8" max="8" width="11.5" customWidth="1"/>
    <col min="9" max="9" width="32" customWidth="1"/>
  </cols>
  <sheetData>${rowsXml.join("")}</sheetData>
  <mergeCells count="${merges.length}">${merges.map(ref => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>
  <printOptions horizontalCentered="1"/>
  <pageMargins left="0.25" right="0.25" top="0.3" bottom="0.3" header="0.15" footer="0.15"/>
  <pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="1"/>
  <drawing r:id="rId1"/>
</worksheet>`;

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${refCount}" uniqueCount="${stringList.length}">
${stringList.map(value => `<si><t xml:space="preserve">${escapeXml(value)}</t></si>`).join("")}
</sst>`;

  const sheetTitle = "PD-03-F-05";
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${sheetTitle}" sheetId="1" r:id="rId1"/></sheets>
  <definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">'${sheetTitle}'!$A$1:$I$${sigNameRow}</definedName></definedNames>
</workbook>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  <Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;

  const sheetRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
</Relationships>`;

  const drawingRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.jpeg"/>
</Relationships>`;

  return zipParts({
    "[Content_Types].xml": encoder.encode(contentTypesXml),
    "_rels/.rels": encoder.encode(rootRelsXml),
    "xl/workbook.xml": encoder.encode(workbookXml),
    "xl/_rels/workbook.xml.rels": encoder.encode(workbookRelsXml),
    "xl/styles.xml": encoder.encode(buildStylesXml()),
    "xl/sharedStrings.xml": encoder.encode(sharedStringsXml),
    "xl/worksheets/sheet1.xml": encoder.encode(sheetXml),
    "xl/worksheets/_rels/sheet1.xml.rels": encoder.encode(sheetRelsXml),
    "xl/drawings/drawing1.xml": encoder.encode(buildDrawingXml()),
    "xl/drawings/_rels/drawing1.xml.rels": encoder.encode(drawingRelsXml),
    "xl/media/image1.jpeg": base64ToBytes(companyLogoBytes),
  });
}
