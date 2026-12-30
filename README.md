# Choreo

A web page of the T3 Code workflows that build specs: each spec, its tickets by stage, links to the tickets, pull
requests, T3 Code threads and Claude cloud sessions, the questions that wait for the owner, and the builds and
screenshots that agents post.

## Commands

`~/.local/bin/choreo` links to `bin/choreo`. It exits 1 on wrong input, and `follow` exits 3 when nothing is live.

- `choreo post` reads one JSON object from stdin. `key`, `project` (`notebook` or `ecos`), `kind` (`build`, `pictures`
  or `note`) and `title` are required, and `whatsNew` and `whatToTry` for a build. `spec`, `ticket`, `run`, `links`
  (`label`, `url`) and `pictures` (`path`, `caption`) are optional. The same key replaces the earlier post. A `run`
  alone finds the spec and the ticket.
- `choreo follow <spec> --thread <thread>` makes a thread the one that hears from the spec's live run. The workflows
  look it up in `threads.json`, by the `notify` thread the run began with, so every run with that thread follows.

## Files

- `src/t3.ts` reads T3 Code's database (`~/.t3/userdata/statev2.sqlite`), opened read-only.
- `src/store.ts` keeps posts, pictures and `threads.json` in `~/.local/share/choreo`, which only the owner can read.
  Install links are secret: keep them out of messages, logs and git.
- `src/answer.ts` answers a question with `t3 workflow signal`, the one thing the page writes to T3 Code. It takes
  only same-origin JSON, for a question that is still open, with one of its options.
- `src/model.ts` turns its rows into specs, tickets, stages and agents. Stages come from step names in
  `~/.t3/workflows/implement.ts` and `ecos-implement.ts`; a new step name belongs in `stageOfStep`. An unknown one
  shows as itself.
- `src/github.ts` reads issue titles and pull request checks through `gh`.
- `public/` is the page, with no build step. It asks `/api/state` every 4 seconds.

The database is T3 Code's own and undocumented, so an update can change it.

`npm test` runs the tests, on a stand-in for T3's database and command. Never test on a real question.
`npm start` serves http://127.0.0.1:4747 (`PORT`, `T3_FOLDER`, `T3_PORT`,
`CHOREO_FOLDER`, `T3_CLI` and `GH_CLI` change the defaults). It runs as the user service `choreo`, and Tailscale serves it to the tailnet:

    systemctl --user link ~/code/choreo/choreo.service
    systemctl --user enable --now choreo
    tailscale serve --bg --https=4747 4747

After a change to `src/`: `systemctl --user restart choreo`. Its log: `journalctl --user -u choreo`.
