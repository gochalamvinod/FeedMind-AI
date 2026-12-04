# FeedMind AI — RAG Evaluation Report

- **Date:** 2026-12-04T11:09:05.346Z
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
| **Search Latency (p50 / p95)** | **21 ms / 44 ms** | p95 < 2000 ms | PASS |
| **Ask AI Latency (p50 / p95)** | **32 ms / 57 ms** | p95 < 8000 ms | PASS |

## Per-Question Breakdown

| ID | Group | Retrieval Hit | Refused | Citations | Search (ms) | Ask AI (ms) | Result |
|---|---|---|---|---|---|---|---|
| Q01 | single_factual | Yes | No | 2 | 44 | 57 | PASS |
| Q02 | single_factual | Yes | No | 3 | 21 | 38 | PASS |
| Q03 | single_factual | Yes | No | 1 | 18 | 33 | PASS |
| Q04 | single_factual | Yes | No | 1 | 19 | 27 | PASS |
| Q05 | single_factual | Yes | No | 1 | 17 | 31 | PASS |
| Q06 | single_factual | Yes | No | 1 | 20 | 31 | PASS |
| Q07 | single_factual | Yes | No | 1 | 22 | 30 | PASS |
| Q08 | single_factual | Yes | No | 1 | 21 | 34 | PASS |
| Q09 | multi_synthesis | Yes | No | 2 | 19 | 34 | PASS |
| Q10 | multi_synthesis | Yes | No | 2 | 21 | 42 | PASS |
| Q11 | multi_synthesis | Yes | No | 2 | 28 | 35 | PASS |
| Q12 | multi_synthesis | Yes | No | 1 | 23 | 93 | PASS |
| Q13 | multi_synthesis | Yes | No | 3 | 50 | 34 | PASS |
| Q14 | multi_synthesis | Yes | No | 2 | 21 | 28 | PASS |
| Q15 | filtered | Yes | No | 2 | 18 | 32 | PASS |
| Q16 | filtered | Yes | No | 1 | 19 | 33 | PASS |
| Q17 | filtered | Yes | No | 1 | 17 | 32 | PASS |
| Q18 | filtered | Yes | No | 2 | 15 | 22 | PASS |
| Q19 | filtered | Yes | No | 1 | 15 | 24 | PASS |
| Q20 | filtered | Yes | No | 1 | 20 | 39 | PASS |
| Q21 | unanswerable | N/A | Yes | 0 | 28 | 38 | PASS |
| Q22 | unanswerable | N/A | Yes | 0 | 21 | 29 | PASS |
| Q23 | unanswerable | N/A | Yes | 0 | 17 | 21 | PASS |
| Q24 | unanswerable | N/A | Yes | 0 | 25 | 30 | PASS |
| Q25 | unanswerable | N/A | Yes | 0 | 25 | 26 | PASS |
| Q26 | unanswerable | N/A | Yes | 0 | 23 | 26 | PASS |
