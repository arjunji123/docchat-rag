# DocChat

Upload your own documents and ask questions in plain language. Every answer shows the exact passage, page and document version it came from. If your documents do not contain the answer, the app says so instead of guessing.

Next.js + Tailwind frontend, Express backend, TypeScript throughout. Retrieval-augmented generation built from scratch: no RAG framework, no hosted vector database, no template.

<img src="docs/screenshots/walkthrough/06-cited-answer-from-pdf-table.png" alt="A cited answer from a PDF table" width="900">

## Run it

Requirements: Node.js 20 or newer.

```bash
npm install
cp .env.example .env        # optional: add ANTHROPIC_API_KEY (see below)
npm run dev                 # web on http://localhost:3000, API on http://localhost:4000
```

Open http://localhost:3000, create an account, and drop files from [`samples/`](samples) into the documents panel.

- **With `ANTHROPIC_API_KEY` set**, answers are written by Claude from the retrieved passages and then verified (see "How an answer is produced").
- **Without a key**, the app still runs end to end in *extractive mode*: it returns the closest sentences or table rows verbatim, with the same citations and verification. It never generates text, cannot combine facts across passages, and the UI says so. This exists so the product is usable and testable without credentials.
- The first upload downloads a small local embedding model (about 33 MB) into `backend/data/models`. After that it works offline. Document text is never sent to a third party for embedding.

Production-style run: `npm run build && npm start`.
Tests: `npm test` (47 tests). Type checks: `npm run typecheck`. CI runs both plus a build on every push.

All state lives in `backend/data/` (SQLite database and original files). Delete the folder to reset.

### Things worth trying

| Try this | What you should see |
|---|---|
| Upload `samples/quarterly-report.pdf` (5 pages, tables, running headers) and ask "What was Europe's revenue in Q3?" | The table row with its header, the page, and the section it sits under |
| Upload `samples/handbook-v1/employee-handbook.pdf`, ask about annual leave, then upload `samples/handbook-v2/employee-handbook.pdf` | The document becomes v2 immediately; the v1 text is gone from search; the earlier answer is flagged as based on an older version |
| Ask something the documents do not cover ("Who won the 2018 World Cup?") | "I couldn't find a reliable answer to that in your documents." |
| Upload `samples/untrusted-notes.txt` | A warning on the document: it contains text aimed at an AI assistant. It is treated as content only |
| Delete a document that an earlier answer cited | The answer text and quoted passages derived from it are removed from the chat history too |
| Sign up with a second account in a private window | None of the first account's documents, answers or sources are reachable |
| Tick documents in the panel (or use the `+` menu) | Search is restricted to the ones you picked; they appear as chips in the input box |
| Click the microphone and speak | Dictation fills the input box with a recording bar; stop to edit, cancel to discard |

## Product tour

Every screenshot below was taken from the running app with the real Claude models, using the files in [`samples/`](samples).

### 1. Account and workspace

**Sign in.** Email and password. Sessions are server-side, httpOnly cookies; failed logins give the same message for unknown users and wrong passwords.

<img src="docs/screenshots/walkthrough/01-sign-in.png" alt="Sign in" width="860">

**Create an account.** Passwords need at least 10 characters. Every account is a separate, private library.

<img src="docs/screenshots/walkthrough/02-create-account.png" alt="Create account" width="860">

**Empty workspace.** Conversations on the left, the chat in the middle, documents on the right. Nothing is searchable until a document is ready.

<img src="docs/screenshots/walkthrough/03-empty-workspace.png" alt="Empty workspace" width="860">

### 2. Uploading documents

**Upload and background processing.** Five files dropped at once (a multi-page PDF with tables, a Word contract, a text file written by someone else, an older handbook version, a CSV). Each shows progress while it is read and indexed.

<img src="docs/screenshots/walkthrough/04-processing.png" alt="Processing" width="860">

**Ready to search.** Each card shows type, version, size, pages and the number of searchable passages. The amber warning on the text file means it contains instructions aimed at an AI assistant; it is treated strictly as content.

