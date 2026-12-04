const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const axios = require('axios');
const cheerio = require('cheerio');
const { canonicalizeUrl, cleanHtmlText } = require('./cleaner');
const { isPrivateOrLocalHostname, assertSafePublicUrl } = require('../../utils/ssrfGuard');

const execFileAsync = promisify(execFile);
const SCRAPLING_SCRIPT = path.resolve(__dirname, 'scrapling_fetch.py');
const MAX_REDIRECTS = 5;

const CAPTCHA_MARKERS = [
  'cf-turnstile',
  'g-recaptcha',
  'h-captcha',
  'hcaptcha.com',
  'recaptcha/api',
  'verify you are human',
  'checking your browser',
  'altcha',
  'challenge-platform',
  'captcha-delivery',
];

function containsCaptchaMarker(htmlText) {
  const lower = String(htmlText || '').toLowerCase();
  return CAPTCHA_MARKERS.some((marker) => lower.includes(marker));
}

function parseLastJsonLine(stdoutText) {
  const lines = String(stdoutText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith('{') && lines[i].endsWith('}')) {
      try {
        return JSON.parse(lines[i]);
      } catch {
        // Keep scanning upward for valid JSON line
      }
    }
  }
  return null;
}

async function runScraplingOnce(targetUrl) {
  const candidates = process.env.PYTHON_PATH
    ? [process.env.PYTHON_PATH]
    : process.platform === 'win32'
      ? ['python']
      : ['python3', 'python'];

  let lastSpawnErr = null;
  for (const pythonBin of candidates) {
    try {
      const { stdout } = await execFileAsync(pythonBin, [SCRAPLING_SCRIPT, targetUrl], {
        timeout: 24000,
        maxBuffer: 6 * 1024 * 1024,
        windowsHide: true,
      });

      const parsed = parseLastJsonLine(stdout);
      if (parsed && parsed.redirectUrl) {
        return parsed;
      }
      if (!parsed || !parsed.ok) {
        const err = new Error(parsed?.error || 'Scrapling failed to fetch URL');
        err.captchaBlocked = Boolean(parsed?.captchaBlocked);
        if (err.captchaBlocked || /http [45]\d\d/i.test(err.message)) {
          err.statusCode = 422;
        }
        throw err;
      }
      return parsed;
    } catch (execErr) {
      const parsedErr = parseLastJsonLine(execErr?.stdout);
      if (parsedErr) {
        if (parsedErr.redirectUrl) {
          return parsedErr;
        }
        const err = new Error(parsedErr.error || 'Scrapling failed to fetch URL');
        err.captchaBlocked = Boolean(parsedErr.captchaBlocked);
        if (err.captchaBlocked || /captcha|anti-bot|http [45]\d\d/i.test(err.message)) {
          err.statusCode = 422;
        }
        throw err;
      }
      lastSpawnErr = execErr;
      if (execErr?.code !== 'ENOENT') {
        throw execErr;
      }
    }
  }
  throw lastSpawnErr || new Error('Python binary not found');
}

async function fetchWithScrapling(cleanUrl, { allowLocal = false } = {}) {
  let currentUrl = cleanUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafePublicUrl(currentUrl, { allowLocal });
    const parsed = await runScraplingOnce(currentUrl);
    if (parsed && parsed.redirectUrl) {
      if (hop === MAX_REDIRECTS) {
        const err = new Error('Too many redirects while fetching URL');
        err.statusCode = 400;
        throw err;
      }
      currentUrl = canonicalizeUrl(new URL(parsed.redirectUrl, currentUrl).toString());
      continue;
    }
    return { ...parsed, finalUrl: currentUrl };
  }
  const err = new Error('Too many redirects while fetching URL');
  err.statusCode = 400;
  throw err;
}

/**
 * Fetch a URL with axios while validating every redirect target against SSRF rules.
 */
async function safeAxiosGet(initialUrl, { allowLocal = false, headers = {}, responseType = 'text', timeout = 15000 } = {}) {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertSafePublicUrl(currentUrl, { allowLocal });
    const response = await axios.get(currentUrl, {
      timeout,
      maxContentLength: 8 * 1024 * 1024,
      maxBodyLength: 8 * 1024 * 1024,
      maxRedirects: 0,
      validateStatus: (status) => status >= 200 && status < 400,
      responseType,
      headers,
    });

    if (response.status >= 300 && response.status < 400 && response.headers?.location) {
      if (hop === MAX_REDIRECTS) {
        const err = new Error('Too many redirects while fetching URL');
        err.statusCode = 400;
        throw err;
      }
      currentUrl = new URL(response.headers.location, currentUrl).toString();
      continue;
    }

    return { response, finalUrl: currentUrl };
  }
  const err = new Error('Too many redirects while fetching URL');
  err.statusCode = 400;
  throw err;
}

/**
 * Scrape a web page URL using d4vinci/Scrapling (with axios+cheerio fallback if Python/Scrapling unavailable),
 * strip boilerplate navigation/scripts/ads, and extract clean readable text.
 */
