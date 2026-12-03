# Linux e2e image (plan M4.5 UI-16): what CI's `ubuntu-26.04` runner has, minus the repo. Node 24 and pnpm come from
# here; the repo's own Playwright browser and its system libraries are installed by `run.ts` on first use (the
# version comes from pnpm-lock.yaml, so a Playwright upgrade needs no image change).
FROM ubuntu:26.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates xz-utils \
    && rm -rf /var/lib/apt/lists/*
# Node pinned and checked against its SHA-256 (ADR 008: exact versions). CI's setup-node takes the latest 24.x: bump
# both lines when a Linux-only difference might come from Node.
ARG NODE_VERSION=24.23.0
ARG NODE_SHA256=2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369
RUN set -e; \
    f="node-v${NODE_VERSION}-linux-x64.tar.xz"; \
    curl -fsSLo "/tmp/$f" "https://nodejs.org/dist/v${NODE_VERSION}/$f"; \
    echo "${NODE_SHA256}  /tmp/$f" | sha256sum -c -; \
    tar -xJf "/tmp/$f" -C /usr/local --strip-components=1; \
    rm "/tmp/$f"; \
    node -v
# Keep in step with `packageManager` in package.json.
RUN npm i -g pnpm@12.21.0 && pnpm -v
WORKDIR /repo
