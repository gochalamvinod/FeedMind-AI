const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ROUTES_DIR = path.join(ROOT, 'server', 'routes');
const MODELS_DIR = path.join(ROOT, 'server', 'models');
const PAGES_DIR = path.join(ROOT, 'client', 'src', 'pages');

function countRouteHandlers() {
  const files = fs.readdirSync(ROUTES_DIR).filter((f) => f.endsWith('.js'));
  let total = 0;
  const breakdown = {};
  for (const file of files) {
    const content = fs.readFileSync(path.join(ROUTES_DIR, file), 'utf8');
    const matches = content.match(/router\.(get|post|put|patch|delete)\s*\(/g) || [];
    breakdown[file] = matches.length;
    total += matches.length;
  }
  return { fileCount: files.length, total, breakdown };
}

function listModels() {
  return fs
    .readdirSync(MODELS_DIR)
    .filter((f) => f.endsWith('.js'))
    .map((f) => f.replace(/\.js$/, ''));
}

function listPages() {
  return fs
    .readdirSync(PAGES_DIR)
    .filter((f) => f.endsWith('.jsx'))
    .map((f) => f.replace(/\.jsx$/, ''));
}

const routes = countRouteHandlers();
const models = listModels();
const pages = listPages();

const serverPkg = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'server', 'package.json'), 'utf8')
);
const usesLangChain = Boolean(serverPkg.dependencies['@langchain/core']);
const usesLangGraph = Boolean(
  serverPkg.dependencies['@langchain/langgraph'] || serverPkg.dependencies.langchain
);

console.log(
  JSON.stringify(
    {
      project: 'FeedMind AI',
      routes,
      models,
      pages,
      aiStack: {
        chromadb: serverPkg.dependencies.chromadb,
        googleGenAI: serverPkg.dependencies['@google/genai'],
        langchainCore: serverPkg.dependencies['@langchain/core'],
        langchainTextSplitters: serverPkg.dependencies['@langchain/textsplitters'],
        usesLangChain,
        usesLangGraph,
      },
    },
    null,
    2
  )
);
