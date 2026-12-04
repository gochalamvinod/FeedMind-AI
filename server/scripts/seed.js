require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');
const Source = require('../models/Source');
const Article = require('../models/Article');
const Bookmark = require('../models/Bookmark');
const Digest = require('../models/Digest');
const FetchLog = require('../models/FetchLog');
const { computeContentHash } = require('../services/ingestion/cleaner');
const { vectorizeArticle } = require('../services/ingestion/ingestionPipeline');
const { summarizeTopicDigest } = require('../services/ai/ragChain');
const { splitSentences } = require('../services/ai/deterministicFallback');

const SEED_SOURCES = [
  {
    name: 'Hacker News AI & Engineering',
    url: 'https://hn.algolia.com/api/v1/search_by_date?tags=story&hitsPerPage=12',
    type: 'api',
    category: 'AI & Engineering',
    fetchIntervalMinutes: 60,
  },
  {
    name: 'Dev.to Developer Articles',
    url: 'https://dev.to/api/articles?per_page=12',
    type: 'api',
    category: 'Engineering',
    fetchIntervalMinutes: 60,
  },
  {
    name: 'Spaceflight News API',
    url: 'https://api.spaceflightnewsapi.net/v4/articles/?limit=10',
    type: 'api',
    category: 'Science & Space',
    fetchIntervalMinutes: 120,
  },
  {
    name: 'BBC Technology RSS',
    url: 'https://feeds.bbci.co.uk/news/technology/rss.xml',
    type: 'rss',
    category: 'Technology',
    fetchIntervalMinutes: 60,
  },
  {
    name: 'NASA Breaking News RSS',
    url: 'https://www.nasa.gov/rss/dyn/breaking_news.rss',
    type: 'rss',
    category: 'Science & Space',
    fetchIntervalMinutes: 180,
  },
];

