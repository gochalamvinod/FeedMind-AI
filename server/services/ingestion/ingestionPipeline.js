const Source = require('../../models/Source');
const Article = require('../../models/Article');
const Chunk = require('../../models/Chunk');
const FetchLog = require('../../models/FetchLog');
const { PUBLIC_FEED_FILTER } = require('../../utils/articleAccess');
const { computeContentHash, titleSimilarity } = require('./cleaner');
const { fetchItemsFromSource } = require('./fetcherService');
const { splitArticleIntoDocuments } = require('../ai/textSplitter');
const { getEmbeddings, getAiMode } = require('../ai/provider');
const { DeterministicEmbeddings } = require('../ai/deterministicFallback');
const { COLLECTION_NAME, getChromaCollection, deleteByArticleId } = require('../ai/chromaClient');
const { ChatChromaVectorStore, getChatCollectionName } = require('../ai/chatVectorStore');

/**
 * Split, embed, and store chunks in both ChromaDB (keyed by chatId via LangChain VectorStore) and MongoDB.
 */
async function vectorizeArticle(article, sourceName = '', targetCollection = null) {
  const articleIdStr = article._id.toString();
  const collectionName =
    targetCollection || (article.chatId ? getChatCollectionName(article.chatId) : COLLECTION_NAME);

  const docs = await splitArticleIntoDocuments({
    title: article.title,
    text: article.cleanContent || article.rawContent || article.title,
    metadata: {
      articleId: articleIdStr,
      sourceId: article.sourceId.toString(),
      sourceName: sourceName || article.sourceName || '',
      title: article.title,
      url: article.url,
      category: article.category || 'general',
      publishedAt: new Date(article.publishedAt || Date.now()).toISOString(),
      publishedAtTs: new Date(article.publishedAt || Date.now()).getTime(),
    },
  });

  if (docs.length === 0) {
    try {
      await deleteByArticleId(articleIdStr, collectionName);
    } catch {
      // Ignore if Chroma collection has no prior vectors
    }
    await Chunk.deleteMany({ articleId: article._id });
    article.embeddingStatus = 'embedded';
    article.embeddingError = null;
    article.chunkCount = 0;
    await article.save();
    return { embedded: 0, failed: 0 };
  }

  let embeddingsProvider;
  try {
    embeddingsProvider = getEmbeddings();
  } catch (err) {
    if (article.embeddingStatus !== 'embedded') {
      await markArticleChunksFailed(article, docs, err.message);
    }
    return { embedded: 0, failed: docs.length, error: err.message };
  }

  const inputs = docs.map((d) => d.metadata.embeddingInput || d.pageContent);
  let activeEmbeddingsProvider = embeddingsProvider;
  let usedEmbeddingModel = getAiMode() === 'gemini' ? 'gemini' : 'deterministic';

  try {
    let vectors;
    try {
      vectors = await activeEmbeddingsProvider.embedDocuments(inputs);
    } catch (embedErr) {
      // Seamless Free Tier quota fallback: if live Gemini embedding hits 429/503 on massive PDFs,
      // fall back cleanly to 768-dim local embeddings so indexing succeeds reliably.
      if (
        process.env.NODE_ENV !== 'test' &&
        usedEmbeddingModel === 'gemini' &&
        /429|resource_exhausted|quota|rate limit|503|timed out|unavailable/i.test(embedErr?.message || '')
      ) {
        activeEmbeddingsProvider = new DeterministicEmbeddings();
        usedEmbeddingModel = 'deterministic';
        vectors = await activeEmbeddingsProvider.embedDocuments(inputs);
      } else {
        throw embedErr;
      }
    }

    // Clear stale vectors/chunks ONLY after new vectors are computed so failed re-indexes never corrupt old data
    try {
      await deleteByArticleId(articleIdStr, collectionName);
    } catch {
      // Proceed even if Chroma collection has no prior vectors for this article
    }
    await Chunk.deleteMany({ articleId: article._id });

    const ids = [];
    const embeddings = [];
    const documents = [];
    const metadatas = [];
    const chunkDocs = [];

    const publishedAtIso = new Date(article.publishedAt || Date.now()).toISOString();
    const publishedAtTs = new Date(article.publishedAt || Date.now()).getTime();

    for (let i = 0; i < docs.length; i++) {
      const vec = vectors[i];
      if (!Array.isArray(vec) || vec.length !== 768) {
        throw new Error(`Invalid vector dimension ${vec?.length ?? 0} at chunk ${i}`);
      }

      const chromaId = `${articleIdStr}_${i}`;
      ids.push(chromaId);
      embeddings.push(vec);
      documents.push(docs[i].pageContent);
      metadatas.push({
        articleId: articleIdStr,
        sourceId: article.sourceId.toString(),
        sourceName: sourceName || article.sourceName || '',
        title: String(article.title).slice(0, 300),
        url: article.url,
        category: article.category || 'general',
        publishedAt: publishedAtIso,
        publishedAtTs,
        chunkIndex: i,
      });

      chunkDocs.push({
        articleId: article._id,
        sourceId: article.sourceId,
        chromaId,
        chunkIndex: i,
        text: docs[i].pageContent,
        contentHash: article.contentHash,
        embeddingDim: 768,
        embeddingStatus: 'embedded',
        errorMessage: null,
      });
    }

    const vectorStore = new ChatChromaVectorStore(activeEmbeddingsProvider, {
      chatId: article.chatId ? article.chatId.toString() : null,
      collectionName,
    });
    await vectorStore.addVectors(embeddings, docs, { ids });
    await Chunk.insertMany(chunkDocs);

    article.embeddingStatus = 'embedded';
    article.embeddingModel = usedEmbeddingModel;
    article.embeddingError = null;
    article.chunkCount = chunkDocs.length;
    await article.save();

    return { embedded: chunkDocs.length, failed: 0, embeddingModel: usedEmbeddingModel };
  } catch (err) {
    await markArticleChunksFailed(article, docs, err.message);
    return { embedded: 0, failed: docs.length, error: err.message };
  }
}

