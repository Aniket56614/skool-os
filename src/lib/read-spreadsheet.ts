import Papa from "papaparse";

/**
 * Reads an uploaded .csv or .xlsx (first sheet) into header + records, so every importer
 * accepts our own Excel exports and templates as well as files re-saved from Excel or Sheets.
 * Date cells come back as YYYY-MM-DD; every other value as its plain text.
 */
export async function readSpreadsheet(
  file: File,
  mapHeader: (header: string) => string = (h) => h.trim()
): Promise<{ headers: string[]; records: Record<string, string>[]; errors: string[] }> {
  let grid: string[][];
  const errors: string[] = [];

  if (/\.xlsx$/i.test(file.name)) {
    try {
      grid = await readXlsx(new Uint8Array(await file.arrayBuffer()));
    } catch {
      return { headers: [], records: [], errors: ["Couldn't read this Excel file. Save it as .xlsx or .csv and try again."] };
    }
  } else {
    const parsed = Papa.parse<string[]>((await file.text()).replace(/^﻿/, ""), { skipEmptyLines: "greedy" });
    grid = parsed.data;
    errors.push(...parsed.errors.map((e) => `Row ${(e.row ?? 0) + 1}: ${e.message}`));
  }

  const [headerRow = [], ...body] = grid;
  const headers = headerRow.map((h) => mapHeader(h ?? ""));
  const records = body
    .filter((row) => row.some((v) => (v ?? "").trim() !== ""))
    .map((row) => Object.fromEntries(headers.map((h, i) => [h, (row[i] ?? "").trim()])));
  return { headers, records, errors };
}

// --- .xlsx ------------------------------------------------------------------------------------

async function unzip(bytes: Uint8Array): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (eocd >= 0 && view.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Not a zip file");

  const dec = new TextDecoder();
  const files = new Map<string, string>();
  const count = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  for (let i = 0; i < count; i++) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    if (!/\.(xml|rels)$/.test(name)) continue;

    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.slice(start, start + size);
    if (method === 0) files.set(name, dec.decode(raw));
    else if (method === 8) {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      files.set(name, await new Response(stream).text());
    }
  }
  return files;
}

const unescapeXml = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

/** Concatenated text of every <t> in a fragment (handles rich-text runs). */
const textOf = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescapeXml(m[1])).join("");

const attr = (attrs: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];

function colIndex(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + ch.charCodeAt(0) - 64;
  return n - 1;
}

/** Style indexes whose number format is a date. */
function dateStyles(stylesXml: string | undefined): Set<number> {
  const out = new Set<number>();
  if (!stylesXml) return out;
  const custom = new Map<number, string>();
  for (const m of stylesXml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    custom.set(Number(attr(m[1], "numFmtId")), unescapeXml(attr(m[1], "formatCode") ?? ""));
  }
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? "";
  [...xfs.matchAll(/<xf\b([^>]*)/g)].forEach((m, i) => {
    const id = Number(attr(m[1], "numFmtId") ?? 0);
    const code = (custom.get(id) ?? "").replace(/"[^"]*"|\[[^\]]*\]/g, "");
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || /[dy]/i.test(code)) out.add(i);
  });
  return out;
}

function serialToIso(serial: number): string {
  return new Date(Math.round((serial - 25_569) * 86_400_000)).toISOString().slice(0, 10);
}

/** First worksheet of an .xlsx as rows of strings. */
export async function readXlsx(bytes: Uint8Array): Promise<string[][]> {
  const [first] = await readXlsxSheets(bytes);
  if (!first) throw new Error("No worksheet");
  return first.rows;
}

/** Every worksheet of an .xlsx, in workbook order, as rows of strings. */
export async function readXlsxSheets(bytes: Uint8Array): Promise<{ name: string; rows: string[][] }[]> {
  const files = await unzip(bytes);
  const rels = files.get("xl/_rels/workbook.xml.rels") ?? "";
  const shared = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const dates = dateStyles(files.get("xl/styles.xml"));

  const sheets: { name: string; rows: string[][] }[] = [];
  const entries = [...(files.get("xl/workbook.xml") ?? "").matchAll(/<sheet\b([^>]*)\/?>/g)];
  for (const [i, entry] of entries.entries()) {
    const rid = attr(entry[1], "r:id");
    const target = rid
      ? new RegExp(`<Relationship\\b[^>]*Id="${rid}"[^>]*Target="([^"]+)"|<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(rels)
      : null;
    const path = (target?.[1] ?? target?.[2] ?? `worksheets/sheet${i + 1}.xml`).replace(/^\/?(xl\/)?/, "xl/");
    const xml = files.get(path);
    if (xml) sheets.push({ name: unescapeXml(attr(entry[1], "name") ?? `Sheet${i + 1}`), rows: sheetRows(xml, shared, dates) });
  }
  if (sheets.length === 0 && files.get("xl/worksheets/sheet1.xml")) {
    sheets.push({ name: "Sheet1", rows: sheetRows(files.get("xl/worksheets/sheet1.xml")!, shared, dates) });
  }
  return sheets;
}

function sheetRows(sheet: string, shared: string[], dates: Set<number>): string[][] {
  const rows: string[][] = [];
  for (const rowMatch of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = attr(rowMatch[1], "r");
    const rowIdx = r ? Number(r) - 1 : rows.length;
    const row: string[] = [];
    let col = 0;
    for (const c of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(c[1], "r");
      if (ref) col = colIndex(ref);
      const type = attr(c[1], "t");
      const inner = c[2] ?? "";
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let value = "";
      if (type === "s") value = shared[Number(v)] ?? "";
      else if (type === "inlineStr") value = textOf(inner);
      else if (type === "b") value = v === "1" ? "TRUE" : "FALSE";
      else if (v !== undefined) {
        const num = Number(v);
        value = type !== "str" && type !== "e" && dates.has(Number(attr(c[1], "s") ?? 0)) && Number.isFinite(num) ? serialToIso(num) : unescapeXml(v);
      }
      row[col] = value;
      col++;
    }
    rows[rowIdx] = Array.from(row, (v) => v ?? "");
  }
  return Array.from(rows, (r) => r ?? []);
}
