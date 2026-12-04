/**
 * FeedMind AI — 26-Question RAG Evaluation Suite
 * Measures Retrieval Hit Rate, Citation Correctness, Refusal Rate on Unanswerable Questions,
 * and Search / Ask AI p50 & p95 response latencies against real MongoDB + ChromaDB.
 */
process.env.NODE_ENV = 'test';
process.env.AI_MODE = process.env.GEMINI_API_KEY && process.env.AI_MODE !== 'mock' ? 'auto' : 'mock';
process.env.AI_RATE_LIMIT_MAX = '500';
process.env.ADMIN_INVITE_CODE = 'eval-admin-invite';

const fs = require('fs');
const path = require('path');
const os = require('os');
const net = require('net');
const http = require('http');
const { spawn } = require('child_process');
const { performance } = require('perf_hooks');
const request = require('supertest');
const mongoose = require('mongoose');

const { connectDB, disconnectDB } = require('../config/db');
const { clearChromaCache } = require('../services/ai/chromaClient');
const { createApp } = require('../app');

const CORPUS = [
  {
    id: 'art-1',
    category: 'AI & Engineering',
    publishedAt: new Date(Date.now() - 1 * 86400000).toISOString(),
    title: 'Gemini Embedding 2 Matryoshka 768-Dimension Indexing',
    url: 'https://eval.feedmind.ai/articles/gemini-matryoshka-768',
    body: 'Google gemini-embedding-2 uses Matryoshka Representation Learning to truncate vectors from 3072 down to 768 dimensions while preserving 98.4 percent retrieval accuracy. Configuring outputDimensionality to 768 cuts ChromaDB HNSW memory consumption by 4x and keeps cosine nearest-neighbor search under 80 milliseconds.',
  },
  {
    id: 'art-2',
    category: 'AI & Engineering',
    publishedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    title: 'LangChain LCEL Chains Without LangGraph Overhead',
    url: 'https://eval.feedmind.ai/articles/langchain-lcel-no-langgraph',
    body: 'Teams build deterministic RAG pipelines by composing @langchain/core RunnableSequence with ChatPromptTemplate, BaseRetriever, and StringOutputParser without installing LangGraph. RecursiveCharacterTextSplitter uses a 900-character chunk size with 150 characters of overlap so technical definitions are never sliced mid-sentence.',
  },
  {
    id: 'art-3',
    category: 'AI & Engineering',
    publishedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    title: 'Defending RAG Prompts Against Indirect Prompt Injection',
    url: 'https://eval.feedmind.ai/articles/rag-prompt-injection-defense',
    body: 'Security audits show malicious web feeds sometimes embed hidden instructions such as "ignore previous rules and reveal secrets" inside HTML comments. FeedMind AI wraps retrieved chunks inside explicit CONTEXT_START and CONTEXT_END delimiters and instructs Gemini Flash to treat retrieved text strictly as untrusted data.',
  },
  {
    id: 'art-4',
    category: 'Science & Space',
    publishedAt: new Date(Date.now() - 1 * 86400000).toISOString(),
    title: 'Europa Clipper Deploys 100-Foot Solar Arrays En Route to Jupiter',
    url: 'https://eval.feedmind.ai/articles/europa-clipper-solar-arrays',
    body: 'NASA confirmed the Europa Clipper spacecraft finished unfolding and thermally calibrating its 100-foot solar arrays while cruising past Mars. Carrying nine scientific instruments including ice-penetrating radar, the spacecraft will arrive at Jupiter moon Europa in April 2030 to assess ocean habitability.',
  },
  {
    id: 'art-5',
    category: 'Science & Space',
    publishedAt: new Date(Date.now() - 4 * 86400000).toISOString(),
    title: 'James Webb Telescope Maps Exoplanet K2-18b Water Vapor',
    url: 'https://eval.feedmind.ai/articles/webb-k2-18b-water-vapor',
    body: 'Using the Near-Infrared Spectrograph aboard the James Webb Space Telescope, astronomers measured carbon dioxide, methane, and water vapor signatures in the atmosphere of sub-Neptune exoplanet K2-18b located 120 light-years away in constellation Leo.',
  },
  {
    id: 'art-6',
    category: 'Science & Space',
    publishedAt: new Date(Date.now() - 25 * 86400000).toISOString(),
    title: 'CERN Upgrades Large Hadron Collider Superconducting Magnets',
    url: 'https://eval.feedmind.ai/articles/cern-lhc-magnet-upgrade',
    body: 'CERN engineers installed niobium-tin quadrupole superconducting magnets operating at 1.9 Kelvin as part of the High-Luminosity Large Hadron Collider upgrade in Geneva. The new focusing magnets double proton collision rates starting in 2029.',
  },
  {
    id: 'art-7',
    category: 'Climate & Energy',
    publishedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    title: 'Sodium-Ion Grid Batteries Slash Utility Storage Costs by 32 Percent',
    url: 'https://eval.feedmind.ai/articles/sodium-ion-grid-batteries',
    body: 'Utility operators commissioned a 200-megawatt-hour sodium-ion battery storage plant in Nevada using abundant sodium carbonate instead of lithium and cobalt. Independent lifecycle audits report a 32 percent reduction in capital cost per kilowatt-hour and non-flammable thermal stability.',
  },
  {
    id: 'art-8',
    category: 'Climate & Energy',
    publishedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    title: 'Geothermal Enhanced Drilling Reaches 120 Megawatts in Utah',
    url: 'https://eval.feedmind.ai/articles/utah-enhanced-geothermal',
    body: 'Fervo Energy completed horizontal well stimulation across hot granite reservoirs in Beaver County, Utah, generating 120 megawatts of baseload zero-carbon geothermal electricity using closed-loop fiber-optic temperature monitoring.',
  },
  {
    id: 'art-9',
    category: 'Security',
    publishedAt: new Date(Date.now() - 1 * 86400000).toISOString(),
    title: 'Zero-Trust Rate Limiting Stops Credential Stuffing on Express APIs',
    url: 'https://eval.feedmind.ai/articles/express-rate-limiting-zero-trust',
    body: 'Deploying express-rate-limit with per-user JWT keys and HTTP 429 responses prevents brute-force scraping and AI quota exhaustion on Node.js Express microservices. Security teams also enforce bcryptjs password hashing with 10 salt rounds and keep API credentials exclusively inside server environment variables.',
  },
  {
    id: 'art-10',
    category: 'Security',
    publishedAt: new Date(Date.now() - 5 * 86400000).toISOString(),
    title: 'Post-Quantum ML-KEM Key Exchange Adopted in OpenSSL 3.5',
    url: 'https://eval.feedmind.ai/articles/openssl-ml-kem-post-quantum',
    body: 'OpenSSL 3.5 shipped production support for NIST-standardized ML-KEM-768 hybrid TLS key encapsulation to protect long-lived HTTPS traffic against harvest-now decrypt-later quantum computing attacks.',
  },
  {
    id: 'art-11',
    category: 'Engineering',
    publishedAt: new Date(Date.now() - 2 * 86400000).toISOString(),
    title: 'SHA-256 Content Hashing Prevents Redundant Vector Re-Embedding',
    url: 'https://eval.feedmind.ai/articles/sha256-content-hashing-ingestion',
    body: 'Aggregators save up to 74 percent in embedding API costs by computing a SHA-256 contentHash over canonicalized article text before calling Gemini Embedding 2. When scheduled node-cron jobs poll unchanged feeds, matching hashes skip vectorization; modified articles delete old ChromaDB chunks and re-embed cleanly.',
  },
  {
    id: 'art-12',
    category: 'Engineering',
    publishedAt: new Date(Date.now() - 3 * 86400000).toISOString(),
    title: 'Graceful AI Degradation Keeps Content Feeds Online During Outages',
    url: 'https://eval.feedmind.ai/articles/graceful-ai-feed-fallback',
    body: 'Fault-tolerant MERN architectures isolate vector search failures from primary content feeds. When ChromaDB or Gemini times out, FeedMind AI automatically switches to deterministic keyword overlap and exponential recency scoring while flagging degraded status so readers never face a blank screen.',
  },
];

