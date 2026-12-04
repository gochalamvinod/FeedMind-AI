const Article = require('../models/Article');
const Bookmark = require('../models/Bookmark');
const { PUBLIC_FEED_FILTER } = require('../utils/articleAccess');
const { getEmbeddings } = require('../services/ai/provider');
const { queryVectors } = require('../services/ai/chromaClient');
const { tokenize, scoreOverlap } = require('../services/ai/deterministicFallback');

function recencyScore(publishedAt) {
  const ts = publishedAt ? new Date(publishedAt).getTime() : Date.now();
  const ageDays = Math.max(0, (Date.now() - ts) / (1000 * 60 * 60 * 24));
  return Math.exp(-ageDays / 14);
}

/**
 * Personalized feed ranked by similarity to followed topics and bookmarks.
 * Resilient: if ChromaDB or the AI service fails, degrades cleanly to keyword+recency ranking.
 */
async function getPersonalizedFeed(req, res, next) {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const category = req.query.category ? String(req.query.category).trim() : '';

    const filter =
      category && category.toLowerCase() !== 'all'
        ? { $and: [PUBLIC_FEED_FILTER, { category }] }
        : { ...PUBLIC_FEED_FILTER };

    const [bookmarks, totalInDb] = await Promise.all([
      Bookmark.find({ userId: req.user.id }).populate('articleId', 'title category cleanContent').lean(),
      Article.countDocuments(filter),
    ]);

    const followedTopics = Array.isArray(req.user.followedTopics) ? req.user.followedTopics : [];
    const bookmarkSignals = bookmarks
      .map((b) => (b.articleId?.title ? `${b.articleId.title} ${b.articleId.category || ''}` : ''))
      .filter(Boolean);

    const hasProfile = followedTopics.length > 0 || bookmarkSignals.length > 0;
    const allArticles = hasProfile
      ? await Article.find(filter).sort({ publishedAt: -1 }).limit(500).lean()
      : await Article.find(filter)
          .sort({ publishedAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean();

    const bookmarkedIds = new Set(
      bookmarks.map((b) => b.articleId?._id?.toString() || b.articleId?.toString()).filter(Boolean)
    );
    const vectorScores = new Map();
    let degraded = false;

    if (hasProfile && allArticles.length > 0) {
      const profileText = [...followedTopics, ...followedTopics, ...bookmarkSignals.slice(0, 5)]
        .join(' | ')
        .trim();

      try {
        const embeddings = getEmbeddings();
        const queryVector = await embeddings.embedQuery(profileText);
        const matches = await queryVectors({
          queryEmbedding: queryVector,
          nResults: Math.min(60, Math.max(allArticles.length, 20)),
          category: category || undefined,
        });

        for (const m of matches) {
          const aid = m.metadata?.articleId;
          if (!aid) continue;
          const prev = vectorScores.get(aid) ?? -1;
          if (m.score > prev) {
            vectorScores.set(aid, m.score);
          }
        }
      } catch (err) {
        degraded = true;
        if (process.env.NODE_ENV !== 'test') {
          console.warn('[Feed] AI/Chroma personalization degraded gracefully:', err.message);
        }
      }
    }

    const topicTokens = tokenize(
      [...followedTopics, ...bookmarks.map((b) => `${b.articleId?.category || ''} ${b.articleId?.title || ''}`)].join(
        ' '
      )
    );

    const bookmarkedCategories = new Set(
      bookmarks.map((b) => String(b.articleId?.category || '').toLowerCase()).filter(Boolean)
    );
    const followedLower = new Set(followedTopics.map((t) => t.toLowerCase()));

    const scored = allArticles.map((article) => {
      const id = article._id.toString();
      const recency = recencyScore(article.publishedAt);
      const vecSim = vectorScores.has(id) ? Math.max(0, vectorScores.get(id)) : 0;

      const textOverlap = hasProfile
        ? scoreOverlap(
            topicTokens,
            `${article.title} ${article.category} ${(article.cleanContent || '').slice(0, 500)}`
          ).score
        : 0;

      const catLower = String(article.category || '').toLowerCase();
      const directTopicBoost =
        followedLower.has(catLower) || bookmarkedCategories.has(catLower) ? 0.2 : 0;

      const semanticPart = !degraded && vectorScores.has(id) ? vecSim : textOverlap;
      const relevanceScore = hasProfile
        ? Number((semanticPart * 0.6 + textOverlap * 0.15 + directTopicBoost + recency * 0.25).toFixed(4))
        : Number(recency.toFixed(4));

      return {
        ...article,
        relevanceScore,
        isBookmarked: bookmarkedIds.has(id),
      };
    });

    if (hasProfile) {
      scored.sort(
        (a, b) =>
          b.relevanceScore - a.relevanceScore ||
          new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
      );
    }

    const total = hasProfile ? scored.length : totalInDb;
    const startIdx = hasProfile ? (page - 1) * limit : 0;
    const paged = hasProfile ? scored.slice(startIdx, startIdx + limit) : scored;

    return res.status(200).json({
      articles: paged,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      personalized: hasProfile,
      degraded,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getPersonalizedFeed,
};
