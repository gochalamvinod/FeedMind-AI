const crypto = require('crypto');
const cheerio = require('cheerio');

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'ref',
  'source',
]);

/**
 * Normalize an article URL by stripping tracking query parameters and hash fragments.
 */
function canonicalizeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  try {
    const parsed = new URL(trimmed);
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    parsed.hash = '';
    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

/**
 * Strip HTML tags, scripts, styles, and collapse whitespace into clean readable text.
 */
function cleanHtmlText(input, { preserveNewlines = false } = {}) {
  if (!input || typeof input !== 'string') return '';

  const $ = cheerio.load(input);
  $('script, style, noscript, iframe, svg').remove();

  // Add spacing around block elements so sentences don't smash together
  const sep = preserveNewlines ? '\n' : ' ';
  $('p, br, li, h1, h2, h3, h4, h5, h6, div, blockquote, tr').each((_, el) => {
    $(el).append(sep);
  });

  let text = $.text().replace(/\u00a0/g, ' ');
  if (preserveNewlines) {
    text = text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n');
  } else {
    text = text
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  return text;
}

/**
 * Compute deterministic SHA-256 hash over normalized title + cleaned body.
 */
function computeContentHash(title, cleanContent) {
  const normalized = `${String(title || '').trim().toLowerCase()}::${String(cleanContent || '')
    .trim()
    .replace(/\s+/g, ' ')}`;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

function normalizedTitleTokens(title) {
  return new Set(
    String(title || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );
}

/**
 * Jaccard similarity between two normalized title sets for near-duplicate story detection.
 */
function titleSimilarity(titleA, titleB) {
  const a = normalizedTitleTokens(titleA);
  const b = normalizedTitleTokens(titleB);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const w of a) {
    if (b.has(w)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

module.exports = {
  canonicalizeUrl,
  cleanHtmlText,
  computeContentHash,
  titleSimilarity,
};
