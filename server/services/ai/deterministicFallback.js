const crypto = require('crypto');
const { Embeddings } = require('@langchain/core/embeddings');
const { SimpleChatModel } = require('@langchain/core/language_models/chat_models');

const VECTOR_DIM = 768;

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has',
  'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should', 'can', 'may', 'might',
  'this', 'that', 'these', 'those', 'it', 'its', 'they', 'their', 'them', 'we', 'our',
  'you', 'your', 'i', 'me', 'my', 'who', 'what', 'when', 'where', 'why', 'how', 'which',
  'about', 'into', 'over', 'after', 'before', 'between', 'during', 'under', 'through',
  'also', 'more', 'most', 'some', 'any', 'all', 'each', 'other', 'than', 'then', 'so',
  'if', 'not', 'no', 'yes', 'using', 'based', 'used', 'via', 'new', 'one', 'two',
  'according', 'context', 'article', 'articles', 'document', 'documents', 'source',
  'sources', 'explain', 'describe', 'summarize', 'tell', 'give', 'list', 'compare',
]);

/**
 * Light suffix normalizer so inflected forms (models/model, embeddings/embedding,
 * batteries/battery, launched/launch) map close together in deterministic fallback space.
 */
function stemToken(raw) {
  let w = raw.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (w.length <= 2) return w;
  if (w.endsWith('ies') && w.length > 4) return `${w.slice(0, -3)}y`;
  if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
  if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('es') && w.length > 4) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

function tokenize(text) {
  if (!text || typeof text !== 'string') return [];
  const rawWords = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const tokens = [];
  for (const clean of rawWords) {
    if (!clean) continue;
    const stem = stemToken(clean);
    if (stem.length >= 2 && !STOPWORDS.has(clean) && !STOPWORDS.has(stem)) {
      tokens.push(stem);
    }
  }
  return tokens;
}

function hashProject(feature, vec, weight) {
  const digest = crypto.createHash('sha256').update(feature).digest();
  // Project into 3 orthogonal signed buckets per feature to reduce hash collisions
  for (let i = 0; i < 3; i++) {
    const offset = i * 4;
    const idx = digest.readUInt32BE(offset) % VECTOR_DIM;
    const sign = (digest[12 + i] & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  }
}

function normalizeVector(vec) {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) {
    vec[0] = 1;
    return vec;
  }
  for (let i = 0; i < vec.length; i++) {
    vec[i] = Number((vec[i] / norm).toFixed(6));
  }
  return vec;
}

/**
 * Compute a deterministic 768-dimensional unit-normalized semantic feature vector.
 * Combines stemmed unigrams, bigrams, and character 4-grams for resilient offline matching.
 */
function deterministicEmbedText(text) {
  const vec = new Array(VECTOR_DIM).fill(0);
  const tokens = tokenize(text);

  if (tokens.length === 0) {
    vec[0] = 1;
    return vec;
  }

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    hashProject(`u:${t}`, vec, 1.0);
    if (t.length >= 5) {
      for (let c = 0; c <= t.length - 4; c++) {
        hashProject(`c4:${t.slice(c, c + 4)}`, vec, 0.2);
      }
    }
    if (i + 1 < tokens.length) {
      hashProject(`b:${t}_${tokens[i + 1]}`, vec, 1.4);
    }
  }

  return normalizeVector(vec);
}

/**
 * LangChain-compatible Embeddings subclass used cleanly when GEMINI_API_KEY is unset or AI_MODE=mock.
 */
class DeterministicEmbeddings extends Embeddings {
  constructor(fields = {}) {
    super(fields);
    this.dimensions = VECTOR_DIM;
    this.modelName = 'deterministic-768';
  }

  async embedDocuments(documents) {
    return (documents || []).map((doc) => deterministicEmbedText(String(doc || '')));
  }

  async embedQuery(document) {
    return deterministicEmbedText(String(document || ''));
  }
}

/**
 * Split text into clean sentences.
 */
function splitSentences(text) {
  if (!text || typeof text !== 'string') return [];
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);
}

function scoreOverlap(queryTokens, candidateText) {
  if (!queryTokens.length || !candidateText) return { score: 0, matched: [] };
  const candSet = new Set(tokenize(candidateText));
  const matched = [];
  for (const qt of new Set(queryTokens)) {
    if (candSet.has(qt)) {
      matched.push(qt);
    }
  }
  const uniqueQ = new Set(queryTokens).size || 1;
  return {
    score: matched.length / uniqueQ,
    matched,
  };
}