async function markArticleChunksFailed(article, docs, errorMessage) {
  const articleIdStr = article._id.toString();
  await Chunk.deleteMany({ articleId: article._id });
  const failedChunks = docs.map((doc, idx) => ({
    articleId: article._id,
    sourceId: article.sourceId,
    chromaId: `${articleIdStr}_${idx}`,
    chunkIndex: idx,
    text: doc.pageContent,
    contentHash: article.contentHash,
    embeddingDim: 768,
    embeddingStatus: 'failed',
    errorMessage: String(errorMessage || 'Embedding failed'),
  }));

  if (failedChunks.length > 0) {
    await Chunk.insertMany(failedChunks);
  }

  article.embeddingStatus = 'failed';
  article.embeddingError = String(errorMessage || 'Embedding failed');
  article.chunkCount = failedChunks.length;
  await article.save();
}

/**
 * Ingest a single source: fetch -> clean -> deduplicate -> hash check -> chunk & embed -> log.
 */
async function ingestSource(sourceOrId) {
  const startedAt = Date.now();
  const source =
    typeof sourceOrId === 'string' || sourceOrId?._bsontype
      ? await Source.findById(sourceOrId)
      : sourceOrId;

  if (!source) {
    throw new Error('Source not found');
  }

  const stats = {
    fetched: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
  };

  try {
    const rawItems = await fetchItemsFromSource(source);
    stats.fetched = rawItems.length;

    const recentArticles = await Article.find(PUBLIC_FEED_FILTER)
      .select('title url contentHash')
      .sort({ publishedAt: -1 })
      .limit(200)
      .lean();

    const batchSeenUrls = new Set();
    const batchSeenHashes = new Set();

    for (const item of rawItems) {
      if (!item.url || !item.title || batchSeenUrls.has(item.url)) {
        stats.skipped++;
        continue;
      }
      batchSeenUrls.add(item.url);

      const contentHash = computeContentHash(item.title, item.cleanContent);
      if (batchSeenHashes.has(contentHash)) {
        stats.skipped++;
        continue;
      }

      // Check existing feed article by canonical URL or (sourceId, guid)
      const lookupClauses = [{ url: item.url }];
      if (item.guid) {
        lookupClauses.push({ sourceId: source._id, guid: item.guid });
      }
      const existing = await Article.findOne({
        $and: [PUBLIC_FEED_FILTER, { $or: lookupClauses }],
      });

      if (existing) {
        if (existing.contentHash === contentHash && existing.embeddingStatus === 'embedded') {
          // Unchanged content must NOT be re-embedded
          stats.skipped++;
          continue;
        }

        // Content changed or previously failed embedding -> update & re-embed
        existing.title = item.title;
        existing.url = item.url;
        existing.author = item.author;
        existing.category = item.category || source.category;
        existing.publishedAt = item.publishedAt;
        existing.rawContent = item.rawContent;
        existing.cleanContent = item.cleanContent;
        existing.contentHash = contentHash;
        existing.summary = null;
        existing.keyPoints = [];
        existing.summaryGeneratedAt = null;
        existing.sourceName = source.name;
        await existing.save();

        const vecResult = await vectorizeArticle(existing, source.name);
        if (vecResult.failed > 0) stats.failed++;
        stats.updated++;
        batchSeenHashes.add(contentHash);
        continue;
      }

      // Cross-source deduplication across public feed articles: identical contentHash OR high title similarity
      const duplicateByHash = await Article.findOne({
        $and: [PUBLIC_FEED_FILTER, { contentHash }],
      })
        .select('_id')
        .lean();
      if (duplicateByHash) {
        stats.skipped++;
        continue;
      }

      const nearDuplicate = recentArticles.some(
        (recent) => titleSimilarity(recent.title, item.title) >= 0.88
      );
      if (nearDuplicate) {
        stats.skipped++;
        continue;
      }

      const createdArticle = await Article.create({
        sourceId: source._id,
        sourceName: source.name,
        guid: item.guid,
        url: item.url,
        title: item.title,
        author: item.author,
        category: item.category || source.category,
        publishedAt: item.publishedAt,
        rawContent: item.rawContent,
        cleanContent: item.cleanContent,
        contentHash,
        embeddingStatus: 'pending',
      });

      const vecResult = await vectorizeArticle(createdArticle, source.name);
      if (vecResult.failed > 0) stats.failed++;

      stats.created++;
      batchSeenHashes.add(contentHash);
      recentArticles.unshift({
        title: createdArticle.title,
        url: createdArticle.url,
        contentHash: createdArticle.contentHash,
      });
    }

    source.lastFetchedAt = new Date();
    source.lastStatus = 'ok';
    source.lastError = null;
    source.consecutiveFailures = 0;
    await source.save();

    const fetchLog = await FetchLog.create({
      sourceId: source._id,
      sourceName: source.name,
      status: 'success',
      itemsFetched: stats.fetched,
      itemsCreated: stats.created,
      itemsUpdated: stats.updated,
      itemsSkipped: stats.skipped,
      errorMessage: null,
      durationMs: Date.now() - startedAt,
    });

    return { source, fetchLog, stats };
  } catch (err) {
    source.lastFetchedAt = new Date();
    source.lastStatus = 'error';
    source.lastError = err.message;
    source.consecutiveFailures = (source.consecutiveFailures || 0) + 1;
    await source.save();

    const fetchLog = await FetchLog.create({
      sourceId: source._id,
      sourceName: source.name,
      status: 'error',
      itemsFetched: stats.fetched,
      itemsCreated: stats.created,
      itemsUpdated: stats.updated,
      itemsSkipped: stats.skipped,
      errorMessage: err.message,
      durationMs: Date.now() - startedAt,
    });

    return { source, fetchLog, stats, error: err.message };
  }
}

