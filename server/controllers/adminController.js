const mongoose = require('mongoose');
const env = require('../config/env');
const User = require('../models/User');
const Source = require('../models/Source');
const Article = require('../models/Article');
const Chunk = require('../models/Chunk');
const Bookmark = require('../models/Bookmark');
const Digest = require('../models/Digest');
const FetchLog = require('../models/FetchLog');
const PolicyRule = require('../models/PolicyRule');
const { checkChromaHealth, getAiMode } = require('../services/ai/provider');
const { getActivePolicies } = require('../services/ai/policyGuard');
const { retryFailedEmbeddings } = require('../services/ingestion/ingestionPipeline');

async function getAdminHealth(_req, res, next) {
  try {
    const mongoOk = mongoose.connection.readyState === 1;
    const [
      chroma,
      sources,
      userCount,
      articleCount,
      chunkCount,
      bookmarkCount,
      digestCount,
      fetchLogCount,
      failedArticlesCount,
      failedChunksCount,
    ] = await Promise.all([
      checkChromaHealth(),
      Source.find({}).sort({ updatedAt: -1 }).lean(),
      User.countDocuments(),
      Article.countDocuments(),
      Chunk.countDocuments(),
      Bookmark.countDocuments(),
      Digest.countDocuments(),
      FetchLog.countDocuments(),
      Article.countDocuments({ embeddingStatus: 'failed' }),
      Chunk.countDocuments({ embeddingStatus: 'failed' }),
    ]);

    const healthyCount = sources.filter((s) => s.lastStatus === 'ok').length;
    const failingCount = sources.filter((s) => s.lastStatus === 'error').length;
    const activeCount = sources.filter((s) => s.active).length;

    return res.status(200).json({
      status: mongoOk && chroma.ok ? 'healthy' : 'degraded',
      services: {
        mongodb: {
          ok: mongoOk,
          readyState: mongoose.connection.readyState,
          database: mongoose.connection.name || null,
          collections: {
            users: userCount,
            sources: sources.length,
            articles: articleCount,
            chunks: chunkCount,
            bookmarks: bookmarkCount,
            digests: digestCount,
            fetchlogs: fetchLogCount,
          },
        },
        chroma,
        ai: {
          mode: getAiMode(),
          geminiConfigured: env.isGeminiConfigured(),
          embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2',
          generationModel: env.geminiModel,
        },
      },
      sources: {
        total: sources.length,
        active: activeCount,
        healthy: healthyCount,
        failing: failingCount,
        details: sources.map((s) => ({
          _id: s._id,
          name: s.name,
          url: s.url,
          type: s.type,
          category: s.category,
          active: s.active,
          lastStatus: s.lastStatus,
          lastFetchedAt: s.lastFetchedAt,
          lastError: s.lastError,
          consecutiveFailures: s.consecutiveFailures,
        })),
      },
      embeddings: {
        failedArticles: failedArticlesCount,
        failedChunks: failedChunksCount,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function getFetchLogs(req, res, next) {
  try {
    const query = {};
    if (req.query.sourceId && mongoose.Types.ObjectId.isValid(req.query.sourceId)) {
      query.sourceId = req.query.sourceId;
    }
    if (req.query.status && ['success', 'error'].includes(req.query.status)) {
      query.status = req.query.status;
    }

    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const logs = await FetchLog.find(query).sort({ createdAt: -1 }).limit(limit).lean();

    return res.status(200).json({ logs });
  } catch (err) {
    return next(err);
  }
}

async function getEmbeddingFailures(_req, res, next) {
  try {
    const [failedArticles, failedChunks] = await Promise.all([
      Article.find({ embeddingStatus: 'failed' })
        .select('_id title url sourceName category embeddingStatus embeddingError updatedAt')
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean(),
      Chunk.find({ embeddingStatus: 'failed' })
        .select('_id articleId sourceId chromaId chunkIndex errorMessage updatedAt')
        .sort({ updatedAt: -1 })
        .limit(100)
        .lean(),
    ]);

    return res.status(200).json({
      failedArticles,
      failedChunks,
    });
  } catch (err) {
    return next(err);
  }
}

async function triggerRetryEmbeddings(_req, res, next) {
  try {
    const result = await retryFailedEmbeddings();
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function listUsers(_req, res, next) {
  try {
    const users = await User.find({}).sort({ createdAt: -1 });
    return res.status(200).json({ users: users.map((u) => u.toSafeJSON()) });
  } catch (err) {
    return next(err);
  }
}

async function listPolicies(_req, res, next) {
  try {
    const policies = await getActivePolicies();
    return res.status(200).json(policies);
  } catch (err) {
    return next(err);
  }
}

async function createPolicy(req, res, next) {
  try {
    const { name, description = '', blockedPatterns = [] } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Policy name is required' });
    }

    const patterns = Array.isArray(blockedPatterns)
      ? blockedPatterns.map((p) => String(p).trim()).filter(Boolean)
      : String(blockedPatterns)
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean);

    const rule = await PolicyRule.create({
      name: String(name).trim(),
      description: String(description || '').trim(),
      blockedPatterns: patterns,
      active: true,
      createdBy: req.user.id,
    });

    return res.status(201).json({ policy: rule });
  } catch (err) {
    return next(err);
  }
}

async function deletePolicy(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid policy id' });
    }
    const deleted = await PolicyRule.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Policy rule not found' });
    }
    return res.status(200).json({ message: 'Policy deleted', id: req.params.id });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getAdminHealth,
  getFetchLogs,
  getEmbeddingFailures,
  triggerRetryEmbeddings,
  listUsers,
  listPolicies,
  createPolicy,
  deletePolicy,
};
