/**
 * Snap your timetable (F1, §11.2): shrink the file in the browser, then ask the gateway to read it.
 * Loaded only by the import screen, so it never weighs on first load.
 */
import { AiError, callGateway, type Quota } from "../ai/gateway";
import { readWord } from "./docx";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** §11.6: photos are sent at ≤ 1600 px; bigger ones only cost more to send. */
const MAX_EDGE = 1600;

export type Target = "classes" | "commitments";

export interface ImportEntry {
  name: string;
  day: number;
  start: string;
  end: string;
  room: string;
  confidence: "high" | "low";
  /** The class it is for, when the file covers several. */
  group?: string;
}

export interface ImportResult {
  entries: ImportEntry[];
  warnings: string[];
}

/** What is sent to the gateway: a picture or PDF in base64, or the text of a Word file. */
export type PreparedFile = { mediaType: "image/jpeg" | "application/pdf"; data: string } | { text: string };

/** For the file picker. .doc is listed so that choosing one explains what to do instead of greying it out. */
export const ACCEPT =
  "image/*,application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,application/msword,.doc";

/** PDFs go as they are (≤ 5 MB), Word files as text; images are decoded, scaled down and re-encoded as JPEG. */
export async function prepareFile(file: File): Promise<PreparedFile> {
  if (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) {
    if (file.size > MAX_FILE_BYTES) throw new AiError("tooLarge");
    return { mediaType: "application/pdf", data: await toBase64(file) };
  }
  if (/\.docx?$/i.test(file.name) || /msword|wordprocessingml/.test(file.type)) {
    if (file.size > MAX_FILE_BYTES) throw new AiError("tooLarge");
    const word = await readWord(file);
    return word.kind === "text" ? { text: word.text } : prepareImage(word.image);
  }
  return prepareImage(file);
}

async function prepareImage(file: Blob): Promise<PreparedFile> {
  let bitmap: ImageBitmap;
  try {
    // HEIC opens only where the browser can decode it (Safari); elsewhere this throws.
    bitmap = await createImageBitmap(file);
  } catch {
    throw new AiError("badInput");
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new AiError("badInput");
  g.fillStyle = "#fff"; // transparent PNGs would turn black as JPEG
  g.fillRect(0, 0, w, h);
  g.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.8));
  if (!blob) throw new AiError("badInput");
  return { mediaType: "image/jpeg", data: await toBase64(blob) };
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(",") + 1));
    r.onerror = () => fail(new AiError("badInput"));
    r.readAsDataURL(blob);
  });
}

export async function readUpload(target: Target, file: PreparedFile, locale: string, signal?: AbortSignal): Promise<ImportResult & { quota: Quota | null }> {
  const { result, quota } = await callGateway("snap", { target, locale, ...file }, signal);
  return { ...parseResult(result), quota };
}

/** The classes a file covers, in the order it shows them. Fewer than two = nothing to choose. */
export const groupsIn = (entries: ImportEntry[]): string[] => [...new Set(entries.flatMap((e) => (e.group ? [e.group] : [])))];

/** One class's lessons, with those that name no class (an assembly, say). */
export const forGroup = (entries: ImportEntry[], group: string): ImportEntry[] => entries.filter((e) => !e.group || e.group === group);

/** The server already checked every row; this only guards the shape. */
export function parseResult(body: unknown): ImportResult {
  const b = (body ?? {}) as Partial<ImportResult>;
  return {
    entries: Array.isArray(b.entries) ? b.entries : [],
    warnings: Array.isArray(b.warnings) ? b.warnings.filter((w): w is string => typeof w === "string") : [],
  };
}
