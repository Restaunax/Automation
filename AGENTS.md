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
- Adding or changing a CI step means changing `scripts/verify.sh` in the same PR, so the local check and CI stay the same. `scripts/verify/lib.sh` is synced from the ecosystem tools; don't edit it in one repo.

<!-- push-gate:end -->
