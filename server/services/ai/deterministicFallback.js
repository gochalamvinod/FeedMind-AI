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

const QUERY_NOISE_WORDS = new Set([
  'many', 'much', 'there', 'here', 'pdf', 'pdfs', 'file', 'files', 'doc', 'docs',
  'thing', 'things', 'kind', 'type', 'please', 'help', 'show', 'tell', 'want',
  'need', 'find', 'check', 'make', 'create', 'generate', 'write', 'anything',
  'something', 'everything', 'info', 'information', 'details', 'detail', 'entire',
  'whole', 'full', 'attached', 'uploaded', 'saved', 'say', 'says', 'mention', 'mentions',
]);

function extractSignalTokens(text) {
  const base = tokenize(text);
  const filtered = base.filter((t) => !QUERY_NOISE_WORDS.has(t));
  return filtered.length > 0 ? filtered : base;
}

function stripSummaryHeaderFromBody(body) {
  return String(body || '')
    .replace(/^Document Summary:[^\n]+(?:\n|$)/i, '')
    .replace(/^Additional sections:[^\n]+(?:\n|$)/i, '')
    .replace(/^Sample questions found:[^\n]+(?:\n|$)/i, '')
    .trim();
}

function formatSentenceWithCitation(text, index) {
  const cleaned = String(text || '').replace(/[.]+$/, '').trim();
  if (!cleaned) return '';
  return /[?!]$/.test(cleaned) ? `${cleaned} [${index}]` : `${cleaned} [${index}].`;
}

/**
 * Split text into clean sentences.
 */
