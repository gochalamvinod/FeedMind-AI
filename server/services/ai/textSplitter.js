const { RecursiveCharacterTextSplitter } = require('@langchain/textsplitters');
const { Document } = require('@langchain/core/documents');

const DEFAULT_CHUNK_SIZE = 900;
const DEFAULT_CHUNK_OVERLAP = 150;

/**
 * Split cleaned article text into overlapping LangChain Documents using RecursiveCharacterTextSplitter.
 */
async function splitArticleIntoDocuments({
  title,
  text,
  metadata = {},
  chunkSize = DEFAULT_CHUNK_SIZE,
  chunkOverlap = DEFAULT_CHUNK_OVERLAP,
}) {
  const body = String(text || '').trim();
  const safeTitle = String(title || '').trim();
  const fullText = body || safeTitle;

  if (!fullText) {
    return [];
  }

  let effectiveChunkSize = chunkSize;
  let effectiveOverlap = chunkOverlap;
  if (chunkSize === DEFAULT_CHUNK_SIZE && chunkOverlap === DEFAULT_CHUNK_OVERLAP) {
    if (fullText.length > 250000) {
      // Keep massive PDFs <= ~72 chunks so live Gemini embedding stays safely under 100 items/min Free Tier quota
      effectiveChunkSize = Math.max(5500, Math.min(7200, Math.ceil(fullText.length / 68)));
      effectiveOverlap = 350;
    } else if (fullText.length > 100000) {
      effectiveChunkSize = Math.max(3200, Math.min(5000, Math.ceil(fullText.length / 45)));
      effectiveOverlap = 250;
    } else if (fullText.length > 40000) {
      effectiveChunkSize = 1800;
      effectiveOverlap = 200;
    }
  }

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: effectiveChunkSize,
    chunkOverlap: effectiveOverlap,
    separators: ['\n\n', '\n', '. ', '! ', '? ', '; ', ', ', ' ', ''],
  });

  const baseDoc = new Document({
    pageContent: fullText,
    metadata,
  });

  const splitDocs = await splitter.splitDocuments([baseDoc]);

  return splitDocs.map((doc, idx) => {
    const chunkBody = String(doc.pageContent || '').trim();
    const formattedText = safeTitle
      ? `title: ${safeTitle} | text: ${chunkBody}`
      : chunkBody;

    return new Document({
      pageContent: chunkBody,
      metadata: {
        ...doc.metadata,
        chunkIndex: idx,
        embeddingInput: formattedText,
      },
    });
  });
}

module.exports = {
  DEFAULT_CHUNK_SIZE,
  DEFAULT_CHUNK_OVERLAP,
  splitArticleIntoDocuments,
};
