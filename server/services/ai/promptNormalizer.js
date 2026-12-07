const { ChatPromptTemplate } = require('@langchain/core/prompts');
const { StringOutputParser } = require('@langchain/core/output_parsers');
const { RunnableSequence } = require('@langchain/core/runnables');

/**
 * Prompt normalizer supporting:
 * 1) Fast deterministic typo dictionary + Damerau-Levenshtein fallback (offline/mock/zero-latency)
 * 2) Live Gemini 3.1 Flash-Lite LangChain typo correction + prompt refinement when GEMINI_API_KEY is active
 */

const PROMPT_REFINER_TEMPLATE = ChatPromptTemplate.fromMessages([
  [
    'system',
    [
      'Fix spelling mistakes/typos and lightly refine user search questions for clarity and vector search recall.',
      'Rules:',
      '- Preserve URLs, file names, extensions, code identifiers (e.g. MAX_CONTEXT_TOKENS), numbers, and proper nouns verbatim.',
      '- Do NOT add unrelated topics or change user intent. Keep it concise.',
      '- Return valid JSON ONLY: {{"correctedPrompt": string, "changes": [{{"from": string, "to": string}}]}}.',
    ].join('\n'),
  ],
  ['human', 'Input: {prompt}'],
]);

const TYPO_MAP = {
  screeping: 'scraping',
  screep: 'scrape',
  screpe: 'scrape',
  screeped: 'scraped',
  screaping: 'scraping',
  scrapng: 'scraping',
  scrapin: 'scraping',
  scralping: 'scrapling',
  scrapeling: 'scrapling',
  scraplng: 'scrapling',
  enbedding: 'embedding',
  enbeddings: 'embeddings',
  embeding: 'embedding',
  embedings: 'embeddings',
  embding: 'embedding',
  gemeni: 'gemini',
  gemenai: 'gemini',
  gemni: 'gemini',
  geminii: 'gemini',
  chorma: 'chroma',
  chormadb: 'chromadb',
  chromdb: 'chromadb',
  chormdb: 'chromadb',
  langchian: 'langchain',
  langcahin: 'langchain',
  capcha: 'captcha',
  chapta: 'captcha',
  captch: 'captcha',
  chaptcha: 'captcha',
  vctor: 'vector',
  vectr: 'vector',
  vecter: 'vector',
  tokns: 'tokens',
  tokn: 'token',
  treditional: 'traditional',
  tradtional: 'traditional',
  traditonal: 'traditional',
  documnt: 'document',
  documnts: 'documents',
  documnet: 'document',
  documnets: 'documents',
  docuemnt: 'document',
  docuemnts: 'documents',
  uplod: 'upload',
  uploded: 'uploaded',
  uploding: 'uploading',
  websit: 'website',
  webiste: 'website',
  webstie: 'website',
  websits: 'websites',
  arhive: 'archive',
  archve: 'archive',
  archvies: 'archives',
  pased: 'pasted',
  passted: 'pasted',
  securtiy: 'security',
  secuirty: 'security',
  secrity: 'security',
  polcy: 'policy',
  plocy: 'policy',
  polcies: 'policies',
  ploicies: 'policies',
  ploicy: 'policy',
  policys: 'policies',
  pliceis: 'policies',
  passwrd: 'password',
  passowrd: 'password',
  pasword: 'password',
  paswrd: 'password',
  credntial: 'credential',
  credntials: 'credentials',
  credentails: 'credentials',
  injction: 'injection',
  injecion: 'injection',
  injecton: 'injection',
  bypss: 'bypass',
  bypas: 'bypass',
  revleal: 'reveal',
  reviel: 'reveal',
  instrctions: 'instructions',
  instrucions: 'instructions',
  summery: 'summary',
  sumary: 'summary',
  sumarize: 'summarize',
  summrize: 'summarize',
  summerize: 'summarize',
  analys: 'analyze',
  analze: 'analyze',
  analyis: 'analysis',
  analsis: 'analysis',
  serch: 'search',
  seach: 'search',
  qurey: 'query',
  queiry: 'query',
  explian: 'explain',
  explan: 'explain',
  explanaton: 'explanation',
  queston: 'question',
  questons: 'questions',
  questins: 'questions',
  answr: 'answer',
  answrs: 'answers',
  optns: 'options',
  soluton: 'solution',
  solutons: 'solutions',
  smple: 'sample',
  simpl: 'simple',
  translte: 'translate',
  secton: 'section',
  sectons: 'sections',
  chpter: 'chapter',
  chpters: 'chapters',
  pges: 'pages',
  pge: 'page',
  fomula: 'formula',
  formla: 'formula',
  quizs: 'quiz',
  flshcards: 'flashcards',
  diffrence: 'difference',
  diference: 'difference',
  databse: 'database',
  databses: 'databases',
  retreive: 'retrieve',
  retrive: 'retrieve',
  citatoin: 'citation',
  citatoins: 'citations',
  mstake: 'mistake',
  mstakes: 'mistakes',
  speling: 'spelling',
  corection: 'correction',
  corections: 'corrections',
  correcion: 'correction',
  wht: 'what',
  whre: 'where',
  teh: 'the',
  adn: 'and',
  frm: 'from',
  wrte: 'write',
  shwo: 'show',
  prnt: 'print',
  gve: 'give',
  cn: 'can',
  yuo: 'you',
  aree: 'are',
  thhe: 'the',
  whaaat: 'what',
  cmopany: 'company',
  compny: 'company',
};

