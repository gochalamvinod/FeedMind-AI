# FeedMind AI — RAG Evaluation Report

- **Date:** 2026-12-07T15:49:42.023Z
- **AI Mode:** deterministic
- **Vector Store:** ChromaDB (768-dim cosine HNSW)
- **Corpus Size:** 12 articles across 5 categories
- **Total Evaluation Questions:** 26 (20 answerable + 6 unanswerable)

## Quantitative Results vs Thresholds

| Metric | Measured Score | Threshold | Status |
|---|---|---|---|
| **Retrieval Hit Rate** | **100%** (20/20) | >= 85% | PASS |
| **Citation Correctness** | **100%** (20/20) | >= 85% | PASS |
| **Unanswerable Refusal Rate** | **100%** (6/6) | >= 90% | PASS |
| **Search Latency (p50 / p95)** | **13 ms / 17 ms** | p95 < 2000 ms | PASS |
| **Ask AI Latency (p50 / p95)** | **21 ms / 26 ms** | p95 < 8000 ms | PASS |

## Per-Question Breakdown

| ID | Group | Retrieval Hit | Refused | Citations | Search (ms) | Ask AI (ms) | Result |
|---|---|---|---|---|---|---|---|
| Q01 | single_factual | Yes | No | 2 | 19 | 40 | PASS |
| Q02 | single_factual | Yes | No | 3 | 14 | 23 | PASS |
| Q03 | single_factual | Yes | No | 1 | 17 | 23 | PASS |
| Q04 | single_factual | Yes | No | 1 | 13 | 22 | PASS |
| Q05 | single_factual | Yes | No | 1 | 15 | 24 | PASS |
| Q06 | single_factual | Yes | No | 1 | 14 | 21 | PASS |
| Q07 | single_factual | Yes | No | 1 | 15 | 22 | PASS |
| Q08 | single_factual | Yes | No | 1 | 14 | 24 | PASS |
| Q09 | multi_synthesis | Yes | No | 2 | 14 | 26 | PASS |
| Q10 | multi_synthesis | Yes | No | 2 | 13 | 21 | PASS |
| Q11 | multi_synthesis | Yes | No | 2 | 13 | 21 | PASS |
| Q12 | multi_synthesis | Yes | No | 1 | 13 | 23 | PASS |
| Q13 | multi_synthesis | Yes | No | 3 | 13 | 23 | PASS |
| Q14 | multi_synthesis | Yes | No | 2 | 13 | 21 | PASS |
| Q15 | filtered | Yes | No | 2 | 13 | 21 | PASS |
| Q16 | filtered | Yes | No | 1 | 17 | 19 | PASS |
| Q17 | filtered | Yes | No | 1 | 13 | 21 | PASS |
| Q18 | filtered | Yes | No | 2 | 14 | 18 | PASS |
| Q19 | filtered | Yes | No | 1 | 12 | 19 | PASS |
| Q20 | filtered | Yes | No | 1 | 12 | 19 | PASS |
| Q21 | unanswerable | N/A | Yes | 0 | 15 | 19 | PASS |
| Q22 | unanswerable | N/A | Yes | 0 | 13 | 17 | PASS |
| Q23 | unanswerable | N/A | Yes | 0 | 12 | 23 | PASS |
| Q24 | unanswerable | N/A | Yes | 0 | 12 | 18 | PASS |
| Q25 | unanswerable | N/A | Yes | 0 | 12 | 18 | PASS |
| Q26 | unanswerable | N/A | Yes | 0 | 15 | 24 | PASS |