/**
 * Parse numbered context blocks formatted as `[1] Title\nURL: ...\nContent...`
 */
function parseContextBlocks(promptText) {
  const ctxMatches = Array.from(
    String(promptText || '').matchAll(/CONTEXT_START\s*([\s\S]*?)\s*CONTEXT_END/g)
  );
  const questionMatches = Array.from(
    String(promptText || '').matchAll(/QUESTION_START\s*([\s\S]*?)\s*QUESTION_END/g)
  );

  const ctxMatch = ctxMatches[ctxMatches.length - 1];
  const questionMatch = questionMatches[questionMatches.length - 1];

  if (!ctxMatch || !questionMatch) {
    return null;
  }

  const rawContext = ctxMatch[1].trim();
  const question = questionMatch[1].trim();
  const blocks = [];
  const regex = /\[(\d+)\]\s*([^\n]+)\n([\s\S]*?)(?=\n\[\d+\]\s|$)/g;
  let m;
  while ((m = regex.exec(rawContext)) !== null) {
    blocks.push({
      index: Number(m[1]),
      header: m[2].trim(),
      body: m[3].trim(),
    });
  }

  return { question, blocks };
}

/**
 * LangChain-compatible SimpleChatModel providing deterministic grounded synthesis
 * when GEMINI_API_KEY is absent or AI_MODE=mock.
 */
class DeterministicChatModel extends SimpleChatModel {
  constructor(fields = {}) {
    super(fields);
    this.modelName = 'deterministic-grounded-flash';
  }

  _llmType() {
    return 'deterministic-grounded';
  }

