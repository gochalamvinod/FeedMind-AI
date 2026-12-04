const mongoose = require('mongoose');

const policyRuleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Policy name is required'],
      trim: true,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 400,
    },
    blockedPatterns: {
      type: [String],
      default: [],
    },
    active: {
      type: Boolean,
      default: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    collection: 'policyrules',
    timestamps: true,
  }
);

module.exports = mongoose.models.PolicyRule || mongoose.model('PolicyRule', policyRuleSchema);
