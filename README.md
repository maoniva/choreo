# Choreo

A web page for starting projects and for following the T3 Code workflows that build specs: each spec, its tickets by stage, links to the tickets, pull
requests, T3 Code threads and Claude cloud sessions, the questions for the owner, and the messages and
files that agents post. What the owner answers or writes on a spec goes to the orchestrator: the thread that hears from the run. What they
write in a project without a run goes to its lead thread, which the first message starts.

## Commands

`~/.local/bin/choreo` links to `bin/choreo`. It exits 1 on wrong input, and `follow` exits 3 when nothing is live.

`choreo --help` lists the JSON fields of `post` and `attach`.

- `choreo post` posts a message or a question. A question is not waited for, unless its `waits` names a run that is.
- `choreo attach` puts files or links on a ticket or a spec, apart from the messages.
- `choreo questions [<spec>]` lists what is open, and `choreo answer <key> --choice <label>` stores an answer the owner
  gave in chat, which it sends to nobody. Where a number or a key is in more than one workspace, these and `follow` ask which is
  meant: `choreo/12` for a spec, `--workspace choreo` for a key.
- `choreo follow <spec> --thread <thread>` makes a thread the one that hears from the spec's live run. The workflows
  look it up in `threads.json`, by the `notify` thread the run began with, so every run with that thread follows.
- `choreo notes [<project>]` prints the owner's notes on a project as Markdown. A project is named by its id or its spec. Without a name it is the
  one whose lead thread the command runs in, which T3 Code says in `T3CODE_THREAD_ID`. Where several fit it takes the only one that is not done, or else lists them and exits 1.
- `choreo doctor` tells whether Choreo can read this T3 Code, as after an update of it: it prepares every query, names those that fail, and
  shows none of what is in the database.

## Files

- `src/workspaces.ts` is the one list of workspaces: name, tracker, the exact names of the workflows, how an issue is checked, labelled and linked, and
  the folder, in which the threads of its projects are started. Everything else asks it, the page too, so a new workspace is one more row. A run of a workflow that is not in it is not shown.
- `src/server.ts` makes the server from the runner, the store and GitHub, and listens only when it is run. Each request goes through the checks of
  `src/guard.ts` first, and then to the one list in `src/routes.ts`. `src/board.ts` has what the page reads there, and `src/page.ts` the page's own files.
  The state has the posts and replies only of the specs that go on, with the few posts of others that these need: the one that a reply names, and a question with the same key. Of one that is over it says when each post was made, for the unread marks, and the page gets the
  posts from the state of that spec alone, once it is open.
- `src/cli.ts` is the `choreo` command. It reads and writes the same folder as the server, and works while that is stopped.
- `src/shared.ts` has the types of what the server tells the page, and what both keep to: the longest title and message, and what an answer comes to (`answerTo`). The page imports no other file of the server.
- `src/problems.ts` logs what goes wrong with a request, and with what the server does by itself: once until it went well or something else is wrong
  with it. Only a reply whose delivery goes wrong in Choreo itself is logged each time; `src/delivery.ts` does the same for an answer.
- `src/runner/` has all that knows T3 Code's database, folder, command, socket, tools and attachments. Choreo reads and writes through the interface
  in `runner.ts`, which gives runs and steps as T3's own rows. `t3.ts` reads the database
  (`~/.t3/userdata/statev2.sqlite`), read-only. It opens it when it is first needed, and again after a failure or when another file is in its place. `folder.ts` says where T3's folder is, and `command.ts` runs its command.
