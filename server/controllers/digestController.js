const Article = require('../models/Article');
const Digest = require('../models/Digest');
const { PUBLIC_FEED_FILTER } = require('../utils/articleAccess');
const { summarizeTopicDigest } = require('../services/ai/ragChain');
const { splitSentences } = require('../services/ai/deterministicFallback');

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

async function getDailyDigest(req, res, next) {
  try {
    const requestedDate = req.query.date ? String(req.query.date).trim() : new Date().toISOString().slice(0, 10);
    if (!DATE_REGEX.test(requestedDate)) {
      return res.status(400).json({ error: 'date must be in YYYY-MM-DD format' });
    }

    const topicFilter = req.query.topic ? String(req.query.topic).trim() : '';
    const forceRefresh = req.query.refresh === 'true';

    const digestQuery = { date: requestedDate };
    if (topicFilter && topicFilter.toLowerCase() !== 'all') {
      digestQuery.topic = topicFilter;
    }

    if (!forceRefresh) {
      const existing = await Digest.find(digestQuery).sort({ topic: 1 }).lean();
      if (existing.length > 0) {
        return res.status(200).json({
          date: requestedDate,
          cached: true,
          digests: existing,
        });
      }
    }

    // Load public feed articles published on requestedDate, or latest feed articles if none match that exact day
    const dayStart = new Date(`${requestedDate}T00:00:00.000Z`);
    const dayEnd = new Date(`${requestedDate}T23:59:59.999Z`);

    const articleClauses = [PUBLIC_FEED_FILTER, { publishedAt: { $gte: dayStart, $lte: dayEnd } }];
    if (topicFilter && topicFilter.toLowerCase() !== 'all') {
      articleClauses.push({ category: topicFilter });
    }

    let articles = await Article.find({ $and: articleClauses })
      .sort({ publishedAt: -1 })
      .limit(40)
      .lean();

    let usedFallback = false;
    if (articles.length === 0) {
      usedFallback = true;
      const fallbackFilter =
        topicFilter && topicFilter.toLowerCase() !== 'all'
          ? { $and: [PUBLIC_FEED_FILTER, { category: topicFilter }] }
          : { ...PUBLIC_FEED_FILTER };
      articles = await Article.find(fallbackFilter).sort({ publishedAt: -1 }).limit(30).lean();
    }

    if (articles.length === 0) {
      return res.status(200).json({
        date: requestedDate,
        cached: false,
        digests: [],
      });
    }

    const byTopic = new Map();
    for (const article of articles) {
      const topic = article.category || 'general';
      if (!byTopic.has(topic)) {
        byTopic.set(topic, []);
      }
      byTopic.get(topic).push(article);
    }

    const generatedDigests = [];
    for (const [topic, topicArticles] of byTopic.entries()) {
      const synthesized = await summarizeTopicDigest({
        date: requestedDate,
        topic,
        articles: topicArticles,
      });

      const highlights = topicArticles.slice(0, 5).map((a) => ({
        title: a.title,
        url: a.url,
        articleId: a._id,
        takeaway:
          a.summary ||
          splitSentences(a.cleanContent || '')[0] ||
          (a.cleanContent || a.title).slice(0, 180),
      }));

      const digestPayload = {
        date: requestedDate,
        topic,
        summary: synthesized.summary,
        highlights,
        articleIds: topicArticles.map((a) => a._id),
        generatedBy: synthesized.mode === 'gemini' ? 'gemini' : 'deterministic',
      };

      // Cache only when articles genuinely belong to requestedDate so later same-day ingests aren't masked
      if (!usedFallback) {
        const saved = await Digest.findOneAndUpdate(
          { date: requestedDate, topic },
          digestPayload,
          { upsert: true, new: true, setDefaultsOnInsert: true }
        ).lean();
        generatedDigests.push(saved);
      } else {
        generatedDigests.push(digestPayload);
      }
    }

    generatedDigests.sort((a, b) => a.topic.localeCompare(b.topic));

    return res.status(200).json({
      date: requestedDate,
      cached: false,
      fallback: usedFallback,
      digests: generatedDigests,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getDailyDigest,
};
