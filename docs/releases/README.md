# Release notes

What somebody must do by hand when a change in this repo reaches production: run a script, set a key,
submit a store build, turn on a switch. It is written **in the same PR as the code**, because the release
can come months later. You need only this repo.

```bash
bash scripts/verify/release-notes.sh new <slug>
```

Fill in the file it creates in `docs/releases/notes/`: exact commands, what you see when each worked, and
the PRs in other repos it depends on. Never a secret value.

- **Nothing to do by hand?** Write nothing. If the reminder asks anyway, put `Release: none - <why>` in the
  PR description.
- **Hotfix with twin PRs?** Put the same note in both, and do its steps the day it goes to `main`.
- **Don't edit a note that is already on `main`.** It is done. Write a new one.

A note that is on `qa` and not on `main` is waiting for the next release. The `/release` command in the
`restaunax` repo collects the notes of every repo into one checklist. The full process, the deploy order and
hotfixes: https://github.com/Restaunax/restaunax/blob/qa/docs/releases/README.md
