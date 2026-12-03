# Linux e2e in Docker

CI runs on `ubuntu-26.04`; some failures (font hinting on whole css px, fallback glyph fragments) show only there.
This runs Playwright in a Linux container so they reproduce on a laptop.

```
pnpm e2e:linux -- tests/e2e/specs/settings.spec.ts --project 390x844@3 --workers=1
```

- Docker is an external prerequisite (no npm dependency). First run builds the image `ck-linux-e2e` (Node 24, pnpm
  12.21), starts the container of the same name, and runs `pnpm install` + `playwright install --with-deps chromium`
  inside it (repeated only when `pnpm-lock.yaml` changes). `node_modules` and the browser stay in the container.
- Each run copies the working tree in (no `node_modules`, `.git`, `dist*`, `reports`, `public/atlases`), runs
  `CI=1 playwright test <args>` there, and returns its exit code.
- It never writes baselines into the repo: committed Linux baselines are compared inside the container; a missing one
  is created only inside it (and fails the test). CI `update_snapshots` stays the only source of Linux baselines.
- After a failed run, `test-results/` (actual / diff images, traces) is copied to `reports/linux-e2e/` (git-ignored).
- An edited `Dockerfile` rebuilds the image by itself (its hash is a label on the image); `LINUX_E2E_REBUILD=1`
  forces it; `LINUX_E2E_RESET=1` removes the container (fresh `node_modules`). Node is pinned with its SHA-256 there.
- Same limits as the local e2e: run the functional suite, not the whole `@screens` matrix, and `--workers=1`.
