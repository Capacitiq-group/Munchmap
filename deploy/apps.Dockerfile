# One build for the three TanStack Start apps (build stage shared).
# Build:  docker build -f deploy/apps.Dockerfile --build-arg APP=customer -t munchmap-app-customer .
# Run:    docker run -p 3000:3000 --env-file .env munchmap-app-customer
FROM node:22-alpine AS build
ARG APP=customer
WORKDIR /repo
COPY pnpm-lock.yaml package.json pnpm-workspace.yaml ./
COPY packages ./packages
COPY services ./services
COPY apps ./apps
COPY tsconfig.base.json ./
RUN corepack enable && pnpm install --frozen-lockfile
RUN pnpm --filter @munchmap/app-$APP build

FROM node:22-alpine
ARG APP=customer
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build /repo/apps/$APP/.output /app/.output
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
