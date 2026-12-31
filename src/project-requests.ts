// Takes what the page asks of a project that no workflow builds: to make one, to give it a title, to mark it seen or done, and to delete it. Notes are of every project.
import type { Outcome } from "./answer.ts";
import type { Projects } from "./projects.ts";
import { MAX_NOTES, MAX_TITLE, type SavedNotes, type SaveName } from "./shared.ts";
import { WORKSPACES } from "./workspaces.ts";

export const wrong = (status: number, error: string): Outcome => ({ status, error });
// As the page makes them.
export const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{32}$/.test(id);
const isTime = (at: unknown): at is string => typeof at === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(at);
const DONE: Outcome = { status: 200 };
export const NO_PROJECT = "There is no such project.";

// Reads the fields of a request for `work`. One that is not known is refused, so that nobody takes it to do something.
export const taking = <A>(fields: string[], work: (input: Record<string, unknown>) => Outcome | A) => (body: string): Outcome | A => {
  let input: unknown;
  try { input = JSON.parse(body); } catch { return wrong(400, "The request is not JSON."); }
  if (typeof input !== "object" || input === null || Array.isArray(input)) return wrong(400, "The request is not an object.");
  if (Object.keys(input).some((key) => !fields.includes(key))) return wrong(400, `The request takes only ${fields.join(", ").replace(/, (?=[^,]*$)/, " and ")}.`);
  return work(input as Record<string, unknown>);
};

const isName = (value: unknown): value is SaveName => {
  const { by, number } = (value ?? {}) as Partial<SaveName>;
  return typeof by === "string" && by !== "" && by.length <= 64 && Number.isSafeInteger(number) && number! > 0;
};

export type ProjectRequests = ReturnType<typeof openProjectRequests>;
export const openProjectRequests = (projects: Projects, adoptBeforeDelete: (project: string) => string | null) => ({
  // The page gives the id, and asks again with the same one when it did not hear whether the project was made.
  add: taking(["id", "workspace"], ({ id, workspace }) => {
    if (!isId(id)) return wrong(400, "The project's id is not one.");
    const of = WORKSPACES.find((each) => each.id === workspace);
    if (!of) return wrong(400, "There is no such workspace.");
    return projects.add({ id, workspace: of.id, title: "" }).workspace === of.id ? DONE : wrong(409, "This project is already in another workspace.");
  }),
  rename: taking(["id", "title"], ({ id, title: said }) => {
    const title = typeof said === "string" ? said.replace(/\s+/g, " ").trim() : "";
    if (title === "") return wrong(400, "Give it a title.");
    if (title.length > MAX_TITLE) return wrong(400, `Keep the title to ${MAX_TITLE} characters.`);
    const done = projects.rename(String(id), title);
    return done === "refused" ? wrong(409, "This project has the title of its spec.") : done === "missing" ? wrong(404, NO_PROJECT) : DONE;
  }),
  // `at` is that of the news which the page showed, so what came since stays new.
  seen: taking(["id", "at"], ({ id, at }) => {
    if (!isTime(at)) return wrong(400, "The time is not one.");
    return projects.see(String(id), at) === "missing" ? wrong(404, NO_PROJECT) : DONE;
  }),
  done: taking(["id"], ({ id }) => {
    const done = projects.markDone(String(id));
    return done === "refused" ? wrong(409, "This project is done once its run is.") : done === "missing" ? wrong(404, NO_PROJECT) : DONE;
  }),
  // One that is not there was deleted before, by a request whose answer was not heard or on another page.
  delete: taking(["id"], ({ id }) => {
    const unsure = adoptBeforeDelete(String(id));
    if (unsure) return wrong(409, `It is not sure that no thread was started: ${unsure}.`);
    if (projects.remove(String(id)) !== "refused") return DONE;
    const project = projects.byId(String(id));
    return wrong(409, project && project.leadThread === null && project.spec === null ? "The first message is on its way, so this project cannot be deleted." : "This project has a thread or a spec, so it cannot be deleted.");
  }),
  saveNotes: taking(["project", "text", "version", "save"], ({ project, text, version, save }): Outcome | SavedNotes => {
    if (typeof text !== "string") return wrong(400, "The notes are not text.");
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) return wrong(400, "The version is not one.");
    if (text.length > MAX_NOTES) return wrong(400, `Keep the notes to ${MAX_NOTES} characters.`);
    if (save !== undefined && !isName(save)) return wrong(400, "The save has no name.");
    return projects.saveNotes(String(project), text, version, save) ?? wrong(404, NO_PROJECT);
  }),
});
