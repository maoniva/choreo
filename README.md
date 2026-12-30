# Choreo

A web page of the T3 Code workflows that build specs: each spec, its tickets by stage, links to the tickets, pull
requests, T3 Code threads and Claude cloud sessions, the questions for the owner, and the messages and
files that agents post. What the owner answers or writes goes to the orchestrator: the thread that hears from the run.

## Commands

`~/.local/bin/choreo` links to `bin/choreo`. It exits 1 on wrong input, and `follow` exits 3 when nothing is live.

`choreo --help` lists the JSON fields of `post` and `attach`.

- `choreo post` posts a message or a question. A question is not waited for, unless its `waits` names a run that is.
- `choreo attach` puts files or links on a ticket or a spec, apart from the messages.
- `choreo questions [<spec>]` lists what is open, and `choreo answer <key> --choice <label>` stores an answer the owner
  gave in chat, which it sends to nobody.
- `choreo follow <spec> --thread <thread>` makes a thread the one that hears from the spec's live run. The workflows
  look it up in `threads.json`, by the `notify` thread the run began with, so every run with that thread follows.

## Files

- `src/t3.ts` reads T3 Code's database (`~/.t3/userdata/statev2.sqlite`), opened read-only.
- `src/store.ts` keeps posts, artifacts, replies and `threads.json` in `~/.local/share/choreo`, which only the owner can read.
  Install links are secret: they belong in a post, which only the owner can open, and never in logs, git or on GitHub.
- `src/answer.ts` is all that the page writes to T3 Code: answers and replies with `t3 thread send`, and with
  `t3 workflow signal` the answer to a run's own question. It takes only same-origin JSON. It holds a message back while
  the thread waits on a question of its own, since T3 Code would take the message as the answer.
- `src/steer.ts` then moves the message into the turn the agent is in, as "Send now" does, with a token of two minutes over the
  socket of T3's own page. T3 has the message by then: if this fails, the log says so and the agent reads it in its next turn.
- `src/feed.ts` decides what shows. A run's own question shows only when its orchestrator has not posted it within 15
  minutes, or has not passed the answer on within 15 minutes, or when no thread hears from the run.
- `src/artifact.ts` tells a file's type from its content, and `src/media.ts` serves it by id. HTML and SVG are
  sandboxed without this page's origin, so they cannot reach the answers.
- `src/model.ts` turns its rows into specs, tickets, stages and agents. Stages come from step names in
  `~/.t3/workflows/implement.ts` and `ecos-implement.ts`; a new step name belongs in `stageOfStep`. An unknown one
  shows as itself.
- `src/github.ts` reads issue titles and pull request checks through `gh`.
- `src/details.ts` reads an issue's description and a pull request, once a pane shows them. For Linear it needs a read-only API key
  for each workspace, in `~/.local/share/choreo/linear-keys/<workspace>`, mode 600, where `<workspace>` is as in
  `linear.app/<workspace>/issue/…`. A new key needs no restart.
- `src/activity.ts` reads what happened on a spec back from T3's steps: each change of a ticket's stage with what
  brought it about (review findings, what a fix answered, which checks failed).
- `src/apps.ts` gives out the Mac and iPhone apps, which show this same page (`src-tauri/`, `tools/app.ts`, `docs/app.md`).
- `src/timeline.ts` puts that on one line, and each ticket's agents and merges (`src/merges.ts`) on a line of its own beside it, for the Timeline tab.
- `src/thread.ts` turns one thread into the rows that the page shows, by T3 Code's own rules for what to fold and group. `src/t3-tools.ts` has what
  T3 Code calls its own tools, and `src/pictures.ts` serves the pictures that a thread names. Only threads of the board are read: a workflow's agents,
  the thread that hears from a run, and those that either started. To write in one, the page links to T3 Code.
- `src/lanes.ts` says where those lines are drawn, and cuts the quietest ones between their dots where too many go on at once.
- `web/` is the page: React, TypeScript and shadcn's default theme (`components.json`), built by Vite into `dist/`,
  which the service serves. `web/src/components/ui` is shadcn's own code; add to it with `npx shadcn add <name>`.
  In a browser a spec's page scrolls as a whole, so that Safari shrinks its bar, and nothing
  of ours follows the keyboard: Safari moves the message box itself. In the iPhone app a part of the page scrolls below
  the header and `lib/keyboard.ts` follows the keyboard (`docs/app.md`); `scroller()` in `lib/screen.ts` is whichever scrolls.
  On a wide screen a spec's page does not scroll: its tabs are in a dock (`components/dock.tsx`, on `react-resizable-panels`), where each can be
  dragged beside, above or below another, and each panel scrolls by itself. The browser keeps the arrangement (`lib/layout.ts`), one for all specs.
  Cmd or Ctrl with ` goes to the next group of tabs, and with Shift and [ or ] through the tabs of one.
  On a phone the sidebar is a page of its own under the others, and a swipe to the right goes back to it (`lib/swipe.ts`).
  `lib/live.tsx` asks `/api/state` every 4 seconds. The page allows no inline scripts or styles.

The database is T3 Code's own and undocumented, so an update can change it.

`npm test` runs the tests, on a stand-in for T3's database and command. Never test on a real question.
`npm start` serves http://127.0.0.1:4747 (`PORT`, `T3_FOLDER`,
`CHOREO_FOLDER`, `T3_CLI` and `GH_CLI` change the defaults). It runs as the user service `choreo`, and Tailscale serves it to the tailnet:

    systemctl --user link ~/code/choreo/choreo.service
    systemctl --user enable --now choreo
    tailscale serve --bg --https=4747 4747

`npm run dev` shows the page as you change it, over the running service. After a change to `web/`: `npm run build`.
`npm run check` checks types, builds and tests, and GitHub runs it for `main` and every pull request. After a change to `src/`: `systemctl --user restart choreo`. Its log: `journalctl --user -u choreo`.
