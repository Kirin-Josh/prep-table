/**
 * Reads a Word file (.docx) in the browser: no AI provider takes Word files, so its tables go to the
 * gateway as text. A .docx is a zip of XML; only the main document is unpacked, plus the biggest
 * picture when the timetable was pasted in as a screenshot.
 */
import { AiError } from "../ai/gateway";

export type WordContent = { kind: "text"; text: string } | { kind: "image"; image: Blob };

/** Keep in step with MAX_FILE_TEXT in functions/ai-gateway/src/features/snap.ts. */
export const MAX_WORD_TEXT = 20_000;
/** A one-page timetable unpacks to well under 1 MB; far more than this is not a timetable. */
const MAX_UNPACKED = 20 * 1024 * 1024;
/** Less text than this around a picture is a heading, so the picture is the timetable. */
const CAPTION_LENGTH = 200;

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

export async function readWord(file: Blob): Promise<WordContent> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // The container of old .doc files, and of .docx files locked with a password.
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) throw new AiError("oldWord");

  let entries: ZipEntry[];
  let text: string;
  try {
    entries = listZip(bytes);
    const doc = entries.find((e) => e.name === "word/document.xml");
    if (!doc) throw new Error("not a Word file");
    text = wordText(new TextDecoder().decode(await unpack(bytes, doc)));
  } catch (e) {
    throw e instanceof AiError ? e : new AiError("badInput");
  }

  const hasTable = text.includes(" | ");
  if (!hasTable && text.length < CAPTION_LENGTH) {
    const picture = entries
      .filter((e) => /^word\/media\/.+\.(png|jpe?g|webp|gif)$/i.test(e.name))
      .sort((a, b) => b.size - a.size)[0];
    if (picture) {
      const type = IMAGE_TYPES[picture.name.split(".").pop()!.toLowerCase()];
      try {
        return { kind: "image", image: new Blob([await unpack(bytes, picture)], { type }) };
      } catch (e) {
        throw e instanceof AiError ? e : new AiError("badInput");
      }
    }
  }
  if (!text) throw new AiError("badInput");
  if (text.length > MAX_WORD_TEXT) throw new AiError("tooLarge");
  return { kind: "text", text };
}

// ---------- zip ----------

interface ZipEntry {
  name: string;
  method: number;
  packed: number;
  size: number;
  /** Where the entry's local header starts. */
  at: number;
}

/** The zip's table of contents, found from the end of the file. Throws on anything that isn't a zip. */
function listZip(bytes: Uint8Array): ZipEntry[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  const entries: ZipEntry[] = [];
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("bad zip");
    const nameLength = v.getUint16(p + 28, true);
    entries.push({
      name: new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength)),
      method: v.getUint16(p + 10, true),
      packed: v.getUint32(p + 20, true),
      size: v.getUint32(p + 24, true),
      at: v.getUint32(p + 42, true),
    });
    p += 46 + nameLength + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return entries;
}

async function unpack(bytes: Uint8Array, e: ZipEntry): Promise<ArrayBuffer> {
  if (e.size > MAX_UNPACKED) throw new AiError("tooLarge");
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
  const data = new Blob([bytes.slice(start, start + e.packed)]);
  if (e.method === 0) return data.arrayBuffer();
  if (e.method !== 8) throw new Error("unknown compression");
  return new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
}

// ---------- document.xml ----------

interface Cell {
  text: string;
  span: number;
  /** Joined to the cell above it. */
  joined: boolean;
}
type Table = Cell[][];

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
    name ? (ENTITIES[name] ?? all) : String.fromCodePoint(Math.min(0x10ffff, hex ? parseInt(hex, 16) : Number(dec))),
  );

/**
 * The document as plain text. Tables become one line per row with cells split by " | ". Merged cells
 * matter (they are how long a lesson lasts): "^" = joined to the cell above, ">" = joined to the cell
 * on its left. prompts/snap.md explains the marks to the model.
 */
export function wordText(xml: string): string {
  // Text boxes are stored twice, the second time for old versions of Word.
  const body = xml.replace(/<mc:Fallback>[\s\S]*?<\/mc:Fallback>/g, "");
  // One buffer per open cell (a cell can hold a table); the first is the page itself.
  const out = [""];
  const tables: Table[] = [];
  let reading = false;

  for (const m of body.matchAll(/<(\/?)w:(\w+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const [, close, tag, attrs = "", empty, text] = m;
    if (text !== undefined) {
      if (reading) out[out.length - 1] += decode(text);
      continue;
    }
    const value = /w:val="([^"]*)"/.exec(attrs)?.[1];
    const row = tables.at(-1)?.at(-1);
    const add = (s: string) => {
      out[out.length - 1] += s;
    };
    if (tag === "t") reading = !close && !empty;
    else if (tag === "tab" && !close && value === undefined) add(" ");
    else if ((tag === "br" || tag === "cr") && !close) add("\n");
    else if (tag === "p" && (close || empty)) add("\n");
    else if (tag === "tbl" && !close) tables.push([]);
    else if (tag === "tbl") add(`\n${drawTable(tables.pop() ?? [])}\n`);
    else if (tag === "tr" && !close) tables.at(-1)?.push([]);
    else if (tag === "gridBefore") for (let i = Math.min(Number(value) || 0, 60); i > 0; i--) row?.push({ text: "", span: 1, joined: false });
    else if (tag === "tc" && !close) {
      row?.push({ text: "", span: 1, joined: false });
      out.push("");
    } else if (tag === "tc") {
      const cell = row?.at(-1);
      const content = out.pop() ?? "";
      if (cell) cell.text = content;
    } else if (tag === "gridSpan" && row?.length) row.at(-1)!.span = Math.min(Math.max(Number(value) || 1, 1), 60);
    else if (tag === "vMerge" && !close && row?.length) row.at(-1)!.joined = value !== "restart";
  }

  return out[0]!
    .split("\n")
    .map((l) => l.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function drawTable(rows: Table): string {
  return rows
    .map((r) =>
      r
        .flatMap((c) => [c.joined ? "^" : c.text.trim().replace(/\s*\n\s*/g, " / ") || "-", ...Array<string>(c.span - 1).fill(">")])
        .join(" | "),
    )
    .join("\n");
}
