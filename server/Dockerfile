# Dialo server image. Build context is the REPO ROOT (the server reads idl/dialo.json at runtime).
#   railway up   (uses railway.json at the repo root)
#   docker build -f server/Dockerfile .
FROM node:22-slim AS build
WORKDIR /app/server
RUN npm install -g pnpm@11.13.1
COPY server/package.json server/pnpm-lock.yaml server/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY server/tsconfig.json server/tsconfig.build.json ./
COPY server/src ./src
RUN pnpm build && pnpm prune --prod

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
# Read only. Only the program IDL is shipped; no keypairs, no .env.
COPY idl/dialo.json /app/idl/dialo.json
COPY --from=build /app/server/package.json /app/server/package.json
COPY --from=build /app/server/node_modules /app/server/node_modules
COPY --from=build /app/server/dist /app/server/dist
USER node
# PORT is injected by the host.
CMD ["node", "server/dist/index.js"]
