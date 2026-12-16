/**
 * CSV as spreadsheets write it: quoted fields with "" for a quote, commas and line breaks inside quotes,
 * CRLF or LF line ends, and the byte-order mark Excel puts first. Excel in some locales separates with `;`
 * and some tools use tabs: the separator is whichever of the three the first line uses most.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const sep = detectSeparator(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
      continue;
    }
    if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function detectSeparator(src: string): string {
  let firstLine = "";
  let quoted = false;
  for (const ch of src) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    if (!quoted) firstLine += ch;
  }
  const count = (c: string) => firstLine.split(c).length - 1;
  const best = [",", ";", "\t"].map((c) => [c, count(c)] as const).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : ",";
}

/** A cell a spreadsheet would run as a formula (`=`, `+`, `-`, `@`) gets a leading `'` so it stays text. */
function safeCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  const text = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Rows to CSV text (CRLF line ends, which every spreadsheet reads). */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return rows.map((r) => r.map(safeCell).join(",")).join("\r\n") + "\r\n";
}

/**
 * A CSV file's text: UTF-8 when the bytes are valid UTF-8 (a BOM is dropped), else Windows-1252, which is what
 * Excel's plain "CSV" save writes on Windows ("·" and "é" as single bytes).
 */
export function decodeCsv(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
