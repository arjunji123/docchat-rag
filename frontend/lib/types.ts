export interface User { id: string; email: string }

export interface DocumentInfo {
  id: string;
  name: string;
  mime: string;
  version: number;
  status: "processing" | "ready" | "failed";
  error: string | null;
  sizeBytes: number;
  pageCount: number | null;
  chunkCount: number;
  warnings: string[];
  createdAt: number;
  updatedAt: number;
}

export interface Citation {
  n: number;
  documentId: string;
  documentName: string;
  version: number;
  pageStart: number | null;
  pageEnd: number | null;
  section: string | null;
  quotes: string[];
  passage: string;
}

export interface MessageMeta {
  query?: string;
  documentsSearched?: number;
  passagesConsidered?: number;
  droppedClaims?: number;
  notFound?: string | null;
  judged?: boolean;
  reason?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  outcome: "answered" | "abstained" | "removed" | null;
  citations: Citation[];
  meta: MessageMeta;
  createdAt: number;
}

export interface Conversation { id: string; title: string; createdAt: number; updatedAt: number }

export interface UploadResult {
  name: string;
  ok: boolean;
  outcome?: "created" | "replaced" | "unchanged";
  previousVersion?: number;
  error?: string;
  document?: DocumentInfo;
}
