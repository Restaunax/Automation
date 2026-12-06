#!/usr/bin/env bash
# Synced from the ecosystem tools — edit there, not here.
#
# Engine behind `npm run verify` / `npm run verify:full`. Each repo's
# scripts/verify.sh sources this file and lists the same checks its CI runs.
# `verify` runs them scoped to what this branch changed (fast);
# `verify:full` runs everything CI runs that a laptop can.
#
# bash 3.2 compatible (macOS default): no associative arrays, no mapfile.

VERIFY_FANOUT_CAP=40

_verify_now() { date +%s; }

# verify_init [--full]
# Sets VERIFY_MODE (scoped|full), VERIFY_BASE (sha or empty) and
# VERIFY_CHANGED (newline list of repo-relative paths changed on this branch).
verify_init() {
  VERIFY_MODE=scoped
  [ "${1:-}" = "--full" ] && VERIFY_MODE=full
  VERIFY_T0=$(_verify_now)
  VERIFY_BASE=""
  local ref
  for ref in origin/qa origin/main; do
    if git rev-parse -q --verify "$ref" >/dev/null 2>&1; then
      VERIFY_BASE=$(git merge-base HEAD "$ref" 2>/dev/null) && break
    fi
  done
  # Deletions count: a branch that only deletes a file can still break the
  # build. Callers that pass paths to a tool filter to files that exist.
  if [ -n "$VERIFY_BASE" ]; then
    VERIFY_CHANGED=$(git diff --name-only --diff-filter=ACMRD "$VERIFY_BASE" HEAD)
  else
    VERIFY_CHANGED=$(git ls-files)
  fi
  local count=0
  [ -n "$VERIFY_CHANGED" ] && count=$(printf '%s\n' "$VERIFY_CHANGED" | wc -l | tr -d ' ')
  local base_label="${VERIFY_BASE:0:9}"
  [ -z "$base_label" ] && base_label="none (no origin/qa or origin/main)"
  echo "verify ($VERIFY_MODE): base $base_label, $count changed file(s)"
  _verify_uncommitted
}

# The checks read the files on disk, but a push carries only what is
# committed. In the pre-push hook any difference fails (a file you forgot to
# `git add` would pass here and break CI); run by hand it is a warning, so
# you can check work before committing it.
_verify_uncommitted() {
  local dirty
  dirty=$(git status --porcelain --untracked-files=all 2>/dev/null)
  [ -z "$dirty" ] && return 0
  local n; n=$(printf '%s\n' "$dirty" | wc -l | tr -d ' ')
  if [ "${VERIFY_FROM_HOOK:-}" = "1" ]; then
    echo "✗ $n file(s) changed but not committed. The push carries only your commits,"
    echo "  but verify checks the files on disk, so it cannot vouch for this push:"
    printf '%s\n' "$dirty" | head -10 | sed 's/^/    /'
    echo "  Commit them, or set them aside first: git stash push -u -m before-push"
    exit 1
  fi
  echo "⚠ $n file(s) not committed yet; verify is checking them as they are on disk."
}

is_full() { [ "$VERIFY_MODE" = "full" ]; }

# changed_any <ERE>: exit 0 if any changed path matches.
changed_any() { printf '%s\n' "$VERIFY_CHANGED" | grep -qE -- "$1"; }

# changed_list <ERE>: print matching changed paths.
changed_list() { printf '%s\n' "$VERIFY_CHANGED" | grep -E -- "$1" || true; }

# in_dir <dir> <cmd...>: run a command inside a sub-directory.
in_dir() { (cd "$1" && shift && "$@"); }

_verify_cmd_text() {
  if [ "$1" = "in_dir" ]; then
    local d="$2"; shift 2
    if [ "$d" = "." ]; then echo "$*"; else echo "(cd $d && $*)"; fi
  else
    echo "$*"
  fi
}

# step <name> <cmd...>: run one check; stop the whole run on failure.
step() {
  local name="$1"; shift
  local t0; t0=$(_verify_now)
  echo "▶ $name"
  if "$@"; then
    echo "✓ $name ($(( $(_verify_now) - t0 ))s)"
  else
    echo "✗ $name"
    echo "  Reproduce: $(_verify_cmd_text "$@")"
    exit 1
  fi
}

# report <name> <cmd...>: run a check CI runs as report-only
# (continue-on-error). A failure is shown but does not stop the push.
report() {
  local name="$1"; shift
  local t0; t0=$(_verify_now)
  echo "▶ $name (report only, as in CI)"
  if "$@"; then
    echo "✓ $name ($(( $(_verify_now) - t0 ))s)"
  else
    echo "⚠ $name failed. CI only reports this step, so the push continues."
  fi
}

# skip <name> <reason>
skip() { echo "– $1: $2"; }

# verify_fail <message...>: stop with a message (no command to reproduce).
verify_fail() {
  local line
  for line in "$@"; do echo "✗ $line"; done
  exit 1
}

# require_deps <dir> [<path inside dir> <fix command>]
require_deps() {
  local dir="$1" where run
  if [ "$dir" = "." ]; then where="this repo"; else where="$dir"; fi
  if [ ! -d "$dir/node_modules" ]; then
    if [ "$dir" = "." ]; then run="npm ci"; else run="(cd $dir && npm ci)"; fi
    verify_fail "Dependencies are not installed in $where." "  Run: $run"
  fi
  if [ -n "${2:-}" ] && [ ! -e "$dir/$2" ]; then
    if [ "$dir" = "." ]; then run="$3"; else run="(cd $dir && $3)"; fi
    verify_fail "$dir/$2 is missing." "  Run: $run"
  fi
}

