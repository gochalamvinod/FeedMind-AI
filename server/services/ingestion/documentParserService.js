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

/**
 * Parse uploaded text/document files (PDF, DOCX, HTML, JSON, Markdown, code, logs, text, etc.)
 * into clean plain text. Rejects archives (.zip, .7z, .rar, .tar, .gz) and binary/image files.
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

  if (ext === '.pdf' || mimeLower === 'application/pdf') {
    const parser = new PDFParse({ data: buffer });
    try {
      const pdfResult = await parser.getText();
      const totalPages = Number(pdfResult?.total || pdfResult?.pages?.length || 0);
      const rawPagesText = Array.isArray(pdfResult?.pages) && pdfResult.pages.length > 0
        ? pdfResult.pages
            .map((p) => {
              const pText = String(p?.text || '').replace(/\s+/g, ' ').trim();
              return pText ? `[Page ${p.num}] ${pText}` : '';
            })
            .filter(Boolean)
            .join('\n\n')
        : String(pdfResult?.text || '').replace(/\s+/g, ' ').trim();

      const approxWords = rawPagesText.split(/\s+/).filter(Boolean).length;
      const metaHeader =
        totalPages > 0
          ? `Document Summary: File "${fileName}" contains ${totalPages} pages (${approxWords} words).\n\n`
          : '';
      cleanText = `${metaHeader}${rawPagesText}`.trim();
    } finally {
      await parser.destroy().catch(() => {});
    }
  } else if (
    ext === '.docx' ||
    mimeLower === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const docxResult = await mammoth.extractRawText({ buffer });
    cleanText = String(docxResult?.value || '').replace(/\s+/g, ' ').trim();
  } else if (ext === '.html' || ext === '.htm' || mimeLower === 'text/html') {
    cleanText = cleanHtmlText(buffer.toString('utf8'));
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

  const title = ext
    ? fileName.slice(0, fileName.length - ext.length) || fileName
    : fileName;

  return {
    fileName,
    title,
    mimeType: mimetype || 'text/plain',
    rawBytes,
    cleanText,
    estimatedTokens: Math.max(1, Math.ceil(cleanText.length / 4)),
  };
}

module.exports = {
  FORBIDDEN_ARCHIVE_EXTENSIONS,
  UNSUPPORTED_BINARY_EXTENSIONS,
  isForbiddenArchive,
  isUnsupportedBinaryOrImage,
  parseUploadedDocument,
};
