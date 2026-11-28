# HANDOFF — supacon (checkpoint 2026-11-28, ~22:25 MSK, stop from Mikhail)

## State of main
- `main` = v0.2.1 + PR #27 (strict CSP, merge `c675397`). Local gate on the CSP branch: typecheck OK, 552 unit / 43 files, build OK, E2E 80/80.
- CSP lives in `src/security/csp.ts` (strict meta policy, header variant with `frame-ancestors 'none'`, dev variant, `cspPlugin()` in `vite.config.ts`, build only). Tests: `tests/csp.test.ts`, `e2e/csp.pwa.spec.ts`.
- PR #23 (Hermes probes) closed without merge: its findings were already fixed in main (PR #24).

## This branch: `feat/port-release-readiness` (WIP, NOT merged, no PR)
Port of the useful parts of the stale `feat/release-readiness` (aimed at the never-shipped rc.1) onto current main. Main was merged in (no rebase/force).
Done so far (Hermes step 1, partial): `tests/focus.test.ts`, `tests/offline-launch.test.ts`, `tests/pwa-update.test.ts`, extra cases in `tests/i18n.test.ts` / `tests/unfinished.test.ts`, small src fixes in `src/ui/focus.ts`, `src/ui/screens/more.ts`, `src/ui/screens/unfinished.ts`, `src/i18n/unfinished.ts`.
Status: unit 574/574 pass (46 files). **`npm run typecheck` FAILS**: `tests/pwa-update.test.ts` imports `node:fs`/`node:path` but `@types/node` is not available to tsconfig (fix: add `@types/node` to devDependencies and `types`, or avoid node imports in that test). Build and E2E not run on this branch.
Not ported yet: `e2e/batch4.spec.ts`, extra cases in `e2e/a11y.spec.ts`, bundle budget (`scripts/check-bundle-size.mjs`, `tests/bundle-size.test.ts`, npm script `check:bundle`), CHANGELOG.md and docs/RELEASE_CHECKLIST.md reflecting real versions 0.2.0/0.2.1 (no rc.1 narrative). Prompts: `~/agy-tasks/supacon-finish/port-tests.md`, `port-docs.md`.

## Remaining plan (not started)
1. Finish the port, fix typecheck, full local gate (typecheck, `npx vitest run`, build, `npm run check:bundle`, Playwright with `NO_PROXY=127.0.0.1,localhost E2E_PORT=4621 E2E_PREVIEW_PORT=4622`), PR + `gh pr merge --merge`.
2. Hosting prep WITHOUT deploy: `public/_headers`, `vercel.json`, `deploy/nginx.conf.example`, `docs/HOSTING.md`, a test keeping them in sync with the CSP (prompt `hosting.md`).
3. Hygiene: `npm audit fix` (no --force, only if gate stays green), HANDOFF update (prompt `hygiene.md`).

## Executor notes
- Executor is now Hermes (`--provider openrouter -m baidu/ernie-5.5-flash-preview:free --yolo -z`), runner `~/agy-tasks/supacon-finish/hermes-run.sh`. The shared Hermes gateway on the Mac returned "Gateway disconnected" / "Gateway starting: deadline" under load from other projects; port-tests ended `ok=0` (partial work committed). agy chain was stopped earlier.

## Waiting for Mikhail
IndexedDB migration (backlog item 5), production HTTPS address and hosting choice/deploy, device acceptance, journal size limit, any tags/releases (none created).
