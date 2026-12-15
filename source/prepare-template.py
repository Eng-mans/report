"""Package the original workbook parts for lossless browser-side export."""
import base64
import json
import re
import sys
from itertools import count
from pathlib import Path
from zipfile import ZipFile

SHEET = "xl/worksheets/sheet1.xml"
STRINGS = "xl/sharedStrings.xml"
CELLS = re.compile(r'<c r="([A-Z]+)(\d+)"([^>]*?)(?:/>|>(.*?)</c>)', re.S)


def clear_production_value(match):
    column, row, attributes, value = match.groups()
    if value is None:
        return match.group()
    if 24 <= int(row) <= 54 or not re.search(r'\bt="s"', attributes):
        attributes = re.sub(r' t="[^"]+"', "", attributes)
        return f'<c r="{column}{row}"{attributes}/>'
    return match.group()


with ZipFile(sys.argv[1]) as source:
    parts = {entry: source.read(entry) for entry in source.namelist()}

sheet = CELLS.sub(clear_production_value, parts[SHEET].decode())
sheet = re.sub(r'<sheetView\s[^>]*>', '<sheetView rightToLeft="1" tabSelected="1" view="normal" topLeftCell="A1" zoomScale="85" workbookViewId="0">', sheet)
sheet = re.sub(r'<selection[^>]*/>', '<selection activeCell="A1" sqref="A1"/>', sheet, count=1)
# Extend the product summary into the existing blank row without moving the daily grid.
summary_row = re.search(r'<row r="13"[^>]*>.*?</row>', sheet, re.S).group()
summary_row = re.sub(r'\br="([A-Z]*)13"', r'r="\g<1>14"', summary_row)
sheet = re.sub(r'<row r="14"[^>]*>.*?</row>', summary_row, sheet, count=1, flags=re.S)
extra_merges = ['I14:M14', 'N14:O14', 'T14:U14']
sheet = re.sub(r'<mergeCells count="(\d+)">',
               lambda match: f'<mergeCells count="{int(match[1]) + len(extra_merges)}">', sheet)
sheet = sheet.replace('</mergeCells>', ''.join(f'<mergeCell ref="{ref}"/>' for ref in extra_merges) + '</mergeCells>')
parts[SHEET] = sheet.encode()
parts["xl/workbook.xml"] = parts["xl/workbook.xml"].replace(b"$D$19:$AO$60", b"$D$7:$AO$60")
references = [
    int(match[1]) for match in re.finditer(r'<c\b[^>]* t="s"[^>]*><v>(\d+)</v></c>', sheet)
]
used = set(references)
strings = parts[STRINGS].decode()
indices = count()


def retain_used_string(match):
    return match.group() if next(indices) in used else "<si><t></t></si>"


strings = re.sub(r'<si>.*?</si>', retain_used_string, strings, flags=re.S)
parts[STRINGS] = re.sub(r'\bcount="\d+"', f'count="{len(references)}"', strings, count=1).encode()
encoded = {entry: base64.b64encode(contents).decode("ascii") for entry, contents in parts.items()}
Path(__file__).with_name("web").joinpath("report-template.js").write_text(
    "export default " + json.dumps(encoded, separators=(",", ":")) + ";\n", encoding="utf-8"
)
