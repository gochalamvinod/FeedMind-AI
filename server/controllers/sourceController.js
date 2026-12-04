const mongoose = require('mongoose');
const Source = require('../models/Source');
const Article = require('../models/Article');
const Chunk = require('../models/Chunk');
const Bookmark = require('../models/Bookmark');
const { ingestSource } = require('../services/ingestion/ingestionPipeline');
const { deleteBySourceId } = require('../services/ai/chromaClient');

async function listSources(_req, res, next) {
  try {
    const sources = await Source.find({}).sort({ createdAt: -1 }).lean();
    return res.status(200).json({ sources });
  } catch (err) {
    return next(err);
  }
}

async function createSource(req, res, next) {
  try {
    const { name, url, type = 'rss', category = 'general', active = true, fetchIntervalMinutes = 60 } =
      req.body || {};

    if (!name || !String(name).trim() || !url || !String(url).trim()) {
      return res.status(400).json({ error: 'Source name and url are required' });
    }

    const normalizedUrl = String(url).trim();
    if (!/^https?:\/\/.+/i.test(normalizedUrl)) {
      return res.status(400).json({ error: 'Source url must start with http:// or https://' });
    }

    const existing = await Source.findOne({ url: normalizedUrl });
    if (existing) {
      return res.status(409).json({ error: 'A source with this URL already exists' });
    }

    const source = await Source.create({
      name: String(name).trim(),
      url: normalizedUrl,
      type,
      category: String(category || 'general').trim(),
      active: Boolean(active),
      fetchIntervalMinutes: Number(fetchIntervalMinutes) || 60,
      createdBy: req.user?.id || null,
    });

    return res.status(201).json({ source });
  } catch (err) {
    return next(err);
  }
}

async function updateSource(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid source id' });
    }
    const source = await Source.findById(req.params.id);
    if (!source) {
      return res.status(404).json({ error: 'Source not found' });
    }

    const body = req.body || {};
    const allowed = ['name', 'url', 'type', 'category', 'active', 'fetchIntervalMinutes'];
    for (const key of allowed) {
      if (body[key] !== undefined) {
        source[key] = body[key];
      }
    }

    await source.save();
    return res.status(200).json({ source });
  } catch (err) {
    return next(err);
  }
}

async function deleteSource(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid source id' });
    }
    const source = await Source.findById(req.params.id);
    if (!source) {
      return res.status(404).json({ error: 'Source not found' });
    }

    const articles = await Article.find({ sourceId: source._id }).select('_id').lean();
    const articleIds = articles.map((a) => a._id);

    try {
      await deleteBySourceId(source._id.toString());
    } catch {
      // Ignore if Chroma is temporarily unreachable during source deletion
    }

    await Promise.all([
      Chunk.deleteMany({ sourceId: source._id }),
      articleIds.length ? Bookmark.deleteMany({ articleId: { $in: articleIds } }) : Promise.resolve(),
      Article.deleteMany({ sourceId: source._id }),
      Source.findByIdAndDelete(source._id),
    ]);

    return res.status(200).json({
      message: `Source "${source.name}" deleted`,
      id: source._id.toString(),
    });
  } catch (err) {
    return next(err);
  }
}

async function triggerSourceFetch(req, res, next) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: 'Invalid source id' });
    }
    const source = await Source.findById(req.params.id);
    if (!source) {
      return res.status(404).json({ error: 'Source not found' });
    }

    const result = await ingestSource(source);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listSources,
  createSource,
  updateSource,
  deleteSource,
  triggerSourceFetch,
};
