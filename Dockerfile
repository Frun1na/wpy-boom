FROM rust:1-slim-bookworm AS server-builder

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential pkg-config \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build/server

ENV CARGO_BUILD_JOBS=2

# Cache dependencies first using stub sources
COPY server/Cargo.toml ./
RUN mkdir -p src migrations \
    && echo 'fn main() {}' > src/main.rs \
    && echo '' > src/lib.rs \
    && cargo build --release \
    && rm -rf src migrations

COPY server/migrations ./migrations
COPY server/src ./src
RUN touch src/lib.rs src/main.rs && cargo build --release

FROM node:22-bookworm-slim AS web-builder

WORKDIR /build/web
COPY web/package.json web/package-lock.json* ./
RUN npm install --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 vby-lake \
    && useradd --uid 10001 --gid vby-lake --create-home --home-dir /app vby-lake

WORKDIR /app

COPY --from=server-builder --chown=vby-lake:vby-lake \
    /build/server/target/release/vby-lake-server /app/vby-lake-server
COPY --from=web-builder --chown=vby-lake:vby-lake \
    /build/web/dist /app/static

RUN mkdir -p /app/data && chown -R vby-lake:vby-lake /app

USER vby-lake

ENV RUST_LOG="info,vby_lake_server=info"
ENV VBY_HOST="0.0.0.0"
ENV VBY_PORT="3000"
ENV VBY_DATA_DIR="/app/data"
ENV VBY_STATIC_DIR="/app/static"
ENV VBY_CACHE_MAX_MB="1024"

VOLUME ["/app/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl --fail --silent http://127.0.0.1:3000/health || exit 1

ENTRYPOINT ["/app/vby-lake-server"]
