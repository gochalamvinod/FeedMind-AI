const mongoose = require('mongoose');
const ChatSession = require('../models/ChatSession');
const { answerQuestion } = require('../services/ai/ragChain');
const { getAiMode, getChatModel } = require('../services/ai/provider');
const { refinePromptWithAI } = require('../services/ai/promptNormalizer');
const { countWords, ingestLongTextAsTxt } = require('../services/ingestion/directIngestService');

async function refinePrompt(req, res, next) {
  try {
    const raw = String(req.body?.prompt || req.body?.question || '').trim();
    if (!raw) {
      return res.status(400).json({ error: 'Prompt is required' });
    }
    if (raw.length > 1000) {
      return res.status(200).json({
        original: raw,
        normalized: raw,
        promptModified: false,
        corrections: [],
        refiner: 'skipped_long',
      });
    }

    const aiMode = getAiMode();
    const chatModel =
      aiMode === 'gemini'
        ? getChatModel({ timeoutMs: 8000, maxAttempts: 1, maxOutputTokens: 160, temperature: 0 })
        : null;
    const result = await refinePromptWithAI(raw, { aiMode, chatModel });

    return res.status(200).json({
      original: raw,
      normalized: result.normalized || raw,
      promptModified: Boolean(result.wasCorrected && result.normalized && result.normalized !== raw),
      corrections: result.corrections || [],
      refiner: result.refiner || aiMode,
    });
  } catch (err) {
    if (err.statusCode === 503) {
      return res.status(503).json({ error: err.message });
    }
    return next(err);
  }
}

async function askAi(req, res, next) {
  try {
    const {
      question,
      category,
      from,
      topK,
      chatId,
      createChat,
      history,
      scope = 'auto',
      skipRefine = false,
      promptModified: acceptedModified = false,
      normalizedQuestion: acceptedNormalized = null,
      typoCorrections: acceptedCorrections = [],
    } = req.body || {};

    if (!question || !String(question).trim()) {
      return res.status(400).json({ error: 'Question is required' });
    }

    const cleanQuestion = String(question).trim();

    if (from && Number.isNaN(Date.parse(from))) {
      return res.status(400).json({ error: 'Invalid from date filter' });
    }

    let chatSession = null;
    if (chatId) {
      if (!mongoose.Types.ObjectId.isValid(chatId)) {
        return res.status(400).json({ error: 'Invalid chatId' });
      }
      chatSession = await ChatSession.findOne({ _id: chatId, userId: req.user.id });
      if (!chatSession) {
        return res.status(404).json({ error: 'Chat session not found' });
      }
    } else if (createChat) {
      chatSession = await ChatSession.create({
        userId: req.user.id,
        title: cleanQuestion.slice(0, 65),
        category: category ? String(category).trim() : 'All',
        messages: [],
      });
    }

    // If user pasted long text (> 100 words) directly into the prompt box, convert & index it as a .txt document
    const wordsCount = countWords(cleanQuestion);
    if (wordsCount > 100) {
      const targetChatId = chatSession ? chatSession._id.toString() : null;
      const txtResult = await ingestLongTextAsTxt({
        text: cleanQuestion,
        category: category && category !== 'All' ? category : 'Documents',
        userId: req.user.id,
        userName: req.user.name,
        chatId: targetChatId,
      });

      const sysContent = `Saved long text (${txtResult.wordCount} words) as "${txtResult.fileName}"`;

      if (chatSession) {
        if (chatSession.messages.length === 0 || chatSession.title === 'New Chat') {
          chatSession.title = txtResult.article?.title?.slice(0, 65) || txtResult.fileName;
        }
        chatSession.messages.push({
          role: 'system',
          content: sysContent,
        });
        await chatSession.save();
      }

      return res.status(200).json({
        convertedToTxt: true,
        fileName: txtResult.fileName,
        wordCount: txtResult.wordCount,
        article: txtResult.article,
        answer: `${sysContent} Ask any question about it now!`,
        refused: false,
        policyViolation: false,
        citations: [],
        retrievedCount: txtResult.article?.chunkCount || 1,
        ...(chatSession ? { chatId: chatSession._id.toString(), chatTitle: chatSession.title } : {}),
      });
    }

    if (cleanQuestion.length > 1000) {
      return res.status(400).json({ error: 'Question must be 1000 characters or fewer' });
    }

    const effectiveHistory = chatSession
      ? chatSession.messages.map((m) => ({ role: m.role, content: m.content }))
      : Array.isArray(history)
        ? history
        : [];

    const response = await answerQuestion({
      question: cleanQuestion,
      category: category ? String(category).trim() : undefined,
      from: from ? String(from).trim() : undefined,
      topK: Math.min(8, Math.max(1, Number(topK) || 5)),
      history: effectiveHistory,
      chatId: chatSession ? chatSession._id.toString() : null,
      userId: req.user.id,
      userRole: req.user.role,
      scope,
      skipRefine: Boolean(skipRefine),
    });

    const finalPromptModified = Boolean(response.promptModified || acceptedModified);
    const finalNormalizedQuestion = response.normalizedQuestion || acceptedNormalized || null;
    const finalTypoCorrections =
      Array.isArray(response.typoCorrections) && response.typoCorrections.length > 0
        ? response.typoCorrections
        : Array.isArray(acceptedCorrections)
          ? acceptedCorrections
          : [];

    if (chatSession) {
      if (chatSession.messages.length === 0 || chatSession.title === 'New Chat') {
        chatSession.title = cleanQuestion.slice(0, 65);
      }
      if (category) {
        chatSession.category = String(category).trim();
      }
      chatSession.messages.push({
        role: 'user',
        content: cleanQuestion,
      });
      chatSession.messages.push({
        role: 'assistant',
        content: response.answer,
        refused: response.refused,
        policyViolation: Boolean(response.policyViolation),
        violatedPolicy: response.violatedPolicy || null,
        refusalReason: response.refusalReason || null,
        citations: response.citations || [],
        retrievedCount: response.retrievedCount || 0,
        mode: response.mode,
        tookMs: response.tookMs,
        tokenStats: response.tokenStats || null,
        normalizedQuestion: finalNormalizedQuestion,
        promptModified: finalPromptModified,
        typoCorrections: finalTypoCorrections,
      });
      chatSession.totalTokensUsed += response.tokenStats?.promptTokensUsed || 0;
      chatSession.totalTokensSaved += response.tokenStats?.tokensSaved || 0;
      await chatSession.save();
    }

    return res.status(200).json({
      ...response,
      normalizedQuestion: finalNormalizedQuestion,
      promptModified: finalPromptModified,
      typoCorrections: finalTypoCorrections,
      ...(chatSession ? { chatId: chatSession._id.toString(), chatTitle: chatSession.title } : {}),
    });
  } catch (err) {
    if (err.statusCode === 503) {
      return res.status(503).json({ error: err.message });
    }
    return next(err);
  }
}

module.exports = {
  askAi,
  refinePrompt,
};
