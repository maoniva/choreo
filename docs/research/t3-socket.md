# What T3 Code's socket can send as it happens

Research for [#66](https://github.com/maoniva/choreo/issues/66), 31 December 2026. It feeds the decision in
[#67](https://github.com/maoniva/choreo/issues/67) and decides nothing itself.

**In short.** Threads, the list of threads, and workflow runs can all be followed over the socket. Threads resume from a sequence number.
Workflow runs do not: each new connection starts with the whole list. The steps of a run are never sent; the socket only says that something
changed, and the client asks for that run again. A connection lives as long as the login it was opened with, so two minutes is too short.

## What was read

- **Installed**: `0.1.18-nightly.20261220.6546`. T3 Code's public repository, `pingdotgg/t3code`, has a tag for exactly this version. Paths below are
  in that tag ([tree](https://github.com/pingdotgg/t3code/tree/v0.1.18-nightly.20261220.6546)) unless said otherwise. The names of the requests, the
  thread subscription, the workflow subscription and the end of a session were also found in the installed program itself.
- **Next**: `0.1.19-nightly.20261231.7058`, downloaded but not running. Compared where stated.
- An older checkout of 7 November has no workflow engine at all, which is why a search there finds no subscription for runs.
- Nothing was tried against a live socket. All of this comes from reading code.

## 1. Threads and the list of threads

| | `orchestration.subscribeShell` | `orchestration.subscribeThread` |
|---|---|---|
| Follows | All projects and threads, one summary each | One thread in full |
| First | `snapshot`, with `snapshotSequence` | `snapshot`, with `snapshotSequence` |
| Then | `thread.updated`, `thread.removed`, `project.updated`, `project.removed`, each a whole summary | `event`: the domain event, such as `turn-item.updated`, `run.updated`, `message.updated`, `subagent.updated` |
| Place in the order | `sequence` on each change | `sequence` on each event |

Sources: `packages/contracts/src/orchestrationV2.ts` (`OrchestrationV2ShellStreamItem`, `OrchestrationV2ThreadStreamItem`),
`apps/server/src/ws.ts` (`subscribeOrchestrationV2Shell`, `subscribeOrchestrationV2Thread`).

With `requestCompletionMarker`, `synchronized` says that the client has caught up. A thread's events have to be applied to its snapshot by the client.

**Catching up.** The client sends the last sequence it applied as `afterSequence`. It gets the events since, or a new snapshot when they are too
many or gone, so it must be ready for either:

- A thread: at most 128 events and 1 MiB (`apps/server/src/orchestration-v2/ThreadStream.ts`).
- The list: a gap of at most 1,000 events and 8 MiB, or a longer one if the server still remembers what changed (`ShellStream.ts`, `planShellResume`).
- Events are kept for about a day (`ProjectionMaintenance.ts`, `RETAINED_EVENT_HISTORY`).
- Live and replayed events can overlap, so the client drops those it has by their sequence.
- 0.1.19 adds `eventLogId`: a database restored from a backup uses sequence numbers again, so a cursor should be sent with the id it came with. It is
  optional; a cursor without it is trusted.

**Older history.** With `acceptBoundedSnapshot` a thread's snapshot holds only its newest part: up to 10 turns of the user, 75 rows without such a turn,
500 rows with one, or 1 MiB (`threadHistoryPaging.ts`). It carries `hasMoreHistory` and an opaque `historyCursor`. Older pages come over **HTTP**, not
the socket: `GET /api/orchestration/threads/:threadId/history?cursor=…`, which answers with `items`, `nextCursor` and `hasMoreHistory`
(`packages/contracts/src/environmentHttp.ts`). Without `acceptBoundedSnapshot` the whole thread is sent.

## 2. Workflow runs

There is a subscription. `packages/contracts/src/workflow.ts` is the same in both versions.

| Request | Kind | Gives |
|---|---|---|
| `workflows.subscribe` | stream | The list of runs and open questions. With `{changes: true}`, first the list and then `changed`: `runs`, `removed`, `questions`, `closed` |
| `workflows.counts` | stream | Three numbers: waiting for a person, active, total |
| `workflows.get` | one answer | One run with all its steps, references, questions and child runs |

How it behaves (`apps/server/src/workflows/WorkflowEngine.ts`, `watch`; `WorkflowStore.ts`, `runs`):

- **No cursor.** Neither the request nor its items have a sequence. After a break the client gets the whole list again.
- **No filter.** It has the runs of all workflows: the newest 500, the newest 500 skipped ones, and up to 500 that wait for a person.
  From the column sizes in a database with several hundred runs, the first list is estimated at half a megabyte. That was not measured.
- **Steps are not in it.** A run has only `progress`: how many steps are done and failed, and one current step with its name, kind and status.
- **It does say when to look.** Each write to a run or step leads to an item, after 100 ms of quiet, *also when the list did not change*. T3 Code's own page reads an open run
  again on that. A step does not move the run's `updatedAt`, and an empty item does not say which run it was
  (`packages/client-runtime/src/workflows.ts`, `workflowRunRefreshKey`). The 100 ms is a debounce, so constant writes could hold an item back.
- **Large results are cut** to a preview in the list. `workflows.get` has the run's whole result.
- **Not offered at all**: what a run was started with (`input_json`), which Choreo reads today in `src/runner/t3.ts`.

An agent's step has a `threadId`, so its thread can be followed with `subscribeThread`.

Something else has the same name: `subagent.updated` in a thread's events has a `workflow` with `phases` and `agents`. That is a workflow *inside* an agent
(Claude Code's own), not a run of T3 Code's engine.

## 3. Logging in for a long connection

- `/ws` accepts a bearer token in the header, as `src/runner/socket.ts` sends it, a `wsTicket` in the address, or the browser's cookie
  (`apps/server/src/auth/EnvironmentAuth.ts`, `authenticateWebSocketUpgrade`).
- **The server closes the socket when the session expires or is revoked** (`SessionStore.ts`, `awaitInvalidation`, raced with the connection in `ws.ts`). With
  `--ttl 2m` a subscription ends after two minutes at most.
- A ticket does not help: it is valid for 5 minutes and only for opening, and its session's expiry still counts.
- T3 Code's own renewal in place needs a session bound to a key (DPoP). A token of `t3 auth session issue` has none, and no way to renew one was found.
- That leaves two ways:
  - **A longer `--ttl`**: 30 days if none is given. Simple, but the token lives longer. `t3 auth session revoke` ends it.
  - **A short one, replaced in time**: open a second socket with a new token before the first ends. Threads resume with `afterSequence`; runs start with the whole list. Each
    token costs a run of the `t3` command and a session in T3 Code's list.
- **Scope.** All subscriptions above and `workflows.get` need `orchestration:read` (`RpcAuthorization.ts`). The check is exact, so Choreo's present
  `orchestration:operate` alone is refused. A token with only `orchestration:read` cannot send commands, so a long one for reading can do less than today's short one.

## 4. What a client must do, and how stable it is

**Declare**: `?orchestrationProtocol=2` in the address. Anything else is refused with HTTP 426 before the login is looked at. HTTP requests for threads
send the header `x-t3-orchestration-protocol: 2` (`packages/contracts/src/environment.ts`). The `accept…` options are per subscription, and one left out gives the plainer form.

**Speak Effect's RPC**, as JSON. Choreo's `socket.ts` knows only `Exit`; a stream also needs:

- `Chunk`, with several items in `values`
- an `Ack` with the `requestId` for each chunk. Without it the server stops sending: after 8 for threads and the list, after 1 for workflow runs
  (`apps/server/src/terminal/OutputProtocol.ts`; Effect's `RpcServer.ts`)
- `Interrupt` to end one subscription. Several can share a socket
- a check that the connection lives: the server sends `Pong` after 20 quiet seconds (`socketHeartbeat.ts`), and answers `Ping`

**Stability**:

- The protocol number has been 2 since 2 October 2026, and is 2 in both versions. It moves only for a full break.
- Under it things change quickly. `orchestrationV2.ts` had 142 commits between 7 November and the installed version, and 45 more in the ten days to 0.1.19. The changes looked at were
  additions: optional fields, new kinds of items.
- T3 Code's own client skips kinds of events it does not know and still moves its cursor. Another client should too.
- `workflow.ts` began on 23 November, has had 8 commits, and none since 5 December. Workflows are still under "Labs" in T3 Code's settings
  (`docs/user/workflows.md`) and must be turned on.
- No promise of a stable interface for others was found. The database that Choreo reads now has none either.

## 5. Reusing T3 Code's client

The licence is MIT: copying is allowed if the copyright and licence text stay with it.

- `@t3tools/contracts` and `@t3tools/client-runtime` are marked `private` and are not on npm (404 on 31 December), so nothing can be installed. It would be copied, or built from a
  checkout at the right tag.
- Both need `effect` (4.2.0 in the installed version). Choreo uses neither Effect nor anything like it on the server.

| Part | Worth |
|---|---|
| `packages/contracts/src/workflow.ts` | Small, imports only `effect/Schema`. `applyWorkflowRunsUpdate` is plain code that merges a `changed` item |
| `client-runtime/src/state/shellReducer.ts` | About 430 lines, applies items to the list. Few imports |
| `client-runtime/src/state/orchestrationV2Projection.ts` | About 750 lines, applies events to a thread. Needs contracts and shared helpers |
| The rest of `client-runtime`, such as `rpc/` and `connection/` | Reconnecting, caches, history. Tied to Effect and to the whole package, whose dependencies include editors and 3D |

The wire is JSON, so a small client of our own is possible without Effect. It would then follow T3 Code's changes by hand.

## 6. Trade-offs for #67

| | Database, as now | Socket | Socket as a signal, database for the content |
|---|---|---|---|
| Delay | The time between reads | Runs about 100 ms, threads at once | As the socket |
| Threads | Read anew | Only what is new, resumable | Read when told |
| Steps | One query | `workflows.get` for each run that is looked at | One query when told |
| A run's input | Yes | No | Yes |
| Login | None | A token that must outlive the connection | The same |
| T3 Code stopped | Still readable | Nothing | Still readable |
| Depends on | Undocumented tables | Undocumented messages with a version number | Both |

For the third way `workflows.subscribe` tells of runs and steps, and `subscribeShell` of threads.

## Not verified

- Anything on a live socket: real sizes, delays, how the close at expiry looks to a client, and whether an `Ack` written by hand is enough.
- The size of the first list of runs is an estimate, and whether the socket compresses was not looked into.
- Whether constant writes really hold back items of `workflows.subscribe`. This is read from the debounce only.
- That *every* change to the contracts was an addition: the differences were counted and sampled, not all read.
