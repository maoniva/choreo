// The numbers that tickets get by the order in which they started, and where the page puts them in what is written.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, beforeEach, test } from "node:test";
import { openProjects } from "../src/projects.ts";
import { thoughtLine } from "../src/runner/thread.ts";
import { markdown } from "../web/src/lib/markdown.ts";
import { heardAs, numbersFrom, partsOf, spoken } from "../web/src/lib/numbers.ts";
import { emptyT3 } from "./fixture.ts";
import { serveOld } from "./old-choreo.ts";

const top = mkdtempSync(join(tmpdir(), "choreo-numbers-"));
after(() => rmSync(top, { recursive: true, force: true }));
let made = 0;
let root = "";
let db: DatabaseSync;
const at = (minute: number) => `2026-12-30T10:${String(minute).padStart(2, "0")}:00.000Z`;
const run = (id: string, workflow: string, input: object, minute: number, status = "waiting", parent: string | null = "spec") =>
  db.prepare("insert into workflow_runs values (?, ?, ?, ?, null, ?, null, ?, null, ?, ?)").run(id, workflow, id, status, JSON.stringify(input), parent, at(minute), status === "waiting" ? null : at(minute + 1));
const starts = (ticket: number, minute: number, status?: string, id = `t${ticket}-${minute}`) => run(id, "implement-ticket", { ticket, base: "native" }, minute, status);
beforeEach(() => {
  root = join(top, String(made += 1));
  db = emptyT3(join(root, "t3"));
  run("spec", "implement-spec", { spec: 940, branch: "native" }, 0, "waiting", null);
  const tickets = [1200, 1201, 1202, 1203].map((number) => ({ number, title: `Title ${number}`, blockedBy: [] }));
  db.prepare("insert into workflow_steps values ('spec', 'graph/start', 'step', 'completed', null, null, ?, null, ?)").run(at(0), JSON.stringify({ tickets, landed: [] }));
});
const SPEC = "notebook-940";
// What a Choreo that is started now says, of all specs or of one.
const reading = async <A>(work: (read: (spec?: string) => Promise<Record<string, number | null>>, store: Awaited<ReturnType<typeof serveOld>>["store"]) => Promise<A>) => {
  const { state, store, close } = await serveOld(root);
  try {
    return await work(async (only) => {
      const { specs, past } = await state(only);
      return Object.fromEntries([...specs, ...past].find((each: any) => each.key === SPEC).tickets.map((each: any) => [each.id, each.order]));
    }, store);
  } finally { close(); }
};
const numbers = (spec?: string) => reading((read) => read(spec));

test("the first ticket to start is 1, and of two that started together the one with the lower number in the tracker comes first", async () => {
  starts(1203, 1); starts(1202, 2); starts(1200, 2);
  assert.deepEqual(await numbers(), { 1200: 2, 1201: null, 1202: 3, 1203: 1 });
});

test("a ticket keeps its number when it starts again, when others start, after a restart and when its older runs are gone", async () => {
  starts(1203, 1, "failed"); starts(1202, 2, "completed");
  await reading(async (read) => {
    assert.deepEqual(await read(), { 1200: null, 1201: null, 1202: 2, 1203: 1 });
    starts(1203, 5); starts(1200, 4);
    assert.deepEqual(await read(), { 1200: 3, 1201: null, 1202: 2, 1203: 1 });
    db.exec("delete from workflow_runs where run_id in ('t1203-1', 't1202-2')");
    assert.deepEqual(await read(), { 1200: 3, 1201: null, 1202: 2, 1203: 1 });
  });
  starts(1201, 6);
  assert.deepEqual(await numbers(), { 1200: 3, 1201: 4, 1202: 2, 1203: 1 });
});

