// What the owner writes in a project. The first message starts its lead thread, and those after it go into that thread. Each is kept in the
// projects' file until the runner has it, and by its id also after that, so the same one that comes again is not sent again.
import { homedir } from "node:os";
import { join } from "node:path";
import { stamp } from "./delivery.ts";
import { DONE, STILL_UNDERWAY, type Outcome } from "./answer.ts";
import { taking, wrong } from "./project-requests.ts";
import type { Kept } from "./projects.ts";
import { lineOf, type Runner } from "./runner/runner.ts";
import { isId, MAX_MESSAGE, type Delivery, type Message, type Project } from "./shared.ts";
import { heardBy, type Store } from "./store.ts";
import { WORKSPACES } from "./workspaces.ts";

// What a thread of this project's begins with nowhere else, so that one whose start nobody heard of can be found by it.
const markOf = (project: string) => `This thread was started in Choreo, as the lead thread of its project ${project}.`;
// The owner's words come first, so that a command at their start is seen as one.
export const firstMessage = (project: string, text: string) => `${text}

---
${markOf(project)} The owner reads it and writes to you there. They also keep notes on the project, which can change: \`~/.local/bin/choreo notes ${project}\` prints them. Do small work right here. For work that is large enough for a spec with tickets, plan it with the owner first, and then use the \`choreo\` skill, which says how a workflow builds it.`;

// The runner's command ends within a minute, and its thread is waited for a while longer. One that is stored as being sent for longer, and that this server does not send, was left by a restart.
const LEFT_MS = 120_000;
const LATE_MS = 30_000; // How long a thread can take to show after the command that starts it was cut off.
const LOOK_MS = 250;
const FAILED_MS = 600_000; // How long a thread is looked for by itself where its start failed, from when that try began.

export type Messages = ReturnType<typeof openMessages>;
export const openMessages = (store: Store, runner: Pick<Runner, "start" | "started" | "send">, lateMs = LATE_MS) => {
  const { projects } = store;
  const underway = new Set<string>();
  const queues = new Map<string, Promise<void>>(); // By project, since a message must not overtake the one before it.
  const nowOf = <A extends Message>(message: A): A =>
    (message.delivery === "sending" && !underway.has(message.id) && Date.now() - Date.parse(message.at) > LEFT_MS
      ? { ...message, delivery: "unsure", problem: "Choreo stopped before T3 Code had answered" } : message);

  type Told = Pick<Delivery, "delivery" | "thread" | "problem">;
  const sendTo = async (thread: string, text: string): Promise<Told> => { const to = heardBy(store)(thread); return { thread: to, ...await runner.send(to, text) }; };
  // Whether a message of the project is being sent. What comes of that is for the sending to say, so nothing else looks for its thread meanwhile.
  const isUnderway = (project: string) => projects.unsent().some((each) => each.project === project && underway.has(each.id));
  // Looks for the thread that a first message started without anyone hearing of it. Where there is one it is the project's from then on, and the message
  // that it begins with has arrived. Throws while the runner cannot be read.
  const adoptThread = (project: string): { thread: string; arrived: string[] } | null => {
    const waiting = projects.unsent().filter((each) => each.project === project);
    const [oldest] = waiting;
    const found = oldest ? runner.started(markOf(project), oldest.triedSince ?? oldest.madeAt) : null;
    if (!found) return null;
    projects.begin(project, found.thread, found.said);
    // All that comes before the line with the mark is compared, and nothing after it, since another version of Choreo can have said that otherwise.
    const [separator] = firstMessage(project, "").split(markOf(project));
    const beforeMark = found.said.slice(0, found.said.lastIndexOf(markOf(project)));
    const arrived = waiting.filter(({ text }) => beforeMark === `${text}${separator}`).map(({ id }) => id);
    for (const id of arrived) projects.told(id, { delivery: "sent", thread: found.thread, problem: "" });
    return { thread: found.thread, arrived };
  };
  const start = async ({ id: project, workspace }: Project, { id, text, delivery, triedSince }: Kept): Promise<Told> => {
    if (triedSince !== null) {
      try {
        const found = adoptThread(project);
        // It can have begun with another message, which was thought to have been refused.
        if (found) return found.arrived.includes(id) ? { delivery: "sent", thread: found.thread, problem: "" } : await sendTo(found.thread, text);
      } catch (error) { return { delivery: delivery === "unsure" ? "unsure" : "failed", thread: null, problem: lineOf(error) }; } // It may be there, so none is started.
    }
    const done = await runner.start(join(homedir(), WORKSPACES.find((each) => each.id === workspace)!.folder), firstMessage(project, text));
    if (done.thread !== null) projects.begin(project, done.thread, text);
    // The runner may only be slow, so until it has had its time the message is still on its way, and cannot go again.
    for (const until = Date.now() + lateMs; done.delivery === "unsure" && Date.now() < until;) {
      await new Promise((next) => setTimeout(next, LOOK_MS).unref());
      try { const found = adoptThread(project); if (found?.arrived.includes(id)) return { delivery: "sent", thread: found.thread, problem: "" }; } catch { /* It can be read later. */ }
    }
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

  // Finds such threads by itself. One whose start failed is looked for only for a while, and again before the project is deleted.
  const settle = () => {
    const waiting = projects.unsent().filter((each) => each.delivery !== "failed" || Date.now() - Date.parse(each.at) < FAILED_MS);
    for (const id of new Set(waiting.map((each) => each.project))) {
      if (projects.byId(id)?.leadThread !== null || isUnderway(id)) continue;
      try { adoptThread(id); } catch { /* The state says that the runner or the file cannot be read. */ }
    }
  };

  return {
    settle,
    // Gives a project the thread that its first message started after all, if there is one, before the project is deleted. Null once that is settled, or
    // else why it could not be. Null too while a message is on its way, when nothing is looked for: `remove` refuses the delete then.
    adoptBeforeDelete: (project: string): string | null => {
      try { if (projects.byId(project)?.leadThread === null && !isUnderway(project)) adoptThread(project); return null; } catch (error) { return lineOf(error); }
    },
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
    // One that is not there was removed before, or has arrived and shows in the thread.
    drop: taking(["id"], ({ id }): Outcome => {
      const before = projects.unsent().map(nowOf).find((each) => each.id === id);
      if (!before) return DONE;
      if (before.delivery === "sending") return STILL_UNDERWAY;
      return projects.drop(before.id) ? DONE : wrong(409, "The first message of a project cannot be removed.");
    }),
  };
};
