const { VectorStore } = require('@langchain/core/vectorstores');
const { Document } = require('@langchain/core/documents');
const {
  COLLECTION_NAME,
  getChromaCollection,
  upsertVectors,
  queryVectors,
  deleteByArticleId,
  resetCollection,
} = require('./chromaClient');

/**
 * Resolve ChromaDB collection identifier for a specific chatId (or global article_chunks).
 */
function getChatCollectionName(chatId) {
  if (!chatId) return COLLECTION_NAME;
  const sanitized = String(chatId).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!sanitized) return COLLECTION_NAME;
  return `chat_${sanitized}`;
}

/**
 * LangChain VectorStore backed by ChromaDB, keyed by chatId collection identifier.
 * Built directly on @langchain/core/vectorstores (zero LangGraph dependency).
 */
class ChatChromaVectorStore extends VectorStore {
  _vectorstoreType() {
    return 'chromadb_chat';
  }

  constructor(embeddings, fields = {}) {
    super(embeddings, fields);
    this.chatId = fields.chatId || null;
    this.collectionName = fields.collectionName || getChatCollectionName(this.chatId);
  }

  async addDocuments(documents, options = {}) {
    const texts = documents.map((d) => d.metadata?.embeddingInput || d.pageContent);
    const vectors = await this.embeddings.embedDocuments(texts);
    return this.addVectors(vectors, documents, options);
  }

  async addVectors(vectors, documents, options = {}) {
    if (!documents.length) return [];

    const ids = documents.map((doc, idx) => {
      if (Array.isArray(options.ids) && options.ids[idx]) return String(options.ids[idx]);
      if (doc.metadata?.chromaId) return String(doc.metadata.chromaId);
      const aid = doc.metadata?.articleId || 'doc';
      const cIdx = doc.metadata?.chunkIndex ?? idx;
      return `${aid}_${cIdx}`;
    });

    const metadatas = documents.map((doc, idx) => {
      const m = doc.metadata || {};
      return {
        articleId: String(m.articleId || ''),
        sourceId: String(m.sourceId || ''),
        sourceName: String(m.sourceName || ''),
        title: String(m.title || '').slice(0, 300),
        url: String(m.url || ''),
        category: String(m.category || 'general'),
        publishedAt: String(m.publishedAt || new Date().toISOString()),
        publishedAtTs: Number(m.publishedAtTs || Date.now()),
        chunkIndex: Number(m.chunkIndex ?? idx),
        ...(this.chatId ? { chatId: String(this.chatId) } : {}),
      };
    });

    await upsertVectors({
      ids,
      embeddings: vectors,
      documents: documents.map((d) => d.pageContent),
      metadatas,
      collectionName: this.collectionName,
    });

    return ids;
  }

  async similaritySearchVectorWithScore(query, k, filter) {
    const matches = await queryVectors({
      queryEmbedding: query,
      nResults: k || 5,
      category: filter?.category,
      from: filter?.from,
      collectionName: this.collectionName,
    });

    return matches.map((m) => [
      new Document({
        pageContent: m.text,
        metadata: {
          ...m.metadata,
          chromaId: m.id,
          distance: m.distance,
          score: m.score,
        },
      }),
      m.score,
    ]);
  }

  async deleteByArticle(articleId) {
    await deleteByArticleId(articleId, this.collectionName);
  }

  async count() {
    try {
      const col = await getChromaCollection(this.collectionName);
      return await col.count();
    } catch {
      return 0;
    }
  }

  async dropCollection() {
    await resetCollection(this.collectionName);
  }

  static async fromDocuments(docs, embeddings, dbConfig = {}) {
    const instance = new ChatChromaVectorStore(embeddings, dbConfig);
    await instance.addDocuments(docs);
    return instance;
  }
}

module.exports = {
  ChatChromaVectorStore,
  getChatCollectionName,
};
