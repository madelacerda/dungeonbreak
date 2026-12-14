# Optional: run Dungeonbreak in a container (client + game server on one port).
FROM node:24-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @dungeonbreak/client build
ENV SERVE_CLIENT=1 PORT=3000 DB_FILE=/data/dungeonbreak.sqlite
EXPOSE 3000
CMD ["pnpm", "--filter", "@dungeonbreak/server", "start"]