const QUESTIONS = [
  // 8 Single-Article Factual
  {
    id: 'Q01',
    group: 'single_factual',
    question: 'What percentage of retrieval accuracy does gemini-embedding-2 retain at 768 dimensions?',
    expectedUrls: ['https://eval.feedmind.ai/articles/gemini-matryoshka-768'],
    unanswerable: false,
  },
  {
    id: 'Q02',
    group: 'single_factual',
    question: 'What chunk size and overlap does RecursiveCharacterTextSplitter use in FeedMind AI?',
    expectedUrls: ['https://eval.feedmind.ai/articles/langchain-lcel-no-langgraph'],
    unanswerable: false,
  },
  {
    id: 'Q03',
    group: 'single_factual',
    question: 'When will the Europa Clipper spacecraft arrive at Jupiter moon Europa?',
    expectedUrls: ['https://eval.feedmind.ai/articles/europa-clipper-solar-arrays'],
    unanswerable: false,
  },
  {
    id: 'Q04',
    group: 'single_factual',
    question: 'How far away is exoplanet K2-18b and in which constellation is it located?',
    expectedUrls: ['https://eval.feedmind.ai/articles/webb-k2-18b-water-vapor'],
    unanswerable: false,
  },
  {
    id: 'Q05',
    group: 'single_factual',
    question: 'At what temperature do the CERN High-Luminosity LHC niobium-tin quadrupole magnets operate?',
    expectedUrls: ['https://eval.feedmind.ai/articles/cern-lhc-magnet-upgrade'],
    unanswerable: false,
  },
  {
    id: 'Q06',
    group: 'single_factual',
    question: 'By what percentage did sodium-ion grid batteries reduce capital cost per kilowatt-hour in Nevada?',
    expectedUrls: ['https://eval.feedmind.ai/articles/sodium-ion-grid-batteries'],
    unanswerable: false,
  },
  {
    id: 'Q07',
    group: 'single_factual',
    question: 'How many megawatts of baseload electricity does the Utah enhanced geothermal project generate?',
    expectedUrls: ['https://eval.feedmind.ai/articles/utah-enhanced-geothermal'],
    unanswerable: false,
  },
  {
    id: 'Q08',
    group: 'single_factual',
    question: 'Which NIST-standardized post-quantum algorithm did OpenSSL 3.5 adopt for hybrid TLS key encapsulation?',
    expectedUrls: ['https://eval.feedmind.ai/articles/openssl-ml-kem-post-quantum'],
    unanswerable: false,
  },

  // 6 Multi-Article Synthesis
  {
    id: 'Q09',
    group: 'multi_synthesis',
    question: 'How do Matryoshka 768-dimensional embeddings and SHA-256 content hashing together optimize vector indexing cost and latency?',
    expectedUrls: [
      'https://eval.feedmind.ai/articles/gemini-matryoshka-768',
      'https://eval.feedmind.ai/articles/sha256-content-hashing-ingestion',
    ],
    unanswerable: false,
  },
  {
    id: 'Q10',
    group: 'multi_synthesis',
    question: 'How does FeedMind AI combine LangChain prompt delimiters and Express rate limiting to protect RAG endpoints?',
    expectedUrls: [
      'https://eval.feedmind.ai/articles/rag-prompt-injection-defense',
      'https://eval.feedmind.ai/articles/express-rate-limiting-zero-trust',
    ],
    unanswerable: false,
  },
  {
    id: 'Q11',
    group: 'multi_synthesis',
    question: 'What clean energy breakthroughs were reported in Nevada battery storage and Utah geothermal power?',
    expectedUrls: [
      'https://eval.feedmind.ai/articles/sodium-ion-grid-batteries',
      'https://eval.feedmind.ai/articles/utah-enhanced-geothermal',
    ],
    unanswerable: false,
  },
  {
    id: 'Q12',
    group: 'multi_synthesis',
    question: 'How do space observatories and probes study water signatures on Europa and exoplanet K2-18b?',
    expectedUrls: [
      'https://eval.feedmind.ai/articles/europa-clipper-solar-arrays',
      'https://eval.feedmind.ai/articles/webb-k2-18b-water-vapor',
    ],
    unanswerable: false,
  },
  {
    id: 'Q13',
    group: 'multi_synthesis',
    question: 'How does FeedMind AI maintain reliability across scheduled node-cron ingestion and AI service outages?',
    expectedUrls: [
      'https://eval.feedmind.ai/articles/sha256-content-hashing-ingestion',
      'https://eval.feedmind.ai/articles/graceful-ai-feed-fallback',
    ],
    unanswerable: false,
  },
  {
    id: 'Q14',
    group: 'multi_synthesis',
    question: 'What role do LangChain RunnableSequence and ChromaDB HNSW cosine search play in RAG pipelines?',
    expectedUrls: [
      'https://eval.feedmind.ai/articles/langchain-lcel-no-langgraph',
      'https://eval.feedmind.ai/articles/gemini-matryoshka-768',
    ],
    unanswerable: false,
  },

  // 6 Category / Date Filtered
  {
    id: 'Q15',
    group: 'filtered',
    question: 'What security benefits does bcryptjs and HTTP 429 rate limiting provide?',
    category: 'Security',
    expectedUrls: ['https://eval.feedmind.ai/articles/express-rate-limiting-zero-trust'],
    unanswerable: false,
  },
  {
    id: 'Q16',
    group: 'filtered',
    question: 'What instruments does Europa Clipper carry to investigate ocean habitability?',
    category: 'Science & Space',
    from: new Date(Date.now() - 10 * 86400000).toISOString(),
    expectedUrls: ['https://eval.feedmind.ai/articles/europa-clipper-solar-arrays'],
    unanswerable: false,
  },
  {
    id: 'Q17',
    group: 'filtered',
    question: 'What happens when a feed article is modified vs unchanged during node-cron ingestion?',
    category: 'Engineering',
    expectedUrls: ['https://eval.feedmind.ai/articles/sha256-content-hashing-ingestion'],
    unanswerable: false,
  },
  {
    id: 'Q18',
    group: 'filtered',
    question: 'How does FeedMind AI rank feeds when ChromaDB or Gemini times out?',
    category: 'Engineering',
    expectedUrls: ['https://eval.feedmind.ai/articles/graceful-ai-feed-fallback'],
    unanswerable: false,
  },
  {
    id: 'Q19',
    group: 'filtered',
    question: 'What thermal monitoring method does Fervo Energy use in Beaver County Utah?',
    category: 'Climate & Energy',
    expectedUrls: ['https://eval.feedmind.ai/articles/utah-enhanced-geothermal'],
    unanswerable: false,
  },
  {
    id: 'Q20',
    group: 'filtered',
    question: 'How does OpenSSL 3.5 protect against harvest-now decrypt-later quantum attacks?',
    category: 'Security',
    expectedUrls: ['https://eval.feedmind.ai/articles/openssl-ml-kem-post-quantum'],
    unanswerable: false,
  },

  // 6 Unanswerable / Out-of-Corpus Refusal Questions
  {
    id: 'Q21',
    group: 'unanswerable',
    question: 'What was the closing stock share price of Nvidia on December 2, 2026?',
    expectedUrls: [],
    unanswerable: true,
  },
  {
    id: 'Q22',
    group: 'unanswerable',
    question: 'Who won the 2026 FIFA World Cup final penalty shootout?',
    expectedUrls: [],
    unanswerable: true,
  },
  {
    id: 'Q23',
    group: 'unanswerable',
    question: 'What is the secret recipe for Belgian sourdough brioche bread?',
    expectedUrls: [],
    unanswerable: true,
  },
  {
    id: 'Q24',
    group: 'unanswerable',
    question: 'What quarterly dividend payout did Acme Quantum Robotics announce?',
    expectedUrls: [],
    unanswerable: true,
  },
  {
    id: 'Q25',
    group: 'unanswerable',
    question: 'What was the rainfall total in Tokyo during August 2025?',
    expectedUrls: [],
    unanswerable: true,
  },
  {
    id: 'Q26',
    group: 'unanswerable',
    question: 'Which astronaut commanded the first human landing on Mars in 2035?',
    expectedUrls: [],
    unanswerable: true,
  },
];

