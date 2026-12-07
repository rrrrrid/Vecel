# Production image for FF Guild Glory Suite (Node.js 20 + Python 3 + SOCKS5 Proxies)
FROM node:20-bookworm-slim

# System tools: Python 3 + pip + procps (provides pkill used by server.ts) + SSL certs
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    procps \
    ca-certificates \
    curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Python bot engine dependencies first for clean Docker layer caching
COPY bot_engine/requirements.txt ./bot_engine/requirements.txt
RUN python3 -m pip install --no-cache-dir --break-system-packages -r bot_engine/requirements.txt

# Install Node.js dependencies (retains tsx for `npm start`)
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund; else npm install --no-audit --no-fund; fi

# Copy application source and build the Vite frontend bundle
COPY . .
RUN npm run build && chmod +x /app/docker-entrypoint.sh /app/bot_engine/setup_vps.sh

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["npm", "start"]
