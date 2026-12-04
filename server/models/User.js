const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const BCRYPT_HASH_REGEX = /^\$2[aby]\$\d{2}\$/;

function normalizeTopics(topics) {
  if (!Array.isArray(topics)) return [];
  const seen = new Set();
  const normalized = [];
  for (const item of topics) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [1, 'Name cannot be empty'],
      maxlength: [100, 'Name cannot exceed 100 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please provide a valid email address'],
    },
    passwordHash: {
      type: String,
      required: [true, 'Password is required'],
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ['reader', 'admin'],
        message: 'Role must be either reader or admin',
      },
      default: 'reader',
      required: true,
    },
    followedTopics: {
      type: [String],
      default: [],
      set: normalizeTopics,
    },
  },
  {
    collection: 'users',
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema
  .virtual('password')
  .set(function setPassword(plain) {
    this._plainPassword = plain;
  })
  .get(function getPassword() {
    return this._plainPassword;
  });

userSchema.pre('validate', async function hashVirtualPassword() {
  if (this._plainPassword !== undefined) {
    if (typeof this._plainPassword !== 'string' || this._plainPassword.length < 6) {
      this.invalidate('password', 'Password must be at least 6 characters');
      return;
    }
    this.passwordHash = await bcrypt.hash(this._plainPassword, 10);
    this._plainPassword = undefined;
  }
});

userSchema.pre('save', async function ensurePasswordHashed() {
  if (this.isModified('passwordHash') && this.passwordHash && !BCRYPT_HASH_REGEX.test(this.passwordHash)) {
    this.passwordHash = await bcrypt.hash(this.passwordHash, 10);
  }
});

userSchema.methods.comparePassword = async function comparePassword(candidatePassword) {
  if (!this.passwordHash || typeof candidatePassword !== 'string') {
    return false;
  }
  return bcrypt.compare(candidatePassword, this.passwordHash);
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    role: this.role,
    followedTopics: Array.isArray(this.followedTopics) ? this.followedTopics : [],
  };
};

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
