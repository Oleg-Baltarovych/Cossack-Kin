# Linux e2e image (plan M4.5 UI-16): what CI's `ubuntu-26.04` runner has, minus the repo. Node 24 and pnpm come from
# here; the repo's own Playwright browser and its system libraries are installed by `run.ts` on first use (the
# version comes from pnpm-lock.yaml, so a Playwright upgrade needs no image change).
FROM ubuntu:26.04
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates xz-utils \
    && rm -rf /var/lib/apt/lists/*
RUN set -e; \
    f=$(curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | awk '/linux-x64.tar.xz$/{print $2}'); \
    curl -fsSL "https://nodejs.org/dist/latest-v24.x/$f" | tar -xJ -C /usr/local --strip-components=1; \
    node -v
# Keep in step with `packageManager` in package.json.
RUN npm i -g pnpm@12.21.0 && pnpm -v
WORKDIR /repo
