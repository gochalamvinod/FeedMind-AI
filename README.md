# FeedMind AI

**AI-Powered Content Aggregator & RAG Intelligence Platform** built with the MERN stack, ChromaDB, LangChain Core, Google Gemini, and Scrapling.

FeedMind AI collects articles from RSS/Atom feeds and public JSON APIs on a schedule, and lets users ingest live web URLs, pasted text (`>100` words auto-saved as `.txt`), and documents into per-chat (`chat_<id>`) or global (`article_chunks`) vector collections. Content is cleaned, deduplicated, adaptively chunked, embedded (`gemini-embedding-2`, 768d), and indexed in ChromaDB for cited Q&A, semantic search, and daily digests.

---

## Problem & Solution

- **Problem Statement:** When users upload very large files (for example, a 100 MB report or multi-page PDF) or share heavy web pages and ask AI questions about them, sending the entire raw text to an LLM on every prompt is slow, hits context limits, wastes tokens on boilerplate clutter, and becomes very expensive—especially across multiple follow-up questions. Standard AI tools can also hallucinate when answers are missing, mix files across users, or fail completely when external AI APIs experience downtime.
- **Solution (90%+ Token Reduction):** Instead of passing full files on every query, FeedMind AI cleans, deduplicates, chunks, and indexes content once in ChromaDB (`HNSW` cosine) and retrieves only the top relevant chunks—strictly capped at `4,800` chars (~`1,200` tokens) per question—via `@langchain/core` LCEL chains into `gemini-3.1-flash-lite`. This cuts prompt token usage by **90%+** on large documents while returning grounded `[1]`/`[2]` citations, policy guardrails, live token-savings telemetry, and an automatic deterministic offline fallback.
- **Verified Evaluation ([`docs/EVALUATION.md`](docs/EVALUATION.md)):** Across the 26-question benchmark (`npm run test:eval`, deterministic mode): **100% retrieval hit rate (`20/20`)**, **100% citation correctness (`20/20`)**, **100% unanswerable refusal rate (`6/6`)**, **21 ms / 44 ms** search (`p50/p95`), and **32 ms / 57 ms** Ask AI (`p50/p95`) latency.

---

## Tech Stack

- **Frontend:** React 18, Vite 5, Bootstrap 5, React Router 6, Recharts
- **Backend:** Node.js (`>=20.19.0`), Express 4 (`37` route handlers across `12` routers), Mongoose 8 (`9` models), `node-cron`, Multer, JWT
- **AI & Vector Store:** ChromaDB (`article_chunks` & `chat_<id>`), `@langchain/core`, `@langchain/textsplitters`, `@google/genai` (with 768d deterministic offline fallback)
- **Scraping & Parsing:** **Scrapling** (Python 3 primary web scraper), `cheerio` (HTML cleaner + `axios` fallback), `rss-parser`, `pdf-parse`, `mammoth`
- **Deployment:** Docker (`node:20-bookworm-slim` + Python venv) & Render (`render.yaml`)

---

## Scraping, Parsing & Guardrails

| Tool | Role | How It's Used |
|---|---|---|
| **Scrapling** | Primary web scraper | [`scrapling_fetch.py`](server/services/ingestion/scrapling_fetch.py) fetches live URLs via `Fetcher.get` (`curl_cffi` + `browserforge`, `follow_redirects=False`), extracts `<article>`/`<main>` text + metadata, and detects CAPTCHAs without bypassing them. |
| **Cheerio** | HTML cleaner & fallback | [`cleaner.js`](server/services/ingestion/cleaner.js) strips scripts/styles/tags from RSS feeds, API payloads, and `.html` uploads; [`webScraperService.js`](server/services/ingestion/webScraperService.js) falls back to `axios + cheerio` when Python/Scrapling is absent. |
| **rss-parser** | RSS / Atom parser | [`fetcherService.js`](server/services/ingestion/fetcherService.js) parses scheduled RSS/Atom feeds (`content:encoded`, `dc:creator`, `summary`) over SSRF-validated HTTP fetches. |
| **pdf-parse** | PDF extractor | [`documentParserService.js`](server/services/ingestion/documentParserService.js) extracts page-numbered (`[Page N]`) text and page/word metadata from `.pdf` buffers. |
| **mammoth** | DOCX extractor | [`documentParserService.js`](server/services/ingestion/documentParserService.js) extracts raw text from `.docx` buffers. |

