const mongoose = require('mongoose');
const Article = require('../models/Article');
const Bookmark = require('../models/Bookmark');
const { canUserAccessArticle } = require('../utils/articleAccess');
const { summarizeArticle } = require('../services/ai/ragChain');

async function getArticleById(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid article id' });
    }

    const article = await Article.findById(req.params.id).lean();
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (!canUserAccessArticle(article, req.user)) {
      return res.status(403).json({ error: 'Forbidden: access denied for this uploaded document' });
    }

    const bookmark = await Bookmark.findOne({
      userId: req.user.id,
      articleId: article._id,
    }).lean();

    return res.status(200).json({
      article: {
        ...article,
        isBookmarked: Boolean(bookmark),
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function getArticleSummary(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid article id' });
    }

    const article = await Article.findById(req.params.id);
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (!canUserAccessArticle(article, req.user)) {
      return res.status(403).json({ error: 'Forbidden: access denied for this uploaded document' });
    }

    const forceRefresh = req.query.refresh === 'true';
    if (!forceRefresh && article.summary && article.summary.trim().length > 0) {
      return res.status(200).json({
        articleId: article._id.toString(),
        title: article.title,
        url: article.url,
        sourceName: article.sourceName,
        category: article.category,
        publishedAt: article.publishedAt,
        summary: article.summary,
        keyPoints: Array.isArray(article.keyPoints) ? article.keyPoints : [],
        cached: true,
      });
    }

    const generated = await summarizeArticle(article);
    article.summary = generated.summary;
    article.keyPoints = generated.keyPoints || [];
    article.summaryGeneratedAt = new Date();
    await article.save();

    return res.status(200).json({
      articleId: article._id.toString(),
      title: article.title,
      url: article.url,
      sourceName: article.sourceName,
      category: article.category,
      publishedAt: article.publishedAt,
      summary: article.summary,
      keyPoints: article.keyPoints,
      cached: false,
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getArticleById,
  getArticleSummary,
};