  async _call(messages) {
    const combinedPrompt = (messages || [])
      .map((m) => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content)))
      .join('\n\n');

    // Mode 1: Strictly grounded Ask AI RAG prompt
    const parsed = parseContextBlocks(combinedPrompt);
    if (parsed) {
      return this._answerRagQuestion(parsed.question, parsed.blocks);
    }

    // Mode 2: Summary / Digest prompt
    if (combinedPrompt.includes('SUMMARY_MODE')) {
      return this._generateExtractiveSummary(combinedPrompt);
    }

    if (combinedPrompt.includes('DIGEST_MODE')) {
      return this._generateExtractiveDigest(combinedPrompt);
    }

    return JSON.stringify({
      refused: true,
      refusalReason: 'Unsupported deterministic prompt format.',
      answer: "I don't know based on the available articles.",
      citedIndices: [],
    });
  }

  _answerRagQuestion(question, blocks) {
    if (!blocks.length) {
      return JSON.stringify({
        refused: true,
        refusalReason: 'No relevant articles were retrieved for this question.',
        answer:
          "I couldn't find enough information in the aggregated articles to answer that question.",
        citedIndices: [],
      });
    }

    const qTokens = tokenize(question);
    const questionYears = Array.from(new Set(String(question || '').match(/\b(?:19|20)\d{2}\b/g) || []));
    const fullCorpusLower = blocks.map((b) => `${b.header} ${b.body}`.toLowerCase()).join(' ');
    if (questionYears.length > 0 && questionYears.some((yr) => !fullCorpusLower.includes(yr))) {
      return JSON.stringify({
        refused: true,
        refusalReason: `Retrieved articles do not contain data for requested year(s): ${questionYears.join(', ')}.`,
        answer:
          "I don't have enough verified information in the retrieved articles for that timeframe.",
        citedIndices: [],
      });
    }

    // Handle explicit page-count queries directly when Document Summary metadata is present in retrieved chunks
    if (/\b(pages?|how many pages?)\b/i.test(question)) {
      for (const block of blocks) {
        const pageMatch = String(block.body || '').match(
          /Document Summary:\s*File\s+"([^"]+)"\s+contains\s+(\d+)\s+pages(?:\s+\((\d+)\s+words\))?/i
        );
        if (pageMatch) {
          const [, fileName, pageCount, wordCount] = pageMatch;
          const wordsNote = wordCount ? ` (${wordCount} words)` : '';
          return JSON.stringify({
            refused: false,
            answer: `The document "${fileName}" contains ${pageCount} pages${wordsNote} [${block.index}].`,
            citedIndices: [block.index],
          });
        }
      }
    }

    const rankedSentences = [];

    for (const block of blocks) {
      const fullText = `${block.header}. ${block.body}`;
      const blockOverlap = scoreOverlap(qTokens, fullText);
      const sentences = splitSentences(block.body);
      for (const sent of sentences) {
        const sentOverlap = scoreOverlap(qTokens, sent);
        const combinedScore = sentOverlap.score * 0.75 + blockOverlap.score * 0.25;
        rankedSentences.push({
          index: block.index,
          sentence: sent,
          score: combinedScore,
          matchedCount: sentOverlap.matched.length,
        });
      }
    }

    rankedSentences.sort((a, b) => b.score - a.score || a.index - b.index);
    const best = rankedSentences[0];

    // Strict refusal check: require meaningful query-term overlap with retrieved evidence
    const uniqueQCount = new Set(qTokens).size;
    const minScore = uniqueQCount <= 3 ? 0.4 : 0.28;
    const minMatched = uniqueQCount >= 2 ? 2 : 1;

    const totalMatchedAcrossTop = new Set();
    const blockMatchCounts = new Map();
    for (const item of rankedSentences.slice(0, 6)) {
      if (item.score > 0.12) {
        const matched = scoreOverlap(qTokens, item.sentence).matched;
        for (const t of matched) {
          totalMatchedAcrossTop.add(t);
        }
        if (matched.length >= 2) {
          blockMatchCounts.set(
            item.index,
            Math.max(blockMatchCounts.get(item.index) || 0, matched.length)
          );
        }
      }
    }

    const strongMultiBlockEvidence =
      uniqueQCount >= 6 && blockMatchCounts.size >= 2 && totalMatchedAcrossTop.size >= 4;
    const coverageAcrossTop = totalMatchedAcrossTop.size / Math.max(1, uniqueQCount);
    if (
      !best ||
      (!strongMultiBlockEvidence && best.score < minScore && coverageAcrossTop < 0.4) ||
      totalMatchedAcrossTop.size < minMatched
    ) {
      return JSON.stringify({
        refused: true,
        refusalReason:
          'Retrieved context does not contain sufficient evidence to answer this question.',
        answer:
          "I don't have enough verified information in the retrieved articles to answer that question.",
        citedIndices: [],
      });
    }

    const selected = [];
    const usedIndices = new Set();
    const seenSentences = new Set();

    // Pick top relevant sentences across distinct sources when available (helps multi-doc synthesis)
    for (const candidate of rankedSentences) {
      if (selected.length >= 4) break;
      if (candidate.score < 0.15 && selected.length >= 1) continue;
      if (seenSentences.has(candidate.sentence)) continue;
      if (selected.length >= 1 && usedIndices.has(candidate.index) && rankedSentences.some((r) => !usedIndices.has(r.index) && r.score >= 0.18)) {
        continue;
      }
      seenSentences.add(candidate.sentence);
      usedIndices.add(candidate.index);
      selected.push(candidate);
    }

    // Also include one more high-scoring sentence from another distinct block if present
    for (const candidate of rankedSentences) {
      if (selected.length >= 4) break;
      if (!usedIndices.has(candidate.index) && candidate.score >= 0.18 && !seenSentences.has(candidate.sentence)) {
        seenSentences.add(candidate.sentence);
        usedIndices.add(candidate.index);
        selected.push(candidate);
      }
    }

    const answerLines = selected.map((s) => {
      const cleaned = s.sentence.replace(/[.]+$/, '').trim();
      return /[?!]$/.test(cleaned) ? `${cleaned} [${s.index}]` : `${cleaned} [${s.index}].`;
    });
    return JSON.stringify({
      refused: false,
      answer: answerLines.join(' '),
      citedIndices: Array.from(usedIndices).sort((a, b) => a - b),
    });
  }

  _generateExtractiveSummary(promptText) {
    const contentMatch = promptText.match(/ARTICLE_START\s*([\s\S]*?)\s*ARTICLE_END/);
    const raw = contentMatch ? contentMatch[1].trim() : promptText;
    const sentences = splitSentences(raw);
    const summary = sentences.slice(0, 3).join(' ') || raw.slice(0, 320);
    const keyPoints = sentences.slice(0, 4).map((s) => s.slice(0, 180));
    return JSON.stringify({ summary, keyPoints });
  }

  _generateExtractiveDigest(promptText) {
    const itemsMatch = promptText.match(/ITEMS_START\s*([\s\S]*?)\s*ITEMS_END/);
    const raw = itemsMatch ? itemsMatch[1].trim() : promptText;
    const lines = raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const overview = lines.slice(0, 3).join(' ') || 'Daily summary of top ingested stories.';
    return JSON.stringify({ summary: overview });
  }
}

module.exports = {
  VECTOR_DIM,
  tokenize,
  stemToken,
  deterministicEmbedText,
  DeterministicEmbeddings,
  DeterministicChatModel,
  splitSentences,
  scoreOverlap,
};
