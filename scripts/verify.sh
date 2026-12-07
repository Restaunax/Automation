#!/usr/bin/env bash
# `npm run verify` / `npm run verify:full` (the same here: every check is fast).
# Runs the checks CI runs (.github/workflows/static.yml), so a push only
# reaches GitHub after they pass here. Adding or changing a CI step means
# changing this file in the same PR. The Playwright E2E suite (e2e.yml)
# runs in CI against QA and is not part of verify.
set -u
cd "$(git rev-parse --show-toplevel)" || exit 1
. scripts/verify/lib.sh
verify_init "$@"

require_deps .
lockfile_check .
step "Format check" npm run -s format:check
step "Type-check" npm run -s typecheck
step "Lint" npm run -s lint
step "Unit tests" npm run -s test:unit
skip "E2E" "runs in CI against QA"
verify_done
