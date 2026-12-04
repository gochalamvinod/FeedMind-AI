const Parser = require('rss-parser');
const { canonicalizeUrl, cleanHtmlText } = require('./cleaner');
const { safeAxiosGet } = require('./webScraperService');

const rssParser = new Parser({
  timeout: 12000,
  headers: {
    'User-Agent': 'FeedMindAI/1.0 (+https://github.com/feedmind-ai)',
    Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
  },
  customFields: {
    item: [
      ['content:encoded', 'contentEncoded'],
      ['dc:creator', 'dcCreator'],
      ['summary', 'atomSummary'],
    ],
  },
});

function parsePublishedDate(raw) {
  if (!raw) return new Date();
  if (typeof raw === 'number') {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? new Date() : d;
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function normalizeRssItem(item, source) {
  const title = cleanHtmlText(item.title || '').trim();
  const url = canonicalizeUrl(item.link || item.url || item.guid || '');
  const rawHtml =
    item.contentEncoded ||
    item['content:encoded'] ||
    item.content ||
    item.summary ||
    item.atomSummary ||
    item.contentSnippet ||
    '';

  const cleanContent = cleanHtmlText(rawHtml) || cleanHtmlText(item.contentSnippet || '') || title;
  const guid = item.guid || item.id || url || null;
  const author = cleanHtmlText(item.creator || item.dcCreator || item.author || '') || source.name;
  const publishedAt = parsePublishedDate(item.isoDate || item.pubDate || item.published);

  return {
    guid: guid ? String(guid).trim() : null,
    url,
    title,
    author,
    category: source.category || 'general',
    publishedAt,
    rawContent: String(rawHtml || cleanContent),
    cleanContent,
  };
}

function extractApiArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  if (Array.isArray(payload.articles)) return payload.articles;
  if (Array.isArray(payload.results)) return payload.results;
  if (Array.isArray(payload.items)) return payload.items;
  if (Array.isArray(payload.hits)) return payload.hits;
  if (Array.isArray(payload.data?.children)) {
    return payload.data.children.map((c) => c.data || c);
  }
  if (Array.isArray(payload.data)) return payload.data;
  return [];
}

function normalizeApiItem(entry, source) {
  const title = cleanHtmlText(entry.title || entry.story_title || entry.headline || '').trim();
  const rawUrl =
    entry.url ||
    entry.story_url ||
    entry.link ||
    entry.canonical_url ||
    (entry.objectID ? `https://news.ycombinator.com/item?id=${entry.objectID}` : '') ||
    (entry.permalink ? `https://www.reddit.com${entry.permalink}` : '');

  const url = canonicalizeUrl(rawUrl);
  const rawBody =
    entry.body_html ||
    entry.body_markdown ||
    entry.content ||
    entry.summary ||
    entry.description ||
    entry.story_text ||
    entry.selftext ||
    entry.excerpt ||
    '';

  const cleanContent = cleanHtmlText(rawBody) || title;
  const guid = entry.id || entry.objectID || entry.guid || url || null;
  const author =
    cleanHtmlText(
      entry.author?.name || entry.user?.name || entry.author || entry.news_site || ''
    ) || source.name;
  const publishedAt = parsePublishedDate(
    entry.published_at || entry.publishedAt || entry.created_at || entry.created_utc || entry.date
  );

  return {
    guid: guid ? String(guid).trim() : null,
    url,
    title,
    author,
    category: entry.category || source.category || 'general',
    publishedAt,
    rawContent: String(rawBody || cleanContent),
    cleanContent,
  };
}

/**
 * Fetch and normalize raw items from either an RSS/Atom feed or a JSON public API.
 */
async function fetchItemsFromSource(source) {
  if (!source || !source.url) {
    throw new Error('Source URL is missing');
  }

  const allowLocal =
    process.env.ALLOW_LOCAL_SCRAPE === 'true' || process.env.NODE_ENV === 'test';

  if (source.type === 'api') {
    const { response } = await safeAxiosGet(source.url, {
      allowLocal,
      timeout: 12000,
      responseType: 'json',
      headers: {
        'User-Agent': 'FeedMindAI/1.0',
        Accept: 'application/json',
      },
    });
    const rows = extractApiArray(response.data);
    return rows
      .map((entry) => normalizeApiItem(entry, source))
      .filter((item) => Boolean(item.title && item.url));
  }

  // Default: RSS / Atom feed (fetched via SSRF-guarded HTTP client)
  const { response } = await safeAxiosGet(source.url, {
    allowLocal,
    timeout: 12000,
    responseType: 'text',
    headers: {
      'User-Agent': 'FeedMindAI/1.0 (+https://github.com/feedmind-ai)',
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
    },
  });
  const feed = await rssParser.parseString(
    typeof response.data === 'string' ? response.data : String(response.data || '')
  );
  const items = Array.isArray(feed?.items) ? feed.items : [];
  return items
    .map((item) => normalizeRssItem(item, source))
    .filter((item) => Boolean(item.title && item.url));
}

module.exports = {
  fetchItemsFromSource,
  normalizeRssItem,
  normalizeApiItem,
  extractApiArray,
};
