import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, test } from "node:test";
import { typeOf } from "../src/artifact.ts";
import { checkPost, openStore } from "../src/store.ts";
import { emptyT3 } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-test-"));
after(() => rmSync(root, { recursive: true, force: true }));
const cli = join(import.meta.dirname, "../src/cli.ts");
let folder = "";
let made = 0;
beforeEach(() => { folder = join(root, `store-${made += 1}`); });
const choreo = (args: string[], input = "") => {
  const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", cli, ...args], {
    input, encoding: "utf8", env: { ...process.env, CHOREO_FOLDER: folder, T3_FOLDER: join(root, "t3") } });
  return { code: done.status, out: done.stdout.trim(), error: done.stderr.trim() };
};
const post = (value: unknown) => choreo(["post"], JSON.stringify(value));
const posts = () => readdirSync(join(folder, "posts")).map((name) => JSON.parse(readFileSync(join(folder, "posts", name), "utf8")));
const PNG = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.alloc(20)]);
const picture = (name: string, content: Buffer | string = PNG) => { const path = join(root, name); writeFileSync(path, content); return path; };
const message = { key: "k", workspace: "notebook", spec: "940", kind: "message", title: "T" };
const question = { key: "q", workspace: "notebook", spec: "940", ticket: "1200", run: "ticket", from: "implementer", kind: "question", title: "Above or below?",
  options: [{ label: "Above", description: "As iOS does" }, { label: "Below" }], recommendation: "Above", why: "Fingers" };

before(() => {
  const db = emptyT3(join(root, "t3"));
  const run = db.prepare("insert into workflow_runs values (?, ?, ?, ?, null, ?, null, ?, null, ?, null)");
  run.run("spec", "implement-spec", "Spec #940", "waiting", '{"spec":940,"branch":"spec-x","notify":"first"}', null, "2026-12-30T01:00:00Z");
  run.run("ticket", "implement-ticket", "#1200", "waiting", '{"ticket":1200,"base":"spec-x"}', "spec", "2026-12-30T01:01:00Z");
  run.run("old", "implement-spec", "Spec #939", "completed", '{"spec":939,"branch":"spec-y","notify":"first"}', null, "2026-12-29T01:00:00Z");
  run.run("chain", "implement-specs", "Specs", "waiting", '{"specs":[{"spec":950,"branch":"spec-z"}],"notify":"first"}', null, "2026-12-30T01:00:00Z");
  for (const id of ["first", "second", "third"]) db.prepare("insert into orchestration_v2_projection_threads values (?, ?, '2026-12-30T01:00:00Z', '{}', 'project')").run(id, `Thread ${id}`);
  db.close();
});

test("a post keeps a copy of its artifacts, in a folder only the owner can open", () => {
  const path = picture("a.png");
  assert.equal(post({ ...message, artifacts: [{ path, caption: "C" }] }).code, 0);
  rmSync(path);
  const [{ artifacts: [kept] }] = posts();
  assert.deepEqual([kept.caption, kept.name, kept.type, kept.shown], ["C", "a.png", "image/png", "image"]);
  assert.deepEqual(readFileSync(join(folder, "media", kept.id)), PNG);
  assert.equal(statSync(folder).mode & 0o777, 0o700);
});

test("the same key replaces the earlier post and its artifacts", () => {
  post({ ...message, artifacts: [{ path: picture("a.png") }] });
  assert.equal(post({ ...message, title: "Second" }).code, 0);
  assert.deepEqual(posts().map((each) => each.title), ["Second"]);
  assert.deepEqual(readdirSync(join(folder, "media")), []);
});

test("with only a run, the spec and ticket come from its parents", () => {
  assert.equal(post({ ...message, run: "ticket" }).code, 0);
  assert.deepEqual([posts()[0].spec, posts()[0].ticket], ["940", "1200"]);
  assert.match(post({ ...message, run: "nope" }).error, /no workflow run nope/);
});

test("the help names every field of a post and an attachment", () => {
  const { out } = choreo(["--help"]);
  for (const field of ["key", "workspace", "project", "spec", "ticket", "run", "from", "kind", "title", "text", "links", "artifacts", "options", "recommendation", "why", "waits", "label", "url", "path", "caption", "description", "wait"])
    assert.match(out, new RegExp(`\\b${field}\\b`));
});

