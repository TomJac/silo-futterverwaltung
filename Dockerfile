# Silo-App für den eigenen Server im Betrieb (z. B. neben Home Assistant).
# Bauen und starten: docker compose up -d --build   →   http://<server-ip>:8099
FROM node:22-alpine AS build
WORKDIR /src
COPY web/package.json web/package-lock.json web/
RUN cd web && npm ci --no-audit --no-fund
COPY web web
COPY server server
# Ohne Cloud-Zugangsdaten bauen: die App erkennt den lokalen Server von selbst
RUN cd web && rm -f .env .env.local && npx vite build && cd ../server && node build.mjs

FROM node:22-alpine
ENV NODE_ENV=production PORT=8099 DATA_DIR=/data WEB_DIR=/app/web TZ=Europe/Berlin
RUN apk add --no-cache tzdata
WORKDIR /app
COPY --from=build /src/server/dist/server.mjs /app/server.mjs
COPY --from=build /src/web/dist /app/web
VOLUME /data
EXPOSE 8099
HEALTHCHECK --interval=60s --timeout=5s CMD wget -qO- http://127.0.0.1:8099/api/health || exit 1
CMD ["node", "/app/server.mjs"]
