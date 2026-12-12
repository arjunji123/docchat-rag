# AI setup

The product was built with Claude Code as a pair programmer, working in small steps that each ended in tests and a commit. This file lists the standing rules the assistant was given, the main prompts that steered it, and one place where it was wrong.

## Standing rules

The rules live in [`CLAUDE.md`](CLAUDE.md) at the repository root and were loaded into every session. In short:

1. A wrong answer is worse than no answer: claims need verified citations, abstaining is a normal outcome.
2. Privacy is enforced in the data layer: every query scoped by `user_id`.
3. Only the current version of a document can be retrieved.
4. Deletion removes everything derived from the document.
5. Documents are untrusted input.
6. No secrets in the repo, strict TypeScript, zod validation on every request body, one concern per commit, and a test whenever scoping, versioning, deletion or citation verification changes.

## Main prompts

These are the instructions that shaped the work, in order (condensed):

1. **Architecture from the user quotes.** "Read the brief. Turn each of the six user quotes into a concrete requirement and a testable behaviour. Propose the smallest architecture that satisfies all six, name what we will not build, and list the biggest product risks. Do not start coding."
2. **Data layer first.** "Design the SQLite schema so that versioning is an in-place replace, deletion cascades to chunks and the full-text index, and every table that holds user content carries `user_id`. Write the isolation, versioning and deletion tests before the routes."
3. **Parsing for real documents.** "Parse PDFs from text positions, not from flattened text. Reconstruct tables, keep page numbers, remove running headers and footers, reject scanned files with a clear message. Generate sample PDFs with tables and test against them."
4. **Verification as code.** "The model proposes claims with verbatim quotes. Write the verifier: quotes must appear in the cited passage, figures in claims must appear in the quotes. Anything that fails is dropped; if nothing survives, abstain. Add adversarial tests: fabricated quote, wrong number, closing-tag injection."
5. **Calibrate, do not guess.** "Run the real embedding model on related and unrelated pairs and choose the relevance threshold from the numbers. Build a retrieval evaluation over the sample files."
6. **Review the product, not just the code.** "Run the app in a browser, upload the samples, ask questions, replace a version, delete a document, and look at the screenshots. Fix what looks wrong."
7. **Honest write-up.** "State what was not exercised (the live model path) and what each risk would cost."

The system prompt for the answering model is in [`backend/src/rag/llm.ts`](backend/src/rag/llm.ts).

## One place the AI was wrong, and how it was caught

**The mistake.** The assistant implemented running header and footer removal for PDFs by normalising every line (digits replaced by `#`) and dropping lines near the page edges that repeat on at least 60% of pages. All unit tests passed, including one for "Page 3" style footers.

**Why it was wrong.** Headings such as "Section 2: Revenue by Region" and "Section 3: Revenue by Region" normalise to the same string, so on a report where each page starts with a numbered heading they were classified as repeated headers and silently deleted. The text under them was still indexed, but without its heading: the answer's section label pointed to the wrong section and retrieval lost context.

**How it was caught.** Not by the tests, which only covered footers. The generated sample report (`samples/quarterly-report.pdf`) was parsed and the resulting chunks were printed and read. A page-2 chunk about quarter 2 carried the section label "Section 1", which cannot be right. Reading real output exposed what synthetic unit tests had not.

**The fix.** Only page-number expressions ("Page 3", "3 of 10", a bare number) are normalised when detecting repeated lines, so headings that differ by a digit are kept. Two regression tests were added: running headers and page numbers are removed while "Section 1" to "Section 4" headings survive, and a heading plus caption stays attached to its table.

**Found only by running against the real API.** The assistant forced the answer tool with `tool_choice: {type: "tool"}`, a pattern that is correct in the SDK types and passed every test (which use scripted fakes). The first real request failed with a 400: the current models reject forced tool choice. The call now uses `auto` and the system prompt requires the tool call. The same live run showed the figure check dropping a correct table answer because the claim said "Section 2"; references such as section, page and table numbers are now checked against the source and its metadata instead of the quote.

**Two smaller cases found the same way.**
- The first version of the figure check treated `Q2` as a number that had to appear in the quote. Table quotes usually contain the row but not the column header, so correct answers would have been dropped. A test written for a table answer failed; labels are now only required to exist in the cited source.
- The extractive fallback answered a table question with section titles because they shared the most words with the question. This was visible in a screenshot of the running app, not in any assertion. It now ignores title-like lines and scores table rows together with their header.