test("attach keeps files apart from the messages, also under the same key", () => {
  post(message);
  const done = choreo(["attach"], JSON.stringify({ key: "k", workspace: "notebook", ticket: "1200", artifacts: [{ path: picture("a.png"), caption: "C" }] }));
  assert.deepEqual([done.code, done.out], [0, "Attached 1 artifact on spec 940, ticket 1200."]);
  assert.deepEqual(posts().map((each) => [each.kind, each.spec, each.ticket]).sort(), [["attachment", "940", "1200"], ["message", "940", null]]);
});

test("attach takes a link by itself, and what agents still say of replacing is let through", () => {
  const done = choreo(["attach"], JSON.stringify({ key: "l", workspace: "notebook", spec: "940", links: [{ label: "Install on iPhone", url: "https://x.test/a" }] }));
  assert.deepEqual([done.code, done.out], [0, "Attached 1 artifact on spec 940."]);
  assert.equal(post({ ...message, replaces: "notebook-build" }).code, 0);
  assert.deepEqual(posts().map((each) => [each.links.length, "replaces" in each]).sort(), [[0, false], [1, false]]);
});

test("attach needs files or links and something to put them on", () => {
  const attach = (value: object) => choreo(["attach"], JSON.stringify({ key: "k", workspace: "notebook", ...value }));
  const artifacts = [{ path: picture("a.png") }];
  assert.match(attach({ spec: "940" }).error, /at least one file .*"links"/);
  assert.match(attach({ artifacts }).error, /a "spec", a "ticket" or a "run"/);
  assert.match(attach({ artifacts, ticket: "77" }).error, /no spec was found/);
  assert.match(attach({ artifacts, spec: "940", kind: "message" }).error, /unknown field "kind"/);
  assert.equal(existsSync(join(folder, "posts")) ? posts().length : 0, 0);
});

test("a question a run waits for finds its spec and ticket from that run", () => {
  const { spec, ticket, run, ...bare } = question;
  assert.equal(post({ ...bare, waits: { run: "ticket", wait: "question/1200/implement/1" } }).code, 0);
  assert.deepEqual([posts()[0].spec, posts()[0].ticket, posts()[0].waits], ["940", "1200", { run: "ticket", wait: "question/1200/implement/1" }]);
  assert.match(post({ ...bare, waits: { run: "ticket" } }).error, /"waits.wait" is missing/);
  assert.match(post({ ...message, waits: { run: "ticket", wait: "w" } }).error, /a message takes no "waits"/);
});

test("a question of a chain before its first spec is posted on the spec that comes next", () => {
  const { spec, ticket, run, ...bare } = question;
  const done = post({ ...bare, waits: { run: "chain", wait: "question/start/1" } });
  assert.deepEqual([done.code, posts()[0]?.spec, posts()[0]?.ticket], [0, "950", null], done.error);
  assert.match(post({ ...message, spec: undefined, run: "chain" }).error, /no spec was found/);
  assert.match(post({ ...bare, workspace: "ecos", waits: { run: "chain", wait: "question/start/1" } }).error, /belongs to notebook, not ecos/);
});

