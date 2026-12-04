const mongoose = require('mongoose');

const fetchLogSchema = new mongoose.Schema(
  {
    sourceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Source',
      required: [true, 'sourceId is required'],
    },
    sourceName: {
      type: String,
      required: [true, 'sourceName is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: {
        values: ['success', 'error'],
        message: 'FetchLog status must be success or error',
      },
      required: [true, 'status is required'],
    },
    itemsFetched: {
      type: Number,
      default: 0,
      min: [0, 'itemsFetched cannot be negative'],
    },
    itemsCreated: {
      type: Number,
      default: 0,
      min: [0, 'itemsCreated cannot be negative'],
    },
    itemsUpdated: {
      type: Number,
      default: 0,
      min: [0, 'itemsUpdated cannot be negative'],
    },
    itemsSkipped: {
      type: Number,
      default: 0,
      min: [0, 'itemsSkipped cannot be negative'],
    },
    errorMessage: {
      type: String,
      default: null,
    },
    durationMs: {
      type: Number,
      default: 0,
      min: [0, 'durationMs cannot be negative'],
    },
  },
  {
    collection: 'fetchlogs',
    timestamps: { createdAt: true, updatedAt: false },
  }
);

fetchLogSchema.index({ createdAt: -1 });
fetchLogSchema.index({ sourceId: 1, createdAt: -1 });
fetchLogSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.models.FetchLog || mongoose.model('FetchLog', fetchLogSchema);