_verify_prefix() {
  local p="${1#./}"
  if [ "$p" = "." ] || [ -z "$p" ]; then echo ""; else echo "${p%/}/"; fi
}

# lockfile_check <dir> [extra npm ci args]
# Only when package.json / package-lock.json changed. Runs a real `npm ci`
# on Linux in Docker: a lockfile can be valid on a Mac and still fail on
# CI's Linux runners, which a Mac-only check cannot see.
lockfile_check() {
  local dir="$1" extra="${2:-}"
  local pre; pre=$(_verify_prefix "$dir")
  changed_any "^${pre}package(-lock)?\.json$" || return 0
  if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    verify_fail "Docker is not running. This push changes package.json or package-lock.json," \
      "  and the lockfile is checked with a Linux npm ci (what CI runs)." \
      "  Start Docker Desktop, then push again."
  fi
  local abs; abs=$(cd "$dir" && pwd)
  local copy="mkdir -p /tmp/a && cp /src/package.json /src/package-lock.json /tmp/a/ && { [ ! -f /src/.npmrc ] || cp /src/.npmrc /tmp/a/; } && cd /tmp/a"
  step "Lockfile sync (linux npm ci${pre:+ in $pre})" docker run --rm --platform linux/amd64 \
    -e NPM_CONFIG_UPDATE_NOTIFIER=false -v "$abs":/src:ro node:22 sh -c "$copy && npm ci --ignore-scripts --no-audit --no-fund $extra >/dev/null"
}

# related_tests <vitest|jest> <dir> <source ERE> <test ERE> [exclude ERE] [runner args...]
# Runs the tests related to this branch's changes. EREs match paths relative
# to <dir>. If more than VERIFY_FANOUT_CAP tests relate, runs only the
# nearest ones (changed tests + tests beside changed sources).
related_tests() {
  local runner="$1" dir="$2" src_re="$3" test_re="$4" exclude_re="${5:-^$}"
  local extra=()
  [ $# -gt 5 ] && { shift 5; extra=("$@"); }
  local name="Related tests${2:+ ($2)}"
  [ "$dir" = "." ] && name="Related tests"
  if [ -z "$VERIFY_BASE" ]; then
    skip "$name" "no origin/qa to compare with; run npm run verify:full"
    return 0
  fi
  local pre; pre=$(_verify_prefix "$dir")
  local abs; abs=$(cd "$dir" && pwd)
  local changed_in_dir
  changed_in_dir=$(changed_list "^${pre}" | sed "s|^${pre}||" | grep -E -- "$src_re" | grep -vE -- "$exclude_re" \
    | while read -r f; do [ -e "$dir/$f" ] && echo "$f"; done || true)
  if [ -z "$changed_in_dir" ]; then
    skip "$name" "no source changes"
    return 0
  fi

  local listed rc errf
  errf=$(mktemp)
  if [ "$runner" = "vitest" ]; then
    listed=$(in_dir "$dir" npx vitest list --filesOnly --changed "$VERIFY_BASE" 2>"$errf")
  else
    # shellcheck disable=SC2086
    listed=$(in_dir "$dir" npx jest --no-watchman --listTests --findRelatedTests $changed_in_dir 2>"$errf")
  fi
  rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "✗ $name"
    echo "  Could not list the related tests ($runner exited $rc):"
    tail -15 "$errf" | sed 's/^/    /'
    rm -f "$errf"
    exit 1
  fi
  rm -f "$errf"
  local tests
  # The changed test files themselves always run, whatever the listing says.
  tests=$( { printf '%s\n' "$listed" | sed "s|^$abs/||"; printf '%s\n' "$changed_in_dir"; } \
    | grep -E -- "$test_re" | grep -vE -- "$exclude_re" | sort -u || true)
  local count=0
  [ -n "$tests" ] && count=$(printf '%s\n' "$tests" | wc -l | tr -d ' ')

  if [ "$count" -eq 0 ]; then
    skip "$name" "no tests relate to this change"
    return 0
  fi
  if [ "$count" -gt "$VERIFY_FANOUT_CAP" ]; then
    local near="" f d base
    for f in $changed_in_dir; do
      if printf '%s' "$f" | grep -qE -- "$test_re"; then
        near="$near
$f"
        continue
      fi
      d=$(dirname "$f"); base=$(basename "$f"); base="${base%.*}"
      near="$near
$( (cd "$dir" && { ls "$d"/__tests__/* "$d/$base".test.* "$d/$base".spec.* 2>/dev/null || true; }) )"
    done
    tests=$(printf '%s\n' "$near" | grep -E -- "$test_re" | grep -vE -- "$exclude_re" | sort -u || true)
    echo "  Large fan-out ($count tests): ran the nearest ones. Run npm run verify:full before the PR if this change is risky."
    if [ -z "$tests" ]; then
      skip "$name" "no tests beside the changed files"
      return 0
    fi
    count=$(printf '%s\n' "$tests" | wc -l | tr -d ' ')
  fi
  # shellcheck disable=SC2086
  if [ "$runner" = "vitest" ]; then
    step "$name: $count file(s)" in_dir "$dir" npx vitest run ${extra[@]+"${extra[@]}"} $tests
  else
    # --runTestsByPath: paths, not regexes (Expo Router folders like (tabs)).
    step "$name: $count file(s)" in_dir "$dir" npx jest --ci --no-watchman --runTestsByPath ${extra[@]+"${extra[@]}"} $tests
  fi
}

verify_done() {
  echo "✓ verify passed ($VERIFY_MODE, $(( $(_verify_now) - VERIFY_T0 ))s)"
}
