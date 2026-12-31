// What the owner writes in a project. The first message starts its lead thread, and those after it go into that thread. Each is kept in the
// projects' file until the runner has it, and by its id also after that, so the same one that comes again is not sent again.
import { homedir } from "node:os";
import { join } from "node:path";
import { stamp } from "./delivery.ts";
import { STILL_UNDERWAY, type Outcome } from "./answer.ts";
import { isId, taking, wrong } from "./project-requests.ts";
import type { Kept } from "./projects.ts";
import { lineOf, type Runner } from "./runner/runner.ts";
import { MAX_MESSAGE, type Delivery, type Message, type Project } from "./shared.ts";
import { heardBy, type Store } from "./store.ts";
import { WORKSPACES } from "./workspaces.ts";

// What a thread of this project's begins with nowhere else, so that one whose start nobody heard of can be found by it.
const markOf = (project: string) => `This thread was started in Choreo, as the lead thread of its project ${project}.`;
// The owner's words come first, so that a command at their start is seen as one.
export const firstMessage = (project: string, text: string) => `${text}

---
${markOf(project)} The owner reads it and writes to you there. They also keep notes on the project, which can change: \`~/.local/bin/choreo notes ${project}\` prints them. Do small work right here. For work that is large enough for a spec with tickets, plan it with the owner first, and then use the \`choreo\` skill, which says how a workflow builds it.`;

// The runner's command ends within a minute. One that is stored as being sent for longer, and that this server does not send, was left by a restart.
const LEFT_MS = 90_000;

export type Messages = ReturnType<typeof openMessages>;
export const openMessages = (store: Store, runner: Pick<Runner, "start" | "started" | "send">) => {
  const { projects } = store;
  const underway = new Set<string>();
  const queues = new Map<string, Promise<void>>(); // By project, since a message must not overtake the one before it.
  const nowOf = <A extends Message>(message: A): A =>
    (message.delivery === "sending" && !underway.has(message.id) && Date.now() - Date.parse(message.at) > LEFT_MS
      ? { ...message, delivery: "unsure", problem: "Choreo stopped before T3 Code had answered" } : message);

  type Told = Pick<Delivery, "delivery" | "thread" | "problem">;
  const sendTo = async (thread: string, text: string): Promise<Told> => { const to = heardBy(store)(thread); return { thread: to, ...await runner.send(to, text) }; };
  const start = async ({ id, workspace }: Project, { text, delivery, triedSince }: Kept): Promise<Told> => {
    if (triedSince !== null) {
      try {
        const found = runner.started(markOf(id), triedSince);
        if (found) {
          projects.begin(id, found.thread);
          // It can be from an earlier message, which was thought to have been refused.
          return found.said.startsWith(text) ? { delivery: "sent", thread: found.thread, problem: "" } : await sendTo(found.thread, text);
        }
      } catch (error) { return { delivery: delivery === "unsure" ? "unsure" : "failed", thread: null, problem: lineOf(error) }; } // It may be there, so none is started.
    }
    const done = await runner.start(join(homedir(), WORKSPACES.find((each) => each.id === workspace)!.folder), firstMessage(id, text));
    if (done.thread !== null) projects.begin(id, done.thread);
    return done;
  };
  // Ends once the runner has the message or has refused it. `message` is as it was before this try.
  const deliver = (message: Kept): Promise<void> => {
    underway.add(message.id);
    const send = async () => {
      try {
        const project = projects.byId(message.project);
        if (!project) throw new Error("the projects could not be read");
        projects.told(message.id, project.leadThread === null ? await start(project, message) : await sendTo(project.leadThread, message.text));
      } finally { underway.delete(message.id); }
      settle();
    };
    const going = (queues.get(message.project) ?? Promise.resolve()).then(send);
    const ended = going.catch(() => {}).then(() => { if (queues.get(message.project) === ended) queues.delete(message.project); });
    queues.set(message.project, ended);
    return going;
  };

  // Finds the threads that were started without anyone hearing of it. While T3 Code cannot be read that waits.
  const settle = () => {
    for (const message of projects.unsent()) {
      if (message.delivery === "failed" || underway.has(message.id) || projects.byId(message.project)?.leadThread !== null) continue;
      try {
        const found = runner.started(markOf(message.project), message.madeAt);
        if (!found?.said.startsWith(message.text)) continue;
        projects.begin(message.project, found.thread);
        projects.told(message.id, { delivery: "sent", thread: found.thread, problem: "" });
      } catch { /* The state says that the runner or the file cannot be read. */ }
    }
  };

  return {
    settle,
    // Those that the runner does not have yet, as they stand now.
    unsent: (): Message[] => projects.unsent().map(nowOf).map(({ madeAt, triedSince, ...message }) => message),
    take: taking(["id", "project", "text"], ({ id, project, text }): Outcome => {
      if (!isId(id)) return wrong(400, "The message's id is not one.");
      if (typeof text !== "string" || text.trim() === "") return wrong(400, "Write something first.");
      if (text.length > MAX_MESSAGE) return wrong(400, `Keep the text under ${MAX_MESSAGE} characters.`);
      const taken = projects.take({ id, project: String(project), text: text.trim(), ...stamp() });
      if (typeof taken === "object") return { status: 200, delivery: deliver(taken) };
      switch (taken) {
        case "known": return { status: 200 };
        case "missing": return wrong(404, "There is no such project.");
        case "deaf": return wrong(409, "No thread hears from this project.");
        case "starting": {
          const isUnsure = projects.unsent().map(nowOf).some((each) => each.project === project && each.delivery === "unsure");
          return wrong(409, isUnsure ? "The first message may have arrived. Send that again first." : "The first message is still on its way.");
        }
      }
    }),
    again: taking(["id"], ({ id }): Outcome => {
      const before = projects.unsent().map(nowOf).find((each) => each.id === id);
      if (!before) return wrong(409, "There is nothing to send again.");
      if (before.delivery === "sending") return STILL_UNDERWAY;
      if (!projects.takeAgain(before.id, stamp())) return wrong(409, "Another first message is on its way.");
      return { status: 200, delivery: deliver(before) };
    }),
  };
};
