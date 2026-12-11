import * as cheerio from "cheerio";
import mammoth from "mammoth";
import type { Block, ParsedDocument } from "./types.js";
import { UnsupportedDocumentError } from "./types.js";

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

export async function parseDocx(data: Buffer): Promise<ParsedDocument> {
  let html: string;
  try {
    html = (await mammoth.convertToHtml({ buffer: data })).value;
  } catch {
    throw new UnsupportedDocumentError("This Word document could not be read. It may be corrupted or not a .docx file.");
  }
  const $ = cheerio.load(html);
  const blocks: Block[] = [];

  $("body")
    .children()
    .each((_, el) => {
      const node = $(el);
      const tag = el.type === "tag" ? el.name : "";
      if (/^h[1-6]$/.test(tag)) {
        const t = clean(node.text());
        if (t) blocks.push({ kind: "heading", text: t, page: null });
      } else if (tag === "table") {
        const rows: string[][] = [];
        node.find("tr").each((__, tr) => {
          const cells = $(tr).children("td,th").map((___, td) => clean($(td).text())).get();
          if (cells.some(Boolean)) rows.push(cells);
        });
        if (rows.length) blocks.push({ kind: "table", rows, page: null });
      } else if (tag === "ul" || tag === "ol") {
        const items = node.find("li").map((__, li) => "- " + clean($(li).text())).get();
        if (items.length) blocks.push({ kind: "para", text: items.join("\n"), page: null });
      } else {
        const t = clean(node.text());
        if (t) blocks.push({ kind: "para", text: t, page: null });
      }
    });

  if (!blocks.length) throw new UnsupportedDocumentError("No readable text found in this document.");
  return { blocks, pageCount: null, warnings: [] };
}