const SEED_ARTICLES = [
  {
    sourceName: 'Hacker News AI & Engineering',
    category: 'AI & Engineering',
    title: 'Gemini Embedding 2 Enables 768-Dimension Matryoshka Vectors for Fast RAG',
    url: 'http://localhost:5000/articles/gemini-embedding-2-matryoshka',
    author: 'Elena Rostova',
    publishedAt: new Date(Date.now() - 2 * 3600 * 1000),
    cleanContent:
      'Google introduced gemini-embedding-2 with Matryoshka Representation Learning, allowing teams to configure outputDimensionality to 768 dimensions instead of the full 3072 dimensions while retaining over 98 percent retrieval quality. Lower dimensional embeddings cut HNSW memory usage in ChromaDB by four times and speed up nearest-neighbor search latency well under 100 milliseconds. Engineering teams pair 768-dimensional vectors with cosine similarity and metadata pre-filters on category and publication date.',
  },
  {
    sourceName: 'Dev.to Developer Articles',
    category: 'AI & Engineering',
    title: 'Building Cited Question Answering Pipelines with LangChain LCEL and ChromaDB',
    url: 'http://localhost:5000/articles/langchain-lcel-chromadb-citations',
    author: 'Marcus Chen',
    publishedAt: new Date(Date.now() - 5 * 3600 * 1000),
    cleanContent:
      'Modern Retrieval-Augmented Generation systems compose LangChain RunnableSequence chains directly over BaseRetriever instances without heavy state graph overhead. By indexing overlapping chunks of 900 characters via RecursiveCharacterTextSplitter and storing chunk metadata inside ChromaDB, applications enforce strict grounding. Prompts explicitly mark retrieved text as untrusted data to block prompt injection and require inline [1] and [2] citations that link back to original articles.',
  },
  {
    sourceName: 'Spaceflight News API',
    category: 'Science & Space',
    title: 'Europa Clipper Completes Deep Space Solar Array Calibration After Launch',
    url: 'http://localhost:5000/articles/europa-clipper-solar-calibration',
    author: 'Dr. Priya Nair',
    publishedAt: new Date(Date.now() - 8 * 3600 * 1000),
    cleanContent:
      'NASA mission controllers confirmed that the Europa Clipper spacecraft completed initial deployment and thermal calibration of its massive 100-foot solar arrays while cruising toward Jupiter. The probe carries nine science instruments designed to measure the thickness of Europa icy crust and search for subsurface ocean plumes. Arrival in the Jovian system is scheduled for April 2030 following Mars and Earth gravity assists.',
  },
  {
    sourceName: 'BBC Technology RSS',
    category: 'Technology',
    title: 'Open Source Vector Databases Adopt Hybrid Metadata Filtering for Low Latency',
    url: 'http://localhost:5000/articles/chromadb-metadata-filtering-latency',
    author: 'Liam OConnor',
    publishedAt: new Date(Date.now() - 10 * 3600 * 1000),
    cleanContent:
      'ChromaDB HNSW indexing now pairs seamlessly with pre-computed external embedding APIs by setting embeddingFunction to null and pushing normalized vectors via upsert. Filtering queries by numeric Unix timestamps and exact category tags keeps semantic search p95 response times under 150 milliseconds even across tens of thousands of document chunks. Teams also compute SHA-256 content hashes before embedding so unchanged articles are never re-embedded.',
  },
  {
    sourceName: 'Dev.to Developer Articles',
    category: 'Engineering',
    title: 'Incremental Content Hashing Cuts Embedding Costs by 74 Percent in Feed Aggregators',
    url: 'http://localhost:5000/articles/incremental-content-hashing-rag',
    author: 'Sora Takahashi',
    publishedAt: new Date(Date.now() - 14 * 3600 * 1000),
    cleanContent:
      'Continuous RSS and REST API polling frequently returns identical stories across scheduled cron cycles. By canonicalizing URLs to strip UTM tracking parameters, sanitizing HTML with Cheerio, and storing a SHA-256 hash of normalized title and body text, ingestion pipelines detect unchanged articles in constant time. Only newly discovered or edited articles trigger chunk deletion, re-splitting, and vector upsert in ChromaDB.',
  },
  {
    sourceName: 'NASA Breaking News RSS',
    category: 'Science & Space',
    title: 'Webb Telescope Detects Water Vapor Plumes Around Distant Exoplanet Atmosphere',
    url: 'http://localhost:5000/articles/webb-exoplanet-water-vapor',
    author: 'NASA Science Desk',
    publishedAt: new Date(Date.now() - 18 * 3600 * 1000),
    cleanContent:
      'Astronomers using the James Webb Space Telescope Near-Infrared Spectrograph identified distinct water vapor absorption bands and methane signatures in the atmosphere of a temperate sub-Neptune exoplanet 120 light-years from Earth. The observations demonstrate high-precision transit spectroscopy capable of distinguishing cloud-top pressures and carbon-to-oxygen ratios across multiple orbits.',
  },
  {
    sourceName: 'BBC Technology RSS',
    category: 'Technology',
    title: 'Rate Limiting and Key Isolation Patterns for Public Gemini Flash Applications',
    url: 'http://localhost:5000/articles/rate-limiting-gemini-security',
    author: 'Hannah Patel',
    publishedAt: new Date(Date.now() - 22 * 3600 * 1000),
    cleanContent:
      'Production MERN applications that expose LLM search and question-answering endpoints must keep API keys strictly on the Node.js server and never serialize secrets into Vite client bundles or admin status payloads. Applying per-user sliding window rate limits with express-rate-limit protects Gemini quotas against bursts by returning HTTP 429, while decoupling core feed endpoints so readers can still browse articles if the AI service degrades.',
  },
  {
    sourceName: 'Hacker News AI & Engineering',
    category: 'Engineering',
    title: 'Personalized Feed Ranking Combines Followed Topic Vectors with Bookmark History',
    url: 'http://localhost:5000/articles/personalized-feed-vector-ranking',
    author: 'David Kim',
    publishedAt: new Date(Date.now() - 26 * 3600 * 1000),
    cleanContent:
      'Content aggregators move beyond chronological sorting by projecting a reader followed topics and recently bookmarked article titles into a composite preference query vector. Combining ChromaDB cosine similarity scores with exponential time decay surfaces relevant deep-dive engineering posts at the top of the feed. When vector search is offline, falling back to deterministic keyword overlap and publication recency guarantees uninterrupted availability.',
  },
];

