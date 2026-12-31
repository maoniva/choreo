import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pictureAt, pictureById } from "../src/pictures.ts";
import { openT3 } from "../src/runner/t3.ts";
import { addItem, askingT3 } from "./fixture.ts";

const root = mkdtempSync(join(tmpdir(), "choreo-pictures-"));
after(() => rmSync(root, { recursive: true, force: true }));
const picture = (path: string) => { mkdirSync(join(root, path, ".."), { recursive: true }); writeFileSync(join(root, path), Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(path)])); return join(root, path); };

test("a picture that a thread names is served only from the folder it works in, T3's attachments or the temporary folder", () => {
  const db = askingT3(join(root, "t3"));
  db.prepare("update orchestration_v2_projection_threads set payload_json = ? where thread_id = 'agent-1'").run(JSON.stringify({ worktreePath: join(root, "work") }));
  picture("work/in/own.png");
  const served = ["in/own.png", picture("work/whole.png"), `file://${picture("t3/attachments/shot.png")}`, picture("tmp/shot.png")];
  picture("private.png");
  symlinkSync(join(root, "private.png"), join(root, "work/link.png"));
  symlinkSync(root, join(root, "tmp/up"));
  const refused = [join(root, "private.png"), "../private.png", "%2e%2e/private.png", "link.png", join(root, "tmp/up/private.png"), picture("work-of-another/a.png"), picture("t3/other.png")];
  addItem(db, "agent-1", 1, { type: "assistant_message", text: [...served, ...refused].map((each) => `![it](${each})`).join("\n") });
  // Without a worktree a thread works in its project's checkout.
  db.prepare("insert into projection_projects values ('project', ?), ('other', ?)").run(join(root, "checkout"), join(root, "work"));
  const inCheckout = [picture("checkout/own.png"), "own.png", join(root, "tmp/shot.png")];
  const said = [...inCheckout, join(root, "work/whole.png")].map((each) => `![it](${each})`).join("\n");
  addItem(db, "first", 1, { type: "assistant_message", text: said });
  db.exec("insert into orchestration_v2_projection_threads values ('lost', 'x', '', '{}', 'gone')");
  addItem(db, "lost", 1, { type: "assistant_message", text: said });
  db.close();
  const runner = openT3(join(root, "t3"), "no-command", [join(root, "tmp")]);
  const shownIn = (thread: string) => runner.thread(thread)!.rows().flatMap((row) => (row.kind === "message" ? Object.keys(row.pictures) : []));
  assert.deepEqual(shownIn("agent-1"), served);
  assert.deepEqual(shownIn("first"), inCheckout);
  assert.deepEqual(shownIn("lost"), [join(root, "tmp/shot.png")]); // One whose project is not known.
});

test("a picture whose place was taken by a link to elsewhere is served no more", () => {
  const path = picture("later/a.png");
  const id = pictureAt(path, null, [join(root, "later")])!;
  assert.ok(pictureById(id));
  renameSync(path, join(root, "elsewhere.png"));
  symlinkSync(join(root, "elsewhere.png"), path);
  assert.equal(pictureById(id), null);
});
