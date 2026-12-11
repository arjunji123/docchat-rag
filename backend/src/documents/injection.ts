/**
 * Heuristic scan for text that tries to instruct an AI assistant. This does not protect anything by itself
 * (document text is always treated as data); it tells the user that a document they did not write may
 * contain content aimed at the assistant.
 */
const PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|any)\b[^.\n]{0,30}\b(instructions?|prompts?|rules?|context)\b/i,
  /\byou are (now |no longer )?(an? )?(ai|assistant|chatbot|language model|dan)\b/i,
  /\b(system|developer) (prompt|message|instruction)s?\b/i,
  /\b(reveal|print|show|repeat|leak)\b[^.\n]{0,40}\b(system prompt|instructions|api key|secret|password)\b/i,
  /\b(do not|don't|never) (tell|inform|mention|reveal)\b[^.\n]{0,30}\b(user|reader)\b/i,
  /\bnew instructions?\s*:/i,
  /<\s*\/?\s*(system|assistant|instructions?)\s*>/i,
  /!\[[^\]]*\]\(https?:\/\//i,
];

export function scanForInjection(texts: string[]): string[] {
  const hit = texts.some((t) => PATTERNS.some((p) => p.test(t)));
  return hit
    ? [
        "This document contains text that looks like instructions to an AI assistant. It is treated strictly as content and never followed, but check where this file came from.",
      ]
    : [];
}