test("wrong input exits 1 with a plain reason and keeps nothing", () => {
  const file = picture("good.png");
  const cases: [unknown, RegExp][] = [
    [{ ...message, title: undefined }, /"title" is missing/], [{ ...message, titel: "x" }, /unknown field "titel"/],
    [{ ...message, kind: "build" }, /"kind" must be "message", "question"/], [{ ...message, workspace: "constructor" }, /"workspace" must be "notebook", "choreo" or "ecos"/],
    [{ ...message, workspace: undefined }, /"workspace" is missing/], [{ ...message, project: "choreo" }, /name two workspaces/], [{ ...message, spec: "AVH-1" }, /"spec" is not an issue of notebook, such as "940"/],
    [{ ...message, spec: 940 }, /"spec" must be a string/], [{ ...message, links: [{ label: "x", url: "javascript:alert(1)" }] }, /not a web address/],
    [{ ...message, options: [] }, /a message takes no "options"/], [{ ...message, artifacts: [{ path: "a.png" }] }, /not an absolute path/],
    [{ ...message, artifacts: [{ path: file }, { path: "/nowhere/a.png" }] }, /there is no file/], [{ ...message, artifacts: [{ path: root }] }, /there is no file/],
    [{ ...message, artifacts: Array(13).fill({ path: file }) }, /more than 12/],
    ...["text", "links", "artifacts"].map((name): [unknown, RegExp] => [{ ...question, [name]: name === "text" ? "" : [] }, /takes no .*send a message beside it/]),
    [{ ...question, recommendation: "Left" }, /label of one of the options/], [{ ...question, why: undefined }, /"why" is missing/],
    [{ ...question, options: [{ label: "Above" }] }, /at least two/], [{ ...question, title: "x".repeat(1001) }, /longer than 1000/],
    [{ ...question, options: [...question.options, { label: "Something else" }] }, /the page adds it/],
  ];
  for (const [value, reason] of cases) {
    const done = post(value);
    assert.deepEqual([done.code, reason.test(done.error)], [1, true], done.error);
  }
  assert.equal(existsSync(join(folder, "posts")) ? posts().length : 0, 0);
  assert.deepEqual(existsSync(join(folder, "media")) ? readdirSync(join(folder, "media")) : [], []);
});

test("an artifact over 50 MB is refused", () => {
  const path = join(root, "big.bin");
  writeFileSync(path, ""); truncateSync(path, 50 * 1024 * 1024 + 1);
  assert.match(post({ ...message, artifacts: [{ path }] }).error, /larger than 50 MB/);
});

test("a secret link is never printed", () => {
  const good = post({ ...message, links: [{ label: "iPhone", url: "https://x.test/SECRET" }] });
  const broken = choreo(["post"], '{"links":[{"url":"https://x.test/SECRET"}');
  const bad = post({ ...message, links: [{ label: "x", url: "SECRET not a url" }] });
  assert.deepEqual([good.code, broken.code, bad.code], [0, 1, 1]);
  assert.doesNotMatch([good, broken, bad].map((each) => each.out + each.error).join(), /SECRET/);
});

test("content decides what shows in place", () => {
  const ftyp = (brand: string) => Buffer.from(`\0\0\0\x18ftyp${brand}`, "latin1");
  const shown = (content: Buffer | string, name = "file.png") => { const { type, shown } = typeOf(Buffer.from(content as string), name); return `${shown} ${type.split(";")[0]}`; };
  assert.deepEqual([shown(PNG, "a.txt"), shown(ftyp("qt  ")), shown(ftyp("isom")), shown(ftyp("heic")), shown("GIF89a")],
    ["image image/png", "video video/quicktime", "video video/mp4", "download application/octet-stream", "image image/gif"]);
  assert.deepEqual([shown("%PDF-1.7"), shown("<!-- x -->\n<!DOCTYPE html><p>"), shown("<p>x", "a.html"), shown('<?xml version="1.0"?><svg xmlns="x">'), shown("\x1b[31mred\x1b[0m é"), shown("a\0b"), shown("")],
    ["open application/pdf", "open text/html", "open text/html", "image image/svg+xml", "open text/plain", "download application/octet-stream", "open text/plain"]);
});

test("questions lists what is open, and an answer from chat closes it", () => {
  post(question); post({ ...question, key: "q2", spec: "939", ticket: undefined, run: undefined });
  assert.equal(choreo(["questions", "#940"]).out, "key: q\nwhere: notebook, spec 940, ticket 1200\nquestion: Above or below?\noptions: Above | Below\ndefault: Above");
  assert.equal(choreo(["questions"]).out.split("\n\n").length, 2);
  assert.match(choreo(["answer", "q", "--choice", "Left"]).error, /not one of .*Options: Above \| Below/);
  assert.equal(choreo(["answer", "nope", "--choice", "Above"]).code, 1);
  assert.equal(choreo(["answer", "q", "--choise", "Above"]).code, 1);
  assert.match(choreo(["answer", "q", "--choice", "Below", "--reason", "Easier"]).out, /Stored: "Below"/);
  assert.equal(choreo(["questions", "940"]).out, "No open questions on spec 940.");
  const { answer } = posts().find((each) => each.key === "q");
  assert.deepEqual([answer.choice, answer.reason, answer.by, answer.delivery], ["Below", "Easier", "chat", undefined]);
});

