const mongoose = require('mongoose');
const ChatSession = require('../models/ChatSession');
const Article = require('../models/Article');
const Chunk = require('../models/Chunk');
const Bookmark = require('../models/Bookmark');
const { deleteCollection } = require('../services/ai/chromaClient');
const { getChatCollectionName } = require('../services/ai/chatVectorStore');

async function listChats(req, res, next) {
  try {
    const chats = await ChatSession.find({ userId: req.user.id })
      .select('_id title category totalTokensUsed totalTokensSaved createdAt updatedAt messages')
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();

    const formatted = chats.map((c) => ({
      _id: c._id,
      title: c.title,
      category: c.category,
      messageCount: Array.isArray(c.messages) ? c.messages.length : 0,
      lastMessagePreview:
        Array.isArray(c.messages) && c.messages.length > 0
          ? String(c.messages[c.messages.length - 1].content || '').slice(0, 90)
          : '',
      totalTokensUsed: c.totalTokensUsed || 0,
      totalTokensSaved: c.totalTokensSaved || 0,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));

    return res.status(200).json({ chats: formatted });
  } catch (err) {
    return next(err);
  }
}

async function createChat(req, res, next) {
  try {
    const { title = 'New Chat', category = 'All' } = req.body || {};
    const chat = await ChatSession.create({
      userId: req.user.id,
      title: String(title || 'New Chat').trim().slice(0, 140),
      category: String(category || 'All').trim(),
      messages: [],
    });

    return res.status(201).json({ chat });
  } catch (err) {
    return next(err);
  }
}

async function getChatById(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid chat id' });
    }

    const chat = await ChatSession.findOne({ _id: id, userId: req.user.id }).lean();
    if (!chat) {
      return res.status(404).json({ error: 'Chat session not found' });
    }

    return res.status(200).json({ chat });
  } catch (err) {
    return next(err);
  }
}

async function deleteChat(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid chat id' });
    }

    const deleted = await ChatSession.findOneAndDelete({ _id: id, userId: req.user.id });
    if (!deleted) {
      return res.status(404).json({ error: 'Chat session not found' });
    }

    // Clean up chat-scoped ChromaDB collection & articles/chunks
    try {
      await deleteCollection(getChatCollectionName(id));
    } catch {
      // Ignore if collection was never created
    }
    const articleIds = await Article.find({ chatId: id, uploadedBy: req.user.id }).distinct('_id');
    await Promise.all([
      Article.deleteMany({ chatId: id, uploadedBy: req.user.id }),
      articleIds.length > 0 ? Chunk.deleteMany({ articleId: { $in: articleIds } }) : Promise.resolve(),
      articleIds.length > 0 ? Bookmark.deleteMany({ articleId: { $in: articleIds } }) : Promise.resolve(),
    ]).catch(() => {});

    return res.status(200).json({ message: 'Chat deleted', id });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listChats,
  createChat,
  getChatById,
  deleteChat,
};
