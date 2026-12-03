FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY ui/package.json ./ui/package.json
RUN npm ci --no-audit --no-fund
COPY ui ./ui
COPY shared ./shared
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    SWAGGER_CONFIG=/data/swagger-config.json
COPY package.json package-lock.json ./
COPY ui/package.json ./ui/package.json
RUN npm ci --omit=dev --no-audit --no-fund && \
    mkdir -p /data && chown node:node /data
COPY --chown=node:node server ./server
COPY --chown=node:node shared ./shared
COPY --from=build --chown=node:node /app/ui/dist ./ui/dist
USER node
EXPOSE 3000
CMD ["node", "server/index.js"]
