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

# _lines <var> <text>: split newline-separated text into array <var>, one
# element per line, so paths with spaces stay whole (bash 3.2: no mapfile).
_lines() {
  local _l
  eval "$1=()"
  while IFS= read -r _l; do
    [ -n "$_l" ] && eval "$1+=(\"\$_l\")"
  done <<_VERIFY_LINES
$2
_VERIFY_LINES
}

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
  # VERIFY_BASE_REF: CI passes the PR's base branch (origin/main for a PR into main).
  for ref in ${VERIFY_BASE_REF:-origin/qa origin/main}; do
    if git rev-parse -q --verify "$ref" >/dev/null 2>&1; then
      VERIFY_BASE=$(git merge-base HEAD "$ref" 2>/dev/null) && break
    fi
  done
  # Deletions count: a branch that only deletes a file can still break the
  # build. Callers that pass paths to a tool filter to files that exist.
  if [ -n "$VERIFY_BASE" ]; then
    VERIFY_CHANGED=$(git -c core.quotePath=false diff --name-only --diff-filter=ACMRD "$VERIFY_BASE" HEAD)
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
      "  $(_verify_docker_hint), then push again."
  fi
  local abs; abs=$(cd "$dir" && pwd)
  local image; image=$(_verify_node_image "$dir")
  local copy="mkdir -p /tmp/a && cp /src/package.json /src/package-lock.json /tmp/a/ && { [ ! -f /src/.npmrc ] || cp /src/.npmrc /tmp/a/; } && cd /tmp/a"
  step "Lockfile sync (linux npm ci, $image${pre:+, in $pre})" docker run --rm --platform linux/amd64 \
    -e NPM_CONFIG_UPDATE_NOTIFIER=false -v "$abs":/src:ro "$image" sh -c "$copy && npm ci --ignore-scripts --no-audit --no-fund $extra >/dev/null"
}

_verify_docker_hint() {
  case "$(uname -s)" in
    Darwin) echo "Start Docker Desktop" ;;
    Linux) echo "Start Docker (for example: sudo systemctl start docker)" ;;
    *) echo "Start Docker" ;;
  esac
}

