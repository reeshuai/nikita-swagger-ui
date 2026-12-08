# syntax=docker/dockerfile:1

FROM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY ui/package.json ./ui/package.json
RUN --mount=type=cache,id=nikita-swagger-ui-npm,target=/root/.npm,sharing=locked \
    npm ci --include=dev --prefer-offline --no-audit --no-fund

FROM dependencies AS build
# Sources are read-only and never become a separate image layer.
RUN --mount=type=bind,source=.,target=/src \
    cp -R /src/ui/. ./ui/ && \
    cp -R /src/shared ./shared && \
    npm run build && \
    mkdir -p /out/ui && \
    cp -R ./ui/dist /out/ui/dist && \
    cp -R /src/server /src/shared /out/ && \
    find /out/server /out/shared -type f -name '*.js' -print0 | xargs -0 -n 1 node --check && \
    rm -rf ./ui ./shared

FROM dependencies AS production-dependencies
RUN --mount=type=cache,id=nikita-swagger-ui-npm,target=/root/.npm,sharing=locked \
    npm prune --omit=dev --ignore-scripts --prefer-offline --no-audit --no-fund

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    SWAGGER_CONFIG=/data/swagger-config.json
COPY --from=production-dependencies /app/package.json /app/package-lock.json ./
COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=production-dependencies /app/ui ./ui
RUN mkdir -p /data && chown node:node /data
COPY --from=build --chown=node:node /out/ ./
USER node
EXPOSE 3000
CMD ["node", "server/index.js"]
