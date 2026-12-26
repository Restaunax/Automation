#!/usr/bin/env bash
# Synced from restaunax: edit scripts/verify/release-notes.sh there, then copy
# it to every repo.
#
# Reminds whoever ships a change (a person or an AI agent) about the manual
# steps production will need: scripts to run, keys to set, store builds to
# submit. Those steps go in a release note, docs/releases/notes/*.md, in the
# same PR as the code. How it works: docs/releases/README.md.
# It never blocks a push or a PR.
#
#   release-notes.sh new <slug>            create today's note from the template
#   release-notes.sh hint                  reminder for this branch (pre-push)
#   release-notes.sh comment               the same as a PR comment
#   release-notes.sh post                  write that comment on the PR (CI)
#   release-notes.sh scan <base> <head>    list what may need a manual step
#   release-notes.sh notes <base> <head>   list the notes in <head>, not in <base>
#
# bash 3.2 compatible (macOS default).

NOTES_DIR=docs/releases/notes
RN_DOC=https://github.com/Restaunax/restaunax/blob/qa/docs/releases/README.md
# Not shipped code: docs, tests, generated files.
RN_CODE=(-- . ':(exclude,glob)**/*.md' ':(exclude,glob)**/*.test.*' ':(exclude,glob)**/*.spec.*'
  ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/node_modules/**'
  ':(exclude,glob)**/package-lock.json' ':(exclude,glob)scripts/verify/**'
  ':(exclude,glob)**/vitest*.config.*' ':(exclude,glob)**/scripts/training-video/**')

_rn_files() { git -c core.quotePath=false diff --no-renames --name-only "--diff-filter=$1" "$2" "$3"; }

# rn_notes <base> <head>
rn_notes() { _rn_files A "$1" "$2" | grep -E "^$NOTES_DIR/[^/]+\.md$" || true; }

# rn_scan <base> <head>: one "- ..." line per thing that may need a step.
# Clues only: many steps (a switch in HQ, a partner's approval) leave no trace
# in the code, and a clue may turn out to need nothing.
rn_scan() {
  local base="$1" head="$2" added changed diff f name
  added=$(_rn_files A "$base" "$head")
  changed=$(_rn_files AM "$base" "$head")
  diff=$(git diff --no-renames --no-color --no-ext-diff -U0 "$base" "$head" "${RN_CODE[@]}" | grep -E '^\+' | grep -vE '^\+\+\+ ')

  printf '%s\n' "$added" | grep -E '(^|/)prisma/scripts/[^/]+\.(ts|js|sql)$|(^|/)scripts/(.*/)?backfill[^/]*$' \
    | while IFS= read -r f; do echo "- New script \`$f\`: does someone have to run it on production?"; done

  # Env variables of deployed code. Tools (scripts/) and the test repo have none.
  git cat-file -e "$head:playwright.config.ts" 2>/dev/null || {
    git diff --no-renames --no-color --no-ext-diff -U0 "$base" "$head" "${RN_CODE[@]}" ':(exclude,glob)**/scripts/**' \
      | grep -E '^\+' | grep -oE '(process\.env|import\.meta\.env)\.[A-Z][A-Z0-9_]+' | sed -E 's/.*\.//'
    git diff --no-renames --no-color --no-ext-diff -U0 "$base" "$head" -- '*.env.example' '.env.example' \
      | grep -oE '^\+#? ?[A-Z][A-Z0-9_]+=' | tr -d '+# ='
  } | sort -u | while IFS= read -r name; do
    case "$name" in "" | PORT | NODE_ENV | CI) continue ;; esac
    git grep -qwF -e "$name" "$base" "${RN_CODE[@]}" 2>/dev/null && continue
    echo "- New environment variable \`$name\`: does production need a value, and before the deploy?"
  done

  printf '%s\n' "$added" | grep -E '(^|/)prisma/migrations/[^/]+/migration\.sql$' | while IFS= read -r f; do
    git show "$head:$f" 2>/dev/null | grep -qiE 'CONCURRENTLY|by hand|manually' \
      && echo "- Migration \`$(basename "$(dirname "$f")")\` mentions a step by hand: is there one for production?"
  done

  git diff --no-renames --no-color --no-ext-diff -U0 "$base" "$head" -- ':(glob)**/*[wW]ebhook*.ts' ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/*.test.ts' \
    | grep -oE '^\+ *case "[a-z_]+\.[a-z_.]+"' | grep -oE '"[^"]+"' | tr -d '"' | sort -u \
    | while IFS= read -r name; do
      git grep -qF -e "\"$name\"" "$base" -- ':(glob)**/*[wW]ebhook*.ts' ':(exclude,glob)**/__tests__/**' 2>/dev/null && continue
      echo "- New webhook event \`$name\`: is the production webhook subscribed to it?"
    done

  if printf '%s\n' "$changed" | grep -qE '^(native-fingerprint\.json|NATIVE_CHANGES\.md|eas\.json)$' \
    || printf '%s\n' "$diff" | grep -qE '^\+ *"?runtimeVersion"?:'; then
    echo "- Native app change: does it need a store build, and a feature gate to turn on after approval?"
  elif printf '%s\n' "$changed" | grep -qE '^src/native/capabilities\.ts$'; then
    echo "- App capability change: is there a feature gate to turn on after store approval?"
  fi

  printf '%s\n' "$changed" | grep -E '(^|/)(docker-compose[^/]*\.ya?ml|crontab[^/]*)$|^docs/infrastructure/.*\.(sh|service|timer|ya?ml)$' \
    | while IFS= read -r f; do echo "- Server file \`$f\` changed: does someone have to update the production server?"; done
  return 0
}

# rn_settled <base> <head>: the branch's "Release: none - why" line, if any.
rn_settled() {
  { git log --format=%B "$1..$2" 2>/dev/null; printf '%s\n' "${RELEASE_PR_BODY:-}"; } \
    | tr -d '\r' | grep -iE '^Release: *none *[-:–—] *[^ ].*' | head -1 || true
}

# The branch this one was cut from: whichever of qa and main it is closest to
# (a hotfix twin comes from main).
_rn_branch_base() {
  local ref n best="" best_n=""
  for ref in ${VERIFY_BASE_REF:-origin/qa origin/main}; do
    git rev-parse -q --verify "$ref" >/dev/null 2>&1 || continue
    n=$(git rev-list --count "$ref..HEAD")
    if [ -z "$best_n" ] || [ "$n" -lt "$best_n" ]; then best="$ref"; best_n="$n"; fi
  done
  [ -n "$best" ] && git merge-base "$best" HEAD
}

rn_hint() {
  local base notes found settled
  base=$(_rn_branch_base) || return 0
  [ -z "$base" ] && return 0
  notes=$(rn_notes "$base" HEAD)
  if [ -n "$notes" ]; then
    echo "✓ Release note: $(printf '%s' "$notes" | tr '\n' ' ')"
    return 0
  fi
  settled=$(rn_settled "$base" HEAD)
  if [ -n "$settled" ]; then echo "✓ Release note: \"$settled\""; return 0; fi
  found=$(rn_scan "$base" HEAD)
  if [ -z "$found" ]; then
    echo "– Release note: none on this branch. If production needs a manual step for this change"
    echo "  (a switch in HQ, a key, an approval, a deploy order), add one: bash scripts/verify/release-notes.sh new <slug>"
    return 0
  fi
  echo "⚠ This change may need a manual step when it goes to production, and it has no release note:"
  printf '%s\n' "$found" | sed 's/^/    /'
  echo "  The push continues. Before you open the PR (AI agents: do this now, don't leave it to the user):"
  echo "  - Production needs a step: bash scripts/verify/release-notes.sh new <slug>, fill it in, commit, push."
  echo "  - Nothing to do: put a line in the PR description, \"Release: none - <why>\"."
  echo "  How this works: docs/releases/README.md"
}

# Markdown for the PR comment; prints nothing when there is nothing to say.
rn_comment() {
  local base head=HEAD target="${RELEASE_BASE_BRANCH:-qa}" notes found settled f title
  base=$(git merge-base "origin/$target" HEAD) || return 0
  notes=$(rn_notes "$base" "$head")
  found=$(rn_scan "$base" "$head")
  settled=$(rn_settled "$base" "$head")
  if [ "$target" = "main" ]; then
    [ -z "$notes" ] && { [ -z "$found" ] || [ -n "$settled" ]; } && return 0
    echo "### Going to production"
    echo ""
    if [ -n "$notes" ]; then
      echo "Merging this deploys it. These notes have steps for before and after. Has each \"Before\" step been done?"
      echo ""
      printf '%s\n' "$notes" | while IFS= read -r f; do
        title=$(git show "$head:$f" | sed -n 's/^# //p' | head -1)
        echo "- [ ] **${title:-$f}** (\`$f\`)"
      done
      echo ""
    fi
    if [ -n "$found" ]; then
      echo "Found in the code. Check that each is covered:"
      echo ""
      printf '%s\n' "$found" | head -60
      echo ""
    fi
    echo "Full release: run \`/release\` in Claude Code in the \`restaunax\` repo. [How releases work]($RN_DOC)"
    return 0
  fi
  [ -n "$notes" ] || [ -n "$settled" ] || [ -z "$found" ] && return 0
  echo "### Does production need a manual step for this?"
  echo ""
  echo "This PR has no release note, and the code suggests there may be something to do when it goes live:"
  echo ""
  printf '%s\n' "$found" | head -40
  echo ""
  echo "- **Yes:** run \`bash scripts/verify/release-notes.sh new <slug>\`, fill in the note and push it to this PR."
  echo "- **No:** add a line to the PR description: \`Release: none - <why>\`"
  echo ""
  echo "This is a reminder and doesn't block the merge. [How release notes work]($RN_DOC)"
}

# Keep one comment on the PR up to date (CI only: needs gh, GH_TOKEN, PR).
rn_post() {
  local marker='<!-- release-note-reminder -->' body id
  body=$(rn_comment)
  id=$(gh api "repos/$GITHUB_REPOSITORY/issues/$PR/comments" --paginate \
    --jq ".[] | select(.body | startswith(\"$marker\")) | .id" | head -1)
  if [ -z "$body" ]; then
    [ -z "$id" ] && return 0
    body="Release note: nothing left to do here."
  fi
  body="$marker
$body"
  if [ -n "$id" ]; then
    gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -f body="$body" >/dev/null
  else
    gh api "repos/$GITHUB_REPOSITORY/issues/$PR/comments" -f body="$body" >/dev/null
  fi
}

rn_new() {
  local slug file
  slug=$(printf '%s' "${1:-}" | tr 'A-Z ' 'a-z-' | tr -cd 'a-z0-9-')
  [ -z "$slug" ] && { echo "Usage: bash scripts/verify/release-notes.sh new <slug>   (for example: promo-email-spacing)" >&2; return 1; }
  file="$NOTES_DIR/$(date +%F)-$slug.md"
  [ -e "$file" ] && { echo "$file already exists." >&2; return 1; }
  mkdir -p "$NOTES_DIR"
  cat >"$file" <<'NOTE'
# What changed, in a few words

PRs: this one, plus any in other repos that must ship with it
Deploy order: only if it matters, for example "backend before the POS update"

Delete the sections that don't apply.

## Before the deploy

- [ ] Exact command, setting or key name (never its value). Where to do it. Good: what you see when it worked.

## After the deploy

- [ ] Exact command, dry run first. Where to run it. Good: what you see when it worked.

## Waits for something

- [ ] For example: when both stores approve version X, turn on gate Y in Admin → App versions.

## If it goes wrong

How to turn it off or go back.
NOTE
  echo "Created $file"
}

case "${1:-}" in
  new) shift; cd "$(git rev-parse --show-toplevel)" && rn_new "$@" ;;
  hint) cd "$(git rev-parse --show-toplevel)" && rn_hint ;;
  comment) cd "$(git rev-parse --show-toplevel)" && rn_comment ;;
  post) cd "$(git rev-parse --show-toplevel)" && rn_post ;;
  scan) rn_scan "$2" "$3" ;;
  notes) rn_notes "$2" "$3" ;;
  *) sed -n '5,18s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
