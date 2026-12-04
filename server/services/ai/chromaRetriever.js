const { BaseRetriever } = require('@langchain/core/retrievers');
const { Document } = require('@langchain/core/documents');
const { queryVectors } = require('./chromaClient');

/**
 * LangChain BaseRetriever backed by ChromaDB and 768-dimensional query embeddings.
 */
class ChromaRetriever extends BaseRetriever {
  constructor(fields = {}) {
    super(fields);
    this.lc_namespace = ['feedmind', 'retrievers', 'chroma'];
    this.embeddings = fields.embeddings;
    this.topK = fields.topK || 6;
    this.category = fields.category;
    this.from = fields.from;
    this.collectionName = fields.collectionName;
  }

  async _getRelevantDocuments(query) {
    if (!this.embeddings) {
      throw new Error('ChromaRetriever requires an Embeddings instance');
    }

    const queryEmbedding = await this.embeddings.embedQuery(query);
    const matches = await queryVectors({
      queryEmbedding,
      nResults: this.topK,
      category: this.category,
      from: this.from,
      collectionName: this.collectionName,
    });

    return matches.map(
      (match) =>
        new Document({
          pageContent: match.text,
          metadata: {
            ...match.metadata,
            chromaId: match.id,
            distance: match.distance,
            score: match.score,
          },
        })
    );
  }
}

module.exports = {
  ChromaRetriever,
};
