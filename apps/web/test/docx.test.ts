import { describe, expect, it } from "vitest";
import { MAX_WORD_TEXT, readWord, wordText } from "@/lib/import/docx";
import { docx, p, tbl, tc, timetableDocx, tr, zip } from "./docxFile";

const read = (b: Buffer) => readWord(new Blob([new Uint8Array(b)]));

describe("Word files", () => {
  it("turns a timetable table into rows", async () => {
    expect(await read(timetableDocx())).toEqual({ kind: "text", text: "Time | Monday\n08:00–10:00 | Maths B12" });
  });

  it("keeps merged and empty cells, so lesson lengths and days stay right", () => {
    const xml = tbl(
      tr(tc(p("8h")), tc(p("Maths") + p("Salle B12"), '<w:vMerge w:val="restart"/>'), tc("<w:p/>")),
      tr(tc(p("9h")), tc("<w:p/>", "<w:vMerge/>"), tc(p("SVT &amp; TP"))),
      tr(tc(p("Pause"), '<w:gridSpan w:val="3"/>')),
    );
    expect(wordText(xml)).toBe("8h | Maths / Salle B12 | -\n9h | ^ | SVT & TP\nPause | > | >");
  });

  it("reads text around tables, tabs and line breaks, once per text box, without deleted text", () => {
    const xml =
      '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="1"/></w:tabs></w:pPr><w:r><w:t>Lundi</w:t><w:tab/><w:t>8h-10h</w:t><w:br/><w:t>Maths</w:t></w:r></w:p>' +
      "<w:p><w:del><w:r><w:delText>Old</w:delText></w:r></w:del></w:p>" +
      `<mc:AlternateContent><mc:Choice>${p("Box")}</mc:Choice><mc:Fallback>${p("Box")}</mc:Fallback></mc:AlternateContent>`;
    expect(wordText(xml)).toBe("Lundi 8h-10h\nMaths\n\nBox");
  });

  it("uses the biggest picture when the timetable was pasted in as one", async () => {
    const media = { "word/media/image1.png": Buffer.alloc(10, 1), "word/media/image2.jpeg": Buffer.alloc(900, 2) };
    const r = await read(docx(p("Emploi du temps 2026"), media));
    expect(r).toMatchObject({ kind: "image", image: { size: 900, type: "image/jpeg" } });
    // A school logo above a real table changes nothing.
    expect((await read(docx(tbl(tr(tc(p("8h")), tc(p("Maths")))), media))).kind).toBe("text");
  });

  it("explains files it can't read", async () => {
    await expect(read(Buffer.from("d0cf11e0a1b11ae1", "hex"))).rejects.toMatchObject({ code: "oldWord" });
    for (const bad of [Buffer.from("not a zip"), Buffer.alloc(0), zip({ "a.txt": "x" }), docx(""), timetableDocx().subarray(40)]) {
      await expect(read(bad)).rejects.toMatchObject({ code: "badInput" });
    }
    await expect(read(docx(p("x".repeat(MAX_WORD_TEXT + 1))))).rejects.toMatchObject({ code: "tooLarge" });
  });
});
