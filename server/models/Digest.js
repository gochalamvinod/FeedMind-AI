const mongoose = require('mongoose');

const highlightSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Highlight title is required'],
      trim: true,
    },
    url: {
      type: String,
      required: [true, 'Highlight URL is required'],
      trim: true,
    },
    articleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Article',
      required: [true, 'Highlight articleId is required'],
    },
    takeaway: {
      type: String,
      default: '',
      trim: true,
    },
  },
  { _id: false }
);

const digestSchema = new mongoose.Schema(
  {
    date: {
      type: String,
      required: [true, 'Digest date is required'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Digest date must be in YYYY-MM-DD format'],
    },
    topic: {
      type: String,
      required: [true, 'Digest topic is required'],
      trim: true,
    },
    summary: {
      type: String,
      required: [true, 'Digest summary is required'],
    },
    highlights: {
      type: [highlightSchema],
      default: [],
    },
    articleIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Article' }],
      default: [],
    },
    generatedBy: {
      type: String,
      enum: {
        values: ['gemini', 'deterministic'],
        message: 'generatedBy must be gemini or deterministic',
      },
      default: 'deterministic',
    },
  },
  {
    collection: 'digests',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

digestSchema.index({ date: 1, topic: 1 }, { unique: true });
digestSchema.index({ date: -1 });

module.exports = mongoose.models.Digest || mongoose.model('Digest', digestSchema);
