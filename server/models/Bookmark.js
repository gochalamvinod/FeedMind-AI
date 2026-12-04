const mongoose = require('mongoose');

const bookmarkSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'userId is required'],
    },
    articleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Article',
      required: [true, 'articleId is required'],
    },
  },
  {
    collection: 'bookmarks',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

bookmarkSchema.index({ userId: 1, articleId: 1 }, { unique: true });
bookmarkSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.models.Bookmark || mongoose.model('Bookmark', bookmarkSchema);