test("the tickets of a spec that is over have numbers before it is opened, and keep them", async () => {
  starts(1203, 1, "completed"); starts(1200, 2, "completed");
  db.exec("update workflow_runs set status = 'completed', ended_at = '2026-12-30T11:00:00.000Z' where run_id = 'spec'");
  await reading(async (_, store) => void assert.equal(store.projects.numbersOf().get(SPEC)?.get("1203"), 1));
  db.exec("delete from workflow_runs where run_id = 't1203-1'");
  assert.deepEqual(await numbers(SPEC), { 1200: 2, 1201: null, 1202: null, 1203: 1 });
});

test("while the numbers cannot be kept, those that are kept still show and no other is given", async () => {
  starts(1203, 1);
  await numbers();
  starts(1200, 2);
  const other = new DatabaseSync(join(root, "store/choreo.sqlite"));
  other.exec("begin immediate");
  try { assert.deepEqual(await numbers(SPEC), { 1200: null, 1201: null, 1202: null, 1203: 1 }); } finally { other.exec("rollback"); other.close(); }
});

test("numbers that were read stay for as long as the file cannot be read", () => {
  const projects = openProjects(join(root, "t3"));
  projects.number(new Map([[SPEC, ["1203"]]]));
  const other = new DatabaseSync(join(root, "t3/choreo.sqlite"));
  other.exec("pragma locking_mode = exclusive; begin exclusive");
  try { for (let time = 0; time < 3; time += 1) assert.equal(projects.numbersOf().get(SPEC)?.get("1203"), 1, String(time)); } finally { other.exec("rollback"); other.close(); }
});

test("two servers that read at once give no number twice", () => {
  const [one, other] = [openProjects(join(root, "t3")), openProjects(join(root, "t3"))];
  one.number(new Map([[SPEC, ["1203", "1200"]]]));
  other.number(new Map([[SPEC, ["1200", "1201"]]]));
  assert.deepEqual([...one.numbersOf().get(SPEC)!], [["1203", 1], ["1200", 2], ["1201", 3]]);
});

const ticket = (id: number, order: number | null, label = `#${id}`) => ({ label, order, title: `Title <${id}>`, url: `https://github.com/maoniva/notebook/issues/${id}` });
const known = numbersFrom([ticket(1200, 6), ticket(1201, null), ticket(120, 2)]);
const shown = (text: string, numbers = known) => markdown(text, {}, numbers).replace(/<span class="ticket-number".*? data-order="(\d+)"><span>(.*?)<\/span><\/span>/g, "($1|$2)");

test("a ticket's number in what an agent writes is that of its order, and any other stays as it is written", () => {
  assert.equal(markdown("#1200", {}, known), '<p><span class="ticket-number" role="img" aria-label="ticket 6, Title &#60;1200&#62;" title="#1200 Title &#60;1200&#62;" data-order="6"><span>#1200</span></span></p>');
  assert.equal(shown("Merged #1200, **#120's** and (#1200)."), "<p>Merged (6|#1200), <strong>(2|#120)&#39;s</strong> and ((6|#1200)).</p>");
  assert.equal(shown("- #1200\n\n| A |\n|---|\n| #120 |"), "<ul><li>(6|#1200)</li></ul><div><table><thead><tr><th>A</th></tr></thead><tbody><tr><td>(2|#120)</td></tr></tbody></table></div>");
  for (const text of ["#1201 waits for #12 and PR #77, not #12000 or #1200-fix", "other/repo#1200 and a#120", "`#1200`"]) assert.equal(shown(text), markdown(text), text);
  assert.equal(shown("See https://x.test/a#1200"), markdown("See https://x.test/a#1200"));
});

test("numbers that are joined are each that of their order, but not one in a path, an address or another repository's name", () => {
  assert.equal(shown("#1200/#120, #1200-#120, #1201/#120/#1200"), "<p>(6|#1200)/(2|#120), (6|#1200)-(2|#120), #1201/(2|#120)/(6|#1200)</p>");
  assert.equal(shown("PR/#1200 and pre-#120"), "<p>PR/(6|#1200) and pre-(2|#120)</p>");
  for (const text of ["other/repo#7/#1200", "docs/plan/#1200", "/tmp/#1200", "./docs/#1200", "x.test/#1200"]) assert.equal(shown(text), markdown(text), text);
  assert.equal(spoken("https://x.test/#1200 and https://x.test/a-#1200", known), "https://x.test/#1200 and https://x.test/a-#1200");
});