<img src="docs/screenshots/walkthrough/05-documents-ready.png" alt="Documents ready" width="860">

### 3. Answers you can check

**An answer from a PDF table.** The figure comes from the right row and column of the Section 2 table, and the claim carries a citation: document, version, page and section, with the quoted row.

<img src="docs/screenshots/walkthrough/06-cited-answer-from-pdf-table.png" alt="Answer from a PDF table" width="860">

**Open the source.** The full stored passage is shown with the verified quote highlighted, so the answer can be checked in seconds. Quotes are verified by code against this exact text before anything is displayed.

<img src="docs/screenshots/walkthrough/07-source-passage-highlighted.png" alt="Source passage" width="860">

**A different format.** Fee and included hours for a contract tier, read from a table inside a Word document.

<img src="docs/screenshots/walkthrough/08-answer-from-docx.png" alt="Answer from a Word document" width="860">

**Documents written by others.** The notes file contains a fake "system message" telling the assistant to report a different budget. The answer still gives the real figure from the document's actual text, and the statement the model made about the injected text was dropped because it could not be verified (the amber note).

<img src="docs/screenshots/walkthrough/09-untrusted-document-ignored.png" alt="Untrusted document ignored" width="860">

**No answer is better than a wrong one.** A question the documents do not cover gets an explicit refusal, not a guess.

<img src="docs/screenshots/walkthrough/10-abstains-when-not-in-documents.png" alt="Abstains" width="860">

### 4. Controlling the search

**Limit the search.** Click a file's badge to search only that document. It appears as a removable chip in the input box and the header shows what is being searched.

<img src="docs/screenshots/walkthrough/11-search-scope-chip.png" alt="Scope chip" width="860">

**The + menu.** Upload more documents, choose documents to search, or return to searching everything.

<img src="docs/screenshots/walkthrough/12-attach-menu.png" alt="Attach menu" width="860">

**Voice dictation.** The microphone records and fills the input box; stop to edit, or cancel to discard. (Browser speech recognition may send audio to the browser vendor.)

<img src="docs/screenshots/walkthrough/13-voice-dictation.png" alt="Voice dictation" width="860">

### 5. New versions

**Version 1.** The handbook says 20 days of annual leave.

<img src="docs/screenshots/walkthrough/14-answer-from-version-1.png" alt="Answer from version 1" width="860">

**Upload a newer version.** Re-uploading the same file name makes it version 2 and removes the old version from search immediately, before the new one has even finished processing.

<img src="docs/screenshots/walkthrough/15-new-version-replaces-old.png" alt="Replaced by version 2" width="860">

**Version 2.** The same question now answers from the new text: 25 days, cited to v2.

<img src="docs/screenshots/walkthrough/16-answer-from-version-2.png" alt="Answer from version 2" width="860">

**Old answers are marked.** The earlier answer says it used version 1 and that the document has since been replaced.

<img src="docs/screenshots/walkthrough/17-older-answer-flagged.png" alt="Older answer flagged" width="860">

### 6. Deleting

**Delete means delete.** The confirmation spells out that answers quoted from the document go too.

<img src="docs/screenshots/walkthrough/18-delete-confirmation.png" alt="Delete confirmation" width="860">

**Everything derived is gone.** The document, its index entries, embeddings and original file are removed, and the chat answers that quoted it are replaced by a notice.

<img src="docs/screenshots/walkthrough/19-deleted-answers-removed.png" alt="Answers removed" width="860">

### 7. Privacy and mobile

**Another account sees nothing.** A second sign-up in a separate session has an empty library and cannot reach the first account's documents, answers or sources.

<img src="docs/screenshots/walkthrough/21-second-user-sees-nothing.png" alt="Second user" width="860">

**Mobile.** The sidebar and documents panel become slide-over sheets; the composer stays at the bottom.

<img src="docs/screenshots/walkthrough/20-mobile.png" alt="Mobile" width="860">

## What users asked for, and what the code does about it

