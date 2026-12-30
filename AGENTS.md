# Choreo

A web app for following and steering T3 Code workflow runs. `README.md` says how it is built, run and checked.

## Rules

- **The repository is public**, with every commit in it. No names of machines or tailnets, keys, install links or device ids in code, tests,
  messages, issues or pull requests. `tools/precheck.sh` looks for them; run it before each push.
- **Test on stand-ins only** (`test/fixture.ts`, `test/browser/stand-in.ts`). Never write to a real T3 thread, answer a real question, or work in the
  running Choreo's folder, `~/.local/share/choreo`.
- Use the words of `GLOSSARY.md`.

## How work moves

- All of it goes through a pull request; nothing is pushed to `main`. Work in a worktree of your own, since others work in this checkout.
- A small change that the owner asked for in a thread: once its checks pass, merge it and run `tools/deploy.sh live`. Ask first when it is
  large, risky, or not quite what was asked.
- Something larger is a spec with tickets, built by `choreo-implement-spec` (README, "Its own workflow"). The owner says when it goes into `main`.

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues on `maoniva/choreo`, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` at the repo root and decisions in `docs/adr/`. See `docs/agents/domain.md`.
