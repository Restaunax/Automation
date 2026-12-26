# Agent instructions

Read CLAUDE.md in this repository for the full project instructions.

<!-- push-gate:begin -->

## Before you push (people and AI agents)

- Run `npm run verify` before every `git push` and `gh pr create`, and fix what it reports. The pre-push hook runs it anyway; running it first just saves a failed push. It runs the same checks CI runs, scoped to what this branch changed.
- Run `npm run verify:full` (everything CI runs) for changes to payments, auth, migrations, or wide refactors. `VERIFY_FULL=1 git push` does the same through the hook.
- In a fresh clone or worktree, run `npm ci` first: the install is what turns the hooks on for that clone. In a worktree without `node_modules` the hooks stop the commit or push.
- The pre-push check fails while files are uncommitted (a push carries only commits, and verify checks the files on disk). Commit, or `git stash push -u` first.
- Never use `git push --no-verify` or `HELP_OK=1` unless the human said so for that push. CI still runs everything, but a red PR is what this gate exists to prevent.
- It can take several minutes: give the command a 10-minute timeout, or run it in the background.
- Docker must be running when a push changes `package.json` or `package-lock.json`: the lockfile is checked with a Linux `npm ci`, the way CI installs.
- Push only the checked-out branch (the hook stops a push of any other branch, since it can't check it).
- Adding or changing a CI step means changing `scripts/verify.sh` in the same PR, so the local check and CI stay the same. `scripts/verify/lib.sh`, `scripts/verify/release-notes.sh` and `.github/workflows/help-gate.yml` are synced from the ecosystem tools; don't edit them in one repo.

### Help articles: why a push can ask about them

Restaurant owners ask the in-app assistant (Ask RestauNax / Sizzle) how to do things. It answers from help articles in the `restaunax` repo (`restaunax-backend/src/data/help/`), loaded into the database on every deploy. Each article lists the code it describes in `sources`, including files in this and other repos. So when a branch changes one of those files, or renames or removes a label an article quotes in bold, the push stops: otherwise the assistant would keep telling owners to tap a button that has moved.

- **In `restaunax`:** update the article in the same PR (Claude Code: `/update-help`). If owners see no difference, a help code owner adds the `help-ok` label.
- **In the app repos (POS, Owner app, Staff app, websites, customer app, menu TV):** the articles live in `restaunax`, so the update is a small second PR there. That's why working on the POS or an app can open a `restaunax` PR. In Claude Code in the `restaunax` checkout, run `/update-help --from <this repo's path>`. Then record it on this branch with a commit whose message has the line `Help: Restaunax/restaunax#<number>`. If owners see no difference, the line is `Help: none - <why>` instead. Never write `Help: none` to get past the check when the change is visible to owners.
- Full explanation, commands and the coverage report: `docs/features/HELP_ARTICLES_STAY_CURRENT.md` in `restaunax` (https://github.com/Restaunax/restaunax/blob/qa/docs/features/HELP_ARTICLES_STAY_CURRENT.md).

### Going to production: write the manual steps down now

A release can come months after the code. So in every PR, ask: **when this reaches production, does anybody have to do anything besides merging it?** Run a script, set a key, add a webhook event, change something in Stripe, Google, Meta or Apple, turn on a switch in HQ, submit a store build, update a server file, or deploy the repos in a certain order.

- **Yes:** add a release note to the same PR: `bash scripts/verify/release-notes.sh new <slug>`, then fill in `docs/releases/notes/<date>-<slug>.md` with exact commands and how to see that each worked. AI agents: write it yourself before opening the PR; telling the user in chat is not enough, because nobody will find it at release time.
- **No:** nothing to write. If the push or the PR comment asks anyway, add `Release: none - <why>` to the PR description.
- **Hotfix with twin PRs:** put the same note in both PRs, and do its steps the day it goes to `main`.
- **Preparing a release** ("let's get ready for production"): run `/release` in the `restaunax` repo. It collects the notes of every repo, and the full Automation suite must be green on QA before any PR into `main`.
- The reminder never blocks. Rules: `docs/releases/README.md`; the full process is in `restaunax` (https://github.com/Restaunax/restaunax/blob/qa/docs/releases/README.md).

<!-- push-gate:end -->
