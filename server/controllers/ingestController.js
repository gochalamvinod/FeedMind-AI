const mongoose = require('mongoose');
const Article = require('../models/Article');
const Chunk = require('../models/Chunk');
const Bookmark = require('../models/Bookmark');
const ChatSession = require('../models/ChatSession');
const { deleteByArticleId } = require('../services/ai/chromaClient');
const { getChatCollectionName } = require('../services/ai/chatVectorStore');
const {
  ingestDirectUrl,
  ingestUploadedDocument,
  ingestLongTextAsTxt,
} = require('../services/ingestion/directIngestService');

async function resolveOrCreateChatSession({ chatId, createChat, userId, defaultTitle, category }) {
  if (chatId) {
    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      const err = new Error('Invalid chatId');
      err.statusCode = 400;
      throw err;
    }
    const existing = await ChatSession.findOne({ _id: chatId, userId });
    if (!existing) {
      const err = new Error('Chat session not found');
      err.statusCode = 404;
      throw err;
    }
    return existing;
  }

  if (createChat) {
    return ChatSession.create({
      userId,
      title: String(defaultTitle || 'New Chat').trim().slice(0, 140),
      category: String(category || 'All').trim(),
      messages: [],
    });
  }

  return null;
}

async function appendSyncSystemMessage(chatSession, messageText) {
  if (!chatSession) return;
  chatSession.messages.push({
    role: 'system',
    content: messageText,
  });
  await chatSession.save();
}

async function uploadUrl(req, res, next) {
  try {
    const { url, urls, category, title, chatId, createChat } = req.body || {};
    const targets = [];

    if (Array.isArray(urls)) {
      for (const u of urls) {
        if (typeof u === 'string' && u.trim()) targets.push(u.trim());
      }
    } else if (typeof url === 'string' && url.trim()) {
      for (const part of url.split(/[\r\n,]+/)) {
        if (part.trim()) targets.push(part.trim());
      }
    }

    if (targets.length === 0) {
      return res.status(400).json({ error: 'At least one http(s) URL is required' });
    }
    if (targets.length > 10) {
      return res.status(400).json({ error: 'Maximum 10 URLs per batch' });
    }

    const chatSession = await resolveOrCreateChatSession({
      chatId,
      createChat,
      userId: req.user.id,
      defaultTitle: `URL: ${targets[0].slice(0, 55)}`,
      category,
    });

    const results = [];
    const errors = [];

    for (const targetUrl of targets) {
      try {
        const result = await ingestDirectUrl({
          url: targetUrl,
          category,
          title: targets.length === 1 ? title : undefined,
          userId: req.user.id,
          chatId: chatSession ? chatSession._id.toString() : null,
        });
        results.push(result);

        if (chatSession) {
          const art = result.article || {};
          const lowTextHint =
            (result.estimatedTokens || 0) < 12
              ? ' (minimal static text found; if this site requires login/JS, paste text directly)'
              : '';
          const note =
            result.status === 'skipped_unchanged'
              ? `Already added "${art.title}"`
              : `Added "${art.title}"${lowTextHint}`;
          await appendSyncSystemMessage(chatSession, note);
        }
      } catch (err) {
        errors.push({ url: targetUrl, error: err.message });
      }
    }

    if (results.length === 0 && errors.length > 0) {
      return res.status(400).json({ error: errors[0].error, errors });
    }

    return res.status(201).json({
      results,
      errors,
      primary: results[0] || null,
      ...(chatSession ? { chatId: chatSession._id.toString(), chatTitle: chatSession.title } : {}),
    });
  } catch (err) {
    return next(err);
  }
}

