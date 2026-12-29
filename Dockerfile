FROM node:24.16.0-bookworm-slim AS build
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.ts ./
COPY web ./web
COPY shared/print-cost.mjs ./shared/print-cost.mjs
RUN npm run build

FROM node:24.16.0-bookworm-slim
ENV NODE_ENV=production MAKERHUB_DATA_DIR=/app/data MAKERHUB_HOST=0.0.0.0 MAKERHUB_PORT=4178
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && mkdir -m 700 data && chown node:node data
COPY server ./server
COPY scripts/local-ocr.mjs ./scripts/local-ocr.mjs
COPY shared/print-cost.mjs ./shared/print-cost.mjs
COPY --from=build /build/dist ./dist
USER node
EXPOSE 4178
CMD ["node", "server/main.mjs"]
