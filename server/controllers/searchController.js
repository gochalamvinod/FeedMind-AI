const Article = require('../models/Article');
const Bookmark = require('../models/Bookmark');
const { buildUserArticleAccessFilter } = require('../utils/articleAccess');
const { getEmbeddings, getAiMode } = require('../services/ai/provider');
const { DeterministicEmbeddings } = require('../services/ai/deterministicFallback');
const { ChromaRetriever } = require('../services/ai/chromaRetriever');

async function semanticSearch(req, res, next) {
  const startedAt = Date.now();
  try {
    const q = req.query.q ? String(req.query.q).trim() : '';
    if (!q) {
      return res.status(400).json({ error: 'Query parameter q is required' });
    }

    const category = req.query.category ? String(req.query.category).trim() : '';
    const from = req.query.from ? String(req.query.from).trim() : '';
    const limit = Math.min(30, Math.max(1, parseInt(req.query.limit, 10) || 10));

    let fromTs = null;
    if (from) {
      fromTs = Date.parse(from);
      if (Number.isNaN(fromTs)) {
        return res.status(400).json({ error: 'Invalid from date filter; expected ISO date string' });
      }
    }

    const userBookmarks = await Bookmark.find({ userId: req.user.id }).select('articleId').lean();
    const bookmarkedSet = new Set(userBookmarks.map((b) => b.articleId.toString()));

    let results = [];
    let degraded = false;

    try {
      const embeddings = getEmbeddings();
      const filterOpts = {
        topK: limit * 3,
        category: category && category.toLowerCase() !== 'all' ? category : undefined,
        from: fromTs || undefined,
      };
      const retriever = new ChromaRetriever({
        embeddings,
        ...filterOpts,
      });

      const docs = await retriever.invoke(q);
      if (getAiMode() === 'gemini') {
        try {
          const hasDetGlobal = await Article.exists({
            chatId: null,
            embeddingStatus: 'embedded',
            embeddingModel: 'deterministic',
          });
          if (hasDetGlobal) {
            const detDocs = await new ChromaRetriever({
              embeddings: new DeterministicEmbeddings(),
              ...filterOpts,
            }).invoke(q);
            docs.push(...detDocs);
          }
        } catch {
          // Non-blocking fallback check
        }
      }
      const bestByArticle = new Map();

      for (const doc of docs) {
        const m = doc.metadata || {};
        const aid = m.articleId;
        if (!aid) continue;

        const existing = bestByArticle.get(aid);
        const score = typeof m.score === 'number' ? m.score : 0;
        if (!existing || score > existing.score) {
          bestByArticle.set(aid, {
            articleId: aid,
            score,
            matchedChunk: doc.pageContent,
            chunkIndex: m.chunkIndex ?? 0,
            fallbackMeta: m,
          });
        }
      }

      const accessFilter = buildUserArticleAccessFilter(req.user);
      const orderedIds = Array.from(bestByArticle.keys());
      const dbArticles = orderedIds.length
        ? await Article.find(
            Object.keys(accessFilter).length > 0
              ? { $and: [{ _id: { $in: orderedIds } }, accessFilter] }
              : { _id: { $in: orderedIds } }
          ).lean()
        : [];
      const articleMap = new Map(dbArticles.map((a) => [a._id.toString(), a]));

      results = orderedIds
        .map((aid) => {
          const hit = bestByArticle.get(aid);
          const dbArticle = articleMap.get(aid);
          if (!dbArticle) return null;
          return {
            article: {
              ...dbArticle,
              isBookmarked: bookmarkedSet.has(aid),
            },
            score: hit.score,
            matchedChunk: hit.matchedChunk,
            chunkIndex: hit.chunkIndex,
          };
        })
        .filter(Boolean)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
    } catch (err) {
      degraded = true;
      // Fallback to MongoDB regex search if ChromaDB or embedding service fails
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      const accessFilter = buildUserArticleAccessFilter(req.user);
      const mongoClauses = [{ $or: [{ title: regex }, { cleanContent: regex }] }];
      if (Object.keys(accessFilter).length > 0) {
        mongoClauses.push(accessFilter);
      }
      if (category && category.toLowerCase() !== 'all') {
        mongoClauses.push({ category });
      }
      if (fromTs) {
        mongoClauses.push({ publishedAt: { $gte: new Date(fromTs) } });
      }

      const fallbackArticles = await Article.find({ $and: mongoClauses })
        .sort({ publishedAt: -1 })
        .limit(limit)
        .lean();

      results = fallbackArticles.map((article) => ({
        article: {
          ...article,
          isBookmarked: bookmarkedSet.has(article._id.toString()),
        },
        score: 0.5,
        matchedChunk: (article.cleanContent || article.title || '').slice(0, 300),
        chunkIndex: 0,
      }));
    }

    return res.status(200).json({
      query: q,
      filters: {
        category: category || null,
        from: from || null,
      },
      results,
      degraded,
      tookMs: Date.now() - startedAt,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  semanticSearch,
};