test("the same question posted again keeps its answer, and a changed one asks anew", () => {
  post(question); choreo(["answer", "q", "--choice", "Below"]);
  post({ ...question, why: "Reworded" });
  assert.equal(posts()[0].answer.choice, "Below");
  post({ ...question, recommendation: "Below" });
  assert.equal(posts()[0].answer, null);
});

test("a post that no page would show is refused", () => {
  const { spec, ...nowhere } = message;
  assert.match(post(nowhere).error, /no spec was found/);
});

test("post and attach still take a workspace as project, and store it as workspace", () => {
  const { workspace, ...rest } = message;
  assert.equal(post({ ...rest, project: "notebook" }).code, 0);
  assert.equal(post({ ...rest, key: "e", project: "EcosConnect", spec: "avh-1" }).code, 0);
  assert.equal(choreo(["attach"], JSON.stringify({ key: "k", project: "notebook", spec: "940", links: [{ label: "x", url: "https://x.test" }] })).code, 0);
  assert.deepEqual(posts().map((each) => [each.key, each.kind, each.workspace, each.spec, "project" in each]).sort(), [["e", "message", "ecos", "AVH-1", false], ["k", "attachment", "notebook", "940", false], ["k", "message", "notebook", "940", false]]);
});

test("questions asks which workspace is meant where a number has open ones in two", () => {
  post({ ...question, ticket: undefined, run: undefined, spec: "12" }); post({ ...question, workspace: "choreo", ticket: undefined, run: undefined, spec: "12" });
  const either = choreo(["questions", "12"]);
  assert.equal(either.code, 1);
  assert.match(either.error, /^spec 12 is in more than one workspace: name it as (notebook\/12 or choreo|choreo\/12 or notebook)\/12$/);
  assert.match(choreo(["questions", "choreo/#12"]).out, /^key: q\nwhere: choreo, spec 12\n(?!.*where)/s);
  assert.equal(choreo(["questions"]).out.split("\n\n").length, 2);
  assert.equal(choreo(["questions", "x/y"]).error, '"x/y" is not a spec, such as 940, 12 or AVH-26');
  assert.equal(choreo(["questions", "ecos/12"]).error, '"ecos/12" is not a spec, such as ecos/AVH-26');
});

test("answer asks which workspace is meant where a key is in two", () => {
  const bare = { ...question, key: "a/q", ticket: undefined, run: undefined };
  post(bare); post({ ...bare, workspace: "choreo", spec: "12" }); post({ ...message, workspace: "ecos", spec: "AVH-1", key: "a/q" });
  const either = choreo(["answer", "a/q", "--choice", "Below"]);
  assert.deepEqual([either.code, either.error], [1, "the key a/q is in more than one workspace: add --workspace notebook or --workspace choreo"]);
  assert.match(choreo(["answer", "a/q", "--choice", "Below", "--workspace", "nope"]).error, /--workspace must be "notebook"/);
  assert.equal(choreo(["answer", "a/q", "--choice", "Below", "--workspace", "choreo"]).code, 0);
  assert.deepEqual(posts().filter((each) => each.kind === "question").map((each) => [each.workspace, each.answer?.choice]).sort(), [["choreo", "Below"], ["notebook", undefined]]);
});

test("the same question for another wait keeps no answer", () => {
  post({ ...question, waits: { run: "r1", wait: "w" } });
  assert.equal(choreo(["answer", question.key, "--choice", "Below"]).code, 0);
  post({ ...question, waits: { run: "r2", wait: "w" } });
  assert.equal(posts()[0].answer, null);
});