async function scrapeWebUrl(rawUrl, options = {}) {
  const cleanUrl = canonicalizeUrl(rawUrl);
  const allowLocal =
    options.allowLocal !== undefined
      ? Boolean(options.allowLocal)
      : process.env.ALLOW_LOCAL_SCRAPE === 'true' || process.env.NODE_ENV === 'test';

  const parsed = await assertSafePublicUrl(cleanUrl, { allowLocal });

  // Prefer Scrapling unless explicitly disabled
  if (process.env.USE_SCRAPLING !== 'false') {
    try {
      const scraplingData = await fetchWithScrapling(cleanUrl, { allowLocal });
      if (scraplingData.cleanText && scraplingData.cleanText.trim().length > 0) {
        return {
          url: cleanUrl,
          title: cleanHtmlText(scraplingData.title) || cleanUrl,
          author: cleanHtmlText(scraplingData.author) || parsed.hostname,
          rawContent: scraplingData.rawContent || scraplingData.cleanText,
          cleanText: scraplingData.cleanText,
          rawBytes: scraplingData.rawBytes || Buffer.byteLength(scraplingData.cleanText, 'utf8'),
          estimatedTokens: Math.max(1, Math.ceil(scraplingData.cleanText.length / 4)),
          mimeType: 'text/html',
          scraper: 'scrapling',
        };
      }
    } catch (scraplingErr) {
      // Fail fast on SSRF blocks, CAPTCHA/bot gates, or HTTP 4xx/5xx without bypassing
      if (
        scraplingErr.statusCode === 400 ||
        scraplingErr.captchaBlocked ||
        scraplingErr.statusCode === 422 ||
        /captcha|anti-bot|http [45]\d\d/i.test(scraplingErr.message || '')
      ) {
        if (scraplingErr.statusCode === 400) {
          throw scraplingErr;
        }
        const err = new Error(scraplingErr.message);
        err.statusCode = 422;
        err.captchaBlocked = Boolean(scraplingErr.captchaBlocked);
        throw err;
      }
      // Otherwise fall back to axios+cheerio (e.g., Python/Scrapling absent in minimal container)
    }
  }

  const { response } = await safeAxiosGet(cleanUrl, {
    allowLocal,
    timeout: 15000,
    responseType: 'text',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; FeedMindAI/1.0; +https://feedmind.ai)',
      Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9',
    },
  });

  const rawBody = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
  if (containsCaptchaMarker(rawBody)) {
    const err = new Error(
      'Target page is gated by a CAPTCHA or anti-bot verification challenge. Cannot bypass CAPTCHA—please paste the article text directly (auto-saved as .txt) or upload a saved PDF/HTML file.'
    );
    err.statusCode = 422;
    err.captchaBlocked = true;
    throw err;
  }

  const rawBytes = Buffer.byteLength(rawBody || '', 'utf8');
  const contentType = String(response.headers?.['content-type'] || '').toLowerCase();

  if (contentType.includes('application/json') || contentType.includes('text/plain')) {
    const text = cleanHtmlText(rawBody);
    return {
      url: cleanUrl,
      title: parsed.hostname + parsed.pathname,
      author: parsed.hostname,
      rawContent: rawBody.slice(0, 100000),
      cleanText: text,
      rawBytes,
      estimatedTokens: Math.max(1, Math.ceil(text.length / 4)),
      mimeType: contentType.split(';')[0] || 'text/plain',
      scraper: 'axios-cheerio',
    };
  }

  const $ = cheerio.load(rawBody);

  const pageTitle =
    $('meta[property="og:title"]').attr('content') ||
    $('title').first().text() ||
    $('h1').first().text() ||
    parsed.hostname;

  const author =
    $('meta[name="author"]').attr('content') ||
    $('meta[property="article:author"]').attr('content') ||
    parsed.hostname;

  $(
    'script, style, noscript, iframe, svg, nav, header, footer, aside, form, button, [role="navigation"], [role="banner"], [role="contentinfo"], .sidebar, .advertisement, .ads, .cookie-banner'
  ).remove();

  const mainContainer = $('article').first().length
    ? $('article')
    : $('main').first().length
      ? $('main').first()
      : $('body');

  mainContainer.find('p, br, li, h1, h2, h3, h4, h5, h6, div, blockquote, tr').each((_, el) => {
    $(el).append(' ');
  });

  const cleanText = mainContainer
    .text()
    .replace(/\u00a0/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleanText) {
    const err = new Error('No readable text content extracted from URL');
    err.statusCode = 422;
    throw err;
  }

  return {
    url: cleanUrl,
    title: cleanHtmlText(pageTitle).slice(0, 220) || cleanUrl,
    author: cleanHtmlText(author).slice(0, 120) || parsed.hostname,
    rawContent: rawBody.slice(0, 120000),
    cleanText,
    rawBytes,
    estimatedTokens: Math.max(1, Math.ceil(cleanText.length / 4)),
    mimeType: 'text/html',
    scraper: 'axios-cheerio',
  };
}

module.exports = {
  scrapeWebUrl,
  fetchWithScrapling,
  safeAxiosGet,
  isPrivateOrLocalHostname,
  containsCaptchaMarker,
};
