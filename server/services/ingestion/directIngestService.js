const crypto = require('crypto');
const mongoose = require('mongoose');
const env = require('../../config/env');
const Source = require('../../models/Source');
const Article = require('../../models/Article');
const Chunk = require('../../models/Chunk');
const FetchLog = require('../../models/FetchLog');
const { getLocalBaseUrl } = require('../../utils/articleAccess');
const { computeContentHash } = require('./cleaner');
const { vectorizeArticle } = require('./ingestionPipeline');
const { getChatCollectionName } = require('../ai/chatVectorStore');
const { scrapeWebUrl } = require('./webScraperService');
const { parseUploadedDocument } = require('./documentParserService');

function countWords(text) {
  return String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

async function getOrCreateUploadsSource(userId) {
  const localUploadsUrl = `${getLocalBaseUrl()}/uploads/direct`;
  let source = await Source.findOne({
    url: { $in: [localUploadsUrl, 'https://uploads.feedmind.local/direct'] },
  });
  if (source && source.url !== localUploadsUrl) {
    source.url = localUploadsUrl;
    await source.save();
  }
  if (!source) {
    source = await Source.create({
      name: 'Direct URL & Document Uploads',
      url: localUploadsUrl,
      type: 'api',
      category: 'Uploaded',
      active: false,
      lastStatus: 'ok',
      lastFetchedAt: new Date(),
      createdBy: userId || null,
    });
  }
  return source;
}

/**
 * Scrape a web URL using Scrapling and vectorize into ChromaDB (chatId-scoped via LangChain), skipping unchanged content.
 */
async function ingestDirectUrl({ url, category, title, userId, chatId = null, allowLocal }) {
  const startedAt = Date.now();
  const source = await getOrCreateUploadsSource(userId);
  const scraped = await scrapeWebUrl(
    url,
    allowLocal !== undefined ? { allowLocal } : {}
  );
  const finalTitle = (title && String(title).trim()) || scraped.title;
  const finalCategory = (category && String(category).trim()) || 'Web Articles';
  const contentHash = computeContentHash(finalTitle, scraped.cleanText);
  const targetCollection = chatId ? getChatCollectionName(chatId) : null;

  // Unique URL per chat or per user scope so distinct chats & users stay isolated from each other and RSS feeds
  const scopedUrl = chatId
    ? `${scraped.url}#chat=${chatId}`
    : userId
      ? `${scraped.url}#user=${userId}`
      : scraped.url;
  const existing = await Article.findOne({
    url: scopedUrl,
    ...(userId ? { uploadedBy: userId } : {}),
  });

  let status = 'created';
  let article;

  if (existing) {
    if (existing.contentHash === contentHash && existing.embeddingStatus === 'embedded') {
      return {
        status: 'skipped_unchanged',
        article: existing,
        scraper: scraped.scraper || 'scrapling',
        rawBytes: scraped.rawBytes,
        estimatedTokens: scraped.estimatedTokens,
        compressionPercent: Math.max(
          0,
          Math.round((1 - Buffer.byteLength(scraped.cleanText, 'utf8') / Math.max(1, scraped.rawBytes)) * 100)
        ),
        durationMs: Date.now() - startedAt,
      };
    }

    const previousSnapshot = {
      title: existing.title,
      category: existing.category,
      author: existing.author,
      rawContent: existing.rawContent,
      cleanContent: existing.cleanContent,
      contentHash: existing.contentHash,
      originType: existing.originType,
      uploadedBy: existing.uploadedBy,
      chatId: existing.chatId,
      rawBytes: existing.rawBytes,
      estimatedTokens: existing.estimatedTokens,
      summary: existing.summary,
      keyPoints: existing.keyPoints,
      summaryGeneratedAt: existing.summaryGeneratedAt,
      embeddingStatus: existing.embeddingStatus,
      embeddingError: existing.embeddingError,
      chunkCount: existing.chunkCount,
    };

    existing.title = finalTitle;
    existing.category = finalCategory;
    existing.author = scraped.author;
    existing.rawContent = scraped.rawContent;
    existing.cleanContent = scraped.cleanText;
    existing.contentHash = contentHash;
    existing.originType = 'url';
    existing.uploadedBy = userId || existing.uploadedBy;
    existing.chatId = chatId || existing.chatId;
    existing.rawBytes = scraped.rawBytes;
    existing.estimatedTokens = scraped.estimatedTokens;
    existing.summary = null;
    existing.keyPoints = [];
    existing.summaryGeneratedAt = null;
    await existing.save();

    const vecRes = await vectorizeArticle(existing, 'Scrapling Web Scraper', targetCollection);
    if (vecRes?.failed > 0 || vecRes?.error) {
      // Restore previous article fields when re-vectorization fails
      Object.assign(existing, previousSnapshot);
      await existing.save().catch(() => {});
      const err = new Error(`Failed to index link content: ${vecRes.error || 'Vectorization failed'}`);
      err.statusCode = 503;
      throw err;
    }
    article = await Article.findById(existing._id).lean();
    status = 'updated';
  } else {
    const created = await Article.create({
      sourceId: source._id,
      sourceName: 'Scrapling Web Scraper',
      originType: 'url',
      uploadedBy: userId || null,
      chatId: chatId || null,
      mimeType: scraped.mimeType,
      rawBytes: scraped.rawBytes,
      estimatedTokens: scraped.estimatedTokens,
      guid: scopedUrl,
      url: scopedUrl,
      title: finalTitle,
      author: scraped.author,
      category: finalCategory,
      publishedAt: new Date(),
      rawContent: scraped.rawContent,
      cleanContent: scraped.cleanText,
      contentHash,
      embeddingStatus: 'pending',
    });

    const vecRes = await vectorizeArticle(created, 'Scrapling Web Scraper', targetCollection);
    if (vecRes?.failed > 0 || vecRes?.error) {
      await Promise.all([
        Chunk.deleteMany({ articleId: created._id }),
        Article.findByIdAndDelete(created._id),
      ]).catch(() => {});
      const err = new Error(
        /429|quota|resource_exhausted/i.test(vecRes.error || '')
          ? 'Page is too large and temporarily hit the AI embedding rate limit. Please try again in a few seconds.'
          : `Failed to index link content: ${vecRes.error || 'Vectorization failed'}`
      );
      err.statusCode = 503;
      throw err;
    }
    article = await Article.findById(created._id).lean();
  }

  await FetchLog.create({
    sourceId: source._id,
    sourceName: `Web URL (${scraped.scraper || 'scrapling'}): ${finalTitle.slice(0, 50)}`,
    status: 'success',
    itemsFetched: 1,
    itemsCreated: status === 'created' ? 1 : 0,
    itemsUpdated: status === 'updated' ? 1 : 0,
    itemsSkipped: 0,
    durationMs: Date.now() - startedAt,
  });

  const cleanBytes = Buffer.byteLength(scraped.cleanText, 'utf8');
  const compressionPercent = Math.max(
    0,
    Math.round((1 - cleanBytes / Math.max(1, scraped.rawBytes)) * 100)
  );

  return {
    status,
    article,
    scraper: scraped.scraper || 'scrapling',
    rawBytes: scraped.rawBytes,
    cleanBytes,
    estimatedTokens: scraped.estimatedTokens,
    compressionPercent,
    durationMs: Date.now() - startedAt,
  };
}

/**
 * Parse an uploaded file (rejecting ZIPs) and vectorize into ChromaDB (chatId-scoped via LangChain).
 */
async function ingestUploadedDocument({ file, category, title, userId, userName, chatId = null }) {
  const startedAt = Date.now();
  const source = await getOrCreateUploadsSource(userId);
  const parsed = await parseUploadedDocument({
    buffer: file.buffer,
    originalname: file.originalname,
    mimetype: file.mimetype,
  });

  const finalTitle = (title && String(title).trim()) || parsed.title;
  const finalCategory = (category && String(category).trim()) || 'Documents';
  const contentHash = computeContentHash(finalTitle, parsed.cleanText);
  const targetCollection = chatId ? getChatCollectionName(chatId) : null;

  const duplicate = await Article.findOne({
    contentHash,
    uploadedBy: userId,
    chatId: chatId || null,
  }).lean();

  if (duplicate && duplicate.embeddingStatus === 'embedded') {
    return {
      status: 'skipped_unchanged',
      article: duplicate,
      rawBytes: parsed.rawBytes,
      estimatedTokens: parsed.estimatedTokens,
      durationMs: Date.now() - startedAt,
    };
  }

  const articleId = new mongoose.Types.ObjectId();
  const docUrl = `${getLocalBaseUrl()}/doc/${articleId.toString()}`;

  const created = await Article.create({
    _id: articleId,
    sourceId: source._id,
    sourceName: `Document (${parsed.fileName})`,
    originType: 'document',
    uploadedBy: userId || null,
    chatId: chatId || null,
    fileName: parsed.fileName,
    mimeType: parsed.mimeType,
    rawBytes: parsed.rawBytes,
    estimatedTokens: parsed.estimatedTokens,
    guid: docUrl,
    url: docUrl,
    title: finalTitle,
    author: userName || 'Uploaded Document',
    category: finalCategory,
    publishedAt: new Date(),
    rawContent: parsed.cleanText.slice(0, 120000),
    cleanContent: parsed.cleanText,
    documentMeta: parsed.documentMeta || null,
    contentHash,
    embeddingStatus: 'pending',
  });

  const vecRes = await vectorizeArticle(created, `Document (${parsed.fileName})`, targetCollection);
  if (vecRes?.failed > 0 || vecRes?.error) {
    await Promise.all([
      Chunk.deleteMany({ articleId: created._id }),
      Article.findByIdAndDelete(created._id),
    ]).catch(() => {});
    const err = new Error(
      /429|quota|resource_exhausted/i.test(vecRes.error || '')
        ? 'Document temporarily hit the AI embedding rate limit. Please retry in a few seconds.'
        : `Failed to index "${parsed.fileName}": ${vecRes.error || 'Vectorization failed'}`
    );
    err.statusCode = 503;
    throw err;
  }
  const article = await Article.findById(created._id).lean();

  await FetchLog.create({
    sourceId: source._id,
    sourceName: `Doc: ${parsed.fileName}`,
    status: 'success',
    itemsFetched: 1,
    itemsCreated: 1,
    itemsUpdated: 0,
    itemsSkipped: 0,
    durationMs: Date.now() - startedAt,
  });

  return {
    status: 'created',
    article,
    rawBytes: parsed.rawBytes,
    estimatedTokens: parsed.estimatedTokens,
    durationMs: Date.now() - startedAt,
  };
}

/**
 * Convert long pasted text (> 100 words) into a .txt document and index into ChromaDB under chatId.
 */
async function ingestLongTextAsTxt({ text, category, title, userId, userName, chatId = null }) {
  const clean = String(text || '').trim();
  const wordCount = countWords(clean);
  if (wordCount === 0) {
    const err = new Error('Text content cannot be empty');
    err.statusCode = 400;
    throw err;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const firstWords = clean.split(/\s+/).slice(0, 6).join(' ');
  const derivedTitle = (title && String(title).trim()) || `Pasted Note: ${firstWords}...`;
  const fileName = `pasted_text_${stamp}.txt`;

  const result = await ingestUploadedDocument({
    file: {
      buffer: Buffer.from(clean, 'utf8'),
      originalname: fileName,
      mimetype: 'text/plain',
    },
    category: category || 'Documents',
    title: derivedTitle,
    userId,
    userName,
    chatId,
  });

  return {
    ...result,
    wordCount,
    fileName,
  };
}

module.exports = {
  countWords,
  ingestDirectUrl,
  ingestUploadedDocument,
  ingestLongTextAsTxt,
  getOrCreateUploadsSource,
};
