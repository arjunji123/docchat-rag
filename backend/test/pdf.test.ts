import PDFDocument from "pdfkit";
import { describe, expect, it } from "vitest";
import { chunkBlocks } from "../src/documents/chunker.js";
import { parsePdf } from "../src/documents/parsers/pdf.js";

function makePdf(draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ margin: 50 });
    const bufs: Buffer[] = [];
    doc.on("data", (b: Buffer) => bufs.push(b));
    doc.on("end", () => resolve(Buffer.concat(bufs)));
    draw(doc);
    doc.end();
  });
}

function drawTable(doc: PDFKit.PDFDocument, rows: string[][], y0: number, colX = [50, 230, 340, 450]) {
  let y = y0;
  for (const r of rows) {
    r.forEach((c, i) => doc.fontSize(10).text(c, colX[i]!, y, { lineBreak: false }));
    y += 18;
  }
  return y;
}

describe("pdf parsing", () => {
  it("extracts prose, headings and page numbers", async () => {
    const pdf = await makePdf((d) => {
      d.fontSize(20).text("Refund Policy");
      d.moveDown().fontSize(11).text("Customers may request a refund within 30 days of purchase.");
      d.addPage().fontSize(20).text("Exceptions");
      d.moveDown().fontSize(11).text("Digital goods are not refundable once downloaded.");
    });
    const parsed = await parsePdf(pdf, 100);
    expect(parsed.pageCount).toBe(2);
    const heads = parsed.blocks.filter((b) => b.kind === "heading").map((b) => (b as { text: string }).text);
    expect(heads).toEqual(["Refund Policy", "Exceptions"]);
    const chunks = chunkBlocks(parsed.blocks);
    expect(chunks.find((c) => c.text.includes("not refundable"))!.pageStart).toBe(2);
  });

  it("reconstructs tables so cells stay aligned with their headers", async () => {
    const pdf = await makePdf((d) => {
      d.fontSize(11).text("Quarterly results by region.", 50, 60);
      drawTable(d, [
        ["Region", "Q1", "Q2", "Q3"],
        ["North America", "1,200", "1,350", "1,500"],
        ["Europe", "900", "950", "1,010"],
        ["Asia Pacific", "700", "820", "990"],
      ], 100);
    });
    const parsed = await parsePdf(pdf, 100);
    const table = parsed.blocks.find((b) => b.kind === "table");
    expect(table).toBeTruthy();
    const rows = (table as { rows: string[][] }).rows;
    expect(rows[0]).toEqual(["Region", "Q1", "Q2", "Q3"]);
    expect(rows[2]).toEqual(["Europe", "900", "950", "1,010"]);
    const chunk = chunkBlocks(parsed.blocks).find((c) => c.text.includes("Europe"))!;
    expect(chunk.text).toContain("| Europe | 900 | 950 | 1,010 |");
  });

  it("rejects image-only PDFs with a clear message", async () => {
    const pdf = await makePdf((d) => { d.rect(50, 50, 100, 100).fill("#cccccc"); });
    await expect(parsePdf(pdf, 100)).rejects.toThrow(/scanned|No readable text/i);
  });

  it("enforces the page limit", async () => {
    const pdf = await makePdf((d) => { for (let i = 0; i < 5; i++) { if (i) d.addPage(); d.text("Page " + i + " content long enough to count."); } });
    await expect(parsePdf(pdf, 3)).rejects.toThrow(/limit/);
  });
});
