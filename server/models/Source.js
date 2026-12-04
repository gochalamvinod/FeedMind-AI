const mongoose = require('mongoose');

const sourceSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Source name is required'],
      trim: true,
      maxlength: [150, 'Source name cannot exceed 150 characters'],
    },
    url: {
      type: String,
      required: [true, 'Source URL is required'],
      unique: true,
      trim: true,
      validate: {
        validator: (v) => typeof v === 'string' && /^https?:\/\/.+/i.test(v),
        message: 'Source URL must be a valid HTTP or HTTPS URL',
      },
    },
    type: {
      type: String,
      enum: {
        values: ['rss', 'api'],
        message: 'Source type must be rss or api',
      },
      required: true,
      default: 'rss',
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      trim: true,
      default: 'general',
    },
    active: {
      type: Boolean,
      default: true,
    },
    fetchIntervalMinutes: {
      type: Number,
      default: 60,
      min: [1, 'fetchIntervalMinutes must be at least 1'],
      max: [10080, 'fetchIntervalMinutes cannot exceed 10080 (7 days)'],
    },
    lastFetchedAt: {
      type: Date,
      default: null,
    },
    lastStatus: {
      type: String,
      enum: {
        values: ['never', 'ok', 'error'],
        message: 'lastStatus must be never, ok, or error',
      },
      default: 'never',
    },
    lastError: {
      type: String,
      default: null,
    },
    consecutiveFailures: {
      type: Number,
      default: 0,
      min: [0, 'consecutiveFailures cannot be negative'],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    collection: 'sources',
    timestamps: true,
  }
);

sourceSchema.index({ active: 1, lastFetchedAt: 1 });
sourceSchema.index({ category: 1 });

module.exports = mongoose.models.Source || mongoose.model('Source', sourceSchema);