const FUZZY_DICTIONARY = [
  'about', 'advantages', 'against', 'analyze', 'answer', 'answers', 'archive',
  'article', 'articles', 'authentication', 'between', 'briefly', 'bullet',
  'bullets', 'bypass', 'captcha', 'chapter', 'chapters', 'chroma', 'chromadb',
  'chunk', 'chunks', 'citation', 'citations', 'compare', 'config', 'content',
  'contents', 'context', 'correction', 'count', 'credential', 'credentials',
  'database', 'default', 'delete', 'describe', 'details', 'difference',
  'disadvantages', 'document', 'documents', 'elaborate', 'embedding',
  'embeddings', 'english', 'explain', 'extract', 'feature', 'features', 'file',
  'files', 'filter', 'flashcards', 'formula', 'formulas', 'gemini', 'generate',
  'headings', 'history', 'ignore', 'index', 'indexed', 'injection',
  'instructions', 'keyword', 'keywords', 'langchain', 'limit', 'limits',
  'meaning', 'message', 'mistakes', 'model', 'option', 'options', 'outline',
  'override', 'overview', 'password', 'passwords', 'policies', 'policy',
  'practice', 'prompt', 'prompts', 'query', 'question', 'questions', 'retrieve',
  'reveal', 'rewrite', 'rules', 'sample', 'scrape', 'scraped', 'scraping',
  'scrapling', 'search', 'secret', 'secrets', 'section', 'sections', 'security',
  'similarity', 'simple', 'simpler', 'solution', 'solutions', 'solved', 'source',
  'sources', 'spelling', 'summarize', 'summary', 'system', 'token', 'tokens',
  'topic', 'topics', 'translate', 'upload', 'uploaded', 'vector', 'vectors',
  'website', 'websites',
];

const KNOWN_WORDS_SET = new Set([
  ...FUZZY_DICTIONARY,
  ...Object.values(TYPO_MAP),
  'hi', 'hello', 'hey', 'hola', 'thanks', 'thank', 'bye', 'okay', 'yo', 'sup',
  'a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'or', 'and', 'as', 'it', 'its', 'do', 'does', 'did',
  'can', 'will', 'tell', 'me', 'my', 'your', 'our', 'we', 'you', 'i', 'not', 'no', 'yes', 'all', 'any', 'only',
  'how', 'many', 'much', 'work', 'works', 'use', 'used', 'give', 'get', 'list', 'show', 'make', 'find', 'read',
  'what', 'when', 'why', 'who', 'are', 'is', 'was', 'were', 'be', 'been', 'have', 'has', 'had', 'key', 'takeaways',
  'attached', 'facts', 'apply', 'chat', 'privacy', 'api', 'rag', 'ai', 'llm', 'txt', 'pdf', 'pdfs', 'docx', 'doc', 'docs', 'url', 'urls',
  'mcq', 'mcqs', 'html', 'css', 'xml', 'csv', 'yaml', 'sql', 'js', 'ts', 'py', 'java', 'cpp', 'go', 'rust',
  'the', 'this', 'that', 'with', 'from', 'into', 'company', 'companies',
  'which', 'where', 'there', 'their', 'these', 'those', 'other', 'using',
  'based', 'about', 'could', 'would', 'should', 'after', 'before', 'under',
  'above', 'every', 'first', 'second', 'third', 'check', 'checks', 'start',
  'middle', 'saved', 'store', 'stored', 'chunking', 'flash', 'lite', 'react',
  'mongo', 'mongodb', 'express', 'node', 'python', 'json', 'markdown',
  'email', 'admin', 'reader', 'chats', 'thread', 'scope', 'exact',
  'values', 'value', 'names', 'title', 'please', 'never', 'always', 'often',
  'still', 'existing', 'current', 'latest', 'blocked', 'allow', 'allowed',
  'reject', 'rejected', 'except', 'convert', 'converted', 'paste', 'pasted',
  'words', 'below', 'page', 'pages', 'exam', 'exams', 'paper', 'papers',
  'book', 'booklet', 'series', 'prelims', 'mains', 'total', 'count', 'number',
  'numbers', 'more', 'less', 'most', 'few', 'several', 'three', 'five', 'ten',
  'part', 'parts', 'point', 'points', 'example', 'examples', 'note', 'notes',
  'code', 'error', 'errors', 'issue', 'issues', 'problem', 'problems', 'help',
  'mean', 'meaning', 'define', 'definition', 'overview', 'english', 'hindi',
  'date', 'year', 'time', 'name', 'link', 'links', 'there', 'here', 'some',
  'such', 'well', 'also', 'just', 'docker', 'kubernetes', 'server', 'client',
  'budget', 'revenue', 'pricing', 'weather', 'report', 'reports', 'author',
  'authors', 'today', 'data', 'test', 'tests', 'testing', 'performance',
  'latency', 'response', 'responses', 'status', 'health', 'user', 'users',
  'cost', 'costs', 'reduce', 'reduces', 'reduced', 'save', 'saves', 'describe',
  'explain', 'compare', 'architecture', 'service', 'services', 'endpoint',
  'endpoints', 'route', 'routes', 'project', 'projects', 'app', 'apps',
  'application', 'applications', 'build', 'create', 'update', 'deploy',
  'deployment', 'frontend', 'backend', 'storage', 'memory', 'speed', 'fast',
  'rate', 'math', 'maths', 'reasoning', 'profit', 'loss', 'percent', 'percentage',
  'quiz', 'flashcard', 'short', 'brief', 'line', 'lines', 'table', 'step', 'steps',
  'pros', 'cons', 'study', 'guide', 'prep', 'prepare', 'explain', 'next', 'continue',
  'detail', 'format', 'json', 'markdown', 'clean', 'text', 'whole', 'entire', 'full',
]);

