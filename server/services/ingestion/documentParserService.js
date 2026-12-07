const path = require('path');
const { PDFParse } = require('pdf-parse');
const mammoth = require('mammoth');
const { cleanHtmlText } = require('./cleaner');

const FORBIDDEN_ARCHIVE_EXTENSIONS = new Set([
  '.zip',
  '.7z',
  '.rar',
  '.tar',
  '.gz',
  '.tgz',
  '.bz2',
  '.xz',
  '.cab',
  '.iso',
]);

const UNSUPPORTED_BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.ico',
  '.tiff',
  '.tif',
  '.avif',
  '.heic',
  '.mp3',
  '.wav',
  '.flac',
  '.ogg',
  '.mp4',
  '.avi',
  '.mov',
  '.mkv',
  '.webm',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.bin',
  '.wasm',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.class',
  '.pyc',
  '.sqlite',
  '.db',
]);

function isForbiddenArchive(ext, mimeLower, buffer) {
  if (FORBIDDEN_ARCHIVE_EXTENSIONS.has(ext)) return true;
  if (
    mimeLower.includes('zip') ||
    mimeLower.includes('7z') ||
    mimeLower.includes('rar') ||
    mimeLower.includes('x-tar') ||
    mimeLower.includes('gzip')
  ) {
    // Allow .docx WordprocessingML containers only (other zip-based containers are rejected)
    if (ext === '.docx' || mimeLower.includes('wordprocessingml')) return false;
    return true;
  }

  if (buffer.length >= 6) {
    // 7z magic: 37 7A BC AF 27 1C
    if (
      buffer[0] === 0x37 &&
      buffer[1] === 0x7a &&
      buffer[2] === 0xbc &&
      buffer[3] === 0xaf &&
      buffer[4] === 0x27 &&
      buffer[5] === 0x1c
    ) {
      return true;
    }
    // RAR magic: Rar!
    if (buffer[0] === 0x52 && buffer[1] === 0x61 && buffer[2] === 0x72 && buffer[3] === 0x21) {
      return true;
    }
  }

  if (buffer.length >= 4) {
    // ZIP magic: PK\x03\x04 or PK\x05\x06 (excluding .docx)
    if (
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05) &&
      ext !== '.docx'
    ) {
      return true;
    }
    // GZIP magic: 1F 8B
    if (buffer[0] === 0x1f && buffer[1] === 0x8b) {
      return true;
    }
  }

  return false;
}

function isUnsupportedBinaryOrImage(ext, mimeLower, buffer) {
  if (UNSUPPORTED_BINARY_EXTENSIONS.has(ext)) return true;
  if (
    mimeLower.startsWith('image/') ||
    mimeLower.startsWith('audio/') ||
    mimeLower.startsWith('video/') ||
    mimeLower === 'application/octet-stream' && ext !== '' && !['.md', '.txt', '.log', '.py', '.js', '.ts', '.json', '.csv', '.yaml', '.yml'].includes(ext)
  ) {
    return true;
  }

  // Detect common image/binary magic bytes even if extension was renamed
  if (buffer.length >= 4) {
    // PNG: 89 50 4E 47
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return true;
    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;
    // GIF: GIF8
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) return true;
    // ELF: 7F 45 4C 46
    if (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) return true;
  }

  // Check sample of bytes for null/binary content on fallback text files
  const sampleLen = Math.min(buffer.length, 4096);
  let nullOrControl = 0;
  for (let i = 0; i < sampleLen; i++) {
    const b = buffer[i];
    if (b === 0 || (b < 0x09) || (b > 0x0d && b < 0x20 && b !== 0x1b)) {
      nullOrControl++;
    }
  }
  return sampleLen > 0 && nullOrControl / sampleLen > 0.08;
}

function stripMetadataPrefix(rawText) {
  let text = String(rawText || '').trim();
  text = text.replace(/^Document Summary:\s*File\s+"[^"]+"\s+[^\n]+\n*/i, '').trim();
  return text;
}

