FROM node:21-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && \
	corepack prepare pnpm@8.15.9 --activate

WORKDIR /app

FROM base AS build
COPY front/package.json front/pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

COPY front/ ./
RUN --mount=type=cache,id=culhwch-front-webpack,target=/app/node_modules/.cache,sharing=locked \
	pnpm run build

FROM nginx:1.24.0-alpine
COPY docker/front/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /front