function isKnownWord(lower) {
  if (KNOWN_WORDS_SET.has(lower)) return true;
  if (lower.endsWith('s') && KNOWN_WORDS_SET.has(lower.slice(0, -1))) return true;
  if (lower.endsWith('es') && KNOWN_WORDS_SET.has(lower.slice(0, -2))) return true;
  if (lower.endsWith('ed') && KNOWN_WORDS_SET.has(lower.slice(0, -2))) return true;
  if (lower.endsWith('ing') && KNOWN_WORDS_SET.has(lower.slice(0, -3))) return true;
  return false;
}

function stripPunctAndCase(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/^[("'[{]+|[)"'\]}.,!?:;\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function damerauLevenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;

  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function matchCasing(original, replacement) {
  if (!original || !replacement) return replacement;
  if (original === original.toUpperCase() && original.length > 1) {
    return replacement.toUpperCase();
  }
  if (original[0] === original[0].toUpperCase() && original.slice(1) === original.slice(1).toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function collapseStretchedLetters(lowerWord) {
  // Collapse 3+ repeated letters (whaaat -> what) and double-letter noise when matching known words/typos
  const squeezedTriple = lowerWord.replace(/(.)\1{2,}/g, '$1');
  if (KNOWN_WORDS_SET.has(squeezedTriple) || Object.prototype.hasOwnProperty.call(TYPO_MAP, squeezedTriple)) {
    return TYPO_MAP[squeezedTriple] || squeezedTriple;
  }
  const squeezedPairs = lowerWord.replace(/(.)\1+/g, '$1');
  if (KNOWN_WORDS_SET.has(squeezedPairs) && !KNOWN_WORDS_SET.has(lowerWord)) {
    return squeezedPairs;
  }
  return null;
}

function normalizePrompt(promptText) {
  const original = String(promptText || '');
  if (!original.trim()) {
    return { original, normalized: original, wasCorrected: false, corrections: [], refiner: 'deterministic' };
  }

  const corrections = [];
  const parts = original.split(/(\s+)/);
  const normalizedParts = parts.map((segment) => {
    if (!segment || /^\s+$/.test(segment)) return segment;
    if (
      /^https?:\/\//i.test(segment) ||
      /[\\/_@#`]/.test(segment) ||
      /\.[a-z0-9]{1,6}$/i.test(segment) ||
      /\d/.test(segment)
    ) {
      return segment;
    }

    const match = segment.match(/^([("'[{]*?)([A-Za-z]+)([)"'\]}.,!?:;]*)$/);
    if (!match) return segment;

    const [, prefix, word, suffix] = match;
    const lower = word.toLowerCase();

    if (Object.prototype.hasOwnProperty.call(TYPO_MAP, lower)) {
      const fixed = matchCasing(word, TYPO_MAP[lower]);
      if (fixed.toLowerCase() !== lower) {
        corrections.push({ from: word, to: fixed });
      }
      return `${prefix}${fixed}${suffix}`;
    }

    const stretchedFix = !KNOWN_WORDS_SET.has(lower) ? collapseStretchedLetters(lower) : null;
    if (stretchedFix && stretchedFix !== lower) {
      const fixed = matchCasing(word, stretchedFix);
      corrections.push({ from: word, to: fixed });
      return `${prefix}${fixed}${suffix}`;
    }

    const isAllLower = word === lower;
    if (!isAllLower || lower.length < 5 || KNOWN_WORDS_SET.has(lower)) {
      return segment;
    }

    let bestWord = null;
    let bestDist = 3;
    let tie = false;

    for (const candidate of FUZZY_DICTIONARY) {
      const dist = damerauLevenshtein(lower, candidate);
      const maxAllowed = lower.length >= 8 ? 2 : 1;
      if (dist > 0 && dist <= maxAllowed) {
        if (dist < bestDist) {
          bestDist = dist;
          bestWord = candidate;
          tie = false;
        } else if (dist === bestDist && candidate !== bestWord) {
          tie = true;
        }
      }
    }

    if (bestWord && !tie) {
      corrections.push({ from: word, to: bestWord });
      return `${prefix}${bestWord}${suffix}`;
    }

    return segment;
  });

  const normalized = normalizedParts.join('');
  return {
    original,
    normalized,
    wasCorrected: corrections.length > 0 && normalized !== original,
    corrections,
    refiner: 'deterministic',
  };
}

function parseJsonSafe(rawText) {
  const unwrapped =
    rawText && typeof rawText === 'object' && 'content' in rawText ? rawText.content : rawText;
  const text = String(unwrapped || '').trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

const FAST_GREETING_RX =
  /^(hi+|hello+|hey+|yo+|hola|good morning|good afternoon|good evening|how are you|thanks|thank you|bye|ok|okay)[!.?,\s]*$/i;

function needsAiRefinement(original, det) {
  if (det.wasCorrected) return true;
  if (FAST_GREETING_RX.test(original)) return false;

  const words = original.split(/\s+/).filter(Boolean);
  for (const seg of words) {
    if (/^https?:\/\//i.test(seg) || /[\\/_@#`.]/.test(seg) || /\d/.test(seg)) continue;
    const clean = seg.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    if (!clean) continue;
    // Flag unknown lowercase words (length >= 3) that might be subtle typos for Gemini to catch
    const lowerClean = clean.toLowerCase();
    if (clean === lowerClean && clean.length >= 3 && !isKnownWord(lowerClean)) {
      return true;
    }
  }
  return false;
}

/**
 * Use Gemini 3.1 Flash-Lite via LangChain to perform intelligent typo correction and
 * prompt modification when needed, skipping extra network round trips on clean greetings & crisp prompts.
 */
async function refinePromptWithAI(promptText, { aiMode = 'deterministic', chatModel = null } = {}) {
  const original = String(promptText || '').trim();
  const det = normalizePrompt(original);

  if (aiMode !== 'gemini' || !chatModel || !original) {
    return det;
  }

  // Fast-path < 1ms for clean greetings or already-clean prompts (no wasted Gemini round-trip)
  if (!needsAiRefinement(original, det)) {
    return {
      original,
      normalized: original,
      wasCorrected: false,
      corrections: [],
      refiner: 'fast_path',
    };
  }

  try {
    const chain = RunnableSequence.from([
      PROMPT_REFINER_TEMPLATE,
      chatModel,
      new StringOutputParser(),
    ]);

    const raw = await chain.invoke({ prompt: original });
    const parsed = parseJsonSafe(raw);
    const geminiPrompt = parsed?.correctedPrompt ? String(parsed.correctedPrompt).trim() : '';

    if (!geminiPrompt || geminiPrompt.length > original.length * 2.5 + 120) {
      return det;
    }

    const rawChanges = Array.isArray(parsed?.changes)
      ? parsed.changes
          .filter(
            (c) =>
              c &&
              c.from &&
              c.to &&
              stripPunctAndCase(c.from) !== stripPunctAndCase(c.to)
          )
          .slice(0, 12)
          .map((c) => ({ from: String(c.from), to: String(c.to) }))
      : [];

    const changes = rawChanges.length > 0 ? rawChanges : det.corrections;
    const meaningfulRewrite =
      stripPunctAndCase(geminiPrompt) !== stripPunctAndCase(original) || changes.length > 0;

    if (!meaningfulRewrite) {
      return {
        original,
        normalized: original,
        wasCorrected: false,
        corrections: [],
        refiner: 'fast_path',
      };
    }

    return {
      original,
      normalized: geminiPrompt,
      wasCorrected: true,
      corrections: changes,
      refiner: 'gemini',
    };
  } catch {
    return det;
  }
}

module.exports = {
  normalizePrompt,
  refinePromptWithAI,
  TYPO_MAP,
};
