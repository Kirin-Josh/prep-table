/** Builds small .docx files for tests: a real zip with the parts the reader looks at. */
import { crc32, deflateRawSync } from "node:zlib";

export function zip(files: Record<string, string | Buffer>): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content);
    const packed = deflateRawSync(raw);
    const n = Buffer.from(name);
    const shared = Buffer.alloc(26); // version … extra length, the same in both headers
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(8, 4);
    shared.writeUInt32LE(crc32(raw), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(raw.length, 18);
    shared.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    parts.push(Buffer.from("PK\x03\x04", "latin1"), shared, n, packed);
    index.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), shared, tail, n);
    at += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(index.length / 4, 8);
  end.writeUInt16LE(index.length / 4, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

export const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
export const tc = (content: string, props = "") => `<w:tc><w:tcPr>${props}</w:tcPr>${content}</w:tc>`;
export const tr = (...cells: string[]) => `<w:tr>${cells.join("")}</w:tr>`;
export const tbl = (...rows: string[]) => `<w:tbl><w:tblPr/>${rows.join("")}</w:tbl>`;
export const docx = (body: string, more: Record<string, Buffer> = {}) =>
  zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`, ...more });

export const timetableDocx = () => docx(tbl(tr(tc(p("Time")), tc(p("Monday"))), tr(tc(p("08:00–10:00")), tc(p("Maths B12")))));
