const mongoose = require('mongoose');

const citationSchema = new mongoose.Schema(
  {
    citationNumber: Number,
    articleId: { type: String, default: null },
    title: String,
    url: String,
    sourceName: String,
    category: String,
    publishedAt: Date,
    excerpt: String,
    score: Number,
  },
  { _id: false }
);

const tokenStatsSchema = new mongoose.Schema(
  {
    model: String,
    promptTokensUsed: { type: Number, default: 0 },
    completionTokensUsed: { type: Number, default: 0 },
    fullCorpusTokens: { type: Number, default: 0 },
    tokensSaved: { type: Number, default: 0 },
    savingsPercent: { type: Number, default: 0 },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    role: {
      type: String,
      enum: ['user', 'assistant', 'system'],
      required: true,
    },
    content: {
      type: String,
      required: true,
    },
    refused: {
      type: Boolean,
      default: false,
    },
    policyViolation: {
      type: Boolean,
      default: false,
    },
    violatedPolicy: {
      type: String,
      default: null,
    },
    refusalReason: {
      type: String,
      default: null,
    },
    citations: {
      type: [citationSchema],
      default: [],
    },
    retrievedCount: {
      type: Number,
      default: 0,
    },
    mode: {
      type: String,
      default: null,
    },
    tookMs: {
      type: Number,
      default: null,
    },
    tokenStats: {
      type: tokenStatsSchema,
      default: null,
    },
    normalizedQuestion: {
      type: String,
      default: null,
    },
    promptModified: {
      type: Boolean,
      default: false,
    },
    typoCorrections: {
      type: [
        new mongoose.Schema(
          {
            from: String,
            to: String,
          },
          { _id: false }
        ),
      ],
      default: [],
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const chatSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'userId is required'],
    },
    title: {
      type: String,
      trim: true,
      default: 'New Chat',
      maxlength: 140,
    },
    category: {
      type: String,
      trim: true,
      default: 'All',
    },
    messages: {
      type: [messageSchema],
      default: [],
    },
    totalTokensUsed: {
      type: Number,
      default: 0,
    },
    totalTokensSaved: {
      type: Number,
      default: 0,
    },
  },
  {
    collection: 'chatsessions',
    timestamps: true,
  }
);

chatSessionSchema.index({ userId: 1, updatedAt: -1 });

module.exports = mongoose.models.ChatSession || mongoose.model('ChatSession', chatSessionSchema);
