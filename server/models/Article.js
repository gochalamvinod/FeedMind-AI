const mongoose = require('mongoose');

const articleSchema = new mongoose.Schema(
  {
    sourceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Source',
      required: [true, 'sourceId is required'],
    },
    sourceName: {
      type: String,
      trim: true,
      default: '',
    },
    originType: {
      type: String,
      enum: {
        values: ['feed', 'url', 'document'],
        message: 'originType must be feed, url, or document',
      },
      default: 'feed',
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    chatId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ChatSession',
      default: null,
    },
    fileName: {
      type: String,
      trim: true,
      default: null,
    },
    mimeType: {
      type: String,
      trim: true,
      default: null,
    },
    rawBytes: {
      type: Number,
      default: 0,
      min: [0, 'rawBytes cannot be negative'],
    },
    estimatedTokens: {
      type: Number,
      default: 0,
      min: [0, 'estimatedTokens cannot be negative'],
    },
    guid: {
      type: String,
      trim: true,
      default: null,
    },
    url: {
      type: String,
      required: [true, 'Article URL is required'],
      unique: true,
      trim: true,
    },
    title: {
      type: String,
      required: [true, 'Article title is required'],
      trim: true,
    },
    author: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      trim: true,
      default: 'general',
    },
    publishedAt: {
      type: Date,
      default: Date.now,
    },
    rawContent: {
      type: String,
      default: '',
    },
    cleanContent: {
      type: String,
      default: '',
    },
    contentHash: {
      type: String,
      required: [true, 'contentHash is required'],
      trim: true,
    },
    summary: {
      type: String,
      default: null,
    },
    keyPoints: {
      type: [String],
      default: [],
    },
    summaryGeneratedAt: {
      type: Date,
      default: null,
    },
    embeddingStatus: {
      type: String,
      enum: {
        values: ['pending', 'embedded', 'failed'],
        message: 'embeddingStatus must be pending, embedded, or failed',
      },
      default: 'pending',
    },
    embeddingModel: {
      type: String,
      enum: ['gemini', 'deterministic'],
      default: 'gemini',
    },
    embeddingError: {
      type: String,
      default: null,
    },
    chunkCount: {
      type: Number,
      default: 0,
      min: [0, 'chunkCount cannot be negative'],
    },
    documentMeta: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  {
    collection: 'articles',
    timestamps: true,
  }
);

articleSchema.index(
  { sourceId: 1, guid: 1 },
  {
    unique: true,
    partialFilterExpression: { guid: { $type: 'string', $gt: '' } },
  }
);
articleSchema.index({ contentHash: 1 });
articleSchema.index({ category: 1, publishedAt: -1 });
articleSchema.index({ publishedAt: -1 });
articleSchema.index({ embeddingStatus: 1, updatedAt: -1 });
articleSchema.index({ originType: 1, publishedAt: -1 });
articleSchema.index({ chatId: 1, embeddingStatus: 1 });
articleSchema.index({ uploadedBy: 1, originType: 1, createdAt: -1 });

module.exports = mongoose.models.Article || mongoose.model('Article', articleSchema);