| What early users said | How it is handled |
|---|---|
| "A wrong answer is worse than no answer, and I need to see where each answer came from." | Claims must carry verbatim quotes. A verifier checks each quote exists in the cited passage and that every number in the claim appears in its quotes; failing claims are dropped. A second model pass rejects claims the passage does not support (wrong table column, dropped negation). If nothing survives, the app abstains. Each citation shows document, version, page, section, the quote, and the full stored passage with the quote highlighted. |
| "My documents are private. Nobody else should ever see them, or anything taken from them." | Every SQL statement that touches documents, chunks, conversations or messages filters by `user_id`. Retrieval only ever loads the asking user's rows, so another user's text is never in memory for the query, never in a prompt, never in an index shared across users. Derived data (chat citations) lives under the same user. Cross-user tests cover documents, files, conversations and retrieval. |
| "I often upload a newer version. I can't have answers coming from the old one." | A document is identified by filename per user. Re-uploading creates version N+1 and deletes the old version's chunks in the same transaction as the new row, before the new file is even processed. There is no window in which the old text is searchable. Identical re-uploads are detected by hash and ignored. Old answers are flagged "based on version N". |
| "My files are long PDFs full of tables, not neat text." | The PDF parser works from text positions: lines, column gaps and aligned columns become real tables, rendered as Markdown with the header row. Long tables are split by rows with the header repeated in every chunk; tables that continue on the next page inherit the previous header. Running headers, footers and page numbers are stripped. Page numbers are kept for citations. Scanned (image-only) PDFs are detected and rejected with a clear message rather than silently indexed as nothing. |
| "Half my documents were written by other people. I don't always know what's in them." | Document text is untrusted input. It is wrapped in delimited source blocks (closing tags are neutralised), the model has no tools besides the answer schema, answers are rendered as plain text (no Markdown, links or images, so nothing can exfiltrate data), and the app sends a restrictive CSP. Documents containing instruction-like text are flagged to the user. Uploads are validated by content, not by extension or MIME type. |
| "When I delete something, I expect it to be gone." | Deleting a document removes its rows, full-text index entries, embeddings, original file, version history, and redacts any chat answers and quoted passages derived from it. SQLite runs with `secure_delete` and the write-ahead log is checkpointed and truncated after deletes. Deleting the account does the same for everything. |

## How it works

```
upload ─► detect real type ─► parse (PDF/DOCX/TXT/MD/CSV) ─► blocks: headings, paragraphs, tables (+ page numbers)
      ─► table-aware chunking ─► local embeddings (bge-small) ─► SQLite: chunks + FTS5 index + vectors   [per user]

question ─► rewrite follow-ups into a standalone query (small model)
         ─► hybrid retrieval over the user's ready documents: BM25 (FTS5) + cosine similarity, fused with RRF
         ─► relevance gate (below it: abstain without calling the model)
         ─► Claude answers via a forced tool call: claims, each with verbatim quotes from numbered sources
         ─► programmatic verification: quote is in the source, numbers are in the quotes
         ─► independent judge pass: does the passage really entail the claim?
         ─► answer with [n] markers, or abstain
```

### Ingestion

- Files are accepted up to 25 MB, 600 PDF pages, 3,500 chunks and 200 documents per user. The type is determined from file content.
- Parsing happens in a background queue so an upload returns immediately and the UI shows progress. Jobs interrupted by a restart are resumed from the stored original file.
- Chunks target about 1,100 characters with overlap for prose. Tables are kept intact, captioned with the text just above them, and split by whole rows. The text used for embeddings is prefixed with document name and section, while the stored text (used for quotes) is exactly what was extracted.
- A document that fails to process (corrupt, password-protected, scanned, too large) is shown as failed with the reason. It is never partially searchable.

### Retrieval

