# Upstream record

TRON AI is a rebranded derivative of **OpenUltron**.

| | |
|---|---|
| Upstream repository | https://github.com/codeWithNitish01/OpenUltron |
| Upstream branch | `main` |
| Upstream commit imported | `3ba3c5e3034e8c1ba045b5493a69588c44396185` (2026-12-26) |
| Upstream licence | Apache-2.0 (`LICENSE`, `NOTICE` kept verbatim below the TRON AI notice) |
| Imported into | branch `openultron-rebrand` of https://github.com/sufiyan-sabeel/Tron-AI |
| Full upstream history | preserved (191 commits) — the branch is a direct continuation of upstream `main` |

## How the branch relates to upstream

`openultron-rebrand` starts at upstream `main` (`3ba3c5e`) and adds TRON AI commits on top, so
`git log` shows the whole upstream history followed by the TRON AI changes. To see only the TRON AI work:

```bash
git log --oneline 3ba3c5e..openultron-rebrand
```

To pull new upstream changes later:

```bash
git remote add upstream https://github.com/codeWithNitish01/OpenUltron.git   # once
git fetch upstream main
git log --oneline openultron-rebrand..upstream/main     # what is new upstream
```

## Branches in the TRON AI repository

| Branch | Content |
|---|---|
| `main` | the previous standalone TRON AI app (0.1.x–0.3.0) — archived, untouched |
| `archive/standalone-app` | same as `main` — the archive the migration plan asked for |
| `openultron-rebrand` | OpenUltron source rebranded as TRON AI (this work) |
| tag `v0.3.0` + release | previous app's release — not modified |