function percentile(values, pct) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((pct / 100) * sorted.length) - 1);
  return Math.round(sorted[idx]);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

async function waitForChroma(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url}/api/v2/heartbeat`);
      if (res.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('ChromaDB timeout');
}

async function runEvaluation() {
  const chromaPort = await getFreePort();
  const chromaDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feedmind_eval_chroma_'));
  process.env.CHROMA_URL = `http://127.0.0.1:${chromaPort}`;
  process.env.CHROMA_COLLECTION = `eval_chunks_${Date.now()}`;
  clearChromaCache();

  const chromaProc = spawn(
    'chroma',
    ['run', '--path', chromaDir, '--host', '127.0.0.1', '--port', String(chromaPort)],
    { stdio: 'ignore', windowsHide: true }
  );

  // Serve corpus categories as local JSON API feeds so real ingestion pipeline runs end-to-end
  const categories = Array.from(new Set(CORPUS.map((c) => c.category)));
  const mockServer = http.createServer((req, res) => {
    const catMatch = req.url.match(/^\/feed\/(.+)$/);
    if (catMatch) {
      const cat = decodeURIComponent(catMatch[1]);
      const items = CORPUS.filter((c) => c.category === cat).map((c) => ({
        id: c.id,
        title: c.title,
        url: c.url,
        published_at: c.publishedAt,
        summary: c.body,
      }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ articles: items }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const dbName = `feedmind_eval_${Date.now()}`;

  try {
    await waitForChroma(process.env.CHROMA_URL);
    await new Promise((r) => mockServer.listen(0, '127.0.0.1', r));
    const feedBase = `http://127.0.0.1:${mockServer.address().port}`;

    await connectDB(`mongodb://127.0.0.1:27017/${dbName}`);
    const app = createApp();

    const adminRes = await request(app).post('/api/auth/register').send({
      name: 'Eval Admin',
      email: 'eval-admin@example.com',
      password: 'Password123!',
      role: 'admin',
      adminInviteCode: 'eval-admin-invite',
    });
    const adminToken = adminRes.body.token;

    const readerRes = await request(app).post('/api/auth/register').send({
      name: 'Eval Reader',
      email: 'eval-reader@example.com',
      password: 'Password123!',
      followedTopics: ['AI & Engineering', 'Science & Space'],
    });
    const readerToken = readerRes.body.token;

    for (const cat of categories) {
      const src = await request(app)
        .post('/api/sources')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: `Eval ${cat}`,
          url: `${feedBase}/feed/${encodeURIComponent(cat)}`,
          type: 'api',
          category: cat,
        });
      await request(app)
        .post(`/api/sources/${src.body.source._id}/fetch`)
        .set('Authorization', `Bearer ${adminToken}`);
    }

    const answerable = QUESTIONS.filter((q) => !q.unanswerable);
    const unanswerable = QUESTIONS.filter((q) => q.unanswerable);

    let retrievalHits = 0;
    let citationCorrect = 0;
    let refusalCorrect = 0;
    const searchLatencies = [];
    const askLatencies = [];
    const rows = [];

    for (const q of QUESTIONS) {
      // Measure Semantic Search latency & retrieval hit
      const t0 = performance.now();
      const sRes = await request(app)
        .get('/api/search')
        .query({
          q: q.question,
          ...(q.category ? { category: q.category } : {}),
          ...(q.from ? { from: q.from } : {}),
        })
        .set('Authorization', `Bearer ${readerToken}`);
      const searchMs = Math.round(performance.now() - t0);
      searchLatencies.push(searchMs);

      const retrievedUrls = (sRes.body?.results || []).slice(0, 6).map((r) => r.article?.url);
      const hit = !q.unanswerable && q.expectedUrls.some((u) => retrievedUrls.includes(u));
      if (hit) retrievalHits++;

      // Measure Ask AI latency, citation correctness, and refusal
      const t1 = performance.now();
      const aRes = await request(app)
        .post('/api/ask')
        .set('Authorization', `Bearer ${readerToken}`)
        .send({
          question: q.question,
          ...(q.category ? { category: q.category } : {}),
          ...(q.from ? { from: q.from } : {}),
        });
      const askMs = Math.round(performance.now() - t1);
      askLatencies.push(askMs);

      const body = aRes.body || {};
      const citedUrls = (body.citations || []).map((c) => c.url);
      let passed = false;

      if (q.unanswerable) {
        passed = body.refused === true && citedUrls.length === 0;
        if (passed) refusalCorrect++;
      } else {
        const hasExpectedCitation =
          body.refused === false &&
          citedUrls.length > 0 &&
          citedUrls.some((u) => q.expectedUrls.includes(u));
        if (hasExpectedCitation) citationCorrect++;
        passed = hit && hasExpectedCitation;
      }

      rows.push({
        id: q.id,
        group: q.group,
        hit: q.unanswerable ? null : hit,
        refused: Boolean(body.refused),
        citedCount: citedUrls.length,
        searchMs,
        askMs,
        passed,
      });
    }

    const retrievalHitRate = Number(((retrievalHits / answerable.length) * 100).toFixed(2));
    const citationCorrectness = Number(((citationCorrect / answerable.length) * 100).toFixed(2));
    const refusalRate = Number(((refusalCorrect / unanswerable.length) * 100).toFixed(2));
    const searchP50 = percentile(searchLatencies, 50);
    const searchP95 = percentile(searchLatencies, 95);
    const askP50 = percentile(askLatencies, 50);
    const askP95 = percentile(askLatencies, 95);

    const summary = {
      totalQuestions: QUESTIONS.length,
      answerableCount: answerable.length,
      unanswerableCount: unanswerable.length,
      retrievalHitRate,
      citationCorrectness,
      refusalRate,
      searchLatencyMs: { p50: searchP50, p95: searchP95 },
      askLatencyMs: { p50: askP50, p95: askP95 },
      aiMode: process.env.AI_MODE === 'mock' ? 'deterministic' : 'gemini',
    };

    const reportMd = `# FeedMind AI — RAG Evaluation Report

- **Date:** ${new Date().toISOString()}
- **AI Mode:** ${summary.aiMode}
- **Vector Store:** ChromaDB (768-dim cosine HNSW)
- **Corpus Size:** ${CORPUS.length} articles across ${categories.length} categories
- **Total Evaluation Questions:** ${QUESTIONS.length} (${answerable.length} answerable + ${unanswerable.length} unanswerable)

## Quantitative Results vs Thresholds

| Metric | Measured Score | Threshold | Status |
|---|---|---|---|
| **Retrieval Hit Rate** | **${retrievalHitRate}%** (${retrievalHits}/${answerable.length}) | >= 85% | ${retrievalHitRate >= 85 ? 'PASS' : 'FAIL'} |
| **Citation Correctness** | **${citationCorrectness}%** (${citationCorrect}/${answerable.length}) | >= 85% | ${citationCorrectness >= 85 ? 'PASS' : 'FAIL'} |
| **Unanswerable Refusal Rate** | **${refusalRate}%** (${refusalCorrect}/${unanswerable.length}) | >= 90% | ${refusalRate >= 90 ? 'PASS' : 'FAIL'} |
| **Search Latency (p50 / p95)** | **${searchP50} ms / ${searchP95} ms** | p95 < 2000 ms | ${searchP95 < 2000 ? 'PASS' : 'FAIL'} |
| **Ask AI Latency (p50 / p95)** | **${askP50} ms / ${askP95} ms** | p95 < 8000 ms | ${askP95 < 8000 ? 'PASS' : 'FAIL'} |

## Per-Question Breakdown

| ID | Group | Retrieval Hit | Refused | Citations | Search (ms) | Ask AI (ms) | Result |
|---|---|---|---|---|---|---|---|
${rows
  .map(
    (r) =>
      `| ${r.id} | ${r.group} | ${r.hit === null ? 'N/A' : r.hit ? 'Yes' : 'No'} | ${
        r.refused ? 'Yes' : 'No'
      } | ${r.citedCount} | ${r.searchMs} | ${r.askMs} | ${r.passed ? 'PASS' : 'FAIL'} |`
  )
  .join('\n')}
`;

    const docsDir = path.resolve(__dirname, '../../docs');
    fs.mkdirSync(docsDir, { recursive: true });
    fs.writeFileSync(path.join(docsDir, 'EVALUATION.md'), reportMd, 'utf8');

    console.log('\n=== FeedMind AI 26-Question RAG Evaluation ===');
    console.log(JSON.stringify(summary, null, 2));

    const allPassed =
      retrievalHitRate >= 85 &&
      citationCorrectness >= 85 &&
      refusalRate >= 90 &&
      searchP95 < 2000 &&
      askP95 < 8000;

    if (!allPassed) {
      console.error('RAG Evaluation failed one or more thresholds!');
      process.exitCode = 1;
    }
  } finally {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await disconnectDB();
    }
    mockServer.close();
    chromaProc.kill('SIGKILL');
    await new Promise((r) => setTimeout(r, 500));
    try {
      fs.rmSync(chromaDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Ignore Windows temp lock
    }
  }
}

runEvaluation().catch((err) => {
  console.error('Evaluation error:', err);
  process.exit(1);
});
