FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM build AS test
COPY eslint.config.mjs ./
COPY vitest*.config.mts ./
COPY tests ./tests
COPY .docker/init-mongo.js ./.docker/init-mongo.js
CMD ["sh", "-c", "npm run lint && npm test && npm run test:integration && npm run test:e2e"]

FROM mongo:8.0 AS mongo-init
COPY .docker/init-mongo.js /init-mongo.js

FROM grafana/k6:1.7.0 AS k6
COPY tests/load/menu.js /scripts/menu.js

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8000
CMD ["node", "dist/index.js"]
