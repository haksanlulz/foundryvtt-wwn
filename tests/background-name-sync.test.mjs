/**
 * A background item dropped on a PC must show in the sheet header.
 *
 * The header carries a free-text Background field (`system.details.background`). Dropping a
 * background item created the item and listed it only in the Config panel of the Details
 * tab, so from every other tab the drop looked like nothing happened and the header field
 * stayed as it was. The item document now writes its name into that field on create and
 * takes it back out on delete.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { backgroundNameUpdate } from "../module/helpers/background-name.mjs";

const KEY = "system.details.background";
const base = { itemType: "background", itemName: "Priest", actorType: "character", current: "", others: [] };

describe("backgroundNameUpdate", () => {
  it("writes the item's name into the header field on create", () => {
    assert.deepEqual(backgroundNameUpdate({ ...base, action: "create" }), { [KEY]: "Priest" });
  });

  it("replaces text already typed there", () => {
    assert.deepEqual(backgroundNameUpdate({ ...base, current: "Wanderer", action: "create" }), { [KEY]: "Priest" });
  });

  it("makes no update when the field already holds the name", () => {
    assert.equal(backgroundNameUpdate({ ...base, current: "Priest", action: "create" }), null);
  });

  it("clears the field when the item is deleted", () => {
    assert.deepEqual(backgroundNameUpdate({ ...base, current: "Priest", action: "delete" }), { [KEY]: "" });
  });

  it("falls back to another owned background on delete", () => {
    assert.deepEqual(
      backgroundNameUpdate({ ...base, current: "Priest", others: ["Soldier"], action: "delete" }),
      { [KEY]: "Soldier" }
    );
  });

  it("leaves text the player typed alone on delete", () => {
    assert.equal(backgroundNameUpdate({ ...base, current: "Exiled noble", action: "delete" }), null);
  });

  it("ignores other item types and other actor types", () => {
    assert.equal(backgroundNameUpdate({ ...base, itemType: "focus", action: "create" }), null);
    assert.equal(backgroundNameUpdate({ ...base, actorType: "npc", action: "create" }), null);
  });
});

describe("item document wiring", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "module/documents/item.mjs"), "utf8");

  it("syncs the name from both _onCreate and _onDelete", () => {
    const hook = (name) => {
      const at = src.indexOf(`  _${name}(`);
      assert.notEqual(at, -1, `_${name} is not defined on the item document`);
      return src.slice(at, src.indexOf("\n  }", at));
    };
    assert.match(hook("onCreate"), /_syncBackgroundName\("create", userId\)/);
    assert.match(hook("onDelete"), /_syncBackgroundName\("delete", userId\)/);
  });

  it("runs only on the client that made the change", () => {
    const at = src.indexOf("  _syncBackgroundName(");
    assert.notEqual(at, -1);
    assert.match(src.slice(at, src.indexOf("\n  }", at)), /game\.user\.id !== userId/);
  });
});
