const { ChromaClient } = require('chromadb');
const env = require('../../config/env');

const COLLECTION_NAME = process.env.CHROMA_COLLECTION || 'article_chunks';

let cachedKey = null;
let cachedClient = null;
let cachedCollections = new Map();

function parseChromaUrl(rawUrl) {
  let target = (rawUrl || env.chromaUrl || 'http://localhost:8000').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(target)) {
    target = `http://${target}`;
  }
  const parsed = new URL(target);
  const ssl = parsed.protocol === 'https:';
  const port = parsed.port ? Number(parsed.port) : ssl ? 443 : 80;
  return {
    normalized: `${parsed.protocol}//${parsed.hostname}:${port}`,
    host: parsed.hostname,
    port,
    ssl,
  };
}

function getClient() {
  const { normalized, host, port, ssl } = parseChromaUrl(env.chromaUrl);
  if (cachedClient && cachedKey === normalized) {
    return cachedClient;
  }

  const clientArgs = { host, port, ssl };
  if (process.env.CHROMA_TENANT) clientArgs.tenant = process.env.CHROMA_TENANT;
  if (process.env.CHROMA_DATABASE) clientArgs.database = process.env.CHROMA_DATABASE;
  if (process.env.CHROMA_API_KEY) {
    clientArgs.headers = { 'x-chroma-token': process.env.CHROMA_API_KEY };
  }

  cachedClient = new ChromaClient(clientArgs);
  cachedKey = normalized;
  cachedCollections = new Map();
  return cachedClient;
}

/**
 * Retrieve or create the ChromaDB collection configured for 768-dim cosine similarity
 * with embeddingFunction: null (explicit precomputed Gemini / deterministic vectors).
 */
async function getChromaCollection(collectionName = COLLECTION_NAME) {
  const client = getClient();
  const cacheKey = `${cachedKey}:${collectionName}`;
  if (cachedCollections.has(cacheKey)) {
    return cachedCollections.get(cacheKey);
  }

  const collection = await client.getOrCreateCollection({
    name: collectionName,
    embeddingFunction: null,
    metadata: {
      'hnsw:space': 'cosine',
      description: 'FeedMind AI 768-dimensional article chunk embeddings',
    },
  });

  cachedCollections.set(cacheKey, collection);
  return collection;
}

function buildWhereClause({ category, from } = {}) {
  const clauses = [];

  if (category && typeof category === 'string' && category.trim() && category.trim().toLowerCase() !== 'all') {
    clauses.push({ category: { $eq: category.trim() } });
  }

  if (from) {
    const ts = typeof from === 'number' ? from : Date.parse(from);
    if (!Number.isNaN(ts)) {
      clauses.push({ publishedAtTs: { $gte: ts } });
    }
  }

  if (clauses.length === 0) return undefined;
  if (clauses.length === 1) return clauses[0];
  return { $and: clauses };
}

async function upsertVectors({ ids, embeddings, documents, metadatas, collectionName = COLLECTION_NAME }) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const collection = await getChromaCollection(collectionName);
  const batchSize = 100;
  for (let i = 0; i < ids.length; i += batchSize) {
    await collection.upsert({
      ids: ids.slice(i, i + batchSize),
      embeddings: embeddings.slice(i, i + batchSize),
      documents: documents.slice(i, i + batchSize),
      metadatas: metadatas.slice(i, i + batchSize),
    });
  }
}

async function deleteByArticleId(articleId, collectionName = COLLECTION_NAME) {
  if (!articleId) return;
  const collection = await getChromaCollection(collectionName);
  await collection.delete({
    where: { articleId: { $eq: String(articleId) } },
  });
}

async function deleteBySourceId(sourceId, collectionName = COLLECTION_NAME) {
  if (!sourceId) return;
  const collection = await getChromaCollection(collectionName);
  await collection.delete({
    where: { sourceId: { $eq: String(sourceId) } },
  });
}

async function queryVectors({
  queryEmbedding,
  nResults = 8,
  category,
  from,
  collectionName = COLLECTION_NAME,
}) {
  const collection = await getChromaCollection(collectionName);
  const totalCount = await collection.count();
  if (!totalCount || totalCount === 0) {
    return [];
  }

  const limit = Math.max(1, Math.min(Number(nResults) || 8, totalCount));
  const where = buildWhereClause({ category, from });

  const queryArgs = {
    queryEmbeddings: [queryEmbedding],
    nResults: limit,
    include: ['documents', 'metadatas', 'distances'],
  };
  if (where) {
    queryArgs.where = where;
  }

  const res = await collection.query(queryArgs);
  const ids = res?.ids?.[0] || [];
  const docs = res?.documents?.[0] || [];
  const metas = res?.metadatas?.[0] || [];
  const distances = res?.distances?.[0] || [];

  const matches = [];
  for (let i = 0; i < ids.length; i++) {
    const distance = typeof distances[i] === 'number' ? distances[i] : 1;
    // Chroma cosine distance lies in [0, 2]; similarity = 1 - distance
    const score = Number(Math.max(-1, Math.min(1, 1 - distance)).toFixed(4));
    matches.push({
      id: ids[i],
      text: docs[i] || '',
      metadata: metas[i] || {},
      distance,
      score,
    });
  }

  return matches;
}

async function checkChromaHealth(collectionName = COLLECTION_NAME) {
  try {
    const client = getClient();
    const heartbeat = await client.heartbeat();
    const collection = await getChromaCollection(collectionName);
    const count = await collection.count();
    return {
      ok: true,
      url: env.chromaUrl,
      collection: collectionName,
      vectorCount: count,
      heartbeat,
    };
  } catch (err) {
    return {
      ok: false,
      url: env.chromaUrl,
      collection: collectionName,
      vectorCount: 0,
      error: err.message,
    };
  }
}

async function deleteCollection(collectionName = COLLECTION_NAME) {
  const client = getClient();
  const cacheKey = `${cachedKey}:${collectionName}`;
  cachedCollections.delete(cacheKey);
  try {
    await client.deleteCollection({ name: collectionName });
  } catch (err) {
    // Ignore if collection does not exist yet
  }
}

async function resetCollection(collectionName = COLLECTION_NAME) {
  await deleteCollection(collectionName);
  return getChromaCollection(collectionName);
}

function clearChromaCache() {
  cachedKey = null;
  cachedClient = null;
  cachedCollections = new Map();
}

module.exports = {
  COLLECTION_NAME,
  parseChromaUrl,
  getChromaCollection,
  buildWhereClause,
  upsertVectors,
  deleteByArticleId,
  deleteBySourceId,
  queryVectors,
  checkChromaHealth,
  deleteCollection,
  resetCollection,
  clearChromaCache,
};
