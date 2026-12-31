// Takes what the page asks of a project that no workflow builds: to make one, to give it a title, and to delete it. Notes are of every project.
import type { Outcome } from "./answer.ts";
import type { Projects } from "./projects.ts";
import { MAX_NOTES, MAX_TITLE, type Save, type SavedNotes, type SaveName } from "./shared.ts";
import { WORKSPACES } from "./workspaces.ts";

const wrong = (status: number, error: string): Outcome => ({ status, error });
const DONE: Outcome = { status: 200 };
export const NO_PROJECT = "There is no such project.";

// Reads the fields of a request for `work`. One that is not known is refused, so that nobody takes it to do something.
const taking = <A>(fields: string[], work: (input: Record<string, unknown>) => Outcome | A) => (body: string): Outcome | A => {
  let input: unknown;
  try { input = JSON.parse(body); } catch { return wrong(400, "The request is not JSON."); }
  if (typeof input !== "object" || input === null || Array.isArray(input)) return wrong(400, "The request is not an object.");
  if (Object.keys(input).some((key) => !fields.includes(key))) return wrong(400, `The request takes only ${fields.join(" and ")}.`);
  return work(input as Record<string, unknown>);
};

const isName = (value: unknown): value is SaveName => {
  const { by, number } = (value ?? {}) as Partial<SaveName>;
  return typeof by === "string" && by !== "" && by.length <= 64 && Number.isSafeInteger(number) && number! > 0;
};
const isSave = (value: unknown): value is Save => isName(value) && ((value as Save).after === null || isName((value as Save).after));

export type ProjectRequests = ReturnType<typeof openProjectRequests>;
export const openProjectRequests = (projects: Projects) => ({
  // The page gives the id, and asks again with the same one when it did not hear whether the project was made.
  add: taking(["id", "workspace"], ({ id, workspace }) => {
    if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id)) return wrong(400, "The project's id is not one.");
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
  // One that is not there was deleted before, by a request whose answer was not heard or on another page.
  delete: taking(["id"], ({ id }) =>
    projects.remove(String(id)) === "refused" ? wrong(409, "This project has a thread or a spec, so it cannot be deleted.") : DONE),
  saveNotes: taking(["project", "text", "version", "save"], ({ project, text, version, save }): Outcome | SavedNotes => {
    if (typeof text !== "string") return wrong(400, "The notes are not text.");
    if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) return wrong(400, "The version is not one.");
    if (text.length > MAX_NOTES) return wrong(400, `Keep the notes to ${MAX_NOTES} characters.`);
    if (save !== undefined && !isSave(save)) return wrong(400, "The save has no name.");
    return projects.saveNotes(String(project), text, version, save) ?? wrong(404, NO_PROJECT);
  }),
});