async function uploadDocument(req, res, next) {
  try {
    const files = [];
    if (Array.isArray(req.files) && req.files.length > 0) {
      files.push(...req.files);
    } else if (req.file) {
      files.push(req.file);
    }

    if (files.length === 0) {
      return res.status(400).json({ error: 'Please upload at least one document file' });
    }

    const { category, title, chatId, createChat } = req.body || {};
    const chatSession = await resolveOrCreateChatSession({
      chatId,
      createChat: createChat === 'true' || createChat === true,
      userId: req.user.id,
      defaultTitle: `Doc: ${files[0].originalname}`,
      category,
    });

    const results = [];
    const errors = [];
    let firstStatus = 400;

    for (const file of files) {
      try {
        const result = await ingestUploadedDocument({
          file,
          category,
          title: files.length === 1 ? title : undefined,
          userId: req.user.id,
          userName: req.user.name,
          chatId: chatSession ? chatSession._id.toString() : null,
        });
        results.push(result);

        if (chatSession) {
          const art = result.article || {};
          const note =
            result.status === 'skipped_unchanged'
              ? `Already added "${art.fileName || art.title}"`
              : `Added "${art.fileName || art.title}"`;
          await appendSyncSystemMessage(chatSession, note);
        }
      } catch (fileErr) {
        if (errors.length === 0 && fileErr.statusCode) {
          firstStatus = fileErr.statusCode;
        }
        errors.push({ fileName: file.originalname, error: fileErr.message });
      }
    }

    if (results.length === 0 && errors.length > 0) {
      return res.status(firstStatus).json({ error: errors[0].error, errors });
    }

    return res.status(201).json({
      results,
      errors,
      primary: results[0] || null,
      ...(chatSession ? { chatId: chatSession._id.toString(), chatTitle: chatSession.title } : {}),
    });
  } catch (err) {
    return next(err);
  }
}

async function uploadLongText(req, res, next) {
  try {
    const { text, category, title, chatId, createChat } = req.body || {};
    if (!text || !String(text).trim()) {
      return res.status(400).json({ error: 'text is required' });
    }

    const chatSession = await resolveOrCreateChatSession({
      chatId,
      createChat,
      userId: req.user.id,
      defaultTitle: title || `Pasted Note: ${String(text).trim().split(/\s+/).slice(0, 5).join(' ')}...`,
      category,
    });

    const result = await ingestLongTextAsTxt({
      text,
      category,
      title,
      userId: req.user.id,
      userName: req.user.name,
      chatId: chatSession ? chatSession._id.toString() : null,
    });

    if (chatSession) {
      await appendSyncSystemMessage(
        chatSession,
        `Saved pasted text (${result.wordCount} words) as "${result.fileName}"`
      );
    }

    return res.status(201).json({
      ...result,
      ...(chatSession ? { chatId: chatSession._id.toString(), chatTitle: chatSession.title } : {}),
    });
  } catch (err) {
    return next(err);
  }
}

async function listMyUploads(req, res, next) {
  try {
    const query =
      req.user.role === 'admin'
        ? { originType: { $in: ['url', 'document'] } }
        : { originType: { $in: ['url', 'document'] }, uploadedBy: req.user.id };

    if (req.query.chatId && mongoose.Types.ObjectId.isValid(req.query.chatId)) {
      query.chatId = req.query.chatId;
    }

    const uploads = await Article.find(query)
      .select(
        '_id title url originType chatId fileName mimeType category rawBytes estimatedTokens chunkCount embeddingStatus createdAt'
      )
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const totalCleanTokens = uploads.reduce((s, u) => s + (u.estimatedTokens || 0), 0);
    const totalChunks = uploads.reduce((s, u) => s + (u.chunkCount || 0), 0);

    return res.status(200).json({
      uploads,
      stats: {
        count: uploads.length,
        totalCleanTokens,
        totalChunks,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function deleteUpload(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ error: 'Invalid upload id' });
    }

    const article = await Article.findById(id);
    if (!article) {
      return res.status(404).json({ error: 'Uploaded item not found' });
    }

    const isOwner = article.uploadedBy && article.uploadedBy.toString() === req.user.id;
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Forbidden: you can only delete your own uploads' });
    }

    const targetCollection = article.chatId ? getChatCollectionName(article.chatId) : undefined;
    try {
      await deleteByArticleId(article._id.toString(), targetCollection);
    } catch {
      // Ignore if Chroma is temporarily offline
    }

    await Promise.all([
      Chunk.deleteMany({ articleId: article._id }),
      Bookmark.deleteMany({ articleId: article._id }),
      Article.findByIdAndDelete(article._id),
    ]);

    return res.status(200).json({ message: 'Upload deleted from MongoDB and ChromaDB', id });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  uploadUrl,
  uploadDocument,
  uploadLongText,
  listMyUploads,
  deleteUpload,
};