- `src/projects.ts` keeps the projects in `choreo.sqlite`, in Choreo's folder: workspace, title, lead thread, the spec it builds or none, and when it was
  made and done. A spec gets its project once a run is of it or a chain names it as next, and later runs are the same one's. That is the project
  without a spec that the owner made and whose lead thread the run tells, which keeps its id, notes, thread and a title of the owner's. Where there is none, as for a second spec from the same
  thread or for tickets that were started without a spec, a new one is made, with the spec's name in addresses (`notebook-940`) as its id. They are kept as their runs are each time the state is read, which the server does each minute also while no
  page is open. One whose spec is in no run any more is marked as gone and shows nowhere, unless T3 Code has no runs at all. One that the owner made or wrote notes in
  is without a spec again instead, and still shows. The next spec that the thread of one the owner made starts is then its own, as after a chain that was cancelled before its first. No two projects are
  ever made one: where a chain begins with a spec that has a project already, each of its specs has its own, and the one of the chain's thread stays without. While the file cannot be read, posts, replies and answers
  go on without it, and the page says what is wrong. A change of the tables goes at the end of `CHANGES` and only adds, since a deploy that goes back
  leaves the file to the version before. The state has all of them. One without a spec is made on the page, which gives it its id, so that asking twice makes one. Its title is
  empty until it gets one, and the page then says "New project". It can be deleted as long as it has no thread and none is
  being started. The file also says whether the owner gave a title or it came from the first message.
  The owner can give any project one, and for one with a spec it wins over the issue's, which is kept beside it, shows in the spec's details, and comes back once the owner's is cleared. The issue is never changed. The file also has what the owner writes in a project until T3 Code has it.
  The notes of each project, also of a spec, are there too, as Markdown. Each save of another text is a new version and says which one it was made from: if another was saved since, nothing
  changes, and the page gets what is there. Only an earlier save of the same draft is replaced all the same, since the page may not have heard that it arrived.
  Of one without a spec it also keeps when the owner marked it done, which a message in it or an answer to its agent takes back, and until when they saw what its agent finished or
  asked, so that the dot goes away on every device. What the agent does is asked of the runner each time (`doing`).
  It also keeps the number that each ticket of a spec got as it started, the first being 1. None changes, also once the ticket's runs are gone from T3 Code.
- `src/project-requests.ts` takes what the page asks of these: to make one, to rename it, to mark it seen or done, to delete it and to save its notes.
- `src/messages.ts` takes what the owner writes in a project. The first message starts its lead thread, in the workspace's folder, with the owner's words first and
  then what the agent has to know of the project; the others go into that thread as they are. T3 Code takes no id of ours, so a start that nobody heard
  the end of is looked for in its database, by the project's id in that first message, and nothing is started again before that.
  One that did not get into a thread can be removed. A first message cannot, since such a thread is looked for by it.
  A project whose first message failed is deleted only once no such thread is found.
- `src/last-runs.ts` has what shows while T3 Code cannot be read, beside why: the runs as they last were, which are only in memory, with the other
  projects from their own rows. So after a restart each spec that still had a run shows with its title and whether it was done, and as "State not known" where it was not. A question
  that was answered elsewhere counts as open until T3 Code is back.
- `src/store.ts` keeps posts, artifacts, replies and `threads.json` in `~/.local/share/choreo`, which only the owner can read.
  Posts and replies have the id of their project, if there was one when they were written. One without it gets it when it is read.
  A post is named by its workspace and its key. Files from before that, named by the key alone, are read as they are.
  A file in its media folder that no post names goes after a day, unless a post cannot be read, which the log then says.
  A damaged post is read with empty lists where it lacks them and without the entries and the `waits` that cannot be read. No file goes while the list of files of one is missing or damaged.
  Install links are secret: they belong in a post, which only the owner can open, and never in logs, git or on GitHub.
- `src/answer.ts` takes what the owner answers and writes on the page, checks it and stores it. An answer to a run's own
  question is taken only for a run of a workspace's workflow.
- `src/lead-requests.ts` takes the answer to what the agent of a project's lead thread asks, and a stop. Both go to the thread that hears from the project, and
  only while that question is open there, or the run that the page shows still goes on. `src/runner/question.ts` reads such a question, and `answerTo` in
  `src/shared.ts` says, for the page and the server, what the owner picked and wrote comes to. An approval can only be given in T3 Code.
