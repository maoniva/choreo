# What T3 Code offers a composer

Research for [#68](https://github.com/maoniva/choreo/issues/68), 31 December 2026. It feeds [#69](https://github.com/maoniva/choreo/issues/69) and decides nothing.

**Sources.** Paths are in T3 Code's repository, at commit `4cb6945dc6` (7 November 2026). The installed build is newer, `0.1.18-nightly.20261220.6546`, so claims
were checked in its bundled, minified code. **[both]** is in the source and the build, **[build]** only in the build, **[source]** was not found or not looked for in the build.
Database fields were read from the live database, read-only. Nothing was sent, uploaded or changed, so **no call here has been tried**.

## In brief

| Wanted | Call | In the database or on disk? |
| --- | --- | --- |
| Send pictures and files | socket `attachments.createUploadUrl`, HTTP `POST`, socket `message.dispatch` | Sent ones: yes |
| List models and efforts | socket `server.getConfig` | No; a cache file has them |
| Change a thread's model | `t3 thread configure`, or socket `thread.model-selection.set` | The current choice: yes |
| Complete after `/` | socket `server.refreshProviders` with the thread's folder | No; a cache file has the general list |
| Fullness of the context | none needed | Yes |
| Subagents and background tasks | none needed to list; socket `subagent.stop` and others to stop | Yes |
| Write to a workflow agent's thread | the same as any thread | Which step it is: yes |
| Refer to a thread or pull request | `context.records` in `message.dispatch`, or a plain link | Titles and links: yes |

Two things about Choreo's socket code (`src/runner/socket.ts`) matter for several rows:

- It throws away what a request returns. `createUploadUrl`, `getConfig` and `refreshProviders` are only useful for what they return.
- Its token has `orchestration:operate` alone. `server.getConfig` and `server.refreshProviders` ask for `orchestration:read` [both: `apps/server/src/auth/RpcAuthorization.ts`].
  `t3 auth session issue` takes `--scope` more than once.

Below, "command" means the payload of `orchestration.dispatchCommand`, which needs `orchestration:operate`. Each also takes a `commandId`.

## 1. Pictures and other files

`t3 thread send` takes text only; its help has no flag for files. Over the socket it is three steps [both]:

1. `attachments.createUploadUrl` with `{ type: "image" | "file", name, mimeType, sizeBytes }` returns `{ attachmentId, relativeUrl, expiresAt }`. The URL lasts 10 minutes.
2. `POST` the exact bytes to `relativeUrl` on T3's origin. The URL is signed, and the route checks no other token. It answers 204, or 400 if the size differs.
3. Command `message.dispatch` with `threadId`, a new `messageId`, `text`, `attachments: [{ type, id, name, mimeType, sizeBytes }]` and a `dispatchMode`:
   `start_immediately`, `queue_after_active`, or `steer_active` with `targetRunId`. The server copies the upload to the thread.

`attachments.delete` drops an upload that was not sent.

Sources: `packages/contracts/src/assets.ts`, `packages/contracts/src/orchestrationV2.ts`, `apps/server/src/assets/AttachmentUpload.ts`, `apps/server/src/http.ts`,
`apps/server/src/orchestration-v2/AttachmentClaims.ts`.

| Limit | Value |
| --- | --- |
| Text | 120,000 characters [both] |
| Attachments in a message | 100 [both] |
| One picture | 10 MiB; GIF, JPEG, PNG or WebP [both] |
| All pictures of a message | 80 MiB [both] |
| Another file | 50 MiB [source]. The build's upload call accepts up to 2 GiB, and the server states its own limit in `server.getConfig`, `environment.capabilities.fileAttachments.maxUploadBytes` |

T3's page turns HEIC into JPEG before it uploads (`docs/user/composer.md`); another client has to do that itself.

**Other ways.** T3's MCP tools `t3_attachment_prepare_upload` and `t3_thread_send_attachments` do the same with at most 8 attachments [both], but need an MCP session. `t3 thread` makes
itself one, and no command was found that hands one out. `assets.persistChatAttachments` takes pictures as data URLs, so the bytes go through the socket.

**What changes for Choreo.** A message sent with `t3 thread send` is recorded as from an agent (`createdBy: agent`, `creationSource: mcp`) [build]; one over the socket as from the user [source: `apps/server/src/ws.ts`].
With `message.dispatch`, Choreo could steer at once, without queueing first and promoting after. It would then have to choose the `dispatchMode` itself, and handle a thread that asks a question.

**Database.** `orchestration_v2_projection_messages.payload_json` has `attachments[]` with id, name, type and size. The files lie in T3's `attachments` folder, which Choreo reads already.

## 2. Models and efforts

**List.** `server.getConfig` with `{}` returns `providers[]`. Each has `instanceId`, `enabled`, `status` and `models[]`, with `slug`, `name`, `isDefault` and `capabilities.optionDescriptors[]` [both:
`packages/contracts/src/server.ts`]. The effort is a descriptor of type `select`: id `effort` for Claude, `reasoningEffort` for Codex, with its choices and its default. They differ by model.
No `t3` command lists models.

Not in the database. T3 keeps the same shape in `caches/<instance>.json` in its own folder. That is undocumented, and as old as the last check (`checkedAt`).

**Change.** `t3 thread configure <thread> --provider <instance> --model <slug> --option effort=high`; without them it prints the present choice. Over the socket: command
`thread.model-selection.set` with `modelSelection: { instanceId, model, options: [{ id, value }] }` [both]. The selection is replaced as a whole, so options that are left out are not kept.

**While it works** [both, `Orchestrator.ts`, `ProviderSwitchService.ts`, `packages/provider-core/src/server/selectionTransition.ts`]:

- The thread's choice changes at once, and the turn that runs keeps its own.
- Claude and Codex are marked "apply on next turn", so the next new turn uses it.
- A message that already waits keeps the model it was queued with.
- A message steered in after the change does not restart the turn, unless the provider instance changed too. Then it does.
- Some other providers refuse to change the model within a session.

**Database.** `orchestration_v2_projection_threads.payload_json`: `modelSelection`. `orchestration_v2_projection_runs.payload_json` has the `modelSelection` of each turn.

## 3. What completes after `/`

T3's menu has three sources [both: `apps/web/src/components/chat/composerSlashCommandSearch.ts`, `apps/web/src/composer-logic.ts`]:

- **T3's own**, which the page carries out: `/model`, `/plan`, `/default`, `/side`, `/btw`, `/clear`, and more in the build. Another client must build each. `/clear`, for one, is `message.dispatch` with `freshContext: true`.
- **The provider's commands**: `providers[].slashCommands[]`, with `name`, `description` and `input.hint`.
- **Skills**: `providers[].skills[]`, with `name`, `path`, `enabled`, `description`, `scope`. Those with `userInvocable: false` are hidden. A skill that has the name of a provider command is shown once [build].

For one thread they depend on its folder. `server.refreshProviders` with `{ instanceId, cwd }` scans it and returns `workspaceSnapshots[]`, each with `cwd`, `slashCommands` and `skills` [both]. T3 regards one as current for 5 minutes
[source]. `slashCommandsPending` says that a scan is not finished. The folder is the thread's `worktreePath`, or else its project's.

Not in the database. The cache files have the general lists but leave out the folders' [source: `ProviderRegistry.ts`; the files agree]. In Claude's file here `skills` was empty and `slashCommands` long, so Claude's skills seem to come as commands. That is inferred.

**Sending one.** A provider command is plain text and must start the message (`docs/user/composer.md`), so `t3 thread send` can carry it. A command cannot join a running turn, and neither can some skills. Choreo's
"send now" (`unattended: true`) is then refused, and the message waits for the next turn [build].

## 4. How full the context is

All of it is in the database, and no call is needed. T3's meter takes the first of these that applies [build; the source lacks the first]:

1. The newest finished `compaction` item, if newer than the usage below: `afterTokenCount`, over the same maximum.
2. The newest `tokenUsage`, by `updatedAt`, in `orchestration_v2_projection_provider_turns.payload_json`, of the turns whose `provider_thread_id` is the thread's `activeProviderThreadId`.
3. `contextUsage` in `orchestration_v2_projection_provider_threads.payload_json`.

The number is `usedTokens / maxTokens`, at most 100%. Above 90% T3 draws it in its error colour [source: `ContextWindowMeter.tsx`]. `maxTokens` can be missing, and then T3 gives tokens without a percentage. Steps 1 and 2 are in
`packages/client-runtime/src/state/contextWindow.ts` in their older form.

Checked: way 2 gave a sound value for each of the 60 threads changed last. Subagent threads of a provider were left out. It is the last report and not a live count, so after a change of model it is probably that of the old one until a turn reports.

T3 calls its own meter "legacy" and has it off by default [source: `docs/user/composer.md`].

## 5. Subagents and background tasks

**Subagents** are in `orchestration_v2_projection_subagents`: `thread_id`, `run_id`, `child_thread_id`, `status`, `origin`, times, and in the payload `title`, `model`, `progress` and `result`. The states are `pending`, `running`, `waiting`,
`idle`, `completed`, `failed`, `cancelled`, `interrupted`. T3 shows those of the present turn, any still active, and all of Claude's own workflows [source: `threadSubagents.ts`].

There are two kinds. `provider_native` ones are the agent's own. `app_owned` ones are T3 tasks (`delegate_task`), each with a normal thread.

**Background tasks** are in `orchestration_v2_projection_provider_threads.payload_json`, `pendingBackgroundTasks[]`: `taskId`, `kind` (`command`, `monitor`, `subagent`, `background_task`), `description`, and `command` in the build. It lists only
what still runs. T3 works out what it shows from this and the running items together [source: `deriveThreadPendingBackgroundTasks`], and that was not traced in full.

**Stop** [both, unless marked]:

| What | Call | Limits |
| --- | --- | --- |
| A subagent of the agent | command `subagent.stop` with `threadId`, `runId`, `subagentId` | Claude only |
| A T3 task | the same, then stop its child thread, as T3's page does | |
| A workflow of Claude's own | `orchestration.stopWorkflow` with `threadId`, `subagentId` | Claude only, while it runs |
| Everything in a thread | command `thread.stop`, or `run.interrupt` with `holdQueue: true` | Also ends the turn |
| One background command | none found | `server.signalProcess` ends a process by its id, but needs `environment:maintain` |

## 6. Writing to a workflow agent's thread

**Is it allowed?** Yes. They are normal threads, marked `lineage.workflowStep`, and T3 only leaves them out of its lists [build]. T3 refuses messages only to `provider_native` subagent threads: "read-only", write to the parent [both].

**Which step?** `workflow_steps` has `thread_id`, and `turn_id`, the turn that the step waits for. The thread's payload has `workflowRun: { runId, workflow, step }`. A step with an `environment_id` ran on another machine, and its thread is not in this database.

**What it does to the step** [build only: the workflow engine is not in the source at this commit]. The step waits for *its own turn*, and not for the thread.

| When and how | Effect |
| --- | --- |
| Queued while the step works | A new turn after the step's. The step's result is untouched |
| Steered into the step's turn | The agent reads it within that turn, so the step's result can change. The run records nothing about it |
| Stop | The step's turn counts as stopped, and T3 does not try again by itself. The step pauses the run, or returns a failure where the workflow uses `agent.try`. A turn that *fails* is tried once more |
| The step has ended | A new turn. The run does not notice. A later step that continues this thread queues behind it and has it in its context |
| The agent asks a question | `t3 thread send` counts as the answer |

Two finer points:

- If a turn ends without a valid result, the engine asks again in the same thread, at most twice. That request queues behind the owner's message, so the step takes longer. With `quiet` set, it first waits for a later turn to hand in the result.
- **Nothing tells the orchestrator.** No code was found that passes such a message on to the run. If it should hear of it, Choreo has to say so.

Choreo's present way (queue, then promote) steers whenever a turn runs, so it is the second row. Queueing alone would be the first.

Not a T3 matter, but it follows: the agent works in the step's folder, so a turn after the step can change files that later steps use.

**Cloud agents** are no T3 threads, and nothing here reaches them.

## 7. Referring to a thread, issue or pull request

**What `thread.copyReference` copies** [both: `packages/client-runtime/src/threadReference.ts`]. It depends on what is open:

- a pull request, in the panel or linked to the thread: its web address, as text
- an issue: its web address [build]
- otherwise the thread: `https://app.t3.codes/threads/<environment>/<thread>`, and beside it a record in T3's own clipboard format, `web application/x-t3-context-fragment+json`

**In a message**, a reference has two parts [both: `packages/shared/src/composerContextReferences.ts`, `docs/internals/composer-context-references.md`]: the link `[title](t3-context://v1/thread/<contextId>)` in `text`, and in `context: { version: 1, records: [...] }`
a record `{ version: 1, kind: "thread", contextId, label, environmentId, threadId, title }`. This needs `message.dispatch`; `t3 thread send` has no `context`.

**What the agent reads.** `[Thread: title; ref=…]` in the text, and after it a `<t3_context>` block with the title, the ids, and the advice to read the thread with `t3_thread_read` and not to write to it [build]. The history is not sent along.

| Kind | Record | What the agent gets |
| --- | --- | --- |
| Thread | `thread` | Ids, and how to read it |
| Pull request | None of its own. T3 sends a `review-comment` record with `pullRequest` data [source for its use, both for the record] | A snapshot from when it was attached |
| Issue | None in the build | Only what the text says, such as its address |
| Choreo's project or ticket | None. Unknown kinds with a `payload` are accepted | The payload as JSON |

The simple way is a plain link in the text. It works with `t3 thread send` and for every kind, but the agent then gets only the link and no advice. How it deals with a bare thread link was not tried.

**Link to a thread instead.** The commands `thread.pull-request.link` [both] and `thread.issue.link` [build] tie one to the thread, not to a message.

**Database.** Thread titles, and in the thread's payload `pullRequests[]` and `issues[]` with address, number or key, and title. The environment's id is in the file `environment-id`, which Choreo reads already.

## Not verified

- Every call: none was made. Payloads come from T3's schemas.
- The file limit that the installed server states.
- Whether "send now" is accepted for a message with pictures, or for one queued with another model than the running turn's. The server checks for both and may leave the message queued.
- Whether a token from `t3 auth session issue` works for T3's MCP address.
- Whether T3 adds anything to a plain thread link before the agent reads it.
- How T3 combines background tasks for display.
- All of this is internal to T3 Code and can change with any update.
