# anyicon as one container: the web app, the agent and its SQLite data in /data.
FROM docker.io/library/node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm prune --prod --config.confirmModulesPurge=false

FROM docker.io/library/node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY package.json tsconfig.json ./
COPY server server
COPY src src
COPY skills skills
ENV HOST=0.0.0.0 PORT=5323 ANYICON_HOME=/data NODE_ENV=production
RUN mkdir /data && chown node:node /data
VOLUME /data
EXPOSE 5323
USER node
CMD ["node", "--import", "tsx", "server/main.ts"]
