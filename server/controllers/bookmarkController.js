const mongoose = require('mongoose');
const Bookmark = require('../models/Bookmark');
const Article = require('../models/Article');
const { canUserAccessArticle } = require('../utils/articleAccess');

async function listBookmarks(req, res, next) {
  try {
    const rows = await Bookmark.find({ userId: req.user.id })
      .populate('articleId')
      .sort({ createdAt: -1 })
      .lean();

    const bookmarks = rows
      .filter((r) => Boolean(r.articleId) && canUserAccessArticle(r.articleId, req.user))
      .map((r) => ({
        _id: r._id,
        articleId: r.articleId._id,
        article: r.articleId,
        createdAt: r.createdAt,
      }));

    return res.status(200).json({ bookmarks });
  } catch (err) {
    return next(err);
  }
}

async function addBookmark(req, res, next) {
  try {
    const { articleId } = req.body || {};
    if (!articleId || !mongoose.Types.ObjectId.isValid(articleId)) {
      return res.status(400).json({ error: 'A valid articleId is required' });
    }

    const article = await Article.findById(articleId);
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (!canUserAccessArticle(article, req.user)) {
      return res.status(403).json({ error: 'Forbidden: access denied for this uploaded document' });
    }

    const existing = await Bookmark.findOne({ userId: req.user.id, articleId: article._id });
    if (existing) {
      return res.status(200).json({
        bookmark: {
          _id: existing._id,
          userId: existing.userId,
          articleId: article._id,
          article,
          createdAt: existing.createdAt,
        },
        alreadyBookmarked: true,
      });
    }

    const created = await Bookmark.create({
      userId: req.user.id,
      articleId: article._id,
    });

    return res.status(201).json({
      bookmark: {
        _id: created._id,
        userId: created.userId,
        articleId: article._id,
        article,
        createdAt: created.createdAt,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function deleteBookmark(req, res, next) {
  try {
    const targetId = req.params.id;
    if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) {
      return res.status(400).json({ error: 'Valid bookmark or article id is required' });
    }

    const deleted = await Bookmark.findOneAndDelete({
      userId: req.user.id,
      $or: [{ articleId: targetId }, { _id: targetId }],
    });

    if (!deleted) {
      return res.status(404).json({ error: 'Bookmark not found' });
    }

    return res.status(200).json({
      message: 'Bookmark removed',
      articleId: deleted.articleId.toString(),
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listBookmarks,
  addBookmark,
  deleteBookmark,
};