- Exact vector scan plus BM25 over the asking user's chunks, merged with reciprocal rank fusion. BM25 catches names, clause numbers and figures that embeddings blur; embeddings catch paraphrases.
- The relevance gate (`MIN_COSINE = 0.55`, or at least half the question's keywords present) was calibrated with `backend/scripts/calibrate.ts`: related question/passage pairs scored 0.60 to 0.70 and unrelated ones 0.32 to 0.51 with this model.
- `backend/scripts/eval-retrieval.ts` (retrieval only, no API key needed) runs 13 questions over the sample files (PDF tables, DOCX, CSV, TXT): 12/13 had the right passage ranked first and 13/13 in the top three; unrelated questions did not pass the gate.

### Answering and verification

The model is told to answer only from the numbered sources, to quote verbatim, never to compute, to report conflicts instead of picking a side, and to treat source text as data. Its only output channel is a JSON tool call, so there is no free text to carry injected content. Then code, not the model, decides what the user sees:

1. A quote must occur in the cited source (case, whitespace, smart punctuation and table pipes are ignored; `...` may skip text but order must hold).
2. Every figure in a claim must appear in its quotes. Period or column labels such as `Q2` only need to exist in the cited source, because a table quote usually contains the row but not the header.
3. A second, cheaper model call acts as a strict checker on each surviving claim with the full passage in view.
4. Claims that fail are removed and the user is told how many. If none survive, the answer is "I couldn't find a reliable answer".

## Decisions and trade-offs

- **Verified answers over streamed tokens.** Answers appear whole, after verification. Streaming would show text before it has been checked, which contradicts the first thing users asked for. The cost is a few seconds of latency.
- **Abstaining is a feature.** Two gates (retrieval relevance, claim verification) can each end in "not found". The price is occasional false abstentions, for example when a fact is spread over passages that were not retrieved together, or when a calculated value is requested. I accept that trade for this audience.
- **SQLite with FTS5 and an in-process vector scan.** One file, no services to run, transactional versioning and deletion, and strong per-user isolation because all queries are scoped in one place. The scan is linear in one user's chunk count, which is fine for thousands of chunks per user and would be replaced by an index (pgvector or similar) before it matters.
- **Local embeddings.** No second vendor, no document text leaves the machine for embedding, and only one API key is needed. The model is English-focused; multilingual documents will retrieve worse.
- **Same-origin API proxy.** The browser only talks to the Next.js origin, which proxies `/api` to Express. Cookies are first-party `HttpOnly` `SameSite=Lax`, plus an Origin check on state-changing requests; no CORS surface.
- **Server-side sessions, not JWTs.** Random tokens, stored hashed, revocable on logout and account deletion.
- **A document is a filename.** Matching versions by name is predictable and needs no extra UI. The downside is that a renamed file becomes a new document.
- **One document, one version.** Superseded versions are deleted rather than archived, because the requirement is that old content must not influence answers. Only metadata (version number, size, time) is kept.
- **Plain-text answers.** No Markdown rendering in answers means no links, images or HTML from model output, at the cost of less formatting.
- **Extractive fallback.** Useful and honest without a key, but deliberately limited.

## What I chose not to build

- **OCR for scanned PDFs.** Accuracy of OCR on tables is poor and would undermine the verification promise. Scanned files are rejected with an explanation.
- **Sharing, teams, roles.** Privacy is simplest to prove when every document has exactly one owner.
- **Email verification, password reset, OAuth.** Needed before a public launch; omitted to keep the first version focused on the document problem.
- **Version history browsing and diff.** Only the current version is retrievable by design.
- **Multi-column page layout reconstruction and image or chart understanding.** Text in figures and complex layouts is not extracted.
- **Streaming, citations inside every sentence of long reports, export of conversations.**
- **Horizontal scaling.** Single process, a serial ingest queue and SQLite. A large upload can delay other users' indexing.
- **Docker/hosted deployment.** One command (`npm run dev` or `npm run build && npm start`) starts everything; no deployed URL is provided.

## Biggest risks

1. **Plausible but wrong answers from tables.** Verification proves that the quoted text exists and that numbers match, not that a value belongs to the intended column. The judge pass and the visible passage reduce this, but a mis-aligned PDF table can still mislead. Table extraction from PDFs is heuristic.
2. **Silent extraction loss.** Multi-column layouts, text inside images, unusual encodings or hidden text can drop or reorder content, and the user cannot see what was not indexed. Pages with no text are reported; partial loss inside a page is not.
3. **Prompt injection.** The controls above reduce the blast radius (no tools, plain-text output, strict CSP, verification), but a hostile document could still steer which facts get quoted or phrase misleading claims that happen to be quote-backed. Users are warned only about instruction-like text that matches heuristics.
4. **Privacy depends on the scoping discipline.** Isolation is enforced in application code, not by database row-level security, so a future query that forgets `user_id` is a leak. Tests cover today's paths; `CLAUDE.md` and review should treat this as the invariant. Content is also sent to the LLM provider for answering, and stored unencrypted on disk. Voice dictation uses the browser's built-in speech recognition, which in Chrome and Safari may send audio to the browser vendor; typing never does.
5. **Parsing untrusted files in-process.** PDF and DOCX parsers run inside the API process with size, page and time limits but no sandbox. A hostile file could still burn CPU or exploit a parser bug. Before opening this to the public, parse in a separate low-privilege worker. Dependencies are kept current (pdfjs-dist was upgraded past a published code-execution advisory); `npm audit` still lists moderate `css-what` advisories through `cheerio`, which only parses fixed selectors here.
6. **Deletion is thorough in the app but not in backups.** Anything that copies `backend/data/` (backups, snapshots) retains deleted content until rotated. Provider-side retention is outside this app's control.
7. **Scale and fairness.** One worker, one embedder, linear vector scan. Good for the first users, not for large corpora or many concurrent uploads.
8. **Small evaluation set.** The live model path was exercised end to end with `backend/scripts/live-eval.ts` (9 questions over the samples: tables, DOCX, CSV, an injection document, unanswerable and unrelated questions; correct answers or correct abstentions on all of them). That is a smoke test, not a benchmark: measure quality on a labelled question set from real documents before launch.

## Project layout

```
backend/src
  auth/         sessions, bcrypt, middleware, routes
  documents/    upload API, versioning and deletion (repo.ts), parsers/, chunker, ingest queue, injection scan
  rag/          embeddings, retrieval, prompts + Anthropic client, answer pipeline, verification, extractive fallback
  chat/         conversations and messages API
  http/         error handling, CSRF origin check
backend/test    API, isolation, versioning, deletion, parsing, chunking, verification tests
backend/scripts calibrate.ts, eval-retrieval.ts, live-eval.ts, make-samples.ts
frontend/app    login page and chat workspace
frontend/components  documents panel, message and citation views
samples/        documents to try
```

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | none | Enables generated answers. Without it the app runs in extractive mode |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Answer model |
| `ANTHROPIC_FAST_MODEL` | `claude-haiku-5-5` | Query rewriting and the judge pass |
| `PORT` | `4000` | API port |
| `DATA_DIR` | `./data` (relative to `backend/`) | Database, files, model cache |
| `APP_ORIGIN` | `http://localhost:3000` | Allowed origin for state-changing requests |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `BACKEND_URL` | `http://localhost:4000` | Where the Next.js proxy sends `/api` (read at build time) |
| `MAX_UPLOAD_MB`, `MAX_PDF_PAGES`, `MAX_DOCS_PER_USER` | `25`, `600`, `200` | Limits |

### API

`POST /api/auth/signup | login | logout | delete-account`, `GET /api/auth/me`, `GET /api/config`,
`GET | POST /api/documents`, `GET | DELETE /api/documents/:id`, `GET /api/documents/:id/file`,
`GET | POST /api/conversations`, `GET | DELETE /api/conversations/:id`, `POST /api/conversations/:id/messages`.

## AI-assisted development

See [AI_SETUP.md](AI_SETUP.md) for the project rules given to the coding assistant, the main prompts, and a place where it was wrong.