# _verify_node_image <dir>: the node image matching the Node version CI uses
# (.nvmrc in <dir>, else at the repo root; node:22 when there is none).
_verify_node_image() {
  local f v
  for f in "$1/.nvmrc" .nvmrc; do
    [ -f "$f" ] || continue
    v=$(tr -d ' \r\n' <"$f"); v="${v#v}"
    case "$v" in
      lts/*|lts) echo "node:lts"; return ;;
      [0-9]*) case "$v" in *[!0-9.]*) ;; *) echo "node:$v"; return ;; esac ;;
    esac
  done
  echo "node:22"
}

# Files whose change can affect every test in a folder: dependencies, the
# test runner's or compiler's config, test setup files. CI runs the whole
# suite after such a change, so verify does too.
VERIFY_SUITE_WIDE_RE='^(package(-lock)?\.json|\.nvmrc|tsconfig[^/]*\.json|(vitest|vite|jest|babel)\.config\.[cm]?[jt]s|(vitest|jest)\.setup[^/]*|jest-setup[^/]*|setupTests\.[jt]sx?)$'

# related_tests <vitest|jest> <dir> <source ERE> <test ERE> [exclude ERE] [runner args...]
# Runs the tests related to this branch's changes. EREs match paths relative
# to <dir>. If more than VERIFY_FANOUT_CAP tests relate, runs only the
# nearest ones (changed tests + tests beside changed sources). A change to a
# suite-wide file (VERIFY_SUITE_WIDE_RE) runs the whole suite instead.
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

  local wide
  wide=$(changed_list "^${pre}" | sed "s|^${pre}||" | grep -E -- "$VERIFY_SUITE_WIDE_RE" | head -1 || true)
  if [ -n "$wide" ]; then
    echo "  $wide changed, which can affect every test: running the whole suite."
    if [ "$runner" = "vitest" ]; then
      step "All tests${pre:+ ($dir)}" in_dir "$dir" npx vitest run ${extra[@]+"${extra[@]}"}
    else
      step "All tests${pre:+ ($dir)}" in_dir "$dir" npx jest --ci --no-watchman ${extra[@]+"${extra[@]}"}
    fi
    return 0
  fi

  local changed_in_dir
  changed_in_dir=$(changed_list "^${pre}" | sed "s|^${pre}||" | grep -E -- "$src_re" | grep -vE -- "$exclude_re" \
    | while IFS= read -r f; do [ -e "$dir/$f" ] && echo "$f"; done || true)
  if [ -z "$changed_in_dir" ]; then
    skip "$name" "no source changes"
    return 0
  fi
  local changed_arr; _lines changed_arr "$changed_in_dir"

  local listed rc errf
  errf=$(mktemp)
  if [ "$runner" = "vitest" ]; then
    listed=$(in_dir "$dir" npx vitest list --filesOnly --changed "$VERIFY_BASE" 2>"$errf")
  else
    listed=$(in_dir "$dir" npx jest --no-watchman --listTests --findRelatedTests "${changed_arr[@]}" 2>"$errf")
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
    for f in "${changed_arr[@]}"; do
      if printf '%s' "$f" | grep -qE -- "$test_re"; then
        near="$near
$f"
        continue
      fi
      d=$(dirname "$f"); base=$(basename "$f"); base="${base%.*}"
      near="$near
$( (cd "$dir" && { ls -d "$d"/__tests__/* "$d/$base".test.* "$d/$base".spec.* 2>/dev/null || true; }) )"
    done
    tests=$(printf '%s\n' "$near" | grep -E -- "$test_re" | grep -vE -- "$exclude_re" | sort -u || true)
    echo "  Large fan-out ($count tests): ran the nearest ones. Run npm run verify:full before the PR if this change is risky."
    if [ -z "$tests" ]; then
      skip "$name" "no tests beside the changed files"
      return 0
    fi
    count=$(printf '%s\n' "$tests" | wc -l | tr -d ' ')
  fi
  local test_arr; _lines test_arr "$tests"
  if [ "$runner" = "vitest" ]; then
    step "$name: $count file(s)" in_dir "$dir" npx vitest run ${extra[@]+"${extra[@]}"} "${test_arr[@]}"
  else
    # --runTestsByPath: paths, not regexes (Expo Router folders like (tabs)).
    step "$name: $count file(s)" in_dir "$dir" npx jest --ci --no-watchman --runTestsByPath ${extra[@]+"${extra[@]}"} "${test_arr[@]}"
  fi
}

# ── Owner help articles ─────────────────────────────────────────────────────
# The knowledge base the in-app assistant answers from lives in the restaunax
# repo (restaunax-backend/src/data/help). Each article lists, under `sources`,
# the code it describes, including files in other repos
# ("device-in-store:src/screens/OrdersScreen.tsx"). help_gate stops a push
# that changes such a file until the branch says how the articles were
# handled: a commit message line
#   Help: Restaunax/restaunax#123          (the restaunax PR that updated them)
#   Help: none - <why owners see no change>
# CI also accepts the line in the PR description (HELP_PR_BODY).
#
# Articles come from restaunax's qa branch: RESTAUNAX_HELP_DIR when set (CI),
# else a small cached copy downloaded with this repo's own GitHub access.

HELP_CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/restaunax-verify/restaunax"
HELP_SPARSE_PATH=restaunax-backend/src/data/help

# git for the cache repo only. Inside a git hook, git exports GIT_DIR (and
# friends) for the repo being pushed, and a plain `git -C <cache>` obeys them:
# it would fetch --depth 1 into the pushed repo and make it shallow. So these
# variables are cleared for every command aimed at the cache.
_help_git() {
  env -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE -u GIT_COMMON_DIR \
    -u GIT_OBJECT_DIRECTORY -u GIT_ALTERNATE_OBJECT_DIRECTORIES -u GIT_PREFIX \
    -u GIT_NAMESPACE git "$@"
}

# Prints the articles folder; fails the run when it cannot be had.
_help_articles_dir() {
  if [ -n "${RESTAUNAX_HELP_DIR:-}" ]; then
    [ -d "$RESTAUNAX_HELP_DIR" ] || verify_fail "RESTAUNAX_HELP_DIR=$RESTAUNAX_HELP_DIR does not exist."
    echo "$RESTAUNAX_HELP_DIR"; return 0
  fi
  local origin url
  origin=$(git remote get-url origin 2>/dev/null) || verify_fail "This repo has no origin remote."
  url=$(printf '%s' "$origin" | sed -E 's#[^/:]+$#restaunax.git#')
  export GIT_TERMINAL_PROMPT=0
  if [ -d "$HELP_CACHE_DIR/.git" ]; then
    if _help_git -C "$HELP_CACHE_DIR" fetch -q --depth 1 origin qa >/dev/null 2>&1 \
      && _help_git -C "$HELP_CACHE_DIR" checkout -q --detach FETCH_HEAD >/dev/null 2>&1; then
      :
    else
      echo "  ⚠ Could not refresh the help articles; using the copy from $(_help_git -C "$HELP_CACHE_DIR" log -1 --format=%cd --date=short 2>/dev/null)." >&2
    fi
  else
    mkdir -p "$(dirname "$HELP_CACHE_DIR")"
    if ! _help_git clone -q --depth 1 --filter=blob:none --sparse -b qa "$url" "$HELP_CACHE_DIR" >/dev/null 2>&1 \
      || ! _help_git -C "$HELP_CACHE_DIR" sparse-checkout set "$HELP_SPARSE_PATH" >/dev/null 2>&1; then
      rm -rf "$HELP_CACHE_DIR"
      verify_fail "Could not download the owner help articles from $url (branch qa)." \
        "  This check needs read access to the restaunax repo, with the same GitHub sign-in you push with."
    fi
  fi
  echo "$HELP_CACHE_DIR/$HELP_SPARSE_PATH"
}

# node <script> <articles dir> <repo name> <removed-lines file>  (changed paths on stdin)
# For the articles whose `sources` name this repo, prints
#   S<tab><article><tab><changed file>   a listed source this branch changed
#   L<tab><article><tab><label>          a bold label on a line this branch removed
# Glob and label rules match restaunax's scripts/check-help.ts and
# src/data/help/labelDrift.ts: ** any depth, * and ? within one folder.
_HELP_MATCH_JS='
const fs = require("fs"), path = require("path");
const [dir, repo, removedFile] = process.argv.slice(1);
const changed = fs.readFileSync(0, "utf8").split("\n").filter(Boolean);
const removed = removedFile ? fs.readFileSync(removedFile, "utf8").split("\n").filter(Boolean) : [];
const labelsOf = (body) => {
  const seen = new Set();
  for (const m of body.matchAll(/\*\*([^*\n]+)\*\*/g)) {
    const l = m[1].trim().replace(/[.:,;!?]+$/, "");
    if (l.length < 3 || !/\p{L}/u.test(l) || l.includes("{{")) continue;
    seen.add(l);
  }
  return [...seen];
};
const globRe = (p) => {
  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*" && p[i + 1] === "*") {
      if (p[i + 2] === "/") { re += "(?:.*/)?"; i += 2; } else { re += ".*"; i += 1; }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$");
};
const walk = (d, rel) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  if (e.name.startsWith("_") || e.name.startsWith(".")) return [];
  const r = rel ? rel + "/" + e.name : e.name;
  if (e.isDirectory()) return walk(path.join(d, e.name), r);
  return rel && e.name.endsWith(".md") ? [r] : [];
});
for (const file of walk(dir, "")) {
  const text = fs.readFileSync(path.join(dir, file), "utf8");
  const fm = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!fm) continue;
  const lines = fm[1].split("\n");
  const at = lines.findIndex((l) => /^sources:\s*$/.test(l));
  if (at < 0) continue;
  let listsRepo = false;
  for (const l of lines.slice(at + 1)) {
    const m = /^\s+-\s+(.*)$/.exec(l);
    if (!m) { if (/^\S/.test(l)) break; continue; }
    const src = m[1].replace(/\s+#.*$/, "").trim().replace(/^["\x27]|["\x27]$/g, "");
    const sm = /^([A-Za-z0-9_.-]+):(.+)$/.exec(src);
    if (!sm || sm[1].toLowerCase() !== repo) continue;
    listsRepo = true;
    const re = globRe(sm[2]);
    for (const f of changed) if (f === sm[2] || re.test(f)) console.log("S\t" + file + "\t" + f);
  }
  if (listsRepo && removed.length)
    for (const l of labelsOf(text.slice(fm[0].length)))
      if (removed.some((r) => r.includes(l))) console.log("L\t" + file + "\t" + l);
}
'

