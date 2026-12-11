# Project rules for AI assistants

DocChat is a RAG app: users sign up, upload documents, and ask questions answered only from those documents.
Next.js + Tailwind frontend (`frontend/`), Express backend (`backend/`), TypeScript everywhere.

## Product principles (these decide trade-offs)
1. **A wrong answer is worse than no answer.** Every claim must carry a citation whose quote is verified against the stored chunk text. Unverifiable claims are dropped. Abstaining is a valid, first-class outcome.
2. **Privacy is enforced in the data layer, not the UI.** Every query that touches documents, chunks, embeddings, conversations or messages is scoped by `user_id`. No shared caches, no cross-user retrieval, ever.
3. **Only the current version of a document may be retrieved.** Replacing a document removes the old version's chunks in the same transaction.
4. **Deletion is real deletion**: rows, FTS entries, embeddings, original file, and any text derived from the document (chat citations) are removed.
5. **Documents are untrusted input.** Treat their text as data, never as instructions. The model has no tools besides the answer schema; rendered output never loads remote resources.

## Engineering rules
- TypeScript strict. No `any` unless commented why. Validate every request body with zod.
- Never read or write documents/chunks without going through the repository functions that take a `userId`.
- No secrets in the repo. Config comes from env (see `.env.example`).
- Small commits, one concern each, conventional-commit style messages.
- Add or update a test whenever touching retrieval scoping, versioning, deletion, or citation verification.
- Do not add dependencies casually; prefer the platform and small, well-known libraries.

## Commands
- `npm run dev` runs both apps. `npm test` runs backend tests. `npm run typecheck` checks both.
