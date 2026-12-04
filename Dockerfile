FROM node:20-bookworm-slim

WORKDIR /app

# Install Python runtime for Scrapling web scraping & optional local ChromaDB server
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 python3-pip python3-venv ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/venv/bin/pip install --no-cache-dir -r requirements.txt

ENV PATH="/opt/venv/bin:${PATH}" \
    PYTHON_PATH="/opt/venv/bin/python3" \
    NODE_ENV="production" \
    PORT="10000" \
    CHROMA_DATA_DIR="/tmp/chroma_data"

# Install Node dependencies first for clean Docker layer caching
COPY package*.json ./
COPY server/package*.json ./server/
COPY client/package*.json ./client/

RUN npm install --prefix server --omit=dev \
  && npm install --prefix client

# Build React SPA and prune dev dependencies
COPY client ./client
RUN npm run build --prefix client \
  && rm -rf client/node_modules client/src

# Copy backend API and startup scripts
COPY server ./server
COPY scripts ./scripts

RUN sed -i 's/\r$//' scripts/start-render.sh \
  && chmod +x scripts/start-render.sh \
  && mkdir -p /tmp/chroma_data

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=8s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 10000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "scripts/start-render.sh"]
