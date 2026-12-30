# Workflow board

A read-only web page of the T3 Code workflows that build specs: each spec, its tickets by stage, and links to the
tickets, pull requests, T3 Code threads and Claude cloud sessions.

- `src/t3.ts` reads T3 Code's database (`~/.t3/userdata/statev2.sqlite`), opened read-only.
- `src/model.ts` turns its rows into specs, tickets, stages and agents. Stages come from step names in
  `~/.t3/workflows/implement.ts` and `ecos-implement.ts`; a new step name belongs in `stageOfStep`. An unknown one
  shows as itself.
- `src/github.ts` reads issue titles and pull request checks through `gh`.
- `public/` is the page, with no build step. It asks `/api/state` every 4 seconds.

The database is T3 Code's own and undocumented, so an update can change it.

`npm test` runs the tests, and `npm start` serves http://127.0.0.1:4747 (`PORT`, `T3_FOLDER` and `T3_PORT` change the
defaults). It runs as the user service `workflow-board`, and Tailscale serves it to the tailnet:

    systemctl --user link ~/code/workflow-board/workflow-board.service
    systemctl --user enable --now workflow-board
    tailscale serve --bg --https=4747 4747

After a change to `src/`: `systemctl --user restart workflow-board`. Its log: `journalctl --user -u workflow-board`.
