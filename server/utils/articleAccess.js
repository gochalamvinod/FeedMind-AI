const mongoose = require('mongoose');
const env = require('../config/env');

const PUBLIC_FEED_FILTER = {
  $or: [{ originType: 'feed' }, { originType: { $exists: false } }],
};

/**
 * Resolve public base URL for locally stored document links and upload source metadata.
 */
function getLocalBaseUrl() {
  const base =
    process.env.RENDER_EXTERNAL_URL ||
    process.env.PUBLIC_URL ||
    `http://localhost:${env.port}`;
  return String(base).trim().replace(/\/+$/, '');
}

/**
 * Check whether a user is authorized to read/summarize/bookmark a given Article document.
 */
function canUserAccessArticle(article, user) {
  if (!article) return false;
  if (!article.originType || article.originType === 'feed') return true;
  if (!article.uploadedBy) return true;
  if (user?.role === 'admin') return true;

  const ownerId =
    typeof article.uploadedBy === 'object' && article.uploadedBy._id
      ? article.uploadedBy._id.toString()
      : article.uploadedBy.toString();
  const requesterId = user?.id || (user?._id ? user._id.toString() : '');
  return Boolean(requesterId && ownerId === String(requesterId));
}

/**
 * Build a MongoDB query filter restricting Article reads to public feeds plus the requester's uploads.
 */
function buildUserArticleAccessFilter(user, { feedOnly = false } = {}) {
  if (feedOnly || !user) {
    return PUBLIC_FEED_FILTER;
  }
  if (user.role === 'admin') {
    return {};
  }

  const rawId = user.id || user._id;
  const userObjId =
    rawId && mongoose.Types.ObjectId.isValid(rawId)
      ? new mongoose.Types.ObjectId(rawId)
      : rawId;

  return {
    $or: [
      { originType: 'feed' },
      { originType: { $exists: false } },
      ...(userObjId ? [{ uploadedBy: userObjId }] : []),
    ],
  };
}

module.exports = {
  PUBLIC_FEED_FILTER,
  getLocalBaseUrl,
  canUserAccessArticle,
  buildUserArticleAccessFilter,
};
