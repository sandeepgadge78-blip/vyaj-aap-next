# Module boundary
CI checks only, no release automation or production credentials.

Implemented in `.github/workflows/ci.yml`: runs strict TypeScript builds, Vite production bundle check, ESLint, architecture/security boundary gate (`scripts/verify-architecture.mjs`), Node finance/data/navigation tests, Journaled service crash tests, and headless Chromium E2E suites using synthetic data only. Zero auto-merge or auto-deploy.
