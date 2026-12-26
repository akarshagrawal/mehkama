FROM node:24-bookworm-slim
ARG TARGETARCH
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl libgomp1 && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
    case "$TARGETARCH" in \
        arm64) arch=aarch64; sum=a07eded07570c758fa02942dadbdb86a2496c9361fad800a51eeae352fe657e3 ;; \
        amd64) arch=x86_64; sum=a0a1f491f9adf74ed78ba81c0b75465aac3d7ff41dade4ff38c818336ad36b00 ;; \
    esac; \
    curl -fsSLo /tmp/goose.tar.gz "https://github.com/aaif-goose/goose/releases/download/v1.64.0/goose-$arch-unknown-linux-gnu.tar.gz"; \
    echo "$sum  /tmp/goose.tar.gz" | sha256sum -c -; \
    tar -xzf /tmp/goose.tar.gz -C /usr/local/bin; rm /tmp/goose.tar.gz
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY *.mjs ./
USER node
