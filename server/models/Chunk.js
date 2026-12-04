const mongoose = require('mongoose');

const chunkSchema = new mongoose.Schema(
  {
    articleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Article',
      required: [true, 'articleId is required'],
    },
    sourceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Source',
      required: [true, 'sourceId is required'],
    },
    chromaId: {
      type: String,
      required: [true, 'chromaId is required'],
      unique: true,
      trim: true,
    },
    chunkIndex: {
      type: Number,
      required: [true, 'chunkIndex is required'],
      min: [0, 'chunkIndex cannot be negative'],
    },
    text: {
      type: String,
      required: [true, 'Chunk text is required'],
    },
    contentHash: {
      type: String,
      required: [true, 'contentHash is required'],
      trim: true,
    },
    embeddingDim: {
      type: Number,
      default: 768,
      validate: {
        validator: (v) => v === 768,
        message: 'embeddingDim must be 768',
      },
    },
    embeddingStatus: {
      type: String,
      enum: {
        values: ['embedded', 'failed'],
        message: 'embeddingStatus must be embedded or failed',
      },
      default: 'embedded',
    },
    errorMessage: {
      type: String,
      default: null,
    },
  },
  {
    collection: 'chunks',
    timestamps: true,
  }
);

chunkSchema.index({ articleId: 1, chunkIndex: 1 }, { unique: true });
chunkSchema.index({ sourceId: 1 });
chunkSchema.index({ embeddingStatus: 1 });

module.exports = mongoose.models.Chunk || mongoose.model('Chunk', chunkSchema);