**Key Features & Guardrails:**
- **Deduplication:** Canonical URLs (strips `utm_*`, `fbclid`, `gclid`, `ref`, `source`), SHA-256 content hashes, and Jaccard title similarity (`>= 0.88`).
- **Security & Isolation:** Strict per-user/per-chat document access control ([`articleAccess.js`](server/utils/articleAccess.js)), CORS origin validation, prompt-injection/secret-exfiltration & word-bounded custom policies ([`policyGuard.js`](server/services/ai/policyGuard.js)), SSRF private-IP/DNS/redirect blocking ([`ssrfGuard.js`](server/utils/ssrfGuard.js)), upload guardrails (`15 MB` max per file / `5` files per request in [`ingest.js`](server/routes/ingest.js)), CAPTCHA fail-fast (`HTTP 422`), archive rejection (`HTTP 400`), and binary/image rejection (`HTTP 415`).
- **Unsupported Formats:** Images/binaries (`.png`, `.jpg`, `.webp`, executables) and scanned image-only PDFs (no OCR/vision pipeline yet).

---

## Architecture

![FeedMind AI system architecture](docs/architecture.svg)

```mermaid
flowchart LR
  subgraph Ingestion
    A["RSS (rss-parser) · APIs (axios)<br/>URLs (Scrapling / Cheerio)<br/>Files (pdf-parse · mammoth · Cheerio)"] --> B["Clean & Deduplicate<br/>(Cheerio · URL · SHA-256 · Jaccard)"]
    B --> M[("MongoDB<br/>9 models")]
    B --> C["Chunk & Embed<br/>(gemini-embedding-2 · 768d)"]
    C --> V[("ChromaDB<br/>article_chunks & chat_<id>")]
  end
  subgraph Query
    Q["Question"] --> P["Policy Guard + Prompt Refiner"]
    P --> R["ChromaDB Search + LCEL<br/>(4800-char context cap)"]
    R --> G["Gemini 3.1 Flash-Lite<br/>(or Deterministic Fallback)"]
    G --> O["Cited Answer + Token Savings"]
  end
```

---

## Getting Started

**Prerequisites:** Node.js `>=20.19.0`, MongoDB, Python 3 (`pip install -r requirements.txt`), and an optional `GEMINI_API_KEY` (runs in deterministic fallback mode if omitted).

```bash
git clone https://github.com/gochalamvinod/FeedMind-AI.git
cd FeedMind-AI
npm run install:all
cp .env.example .env   # Configure MONGODB_URI, JWT_SECRET, and optional GEMINI_API_KEY
```

Run in separate terminals:

```bash
npm run dev:chroma     # ChromaDB on :8000 (./server/data/chroma)
npm run seed           # Sample data + demo accounts (reader@feedmind.ai / Reader123!, admin@feedmind.ai / Admin123!)
npm run dev:server     # Express API on :5000
npm run dev:client     # Vite frontend on :5173
```

Key `.env` options (see [`.env.example`](.env.example)): `PORT`, `CLIENT_URL`, `MONGODB_URI`, `CHROMA_URL`, `USE_SCRAPLING`, `PYTHON_PATH`, `JWT_SECRET`, `GEMINI_API_KEY`, `AI_MODE`, `INGEST_CRON`.

---

## API & Testing

All routes except `/api/health`, `/api/auth/register`, and `/api/auth/login` require `Authorization: Bearer <token>`. The SPA defaults to a chat-first workspace (`/`, `/ask`, `/doc/:id`, `/admin`, `/login`, `/register`), while `/api/feed`, `/api/search`, `/api/digest`, and `/api/bookmarks` remain active on the API.

| Area | Endpoints |
|---|---|
| **Auth & Health** | `GET /api/health`, `/api/auth/{register,login,me,preferences}` |
| **RAG & Chats** | `POST /api/ask`, `POST /api/ask/refine-prompt`, `/api/chats` |
| **Ingestion** | `POST /api/ingest/{url,text,document}`, `GET/DELETE /api/ingest/uploads` |
| **Content** | `/api/feed`, `/api/search`, `/api/digest`, `/api/articles/:id{/summary}`, `/api/bookmarks` |
| **Admin & Sources** | `/api/sources` (admin write), `/api/admin/{health,fetch-logs,embedding-failures,retry-embeddings,users,policies}` |

```bash
npm run test:client                 # Frontend Vitest suite (6 tests)
npm run test:unit --prefix server   # Backend unit tests (26 tests)
npm test                            # Backend unit + end-to-end integration tests (27 tests)
npm run test:eval                   # 26-question RAG evaluation (writes docs/EVALUATION.md)
```

---

## Deployment & Roadmap

- **Render / Docker:** [`Dockerfile`](Dockerfile) and [`render.yaml`](render.yaml) deploy API + `client/dist` via [`scripts/start-render.sh`](scripts/start-render.sh) (with embedded ChromaDB in `/tmp/chroma_data` and automatic vector recovery from MongoDB on empty restarts). Set `MONGODB_URI`, `GEMINI_API_KEY`, `ADMIN_PASSWORD`, and `ADMIN_INVITE_CODE`; set `CHROMA_URL` to Chroma Cloud or a persistent disk for durable vectors.
- **Roadmap:** OCR/vision support for scanned PDFs and image uploads, plus safe archive extraction (`.zip`/`.tar.gz` with zip-bomb limits).