/**
 * Ingest all active sources (or only those due based on fetchIntervalMinutes).
 */
async function ingestAllActiveSources({ respectInterval = false } = {}) {
  const sources = await Source.find({ active: true });
  const now = Date.now();
  const results = [];

  for (const source of sources) {
    if (respectInterval && source.lastFetchedAt) {
      const intervalMs = (source.fetchIntervalMinutes || 60) * 60 * 1000;
      if (now - new Date(source.lastFetchedAt).getTime() < intervalMs) {
        continue;
      }
    }
    const result = await ingestSource(source);
    results.push(result);
  }

  return results;
}

/**
 * Retry embedding for all articles currently marked embeddingStatus='failed' or 'pending'.
 */
async function retryFailedEmbeddings() {
  const failedArticles = await Article.find({
    embeddingStatus: { $in: ['failed', 'pending'] },
  });

  let succeeded = 0;
  let failed = 0;

  for (const article of failedArticles) {
    const res = await vectorizeArticle(article, article.sourceName);
    if (res.failed === 0) {
      succeeded++;
    } else {
      failed++;
    }
  }

  return {
    retried: failedArticles.length,
    succeeded,
    failed,
  };
}

/**
 * Re-index MongoDB articles when ChromaDB restarted with empty ephemeral storage (e.g., /tmp/chroma_data).
 */
async function syncMissingChromaVectors({ chatId = null } = {}) {
  try {
    const colName = chatId ? getChatCollectionName(chatId) : COLLECTION_NAME;
    const col = await getChromaCollection(colName);
    const count = await col.count();
    if (count > 0) return { synced: 0 };

    const filter = chatId
      ? { chatId, embeddingStatus: 'embedded' }
      : { chatId: null, embeddingStatus: 'embedded' };
    const articles = await Article.find(filter).limit(200);
    let synced = 0;
    for (const article of articles) {
      const res = await vectorizeArticle(article, article.sourceName, colName);
      if (res.failed === 0) synced++;
    }
    return { synced };
  } catch {
    return { synced: 0 };
  }
}

module.exports = {
  vectorizeArticle,
  ingestSource,
  ingestAllActiveSources,
  retryFailedEmbeddings,
  syncMissingChromaVectors,
};
