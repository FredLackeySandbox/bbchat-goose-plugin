FROM node:22-bookworm-slim

ARG GOOSE_VERSION=v1.64.0
ARG TARGETARCH

ENV NODE_ENV=production \
    GOOSE_CLI_HOME=/agent-data/goose-home \
    GOOSE_WORKSPACE=/agent-data/workspace \
    GOOSE_DISABLE_KEYRING=1 \
    BBCHAT_SESSIONS_FILE=/agent-data/sessions.json

RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates curl git && \
    rm -rf /var/lib/apt/lists/*

# Install official static musl Block Goose CLI binary for container architecture
RUN set -eu; \
    ARCH="${TARGETARCH:-$(dpkg --print-architecture)}"; \
    case "$ARCH" in \
      arm64|aarch64) GOOSE_ARCH="aarch64-unknown-linux-musl" ;; \
      amd64|x86_64)  GOOSE_ARCH="x86_64-unknown-linux-musl" ;; \
      *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;; \
    esac; \
    curl -fsSL "https://github.com/aaif-goose/goose/releases/download/${GOOSE_VERSION}/goose-${GOOSE_ARCH}.tar.gz" -o /tmp/goose.tar.gz && \
    tar -xzf /tmp/goose.tar.gz -C /usr/local/bin && \
    rm -f /tmp/goose.tar.gz && \
    chmod +x /usr/local/bin/goose && \
    goose --version

WORKDIR /opt/bbchat-goose
COPY package.json ./
COPY bin ./bin
COPY src ./src
COPY skills ./skills
COPY tests ./tests
COPY docker/boot-with-bbchat.sh /usr/local/bin/boot-with-bbchat.sh

RUN chmod +x /opt/bbchat-goose/bin/bbchat-goose.mjs /usr/local/bin/boot-with-bbchat.sh && \
    ln -sf /opt/bbchat-goose/bin/bbchat-goose.mjs /usr/local/bin/bbchat-goose && \
    npm test

ENTRYPOINT ["/usr/local/bin/boot-with-bbchat.sh"]
