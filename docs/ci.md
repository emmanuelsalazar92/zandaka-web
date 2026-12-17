# CI/CD Quality Gates

Local development, CI and Docker use Node.js 26 LTS. Select the exact version in `.node-version` before running `npm ci`. GitHub Actions themselves use their own Node 24 runtime. To change the application runtime, update `.node-version`, the Docker base image and the Node requirement in `package.json` together.

This project enforces quality gates locally (Git hooks) and in CI (GitHub Actions). A pull request should not be merged unless all checks pass.

## What each gate does and how to fix it

- Prettier (format): keeps formatting consistent.
  - Fix: run `npm run format` or fix the files flagged by `npm run format:check`.
- ESLint (lint): catches common bugs, unused code, bad hooks usage, and import issues.
  - Fix: run `npm run lint` and address rule messages (unused imports/vars, hooks, etc).
- Typecheck: prevents type errors from reaching runtime.
  - Fix: run `npm run typecheck` and resolve TypeScript errors.
- Tests: ensures basic behavior doesn’t regress.
  - Fix: run `npm run test` locally and update the failing test or component.
- Build: confirms the app still compiles in production mode.
  - Fix: run `npm run build` to see compile errors and fix them.

## Branch protection setup (GitHub)

1. Go to `Settings` → `Branches` → `Branch protection rules`.
2. Add a rule for `main`.
3. Enable:
   - Require status checks to pass before merging.
   - Require branches to be up to date before merging.
   - Restrict who can push to matching branches.
4. Add the required status checks:
   - `CI / quality`

## Local hooks (Husky)

- Pre-commit: runs Prettier + ESLint on staged files only.
- Pre-push: runs `typecheck` and `test:ci`.

## ESLint compatibility (ZA-138)

Web uses ESLint 9.39.5 with the Next.js 16.4.6 Core Web Vitals and TypeScript presets, matching the installed Next.js version. The TypeScript ESLint parser and plugin use 8.74.0 and React Hooks uses 7.1.1. The import rules use the plugin instance supplied by the preset. The API runs ESLint 10 independently.

Strict resolution of ESLint 10 with the Next preset still fails with `ERESOLVE` in a minimal package, even after removing the direct import plugin dependency from the probe. The preset depends on `eslint-plugin-import@2.32.0`, whose peer range ends at ESLint 9. The stable Next 16.5.0 preset also resolves that plugin. Recheck all preset peers before retrying the upgrade. Web still emits the ESLint 9 end-of-support message on install.

The new preset reported 33 occurrences of `react-hooks/set-state-in-effect`. The fixes derive import validation and report periods during render, reset drafts when their input changes, preserve a payroll result only for the current request, and use external subscriptions for media and carousel state. Initial loading is declared in state for mount-only reads, while refresh actions set the loading state before starting a request.

Line-specific exceptions record which external state requires synchronization. These cover post-hydration URLs and stored receipts, editor loading and catalog invalidation, persistence failures, and server-confirmed pagination. The rule remains enabled for the whole project. Use strict `npm ci`, production lint with zero warnings and unused directives, the Git hooks, and the matching CI job to validate the configuration.
