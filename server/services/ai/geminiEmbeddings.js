const { GoogleGenAI } = require('@google/genai');
const { Embeddings } = require('@langchain/core/embeddings');
const { VECTOR_DIM } = require('./deterministicFallback');
const { isTransientGeminiError, withTimeout } = require('./geminiChatModel');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function l2Normalize(values, expectedDim = VECTOR_DIM) {
  if (!Array.isArray(values) || values.length !== expectedDim) {
    throw new Error(
      `Unexpected embedding dimensionality: got ${values?.length ?? 0}, expected ${expectedDim}`
    );
  }
  let normSq = 0;
  for (let i = 0; i < values.length; i++) normSq += values[i] * values[i];
  const norm = Math.sqrt(normSq) || 1;
  return values.map((v) => v / norm);
}

/**
 * LangChain Embeddings implementation powered by @google/genai and gemini-embedding-2 (768 dims).
 * Uses true multi-content batching (up to 50 chunks per API call) so large 200+ page PDFs stay fast
 * and well inside Google Free Tier 100 RPM limits.
 */
class GeminiEmbeddings extends Embeddings {
  constructor(fields = {}) {
    super(fields);
    const apiKey = fields.apiKey || process.env.GEMINI_API_KEY;
    if (!apiKey || !String(apiKey).trim()) {
      throw new Error('GEMINI_API_KEY is required for GeminiEmbeddings');
    }
    this.client = new GoogleGenAI({ apiKey: String(apiKey).trim() });
    this.modelName = fields.model || process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2';
    this.outputDimensionality = fields.outputDimensionality || VECTOR_DIM;
    this.batchSize = fields.batchSize || 50;
    this.concurrency = fields.concurrency || 3;
    this.timeoutMs = fields.timeoutMs || 15000;
  }

  async _embedBatch(texts, taskType) {
    const contents = texts.map((t) => ({
      role: 'user',
      parts: [{ text: String(t || '').trim() || 'empty content' }],
    }));

    let res = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        res = await withTimeout(
          this.client.models.embedContent({
            model: this.modelName,
            contents,
            config: {
              outputDimensionality: this.outputDimensionality,
              taskType,
            },
          }),
          this.timeoutMs,
          'GeminiEmbeddings batch'
        );
        break;
      } catch (err) {
        if (!isTransientGeminiError(err) || attempt === 1) {
          throw err;
        }
        await sleep(300 * (attempt + 1));
      }
    }

    const rawList = res?.embeddings || [];
    if (rawList.length !== texts.length) {
      throw new Error(
        `Unexpected batch embedding count from ${this.modelName}: got ${rawList.length}, expected ${texts.length}`
      );
    }

    return rawList.map((entry) => l2Normalize(entry?.values, this.outputDimensionality));
  }

  async embedDocuments(documents) {
    const docs = Array.isArray(documents) ? documents : [];
    if (docs.length === 0) return [];

    const batches = [];
    for (let i = 0; i < docs.length; i += this.batchSize) {
      batches.push({ startIdx: i, slice: docs.slice(i, i + this.batchSize) });
    }

    const results = new Array(docs.length);
    const workerCount = Math.min(this.concurrency, batches.length);
    let nextBatchIdx = 0;

    const worker = async () => {
      while (true) {
        const bIdx = nextBatchIdx++;
        if (bIdx >= batches.length) break;
        const { startIdx, slice } = batches[bIdx];
        const vectors = await this._embedBatch(slice, 'RETRIEVAL_DOCUMENT');
        for (let k = 0; k < vectors.length; k++) {
          results[startIdx + k] = vectors[k];
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    return results;
  }

  async embedQuery(query) {
    const vectors = await this._embedBatch(
      [`task: search result | query: ${String(query || '')}`],
      'RETRIEVAL_QUERY'
    );
    return vectors[0];
  }
}

module.exports = {
  GeminiEmbeddings,
};
