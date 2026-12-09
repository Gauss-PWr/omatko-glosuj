FROM docker.io/oven/bun:1.4.2 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .
RUN bun run build

FROM docker.io/oven/bun:1.4.2-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
COPY scripts/migrate.ts ./scripts/migrate.ts
RUN mkdir logs && chown bun:bun logs
USER bun
EXPOSE 4321
CMD ["bun", "./dist/server/entry.mjs"]