async function seedDatabase({ disconnect = true } = {}) {
  await connectDB();

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@feedmind.ai').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin123!';
  const readerEmail = (process.env.READER_EMAIL || 'reader@feedmind.ai').toLowerCase();
  const readerPassword = process.env.READER_PASSWORD || 'Reader123!';

  let admin = await User.findOne({ email: adminEmail });
  if (!admin) {
    admin = await User.create({
      name: 'System Administrator',
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
      followedTopics: ['AI & Engineering', 'Technology', 'Science & Space'],
    });
  }

  let reader = await User.findOne({ email: readerEmail });
  if (!reader) {
    reader = await User.create({
      name: 'Demo Reader',
      email: readerEmail,
      password: readerPassword,
      role: 'reader',
      followedTopics: ['AI & Engineering', 'LangChain', 'ChromaDB'],
    });
  }

  const sourceMap = new Map();
  for (const s of SEED_SOURCES) {
    let source = await Source.findOne({ url: s.url });
    if (!source) {
      source = await Source.create({
        ...s,
        active: true,
        lastStatus: 'ok',
        lastFetchedAt: new Date(),
        createdBy: admin._id,
      });
    }
    sourceMap.set(s.name, source);
  }

  let createdArticles = [];
  for (const item of SEED_ARTICLES) {
    const source = sourceMap.get(item.sourceName) || Array.from(sourceMap.values())[0];
    const contentHash = computeContentHash(item.title, item.cleanContent);

    let article = await Article.findOne({ url: item.url });
    if (!article) {
      article = await Article.create({
        sourceId: source._id,
        sourceName: source.name,
        guid: item.url,
        url: item.url,
        title: item.title,
        author: item.author,
        category: item.category,
        publishedAt: item.publishedAt,
        rawContent: item.cleanContent,
        cleanContent: item.cleanContent,
        contentHash,
        embeddingStatus: 'pending',
      });
      await vectorizeArticle(article, source.name);
      createdArticles.push(article);
    } else if (article.embeddingStatus !== 'embedded') {
      await vectorizeArticle(article, source.name);
    }
  }

  // Ensure sample bookmark for reader
  const firstArticle = await Article.findOne({ url: SEED_ARTICLES[0].url });
  if (firstArticle) {
    await Bookmark.updateOne(
      { userId: reader._id, articleId: firstArticle._id },
      { $setOnInsert: { userId: reader._id, articleId: firstArticle._id } },
      { upsert: true }
    );
  }

  // Record initial seed fetch log if none exist
  const logCount = await FetchLog.countDocuments();
  if (logCount === 0 && sourceMap.size > 0) {
    const firstSource = Array.from(sourceMap.values())[0];
    await FetchLog.create({
      sourceId: firstSource._id,
      sourceName: firstSource.name,
      status: 'success',
      itemsFetched: SEED_ARTICLES.length,
      itemsCreated: createdArticles.length,
      itemsUpdated: 0,
      itemsSkipped: SEED_ARTICLES.length - createdArticles.length,
      durationMs: 120,
    });
  }

  // Ensure today's digest exists
  const today = new Date().toISOString().slice(0, 10);
  const existingDigests = await Digest.countDocuments({ date: today });
  if (existingDigests === 0) {
    const allArticles = await Article.find({}).sort({ publishedAt: -1 }).lean();
    const byTopic = new Map();
    for (const a of allArticles) {
      if (!byTopic.has(a.category)) byTopic.set(a.category, []);
      byTopic.get(a.category).push(a);
    }
    for (const [topic, list] of byTopic.entries()) {
      const synth = await summarizeTopicDigest({ date: today, topic, articles: list });
      await Digest.findOneAndUpdate(
        { date: today, topic },
        {
          date: today,
          topic,
          summary: synth.summary,
          highlights: list.slice(0, 4).map((a) => ({
            title: a.title,
            url: a.url,
            articleId: a._id,
            takeaway: splitSentences(a.cleanContent)[0] || a.title,
          })),
          articleIds: list.map((a) => a._id),
          generatedBy: synth.mode === 'gemini' ? 'gemini' : 'deterministic',
        },
        { upsert: true, new: true }
      );
    }
  }

  console.log('[Seed] Seed complete:', {
    users: await User.countDocuments(),
    sources: await Source.countDocuments(),
    articles: await Article.countDocuments(),
    digests: await Digest.countDocuments(),
  });

  if (disconnect) {
    await disconnectDB();
  }
}

if (require.main === module) {
  seedDatabase({ disconnect: true })
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Seed] Failed:', err);
      process.exit(1);
    });
}

module.exports = {
  seedDatabase,
  SEED_SOURCES,
  SEED_ARTICLES,
};