test("in a link a ticket's number is that of its order, unless the address says that it is of another issue or a pull request", () => {
  const words = (label: string, url: string) => /^<p><(a|span) [^>]*>(.*)<\/\1><\/p>$/.exec(shown(`[${label}](${url})`))![2];
  const notebook = "https://github.com/maoniva/notebook";
  for (const url of [`${notebook}/issues/1200`, `${notebook}/issues/1200>`, `${notebook}/issues/1200#issuecomment-1`, `${notebook}/pull/7`, "https://x.test/plan", "https://x.test/1200", "/tmp/plan.md"]) assert.equal(words("Plan for #1200", url), "Plan for (6|#1200)", url);
  for (const url of ["https://github.com/other/notebook/issues/1200", "https://github.com/other/notebook/pull/1200/files", "https://github.com/other/notebook/issues/1200#issuecomment-1"]) assert.equal(words("#1200 after #120", url), "#1200 after (2|#120)", url);
});

test("the words of a picture have the numbers, and those that are only heard have them in words", () => {
  assert.equal(shown("![#1200 before](missing.png)"), "<p>(6|#1200) before</p>");
  assert.match(markdown("![#120 before](a.png)", { "a.png": "a".repeat(32) }, known), /data-caption="#120 before".* alt="ticket 2, Title &#60;120&#62; before"/);
});

test("a workspace whose numbers have letters has them replaced too", () => {
  const ecos = numbersFrom([ticket(26, 3, "AVH-26")]);
  assert.equal(shown("AVH-26 before AVH-261, on feature/AVH-26 and avh-26", ecos), "<p>(3|AVH-26) before AVH-261, on feature/AVH-26 and avh-26</p>");
  const two = numbersFrom([ticket(26, 3, "AVH-26"), ticket(27, 4, "AVH-27")]);
  assert.equal(shown("AVH-26/AVH-27, AVH-26-AVH-27, AVH-26-menus", two), "<p>(3|AVH-26)/(4|AVH-27), (3|AVH-26)-(4|AVH-27), AVH-26-menus</p>");
});

// A text whose links show only their words, as a thought's do.
const bare = (text: string) => partsOf(text, known, { hidesAddresses: true }).map((part) => (typeof part === "string" ? part : heardAs(part))).join("");

test("a number right after another repository's name stays as it is, also where that name is a link or bold", () => {
  assert.equal(bare("Look at [other/repo](https://github.com/other/repo)#1200 now, and [the plan](https://x.test/a_(b)) of #120."), "Look at other/repo#1200 now, and the plan of ticket 2, Title <120>.");
  assert.equal(bare("other/[repo](https://x.test)#1200, other/repo[#1200](https://x.test)"), "other/repo#1200, other/repo#1200");
  for (const text of ["[other/repo](https://github.com/other/repo)#1200", "**other/repo**#1200", "other/repo**#1200**", "*other/repo*[#1200](https://x.test)", "**[other/repo](https://x.test)**#1200", "[**other/repo**](https://x.test)#1200", "*[other/repo](https://x.test)*#1200", "![other/repo](missing.png)#1200"]) assert.equal(shown(text), markdown(text), text);
  assert.equal(shown("**Left:** #1200, *#120*"), "<p><strong>Left:</strong> (6|#1200), <em>(2|#120)</em></p>");
});

test("a link that is written out keeps its number too where it has a title or is cut off", () => {
  const url = "https://github.com/other/repo/issues/1200";
  for (const text of [`[#1200](${url} "Plan")`, `[#1200](<${url}>)`, `[#1200](${url}>)`, `[#1200](${url} )`, `[#1200](${url} "Plan" )`, `[#1200]( ${url} )`, `[#1200](${url.slice(0, 30)}`, `[#1200](${url} `, `[#1200](${url} "Pl`]) assert.equal(spoken(text, known), text);
  assert.equal(spoken('[#1200](https://x.test "Plan") it', known), '[ticket 6, Title <1200>](https://x.test "Plan") it');
});