function splitSentences(text) {
  if (!text || typeof text !== 'string') return [];
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<!(?:^|\s)(?:\d{1,3}|Q|No|Dr|Mr|Mrs|Ms|Prof|Fig|St|vs|etc))(?<=[.!?])\s+/)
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
      return this._answerRagQuestion(parsed.question, parsed.blocks, messages);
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

  _answerRagQuestion(question, blocks, messages = []) {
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
    const signalTokens = extractSignalTokens(question);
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

    // 1. Page / Word count queries
    if (/\b(?:how many\s+pages?|page\s+count|total\s+pages?|how many\s+words?|word\s+count)\b/i.test(question)) {
      for (const block of blocks) {
        const pageMatch = String(block.body || '').match(
          /Document Summary:\s*File\s+"([^"]+)"\s+(?:contains\s+(\d+)\s+pages\s*)?(?:\((\d+)\s+words\))?/i
        );
        if (pageMatch && (pageMatch[2] || pageMatch[3])) {
          const [, fileName, pageCount, wordCount] = pageMatch;
          const wordsNote = wordCount ? ` (${wordCount} words)` : '';
          const ans = pageCount
            ? `The document "${fileName}" contains ${pageCount} pages${wordsNote} [${block.index}].`
            : `The document "${fileName}" contains ${wordCount} words [${block.index}].`;
          return JSON.stringify({
            refused: false,
            answer: ans,
            citedIndices: [block.index],
          });
        }
      }
    }

    // 2. MCQ / Question count queries (reads structural metadata instead of guessing from unrelated prose)
    if (
      /\b(?:how many\s+(?:mcq|mcqs|questions?|problems?|items?)|total\s+(?:number\s+of\s+)?(?:mcq|mcqs|questions?|problems?)|(?:mcq|question)\s+count|number\s+of\s+(?:mcq|mcqs|questions?))\b/i.test(
        question
      )
    ) {
      for (const block of blocks) {
        const body = String(block.body || '');
        const docMatch = body.match(
          /Document Summary:\s*File\s+"([^"]+)"\s+(?:contains\s+(\d+)\s+pages\s*)?(?:\((\d+)\s+words\))?/i
        );
        const structMatch = body.match(
          /Detected structure:\s*(\d+)\s+(?:numbered\s+)?(MCQ\s+)?questions\s*\(([^)]+)\)/i
        );
        const sectionsMatch = body.match(/Sections:\s*([^.\n]+)/i);

        if (structMatch) {
          const count = structMatch[1];
          const isMcq = Boolean(structMatch[2]);
          const rangeInfo = structMatch[3];
          const fileName = docMatch?.[1] || block.header.split('(')[0].trim();
          const scaleNote =
            docMatch?.[2] && docMatch?.[3]
              ? ` across ${docMatch[2]} pages (${docMatch[3]} words)`
              : docMatch?.[3]
                ? ` (${docMatch[3]} words)`
                : '';
          const secNote = sectionsMatch?.[1] ? ` Sections detected: ${sectionsMatch[1].trim()}.` : '';
          return JSON.stringify({
            refused: false,
            answer: `The document "${fileName}" contains approximately ${count} numbered ${
              isMcq ? 'MCQ ' : ''
            }questions (${rangeInfo}${scaleNote}) [${block.index}].${secNote}`,
            citedIndices: [block.index],
          });
        }

        if (docMatch) {
          // Fallback scan across retrieved excerpts before concluding 0 numbered MCQs
          const combinedBodies = blocks.map((b) => stripSummaryHeaderFromBody(b.body)).join('\n');
          const explicitMatches =
            combinedBodies.match(/(?:^|\n|\s)(?:Q(?:uestion)?\.?\s*#?\d+|\d{1,3}[.)]\s+[A-Z"'(\[])/g) || [];
          const fileName = docMatch[1];
          const scaleNote = docMatch[2]
            ? `${docMatch[2]} pages${docMatch[3] ? `, ${docMatch[3]} words` : ''}`
            : `${docMatch[3] || ''} words`;
          if (explicitMatches.length >= 3) {
            return JSON.stringify({
              refused: false,
              answer: `At least ${explicitMatches.length} numbered questions appear in the retrieved sections of "${fileName}" (${scaleNote}) [${block.index}].`,
              citedIndices: [block.index],
            });
          }
          return JSON.stringify({
            refused: false,
            answer: `No numbered MCQ questions were detected in "${fileName}" (${scaleNote}) [${block.index}].`,
            citedIndices: [block.index],
          });
        }
      }
    }

    // 3. Section / Chapters / Topics listing queries
    if (
      /\b(?:list\s+(?:all\s+)?(?:sections?|chapters?|topics?|headings?)|what\s+(?:sections?|chapters?|topics?)|table\s+of\s+contents|outline)\b/i.test(
        question
      )
    ) {
      const sectionLines = [];
      const cited = new Set();
      for (const block of blocks) {
        const body = String(block.body || '');
        const secMatch = body.match(/Sections:\s*([^.\n]+)/i);
        const addSecMatch = body.match(/Additional sections:\s*([^.\n]+)/i);
        if (secMatch?.[1]) {
          cited.add(block.index);
          secMatch[1].split(';').forEach((s) => {
            const clean = s.trim();
            if (clean && !sectionLines.some((x) => x.text === clean)) {
              sectionLines.push({ text: clean, index: block.index });
            }
          });
        }
        if (addSecMatch?.[1]) {
          cited.add(block.index);
          addSecMatch[1].split(';').forEach((s) => {
            const clean = s.trim();
            if (clean && !sectionLines.some((x) => x.text === clean)) {
              sectionLines.push({ text: clean, index: block.index });
            }
          });
        }
      }
      if (sectionLines.length > 0) {
        const bullets = sectionLines
          .slice(0, 12)
          .map((s) => `- ${s.text} [${s.index}]`)
          .join('\n');
        return JSON.stringify({
          refused: false,
          answer: `Detected sections and topics:\n${bullets}`,
          citedIndices: Array.from(cited).sort((a, b) => a - b),
        });
      }
    }

    // 4. Sample questions / Quiz listing queries
    if (
      /\b(?:sample\s+(?:questions?|mcqs?)|practice\s+(?:questions?|quiz|mcqs?)|give\s+(?:me\s+)?(?:\d+\s+)?(?:questions?|mcqs?|quiz)|list\s+(?:some\s+)?(?:questions?|mcqs?))\b/i.test(
        question
      )
    ) {
      const numMatch = question.match(/\b(\d+)\b/);
      const desired = numMatch ? Math.min(6, Math.max(1, Number(numMatch[1]))) : 3;
      const samples = [];
      const usedIdx = new Set();

      for (const block of blocks) {
        const body = String(block.body || '');
        const sampleLine = body.match(/Sample questions found:\s*([^\n]+)/i);
        if (sampleLine?.[1]) {
          for (const part of sampleLine[1].split('|')) {
            const clean = part.trim();
            if (clean && samples.length < desired) {
              samples.push({ text: clean, index: block.index });
              usedIdx.add(block.index);
            }
          }
        }
      }

      if (samples.length < desired) {
        for (const block of blocks) {
          const cleanBody = stripSummaryHeaderFromBody(block.body);
          const inlineQuestions = Array.from(
            cleanBody.matchAll(
              /(?:^|\n|\s)(?:Q(?:uestion)?\.?\s*#?\d+|\d{1,3}\s*[.)])\s+[A-Z"'(\[][^\n]{15,240}/g
            )
          ).map((m) => m[0].replace(/\s+/g, ' ').trim());

          const qCandidates = [
            ...inlineQuestions,
            ...splitSentences(cleanBody).filter(
              (s) =>
                s.includes('?') ||
                /\([a-dA-D1-4]\)/.test(s) ||
                /^(?:Q(?:uestion)?\.?\s*#?\d+|\d{1,3}[.)]\s+[A-Z])/.test(s)
            ),
          ];
          for (const qc of qCandidates) {
            if (samples.length >= desired) break;
            const normQc = qc.slice(0, 260);
            if (!samples.some((s) => s.text === normQc || s.text.includes(normQc) || normQc.includes(s.text))) {
              samples.push({ text: normQc, index: block.index });
              usedIdx.add(block.index);
            }
          }
        }
      }

      if (samples.length > 0) {
        const formatted = samples
          .map((s, i) => `${i + 1}. ${s.text} [${s.index}]`)
          .join('\n');
        return JSON.stringify({
          refused: false,
          answer: `Here are sample questions from the document:\n${formatted}`,
          citedIndices: Array.from(usedIdx).sort((a, b) => a - b),
        });
      }
    }

    // 5. Summary / Overview / Key takeaways / Simple explanation queries
    if (
      /\b(?:summar(?:ize|y)|overview|key\s+(?:points?|takeaways?)|what\s+is\s+(?:this|it)\s+about|main\s+(?:points?|ideas?|topics?)|explain\s+(?:this|it)|briefly|in\s+short)\b/i.test(
        question
      )
    ) {
      const picked = [];
      const usedIdx = new Set();
      let metaNote = '';

      for (const block of blocks) {
        const headerLine = String(block.body || '').match(/^(Document Summary:[^\n]+)/i)?.[1];
        if (headerLine && !metaNote) {
          metaNote = `${headerLine.replace(/^Document Summary:\s*/i, '').trim()} [${block.index}]`;
          usedIdx.add(block.index);
        }

        const cleanBody = stripSummaryHeaderFromBody(block.body);
        const sents = splitSentences(cleanBody);
        if (sents.length > 0 && picked.length < 4) {
          const candidate = sents[0].slice(0, 240);
          if (!picked.some((p) => p.text === candidate)) {
            picked.push({ text: candidate, index: block.index });
            usedIdx.add(block.index);
          }
        }
      }

      if (picked.length > 0 || metaNote) {
        const lines = [];
        if (metaNote) lines.push(metaNote);
        for (const item of picked) {
          lines.push(`- ${formatSentenceWithCitation(item.text, item.index)}`);
        }
        return JSON.stringify({
          refused: false,
          answer: lines.join('\n'),
          citedIndices: Array.from(usedIdx).sort((a, b) => a - b),
        });
      }
    }

    // 6. Follow-up formatting requests over previous assistant turn (e.g. "bullet points", "shorter")
    const isShortFormatFollowUp =
      qTokens.length <= 4 &&
      /\b(shorter|short|bullet|bullets|brief|simplify|rephrase|concise|points)\b/i.test(question);
    if (isShortFormatFollowUp && Array.isArray(messages) && messages.length > 1) {
      const priorAi = [...messages]
        .slice(0, -1)
        .reverse()
        .find((m) => {
          const role = typeof m._getType === 'function' ? m._getType() : m.role;
          return role === 'ai' || role === 'assistant';
        });
      const priorText = typeof priorAi?.content === 'string' ? priorAi.content : '';
      const priorSents = splitSentences(priorText);
      if (priorSents.length > 0) {
        const bullets = priorSents.slice(0, 4).map((s) => `- ${s}`).join('\n');
        return JSON.stringify({
          refused: false,
          answer: bullets,
          citedIndices: [blocks[0].index],
        });
      }
    }

    // 7. Specific Page / Question number lookups or Factual Q&A
    const rankedSentences = [];
    const pageTarget = question.match(/\b(?:page|pg)s?\.?\s*#?\s*(\d{1,4})\b/i)?.[1];
    const qNumTarget = question.match(/\b(?:question|q\.?|no\.?|item)s?\s*#?\s*(\d{1,4})\b/i)?.[1];

    for (const block of blocks) {
      const cleanBody = stripSummaryHeaderFromBody(block.body) || block.body;
      const fullText = `${block.header}. ${cleanBody}`;
      const blockOverlap = scoreOverlap(signalTokens, fullText);
      const sentences = splitSentences(cleanBody);
      for (const sent of sentences) {
        const sentOverlap = scoreOverlap(signalTokens, sent);
        let combinedScore = sentOverlap.score * 0.75 + blockOverlap.score * 0.25;
        if (pageTarget && new RegExp(`\\[Page\\s+${pageTarget}\\]`, 'i').test(block.body)) {
          combinedScore += 0.45;
        }
        if (qNumTarget && new RegExp(`\\b(?:Q(?:uestion)?\\.?\\s*#?${qNumTarget}|${qNumTarget}[.)])\\b`, 'i').test(sent)) {
          combinedScore += 0.55;
        }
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

    // Strict refusal check: require meaningful signal-term overlap with retrieved evidence
    const uniqueQCount = new Set(signalTokens).size;
    const minScore = uniqueQCount <= 3 ? 0.4 : 0.28;
    const minMatched = uniqueQCount >= 2 ? 2 : 1;

    const totalMatchedAcrossTop = new Set();
    const blockMatchCounts = new Map();
    for (const item of rankedSentences.slice(0, 6)) {
      if (item.score > 0.12) {
        const matched = scoreOverlap(signalTokens, item.sentence).matched;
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
      if (
        selected.length >= 1 &&
        usedIndices.has(candidate.index) &&
        rankedSentences.some((r) => !usedIndices.has(r.index) && r.score >= 0.18)
      ) {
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

    const answerLines = selected.map((s) => formatSentenceWithCitation(s.sentence, s.index));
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