- `src/delivery.ts` decides which thread hears a message (the one that the message's own run tells, or else the lead thread of its project), words it,
  and keeps how far it is. Many long answers go as several messages, since T3 Code refuses one of more than 120,000 characters. What is on its way cannot be sent again; what a restart or a
  timeout cut off can, and the page says that it may have arrived.
- `src/runner/write.ts` is the only way in which the page writes to T3 Code: new threads with `t3 thread start` and messages with `t3 thread send`, over stdin, the answer to a
  thread's question and a stop with T3's own commands over the socket (`runtime-request.respond`, `run.interrupt`), and the answer to a run's
  own question with `workflows.answer` there too, since `t3 workflow signal` takes it only as an argument, which other users of the machine
  can see. It holds a message back while the thread waits on a question of its own, since T3 Code would take the message as the answer.
  After a stop T3 Code holds the messages that waited. The page shows them as held back, and they are let go (`queue.resume`) before the next one is sent.
- `src/runner/usage.ts` reads how much of Claude's limits is used with `t3 usage limits`, which gives what T3 Code has cached and uses up nothing. T3 Code asks Claude again by itself only while
  an app of its own is open, so once that is five minutes old it is first told to, over the socket (`server.refreshProviders`). Where it cannot, the old numbers stay. The meter's details say how old they are. All this happens at most every five minutes, or at once where the list is pulled down (`?now`),
  and only while a page asks (`/api/usage`, apart from the state, which never waits for it). Only the week, Fable's week and when they were checked leave it, never the account's email, plan or id.
  Where they cannot be read, as with a T3 Code that has no such command, the page has no meter and the log says why once.
- `src/runner/steer.ts` moves a message that was sent into the turn the agent is in, as "Send now" does, over the socket. T3 has the message by
  then: if this fails, the log says so and the agent reads it in its next turn.
- `src/runner/socket.ts` asks over the socket of T3's own page. The token for it lasts two minutes, is made only when needed and is never written down.
- `src/guard.ts` checks each request. It decides who is answered: the owner, as Tailscale names them, under this machine's own name, and programs on this machine.
  A tagged device is nobody's, so it is refused. What is posted must come from Choreo's own page.
- `src/feed.ts` decides what shows. A run's own question shows only when its orchestrator has not posted it within 15
  minutes, or has not passed the answer on within 15 minutes, or when no thread hears from the run.
- `src/artifact.ts` tells a file's type from its content, and `src/media.ts` serves it by id. HTML and SVG are
  sandboxed without this page's origin, so they cannot reach the answers. Only Choreo's page may frame them, and it may frame nothing else. It does so
  at `/framed/<id>`, the one place its policy lets a frame go to, where a web page also tells the viewer when Escape is pressed in it, since the browser does not.
- `src/shape.ts` reads the width and height of a picture or a video, as it is seen, from a few small parts of its content, so that the page keeps its
  room free while it loads. They are kept with the post. One that was posted before gets them each time its post is read, and its file is not changed
  for it. What cannot be read, says something impossible or is not shown alike by every browser can have none, and shows all the same.
- `src/model.ts` turns the runner's rows into specs, tickets, stages and agents. Stages come from step names in
  `implement.ts`, `ecos-implement.ts` and `choreo-implement.ts` of `~/.t3/workflows`; a new step name belongs in `stageOfStep`,
  and one of a spec's own run in `phaseOfStep`, which also decides what the bar shows once every ticket has landed. An unknown one
  shows as itself.
- `src/github.ts` reads issue titles and pull request checks through `gh`.
- `src/details.ts` reads an issue's description and a pull request with its checks, once a pane shows them. For Linear it needs a read-only API key
  for each Linear organisation, in `~/.local/share/choreo/linear-keys/<name>`, mode 600, where `<name>` is as in
  `linear.app/<name>/issue/…`. A new key needs no restart. `src/comments.ts` reads all comments of a ticket the same way, only while its Ticket tab is open,
  and apart from the description, so that each shows without the other. `src/reading.ts` has what both share: nothing it throws names a key.
- `src/activity.ts` reads what happened on a spec back from T3's steps: each change of a ticket's stage with what
  brought it about (review findings, what a fix answered, which checks failed).
- `src/apps.ts` gives out the Mac and iPhone apps, which show this same page (`src-tauri/`, `tools/app.ts`, `docs/app.md`).
- `src/timeline.ts` puts that on one line, and each ticket's agents and merges (`src/merges.ts`) on a line of its own beside it, for the Timeline tab. The oldest row comes first.
- `src/ticket-timeline.ts` gives the same of one ticket, for the details of it, with each review and its fixes as one step. `src/findings.ts` puts each answer with its finding, more strictly than the workflow does and by places that count what blocks first, where the workflow counts in the order of the reviewers. Both are whole there.
- `src/runner/thread.ts` turns one thread into the rows that the page shows, by T3 Code's own rules for what to fold and group. `src/runner/t3-tools.ts` has what
  T3 Code calls its own tools, and `src/pictures.ts` serves the pictures that a thread names, but only from the
  folder it works in (its worktree or its workspace's checkout), T3 Code's attachments and the temporary folders (`/var/tmp` too), wherever links lead. Only threads of the board are read: a workflow's agents,
  the thread that hears from a run, the lead thread of a project, and those that any of these started. One found to be the board's stays so until the database is opened again, also when it no longer hears from a run. The page writes only in the lead thread of a project, in its Thread tab (`components/lead-thread.tsx`), which a link to it in Choreo opens while its project is open; for any other it links to T3 Code.
- `src/lanes.ts` says where those lines are drawn, and cuts the quietest ones between their dots where too many go on at once.
- `web/` is the page: React, TypeScript and shadcn's default theme (`components.json`), built by Vite into `dist/`,
  which the service serves. `web/src/components/ui` is shadcn's own code; add to it with `npx shadcn add <name>`.
  In a browser on a phone a project's page scrolls as a whole, so that Safari shrinks its bar, and nothing
  of ours follows the keyboard: Safari moves the message box itself. In the iPhone app a part of the page scrolls below
  the header and `lib/keyboard.ts` follows the keyboard (`docs/app.md`); `scroller()` in `lib/screen.ts` is whichever scrolls.
  The chat, the timeline and every thread open at their newest and follow it until the reader scrolls up (`useStaysAtFoot` there). In the timeline, what the mouse is on dims the rows and lines of other
  tickets, and on a ticket's number only as many rows between its own fold as it takes to see all of them (`lib/fold.ts`). By touch or key a press on the number does both. What was pointed at stays in its place,
  and not the foot of the page, and moves only where the ticket fits only elsewhere. The message box floats outside of what scrolls,
  so that it does not bounce with it (`components/foot.tsx`). A message's time and Reply are below it (`components/said.tsx`): with a mouse on hover or focus, and by touch
  after a tap, and always on the last message before a pause and on the agents' newest. Where the tabs are in one row, the top part above them makes room as the reader scrolls, and comes back at the start
  and with a press on the title in the header or on an empty part of it (`components/tabbed.tsx`, `useTopPart`). For a spec with tickets the header has the progress bar, whose counts open with a press (`components/progress.tsx`). Where the top part is scrolled away, the header has the title of any project. Where there is room for the board, the top part stays on all tabs but Chat, Timeline and Thread. On a wide screen the page as a whole neither scrolls nor bounces.
  On a wide screen, except in the iPad's app, a project's page does not scroll, with a spec or without: its tabs are in a dock (`components/dock.tsx`, on `react-resizable-panels`), where each can be
  dragged beside, above or below another, and each panel scrolls by itself. The browser keeps the arrangement (`lib/layout.ts`), one for all specs and one
  for all projects without a spec. A tab that is new since joins the group of the first one.
  On a phone and in the iPad's app they are in one row, which scrolls sideways where they do not fit (`components/tab-row.tsx`).
  In the dock, Cmd or Ctrl with ] and [ goes to the next and the previous tab, through all panels in order, and with Shift through those of one panel, as Ctrl Tab
  and Ctrl Shift Tab do in the Mac app. The key ` alone fills the page with the panel in focus and brings the others back, except while something is typed.
  The brackets go by their place on the keyboard as well as by their sign. On a German one these are ü and +, so there Cmd or Ctrl with + changes the tab in the dock and does not zoom the browser.
  On a phone the sidebar is a page of its own under the others, and a swipe to the right goes back to it (`lib/swipe.ts`).
  It has all projects under the headings of their workspaces (`components/workspace-fold.tsx`), what needs the owner first in each. The browser keeps which are folded.
  The list of projects is pulled down from its top to read everything again (`components/pull-to-refresh.tsx`, `lib/pull-down.ts`), with a finger or by scrolling on, as on a trackpad.
  At its foot is one slim bar, with the usage meter at the left and a plus for a new project at the right (`components/new-project.tsx`).
  The meter's ring (`components/usage-meter.tsx`) shows what is left of Claude's week, and `lib/usage.ts` says whether that is ahead of the week, behind it or nearly empty.
  The details of a ticket (`components/ticket-details.tsx`) are the tabs Timeline, Ticket and PR under a header that makes room as the reader scrolls down. Those of a spec are
  in `components/pane.tsx`. Both share the frame and the row of tabs (`components/detail-sheet.tsx`), and the description and the pull request (`components/description.tsx`). The comments of a ticket are in `components/comments.tsx`. A ticket's own timeline (`components/ticket-timeline.tsx`) opens the findings of a round
  in full in a second drawer over the ticket (`components/findings.tsx`). Back and Escape close only this drawer. The row of a pull request, with its checks, is part of the header
  (`components/pull-row.tsx`), so that it stays while the description scrolls.
  The header of a thread (`components/thread-heading.tsx`) says what its agent does now or did last, and leads to its ticket or spec, from where closing and Back come back to the thread.
  The Artifacts tab (`components/artifacts-tab.tsx`) is a wall of what agents posted, by post and day. `lib/wall.ts` lays its rows out from the width and height that the server read
  (`src/shape.ts`), and nothing that loads later changes them: what turns out to have another shape is shown whole in the room it was given.
  A web page is itself there, made small in a sandbox where no script runs, and a text its first lines (`components/small.tsx`).
  The viewer (`components/viewer.tsx`, on PhotoSwipe) goes through all of the panel but links, and through the pictures of a chat or a thread. `components/slide.tsx` has what is not a picture. A web page
  runs only while it is the one that shows, and a finger on it goes on to the next one, so there a button opens it by itself. On a touch screen a PDF has only such a button.
  A project without a spec has a page of its own (`components/project-page.tsx`), with only the tabs Thread and Notes, which a spec has after its own.
  Once a workflow builds it, its address leads to that of the spec, where Chat opens, or Notes where those were open. A title that is being
  changed meanwhile goes on there (`components/title.tsx`).
  The notes (`components/notes.tsx`) are edited with Tiptap, whose own styles are in `style.css`. `lib/notes-markdown.ts` says what they can hold, and reads and
  writes it as Markdown. `lib/notes-keeper.ts` saves them while they are typed: what is not saved yet stays in the browser and is sent again,
  and when another device saved in between, both versions of all from the first difference to the last are kept, one after the other. `lib/notes.ts` keeps those drafts in the browser, and sends them as the page is left and when Choreo is
  opened again. `lib/notes-paste.ts` takes the styles out of pasted html, or takes the text beside it where the html has only a code editor's colours.
  Markdown has no empty paragraphs, and no line break in a heading or at the end of a paragraph, so these are not kept. Marks that it could not tell apart have `&#8203;` between them.
  `lib/route.ts` reads the addresses, also those from before, `lib/posts.ts` puts what was posted, asked and replied in one conversation, `lib/unread.ts`
  counts what is new, `lib/stored.ts` has what else the browser keeps, and `lib/workspace.ts` what workspaces and their issues are called. `lib/numbers.ts` finds the tracker's numbers
  of tickets that started in a text, which `components/ticket-number.tsx` and `lib/markdown.ts` show as the numbers that Choreo gave them. What is copied, sent and in addresses keeps the tracker's. `lib/words.ts` has what
  stages and times are called, `lib/markdown.ts` shows what agents write, `lib/keys.ts` sends with the keyboard, and `lib/app.ts` talks with the apps.
  `lib/live.tsx` asks `/api/state` every 4 seconds. The page allows no inline scripts or styles.

The database is T3 Code's own and undocumented, so an update can change it: `choreo doctor` says whether Choreo can still read it.

## Working on it

- `npm run check` checks types, builds and runs the tests (`npm test`), on a stand-in for T3's database and command. Never test on a real question.
- `npm run test:browser` runs the page in WebKit and Chromium, on a phone's and a wide screen, over the same stand-in (`test/browser`). `long-run.ts` there gives it a run of thirty tickets.
  Once before: `npx playwright install chromium webkit`.
- `node tools/check-public.ts` looks for what must not be in a public repository, in the files and in the commits since `origin/main`.
  It never says what it found, only where. Names that only the owner's machine knows are in `~/.config/choreo/private-names`.
- `tools/packages.sh` installs the packages where a checkout lacks them. `tools/precheck.sh`, `tools/deploy.sh` and GitHub run it themselves.
- `tools/precheck.sh` runs all but the browsers, at once. Run it before a push.
- `npm start` serves http://127.0.0.1:4747 (`PORT`, `T3_FOLDER`, `CHOREO_FOLDER`, `T3_CLI` and `GH_CLI` change the defaults).
- `npm run dev` shows the page as you change it, over the running service.

GitHub runs `check`, `browser`, `app` and `public` on each pull request, and `main` and `spec-*` take nothing without them.

## Where it runs

`tools/deploy.sh live` puts the newest `main` in the place of the running Choreo, which is the user service `choreo` on port 4747, served to
the tailnet by Tailscale. It makes a checkout of its own in `~/.local/share/choreo-live/releases`, builds it, points `current` at it,
restarts the service and asks for the page, and goes back to the one before if it gets no answer. It also gives T3 Code the workflow
(`workflows/choreo-implement.ts`, copied to `~/.t3/workflows`), and builds and shares the Mac and iPhone apps when their code changed.

`tools/deploy.sh preview <commit>` does the same for a second one on port 4748, marked "Preview", from `main` or a spec's branch. It
shows the real runs and has a copy of Choreo's folder (`~/.local/share/choreo-preview`). What is sent from it does reach the agents.
The projects made in it stay while it goes on with the same spec. They are not in the running Choreo: carry them over when the spec goes live.

The logs: `journalctl --user -u choreo`, and `-u choreo-preview`.

## Its own workflow

`choreo-implement-spec` builds a spec of this repository: its tickets in Claude cloud sessions, an Opus reviewer on each, a merge into the
spec's branch once the checks pass, and the preview after each. The finished spec goes into `main` as one pull request, after the owner agrees,
and is then put live. `tools/cloud-setup.sh` gets a cloud machine ready. A ticket with the label `build-locally` is built on this machine.
What starts a cloud session is in `~/.config/choreo-cloud/fire.json`: `{"url", "token"}` of the scheduled task's API trigger, mode 600.