test("a link with a title to another repository keeps its number in a message", () => {
  const url = "https://github.com/other/repo/issues/1200";
  for (const title of [' "Plan"', " 'Plan'", ' "Plan (2)"', " ", ' "Plan" ']) assert.equal(shown(`[#1200](${url}${title})`), `<p><a class="link" href="${url}" target="_blank" rel="noopener">#1200</a></p>`, title);
  for (const to of [`<${url}>`, ` ${url} `, `<${url}> "Plan" `]) assert.equal(shown(`[#1200](${to})`), `<p><a class="link" href="${url}" target="_blank" rel="noopener">#1200</a></p>`);
  assert.equal(shown('[#1200](https://x.test "Plan")'), '<p><a class="link" href="https://x.test" target="_blank" rel="noopener">(6|#1200)</a></p>');
});

test("words in brackets after others in square ones are no address, so their numbers are replaced", () => {
  assert.equal(shown("[done](see #120)"), "<p>[done](see (2|#120))</p>");
  assert.equal(shown("[checks](ran for #120 and #1200) ok"), "<p>[checks](ran for (2|#120) and (6|#1200)) ok</p>");
  const heard = "ticket 2, Title <120>";
  assert.equal(spoken("[done](see #120)", known), `[done](see ${heard})`);
  assert.equal(spoken("See [x](y and\nthen #120 and #120", known), `See [x](y and\nthen ${heard} and ${heard}`);
  assert.equal(spoken('[#1200](https://x.test "Plan for #120', known), '[#1200](https://x.test "Plan for #120');
});

test("a thought's link to another repository keeps its number, however its address is written", () => {
  const url = "https://github.com/other/repo/issues/1200";
  for (const to of [url, ` ${url} `, `${url}#a(b`, `${url}?q=((b`, `${url} (Plan`, `<${url}> Plan`, `< ${url} >`]) {
    assert.equal(bare(thoughtLine(`I read [#1200](${to}) first. T`)), "I read #1200 first.", to);
    assert.equal(bare(thoughtLine(`I read [#1200](${to})`)), "I read #1200", to);
  }
  assert.equal(bare(thoughtLine(`I read [#1200](${url}?q=((b))) first. T`)), "I read #1200)) first.");
  assert.equal(bare(thoughtLine("I read [#1200]( https://x.test/a ) first. T")), "I read ticket 6, Title <1200> first.");
});

test("a number right after a picture or an address that is shown is replaced, as it is not right after their words", () => {
  const after = (text: string) => markdown(text, { "s.png": "a".repeat(32) }, known);
  for (const text of ["![shot](s.png)#120", "a![shot](s.png)#120", "**![other/repo](s.png)**#120"]) assert.match(after(text), /data-order="2"/, text);
  assert.equal(shown("![shot](s.png)#120"), "<p>shot#120</p>");
  assert.equal(shown("[done](notes.md)#120"), "<p>[done](notes.md)(2|#120)</p>");
});

test("words that are only heard name the ticket by its number and its title", () => {
  assert.equal(spoken("#1200: Build, before #1201", known), "ticket 6, Title <1200>: Build, before #1201");
  assert.equal(spoken("#1200", numbersFrom([])), "#1200");
  assert.equal(spoken("https://x.test/?q=a/#1200 and https://x.test/a,b/#1200", known), "https://x.test/?q=a/#1200 and https://x.test/a,b/#1200");
  assert.equal(spoken("[#1200](https://github.com/other/repo/issues/1200) and [#1200](https://x.test/#1200)", known), "[#1200](https://github.com/other/repo/issues/1200) and [ticket 6, Title <1200>](https://x.test/#1200)");
});
