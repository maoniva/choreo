// The workspaces that Choreo knows, and all that differs between them. A new one is a row here, and nothing else names one.

// What a workflow of a workspace does, whatever it is called there.
export type Kind = "implement-spec" | "implement-specs" | "implement-ticket" | "merge-ticket" | "spec-pr" | "ios-check" | "ios-fix";
// `at` is a repository on GitHub, as in owner/name, or the name of a Linear organisation, as in its addresses.
export type Tracker = { kind: "GitHub" | "Linear"; at: string };
type Row = {
  // `id` stands in addresses, posts and the command, so it never changes. `alsoCalled` is what agents call it besides.
  id: string; name: string; alsoCalled?: string[]; tracker: Tracker;
  // The exact names of its workflows. A run of any other is not shown.
  workflows: Record<string, Kind>;
  example: string; // One of its issues, for the help and for what is said of a wrong one.
  folder: string; // Below the home folder. Nothing reads it yet: projects will be started in it.
};

const TRACKERS: Record<Tracker["kind"], { site: string; prefix: string; id: RegExp; page: string; issue: RegExp }> = {
  GitHub: { site: "https://github.com", prefix: "#", id: /^\d+$/, page: "issues", issue: /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)$/ },
  Linear: { site: "https://linear.app", prefix: "", id: /^[A-Z]+-\d+$/, page: "issue", issue: /^https:\/\/linear\.app\/([\w-]+)\/issue\/([A-Z]+-\d+)$/ },
};

export const workspace = (row: Row) => {
  const { site, prefix, id: shape, page } = TRACKERS[row.tracker.kind];
  const valid = (id: string) => shape.test(id);
  return {
    ...row, site, prefix, valid,
    label: (id: string) => `${prefix}${id}`,
    url: (id: string) => `${site}/${row.tracker.at}/${page}/${id}`,
    // The id of an issue as someone wrote it, or null where it cannot be one of this workspace's.
    issueIn: (said: string): string | null => { const id = said.replace(/^#/, "").toUpperCase(); return valid(id) ? id : null; },
  };
};
export type Workspace = ReturnType<typeof workspace>;

export const WORKSPACES: Workspace[] = [
  workspace({
    id: "notebook", name: "Notebook", tracker: { kind: "GitHub", at: "maoniva/notebook" }, example: "940", folder: "code/notebook",
    workflows: { "implement-spec": "implement-spec", "implement-specs": "implement-specs", "implement-ticket": "implement-ticket", "merge-ticket": "merge-ticket" },
  }),
  workspace({
    id: "choreo", name: "Choreo", tracker: { kind: "GitHub", at: "maoniva/choreo" }, example: "12", folder: "code/choreo",
    workflows: { "choreo-implement-spec": "implement-spec", "choreo-implement-ticket": "implement-ticket", "choreo-merge-ticket": "merge-ticket" },
  }),
  workspace({
    id: "ecos", name: "Ecos", alsoCalled: ["ecosconnect"], tracker: { kind: "Linear", at: "avhenig-ecos" }, example: "AVH-26", folder: "code/ecosconnect",
    workflows: {
      "ecos-implement-spec": "implement-spec", "ecos-implement-specs": "implement-specs", "ecos-implement-ticket": "implement-ticket",
      "ecos-merge-ticket": "merge-ticket", "ecos-spec-pr": "spec-pr", "ecos-ios-check": "ios-check", "ecos-ios-fix": "ios-fix",
    },
  }),
];

const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`);
export const workspacesListed = () => listed(WORKSPACES.map((each) => `"${each.id}"`));
// Specs as the command takes them: by themselves, and with their workspace.
export const examplesListed = () => listed(WORKSPACES.map((each) => each.example));
export const fullExamplesListed = () => listed(WORKSPACES.map((each) => `${each.id}/${each.example}`));

export const workspaceNamed = (name: unknown): Workspace | null =>
  (typeof name === "string" && WORKSPACES.find((each) => each.id === name.toLowerCase() || each.alsoCalled?.includes(name.toLowerCase()))) || null;
type OfWorkflow = { workflow: string };
export const workspaceOf = ({ workflow }: OfWorkflow): Workspace | null => WORKSPACES.find((each) => Object.hasOwn(each.workflows, workflow)) ?? null;
export const kindOf = (run: OfWorkflow): Kind | null => workspaceOf(run)?.workflows[run.workflow] ?? null;
export const workflowNames = () => WORKSPACES.flatMap((each) => Object.keys(each.workflows));

// The issue that an address leads to, in any workspace's tracker.
export const issueAt = (url: string): { tracker: Tracker; id: string } | null => {
  for (const kind of Object.keys(TRACKERS) as Tracker["kind"][]) {
    const [, at, id] = TRACKERS[kind].issue.exec(url) ?? [];
    if (at && id) return { tracker: { kind, at }, id };
  }
  return null;
};

// What the page needs of each, which it gets with the state.
export type ShownWorkspace = Pick<Workspace, "id" | "name" | "site" | "prefix"> & { tracker: string };
export const shownWorkspaces = (): ShownWorkspace[] => WORKSPACES.map(({ id, name, site, prefix, tracker }) => ({ id, name, site, prefix, tracker: tracker.kind }));
