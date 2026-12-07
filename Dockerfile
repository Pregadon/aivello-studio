# Сервер «Посла» разом із вебзастосунком. Node 22.18+ запускає TypeScript без збірки.
FROM node:22-slim
WORKDIR /app
COPY core/package.json core/package-lock.json core/
COPY server/package.json server/package-lock.json server/
RUN cd server && npm ci --omit=dev
COPY core/src core/src
COPY server/src server/src
COPY server/web server/web
COPY server/schema.sql server/
ENV NODE_ENV=production PORT=8080 TRUST_PROXY=1
EXPOSE 8080
USER node
WORKDIR /app/server
CMD ["node", "src/main.ts"]