function detectQuestionStats(scanText) {
  const cleanScan = String(scanText || '').replace(/\[Page\s+\d+\]/gi, ' ');
  if (!cleanScan.trim()) {
    return {
      questionCount: 0,
      maxQuestionNumber: 0,
      minQuestionNumber: 0,
      hasMcqOptions: false,
      mcqOptionBlocks: 0,
      sectionRuns: [],
      sampleQuestions: [],
    };
  }

  // Count MCQ option clusters such as (a)...(b)... or a)...b)... or (1)...(2)... or Option A...Option B
  const optionPairMatches =
    cleanScan.match(
      /(?:\([aA]\)\s*[^(\n]{1,140}\([bB]\)|(?:^|[\s\n])[aA]\)\s*[^\n]{1,120}\s+[bB]\)|\(\s*1\s*\)\s*[^(\n]{1,120}\(\s*2\s*\)|Option\s+[A1]\b[^\n]{1,120}Option\s+[B2]\b)/g
    ) || [];
  const answerCueMatches =
    cleanScan.match(/(?:^|[\s\n])(?:Ans(?:wer)?|Key|Sol(?:ution)?)\s*[:.\-]\s*(?:\(?[a-dA-D1-4]\)?)/g) || [];
  const mcqOptionBlocks = optionPairMatches.length;
  const hasMcqOptions = mcqOptionBlocks >= 2 || (mcqOptionBlocks >= 1 && answerCueMatches.length >= 1);

  // Extract numbered question candidates from either line starts or flattened solved-paper streams
  const candidates = [];
  const qRegex =
    /(?:^|\n|(?<=[.?!)\]]\s+)|(?<=:\s+)|(?<=\s))(?:(Q(?:uestion)?\.?\s*#?\s*(\d{1,4}))|((\d{1,3})\s*[.)]\s+(?=[A-Z"'(\[])))/g;

  let m;
  while ((m = qRegex.exec(cleanScan)) !== null) {
    const isExplicitQ = Boolean(m[2]);
    const num = Number(m[2] || m[4]);
    if (!Number.isInteger(num) || num < 1 || num > 600) continue;

    const matchStart = m.index;
    const prefixWindow = cleanScan.slice(Math.max(0, matchStart - 20), matchStart).toLowerCase();
    if (!isExplicitQ && /(?:page|pg|fig|table|step|year|rs\.?|inr|usd|chapter|section|part|no\.?|art\.?|vol\.?|\()\s*$/i.test(prefixWindow)) {
      continue;
    }
    if (!isExplicitQ && num >= 1900 && num <= 2099) {
      continue;
    }

    const snippet = cleanScan
      .slice(matchStart, Math.min(cleanScan.length, matchStart + 260))
      .replace(/\s+/g, ' ')
      .trim();

    candidates.push({ num, isExplicitQ, index: matchStart, snippet });
  }

  // Track concurrent monotonic runs so sub-lists (e.g. "1. Step..." inside an explanation) never break the main 1..N sequence
  const completedRuns = [];
  const activeRuns = [];

  for (const cand of candidates) {
    // Advance the best matching active run whose max sits just below cand.num (gap <= 6)
    let matchedRun = null;
    let bestDiff = Infinity;
    for (const run of activeRuns) {
      const diff = cand.num - run.max;
      if (diff > 0 && diff <= 6 && diff < bestDiff) {
        bestDiff = diff;
        matchedRun = run;
      }
    }

    if (matchedRun) {
      matchedRun.max = cand.num;
      matchedRun.count++;
      matchedRun.endIndex = cand.index;
      if (matchedRun.items.length < 4) matchedRun.items.push(cand);
      continue;
    }

    if (cand.num <= 5 || cand.isExplicitQ) {
      const newRun = {
        min: cand.num,
        max: cand.num,
        count: 1,
        startIndex: cand.index,
        endIndex: cand.index,
        items: [cand],
      };
      activeRuns.push(newRun);
      // Keep activeRuns bounded by retiring stalled small runs
      if (activeRuns.length > 8) {
        activeRuns.sort((a, b) => b.count - a.count || b.endIndex - a.endIndex);
        const retired = activeRuns.pop();
        if (retired) completedRuns.push(retired);
      }
    }
  }

  const allRuns = [...completedRuns, ...activeRuns];
  const validRuns = allRuns.filter((r) => {
    if (!(r.count >= 3 || (hasMcqOptions && r.min === 1 && r.count >= 2))) return false;
    // Skip compact end-of-document answer keys (e.g. "1. (b) 2. (a) ... 200. (d)") that duplicate the main paper
    const span = Math.max(1, r.endIndex - r.startIndex);
    const avgCharsPerItem = span / Math.max(1, r.count - 1);
    const looksLikeCompactKey = r.count >= 10 && avgCharsPerItem < 48;
    return !looksLikeCompactKey;
  });

  let questionCount = 0;
  let maxQuestionNumber = 0;
  let minQuestionNumber = 0;
  const sectionRuns = [];

  if (validRuns.length > 0) {
    const significantRuns = validRuns
      .filter((r) => r.max >= 10)
      .sort((a, b) => a.startIndex - b.startIndex);

    // Filter out overlapping duplicate runs covering the same region, keeping distinct non-overlapping sections
    const chosenRuns = [];
    if (significantRuns.length > 0) {
      const bestSingle = significantRuns.reduce((a, b) => (b.max > a.max || (b.max === a.max && b.count > a.count) ? b : a));
      const nonOverlapping = significantRuns.filter(
        (r) => r === bestSingle || r.startIndex > bestSingle.endIndex || r.endIndex < bestSingle.startIndex
      );
      // Use multiple section runs only when they truly cover distinct chunks of text
      chosenRuns.push(...(nonOverlapping.length >= 2 ? nonOverlapping : [bestSingle]));
    } else {
      chosenRuns.push(validRuns.reduce((a, b) => (b.count > a.count ? b : a)));
    }

    for (const r of chosenRuns) {
      sectionRuns.push({ min: r.min, max: r.max, matched: r.count });
      questionCount += r.min <= 2 ? r.max : r.count;
      if (r.max > maxQuestionNumber) maxQuestionNumber = r.max;
      if (!minQuestionNumber || r.min < minQuestionNumber) minQuestionNumber = r.min;
    }
  }

  if (questionCount === 0 && mcqOptionBlocks >= 2) {
    questionCount = mcqOptionBlocks;
  } else if (hasMcqOptions && mcqOptionBlocks > questionCount * 1.4 && mcqOptionBlocks >= 5) {
    questionCount = mcqOptionBlocks;
  }

  const primaryRun = validRuns.sort((a, b) => b.count - a.count)[0];
  const sampleQuestions = (primaryRun?.items || []).slice(0, 3).map((it) => it.snippet);

  return {
    questionCount,
    maxQuestionNumber,
    minQuestionNumber,
    hasMcqOptions,
    mcqOptionBlocks,
    sectionRuns,
    sampleQuestions,
  };
}

function detectHeadings(scanText) {
  const lines = String(scanText || '')
    .split(/\n+/)
    .map((l) => l.replace(/\[Page\s+\d+\]/gi, '').trim())
    .filter(Boolean);

  const seen = new Set();
  const headings = [];

  for (const line of lines) {
    if (line.length < 4 || line.length > 90) continue;
    const isMarkdown = /^#{1,4}\s+(.+)$/.test(line);
    const isSectionLabel =
      /^(?:PART|SECTION|CHAPTER|UNIT|MODULE|PAPER|BOOKLET|TEST)\b[\s\-:–—]+[A-Z0-9]/i.test(line);
    const isUpperHeading =
      line === line.toUpperCase() &&
      /[A-Z]{3,}/.test(line) &&
      line.split(/\s+/).length >= 2 &&
      line.split(/\s+/).length <= 10 &&
      !/^\([A-D]\)/.test(line);

    if (!isMarkdown && !isSectionLabel && !isUpperHeading) continue;
    const cleaned = line.replace(/^#{1,4}\s+/, '').trim();
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      headings.push(cleaned);
      if (headings.length >= 20) break;
    }
  }

  return headings;
}

/**
 * Analyze structural metrics (pages, words, lines, numbered MCQs/questions, sections) on clean document text.
 */
function analyzeDocumentStructure(rawText, { fileName = 'document', totalPages = 0 } = {}) {
  const body = stripMetadataPrefix(rawText);
  const pageMatches = Array.from(body.matchAll(/\[Page\s+(\d+)\]/gi)).map((m) => Number(m[1]));
  const maxPageTag = pageMatches.length ? Math.max(...pageMatches) : 0;
  const headerPageMatch = String(rawText || '').match(/contains\s+(\d+)\s+pages/i);
  const resolvedPages = Number(totalPages) || maxPageTag || Number(headerPageMatch?.[1] || 0);

  const wordsText = body.replace(/\[Page\s+\d+\]/gi, ' ');
  const wordCount = wordsText.split(/\s+/).filter(Boolean).length;
  const lineCount = body ? body.split(/\n/).length : 0;
  const charCount = body.length;

  const questionStats = detectQuestionStats(body);
  const headings = detectHeadings(body);

  return {
    fileName,
    pageCount: resolvedPages,
    wordCount,
    lineCount,
    charCount,
    questionStats,
    headings,
  };
}

/**
 * Build a concise natural-language Document Summary header preserving backward-compatible page/word strings.
 */
function formatDocumentMetadataHeader(meta, fileName = 'document') {
  if (!meta) return '';
  const parts = [];
  if (meta.pageCount > 0) {
    parts.push(`Document Summary: File "${fileName}" contains ${meta.pageCount} pages (${meta.wordCount} words).`);
  } else {
    parts.push(`Document Summary: File "${fileName}" (${meta.wordCount} words).`);
  }

  const q = meta.questionStats;
  if (q && q.questionCount > 0) {
    const label = q.hasMcqOptions ? 'numbered MCQ questions' : 'numbered questions';
    const rangeInfo =
      q.sectionRuns?.length > 1
        ? `across ${q.sectionRuns.length} sections (${q.sectionRuns.map((r) => `${r.min}-${r.max}`).join(', ')})`
        : q.maxQuestionNumber > 0
          ? `numbered ${q.minQuestionNumber || 1} to ${q.maxQuestionNumber}`
          : `${q.mcqOptionBlocks} option sets detected`;
    parts.push(`Detected structure: ${q.questionCount} ${label} (${rangeInfo}).`);
  }

  if (Array.isArray(meta.headings) && meta.headings.length > 0) {
    parts.push(`Sections: ${meta.headings.slice(0, 8).join('; ')}.`);
  }

  return parts.join(' ');
}

/**
 * Parse uploaded text/document files (PDF, DOCX, HTML, JSON, Markdown, code, logs, text, etc.)
 * into clean plain text with preserved structural metadata. Rejects archives and binary/image files.
 */
async function parseUploadedDocument({ buffer, originalname, mimetype }) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('Uploaded file is empty');
    err.statusCode = 400;
    throw err;
  }

  const fileName = path.basename(String(originalname || 'document.txt')).trim();
  const ext = path.extname(fileName).toLowerCase();
  const mimeLower = String(mimetype || '').toLowerCase();

  if (isForbiddenArchive(ext, mimeLower, buffer)) {
    const err = new Error(
      'Archive files (.zip, .7z, .rar, .tar, .gz) are not allowed. Please upload extracted files directly.'
    );
    err.statusCode = 400;
    throw err;
  }

  const rawBytes = buffer.length;
  let cleanText = '';
  let detectedPages = 0;

  if (ext === '.pdf' || mimeLower === 'application/pdf') {
    const parser = new PDFParse({ data: buffer });
    try {
      const pdfResult = await parser.getText();
      detectedPages = Number(pdfResult?.total || pdfResult?.pages?.length || 0);
      cleanText =
        Array.isArray(pdfResult?.pages) && pdfResult.pages.length > 0
          ? pdfResult.pages
              .map((p) => {
                const pText = String(p?.text || '')
                  .replace(/\r\n?/g, '\n')
                  .split('\n')
                  .map((line) => line.replace(/[ \t]+/g, ' ').trim())
                  .filter(Boolean)
                  .join('\n');
                return pText ? `[Page ${p.num}]\n${pText}` : '';
              })
              .filter(Boolean)
              .join('\n\n')
          : String(pdfResult?.text || '')
              .replace(/\r\n?/g, '\n')
              .split('\n')
              .map((line) => line.replace(/[ \t]+/g, ' ').trim())
              .filter(Boolean)
              .join('\n');
    } finally {
      await parser.destroy().catch(() => {});
    }
  } else if (
    ext === '.docx' ||
    mimeLower === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const docxResult = await mammoth.extractRawText({ buffer });
    cleanText = String(docxResult?.value || '')
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');
  } else if (ext === '.html' || ext === '.htm' || mimeLower === 'text/html') {
    cleanText = cleanHtmlText(buffer.toString('utf8'), { preserveNewlines: true });
  } else if (ext === '.json' || mimeLower === 'application/json') {
    const rawStr = buffer.toString('utf8').trim();
    try {
      const parsed = JSON.parse(rawStr);
      cleanText = JSON.stringify(parsed, null, 2);
    } catch {
      cleanText = rawStr;
    }
  } else {
    if (isUnsupportedBinaryOrImage(ext, mimeLower, buffer)) {
      const err = new Error(
        `Unsupported binary or image file "${fileName}". Please upload readable text, code, HTML, PDF, or DOCX files.`
      );
      err.statusCode = 415;
      throw err;
    }

    // Allow all other text, code, markdown, CSV, XML, YAML, config, log, and readable files
    const utf8 = buffer.toString('utf8');
    // Strip control bytes (keeping newlines/tabs) in case of mixed encoding
    cleanText = utf8
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  if (!cleanText || cleanText.trim().length === 0) {
    const err = new Error(`No readable text content found in "${fileName}"`);
    err.statusCode = 422;
    throw err;
  }

  const documentMeta = analyzeDocumentStructure(cleanText, {
    fileName,
    totalPages: detectedPages,
  });
  const metaHeader = formatDocumentMetadataHeader(documentMeta, fileName);
  const finalCleanText = metaHeader ? `${metaHeader}\n\n${cleanText}`.trim() : cleanText.trim();

  const title = ext
    ? fileName.slice(0, fileName.length - ext.length) || fileName
    : fileName;

  return {
    fileName,
    title,
    mimeType: mimetype || 'text/plain',
    rawBytes,
    cleanText: finalCleanText,
    documentMeta,
    estimatedTokens: Math.max(1, Math.ceil(finalCleanText.length / 4)),
  };
}

module.exports = {
  FORBIDDEN_ARCHIVE_EXTENSIONS,
  UNSUPPORTED_BINARY_EXTENSIONS,
  isForbiddenArchive,
  isUnsupportedBinaryOrImage,
  analyzeDocumentStructure,
  formatDocumentMetadataHeader,
  parseUploadedDocument,
};
