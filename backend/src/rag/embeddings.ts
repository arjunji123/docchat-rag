import path from "node:path";

export interface Embedder {
  embedDocuments(texts: string[]): Promise<Float32Array[]>;
  embedQuery(text: string): Promise<Float32Array>;
  readonly dim: number;
}

const MODEL = "Xenova/bge-small-en-v1.5";
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

/**
 * Local embeddings (no document text leaves the machine for embedding). The model is downloaded once
 * on first use and cached under DATA_DIR/models.
 */
export class LocalEmbedder implements Embedder {
  readonly dim = 384;
  private pipe: Promise<(texts: string[], opts: object) => Promise<{ data: Float32Array; dims: number[] }>> | null = null;

  constructor(private cacheDir: string) {}

  private load() {
    if (!this.pipe) {
      this.pipe = (async () => {
        const { pipeline, env } = await import("@huggingface/transformers");
        env.cacheDir = path.resolve(this.cacheDir);
        const p = await pipeline("feature-extraction", MODEL, { dtype: "q8" });
        return p as unknown as (texts: string[], opts: object) => Promise<{ data: Float32Array; dims: number[] }>;
      })();
      this.pipe.catch(() => { this.pipe = null; }); // allow retry after a transient download failure
    }
    return this.pipe;
  }

  private async run(texts: string[]): Promise<Float32Array[]> {
    const pipe = await this.load();
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 16) {
      const batch = texts.slice(i, i + 16);
      const t = await pipe(batch, { pooling: "cls", normalize: true });
      const d = t.dims[1]!;
      for (let j = 0; j < batch.length; j++) out.push(Float32Array.from(t.data.subarray(j * d, (j + 1) * d)));
    }
    return out;
  }

  embedDocuments(texts: string[]) {
    return this.run(texts);
  }

  async embedQuery(text: string) {
    return (await this.run([QUERY_PREFIX + text]))[0]!;
  }
}
