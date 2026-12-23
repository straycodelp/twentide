# The service: many campaigns behind one address. What is built runs on any processor, so it is built once, on the
# machine's own; only the last stage is of each platform.
#   docker buildx build --platform linux/amd64,linux/arm64 -t twentide .
FROM --platform=$BUILDPLATFORM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS build
WORKDIR /build
COPY package.json package-lock.json ./
COPY packages/app/package.json packages/app/
COPY packages/core/package.json packages/core/
COPY packages/desktop/package.json packages/desktop/
COPY packages/server/package.json packages/server/
COPY packages/table/package.json packages/table/
COPY packs/srd/package.json packs/srd/
COPY vendor/srd-rules-engine/package.json vendor/srd-rules-engine/
RUN npm ci --ignore-scripts --no-audit --no-fund -w @twentide/app -w @twentide/server -w @twentide/core -w @twentide/table -w @twentide/srd -w srd-rules-engine
COPY . .
RUN npm run build -w @twentide/app && npm run build -w @twentide/server

FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
# Nothing is installed in a running service.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn* /opt/yarn* \
  && install -d -o node -g node -m 700 /data
WORKDIR /app
COPY LICENSE ./
COPY --from=build /build/packages/app/dist packages/app/dist
COPY --from=build /build/packages/server/dist packages/server/dist
COPY --from=build /build/packs/srd/srd52-*.twentide.json packs/srd/
ENV NODE_ENV=production TWENTIDE_DATA=/data TWENTIDE_KEY_FILE=/secrets/service.keys TWENTIDE_LISTEN=0.0.0.0:8788
USER node
VOLUME /data
EXPOSE 8788
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD ["node", "-e", "fetch('http://127.0.0.1:8788/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["node", "/app/packages/server/dist/service.mjs"]