test("follow moves a live run's messages, merges, and going back removes the entry", () => {
  mkdirSync(folder); writeFileSync(join(folder, "threads.json"), '{"other":"kept"}');
  const threads = () => JSON.parse(readFileSync(join(folder, "threads.json"), "utf8"));
  const moved = choreo(["follow", "940", "--thread", "second"]);
  assert.equal(moved.code, 0, moved.error);
  assert.match(moved.out, /Run: spec .*\nState: waiting\nPrevious thread: first \(Thread first\)\nNow heard by: second/);
  assert.deepEqual(threads(), { other: "kept", first: "second" });
  assert.match(choreo(["follow", "#940", "--thread", "third"]).out, /Previous thread: second/);
  assert.equal(choreo(["follow", "940", "--thread", "first"]).code, 0);
  assert.deepEqual(threads(), { other: "kept" });
});

test("follow says when nothing is live, and refuses a thread T3 does not have", () => {
  const ended = choreo(["follow", "939", "--thread", "second"]);
  assert.deepEqual([ended.code, /no live run/.test(ended.error)], [3, true]);
  assert.deepEqual([choreo(["follow", "940", "--thread", "nope"]).code, existsSync(join(folder, "threads.json"))], [1, false]);
});

test("follow asks which workspace is meant where two have a live spec of that number", () => {
  const db = new DatabaseSync(join(root, "t3/statev2.sqlite"));
  const run = db.prepare("insert into workflow_runs values (?, ?, ?, 'waiting', null, ?, null, null, null, '2026-12-30T10:00:00Z', null)");
  run.run("n12", "implement-spec", "Spec #12", '{"spec":12,"notify":"first"}'); run.run("c12", "choreo-implement-spec", "Spec #12", '{"spec":12,"notify":"first"}');
  db.close();
  const either = choreo(["follow", "12", "--thread", "second"]);
  assert.equal(either.code, 1);
  assert.match(either.error, /notebook\/12 or choreo\/12/);
  assert.match(choreo(["follow", "choreo/12", "--thread", "second"]).out, /Run: c12 /);
});

test("files that no post names go after a day, and none while a post cannot be read", () => {
  const store = openStore(folder);
  const { artifacts: [kept] } = store.post(checkPost({ ...message, artifacts: [{ path: picture("a.png") }] }));
  const media = join(folder, "media");
  const files = () => readdirSync(media).sort();
  const add = (name: string, hoursAgo: number) => { const at = new Date(Date.now() - hoursAgo * 3_600_000); writeFileSync(join(media, name), "x"); utimesSync(join(media, name), at, at); };
  const [old, young] = ["a".repeat(32), "b".repeat(32)];
  add(old, 25); add(young, 23); add("notes.txt", 25);
  const long = new Date(Date.now() - 48 * 3_600_000);
  utimesSync(join(media, kept!.id), long, long);
  const broken = join(folder, "posts", "broken.json");
  writeFileSync(broken, "{");
  assert.equal(store.sweep(), 0);
  assert.deepEqual(files(), [old, young, "notes.txt", kept!.id].sort());
  rmSync(broken);
  assert.equal(store.sweep(), 1);
  assert.deepEqual(files(), [young, "notes.txt", kept!.id].sort());
});

test("doctor says whether T3 Code can be read, and which queries fail, without what is in it", () => {
  const good = choreo(["doctor"]);
  assert.deepEqual([good.code, good.error], [0, ""]);
  assert.match(good.out, /^T3 Code can be read: all \d+ checks passed\.$/);
  const other = join(root, "changed");
  const doctor = () => { const done = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", cli, "doctor"], { encoding: "utf8", env: { ...process.env, CHOREO_FOLDER: folder, T3_FOLDER: other } }); return [done.status, done.stdout, done.stderr.trim()]; };
  assert.deepEqual(doctor(), [1, "", "T3 Code cannot be read:\ndatabase: its database is not there"]);
  const db = emptyT3(other);
  db.exec("insert into workflow_waits values ('r', 'w', 'a secret', null, ''); alter table workflow_waits rename column opened_at to at");
  db.close();
  assert.deepEqual(doctor(), [1, "", "T3 Code cannot be read in full:\nopen question: no such column: w.opened_at"]);
  assert.equal(choreo(["doctor", "x"]).code, 1);
  assert.equal(existsSync(folder), false);
});