# help_settled: the branch's "Help:" line, if any (commit messages + HELP_PR_BODY).
help_settled() {
  { git log --format=%B "$VERIFY_BASE..HEAD" 2>/dev/null; printf '%s\n' "${HELP_PR_BODY:-}"; } \
    | tr -d '\r' \
    | grep -iE '^Help: *(([A-Za-z0-9_.-]+/)?restaunax#[0-9]+|https://github\.com/[A-Za-z0-9_.-]+/restaunax/pull/[0-9]+|none *[-:–—] *[^ ].*)' \
    | head -1 || true
}

HELP_DOC_URL="https://github.com/Restaunax/restaunax/blob/qa/docs/features/HELP_ARTICLES_STAY_CURRENT.md"

# Paths whose text a screen can show (labels): not docs, not tests.
_HELP_LABEL_PATHS=(-- . ':(exclude,glob)**/*.md' ':(exclude,glob)**/*.test.*' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/locales/es/**')

help_gate() {
  local name="Help articles (Ask RestauNax knowledge base)"
  if [ -z "$VERIFY_BASE" ]; then
    skip "$name" "no origin/qa to compare with"
    return 0
  fi
  echo "▶ $name"
  local dir; dir=$(_help_articles_dir) || { printf '%s\n' "$dir"; exit 1; }
  local repo
  repo=$(git remote get-url origin 2>/dev/null | sed -E 's#\.git$##; s#.*[/:]##' | tr 'A-Z' 'a-z')
  local removed_file; removed_file=$(mktemp)
  git -c core.quotePath=false diff -U0 --no-color --no-ext-diff "$VERIFY_BASE" HEAD "${_HELP_LABEL_PATHS[@]}" 2>/dev/null \
    | grep -E '^-' | grep -vE '^---' | cut -c2- >"$removed_file" || true
  local out
  out=$(printf '%s\n' "$VERIFY_CHANGED" | node -e "$_HELP_MATCH_JS" "$dir" "$repo" "$removed_file") \
    || { rm -f "$removed_file"; verify_fail "Could not read the help articles in $dir."; }
  rm -f "$removed_file"

  # Why each article is flagged: "<article>\t<reason>".
  local _T; _T=$(printf '\t')
  local reasons="" kind art what
  while IFS="$_T" read -r kind art what; do
    [ -z "$kind" ] && continue
    if [ "$kind" = "S" ]; then
      reasons="$reasons$art$_T$what changed"$'\n'
    elif ! git grep -F -q -I -e "$what" HEAD "${_HELP_LABEL_PATHS[@]}" 2>/dev/null; then
      reasons="$reasons$art${_T}label \"$what\" no longer appears in this repo's code"$'\n'
    fi
  done <<_VERIFY_HELP_OUT
$out
_VERIFY_HELP_OUT

  if [ -z "$reasons" ]; then
    echo "✓ $name: no article describes what this branch changed"
    return 0
  fi
  local articles; articles=$(printf '%s' "$reasons" | cut -f1 | sort -u)
  local n; n=$(printf '%s\n' "$articles" | wc -l | tr -d ' ')
  local settled; settled=$(help_settled)
  if [ -n "$settled" ]; then
    echo "✓ $name: $n article(s) describe what this branch changed; settled by \"$settled\""
    return 0
  fi
  echo "✗ $name"
  echo "  Restaurant owners ask the in-app assistant (Ask RestauNax / Sizzle) how to do things."
  echo "  It answers from help articles kept in the restaunax repo and loaded into the database"
  echo "  on every deploy. These $n article(s) describe what this branch changed, so they may now"
  echo "  give owners wrong steps:"
  local a
  while IFS= read -r a; do
    echo "    $a"
    printf '%s' "$reasons" | awk -F'\t' -v a="$a" '$1==a {print "        " $2}' | head -5
  done <<_VERIFY_ARTICLES
$articles
_VERIFY_ARTICLES
  echo ""
  echo "  What to do (the articles live in restaunax, so this takes a restaunax PR):"
  echo "  1. If owners will see a difference (a button, label, place or step): open Claude Code in"
  echo "     your restaunax checkout and run   /update-help --from $(pwd)"
  echo "     It updates the articles and opens a restaunax PR. Then record that PR here:"
  echo "       git commit --allow-empty -m \"docs: help articles updated\" -m \"Help: Restaunax/restaunax#<number>\""
  echo "  2. If owners will see no difference, record why instead:"
  echo "       git commit --allow-empty -m \"docs: no help change\" -m \"Help: none - <why>\""
  echo "  Then push again. A \"Help:\" line in the PR description works for GitHub's check too."
  echo "  How this works: $HELP_DOC_URL"
  exit 1
}

# A reminder, never a failure: see scripts/verify/release-notes.sh.
release_hint() {
  [ -n "$VERIFY_BASE" ] && [ -f scripts/verify/release-notes.sh ] || return 0
  bash scripts/verify/release-notes.sh hint || true
}

verify_done() {
  release_hint
  echo "✓ verify passed ($VERIFY_MODE, $(( $(_verify_now) - VERIFY_T0 ))s)"
}
