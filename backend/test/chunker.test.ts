import { describe, expect, it } from "vitest";
import { chunkBlocks, tableToMarkdown } from "../src/documents/chunker.js";
import type { Block } from "../src/documents/parsers/types.js";

describe("chunker", () => {
  it("keeps headings as section labels and records pages", () => {
    const blocks: Block[] = [
      { kind: "heading", text: "Termination", page: 3 },
      { kind: "para", text: "Either party may terminate with 30 days notice.", page: 3 },
    ];
    const c = chunkBlocks(blocks);
    expect(c).toHaveLength(1);
    expect(c[0]!.section).toBe("Termination");
    expect(c[0]!.pageStart).toBe(3);
    expect(c[0]!.text).toContain("30 days");
  });

  it("splits long prose with overlap and never exceeds the cap by much", () => {
    const para = Array.from({ length: 80 }, (_, i) => `Sentence number ${i} says something specific.`).join(" ");
    const c = chunkBlocks([{ kind: "para", text: para, page: 1 }]);
    expect(c.length).toBeGreaterThan(2);
    for (const ch of c) expect(ch.text.length).toBeLessThan(1900);
    // overlap: the end of chunk 0 reappears at the start of chunk 1
    const endWord = c[0]!.text.split(" ").slice(-3).join(" ");
    expect(c[1]!.text).toContain(endWord);
  });

  it("repeats the table header in every chunk of a long table", () => {
    const rows = [["Item", "Qty", "Price"], ...Array.from({ length: 120 }, (_, i) => [`Widget ${i}`, String(i), `$${i}.00`])];
    const c = chunkBlocks([{ kind: "table", rows, page: 2 }]);
    expect(c.length).toBeGreaterThan(1);
    for (const ch of c) expect(ch.text).toContain("| Item | Qty | Price |");
    const all = c.map((x) => x.text).join("\n");
    expect(all).toContain("Widget 119");
  });

  it("carries the header onto a table that continues on the next page", () => {
    const blocks: Block[] = [
      { kind: "table", rows: [["Region", "Revenue"], ["North", "10"]], page: 1 },
      { kind: "table", rows: [["South", "20"], ["East", "30"]], page: 2 },
    ];
    const c = chunkBlocks(blocks);
    const second = c.find((x) => x.text.includes("South"))!;
    expect(second.text).toContain("| Region | Revenue |");
    expect(second.pageStart).toBe(2);
  });

  it("escapes pipes in cells", () => {
    expect(tableToMarkdown([["a|b", "c"]])).toContain("a\\|b");
  });
});
