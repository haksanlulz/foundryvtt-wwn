/**
 * Pack data the chat card and Foundry's importer read directly.
 *
 * - `system.activation.save` is looked up in CONFIG.WWN.saves by key, so a capitalised
 *   value ("Mental") or one with a modifier ("Physical (-2)") draws no save button.
 * - Foundry document ids are 16 alphanumeric characters; an embedded effect with a longer
 *   id is refused when the pack is imported.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(process.cwd(), "packs", "source");
const SAVE_KEYS = new Set(["physical", "evasion", "mental", "luck"]);
const ID = /^[A-Za-z0-9]{16}$/;

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith(".json")) yield full;
  }
}

const docs = [...walk(ROOT)].map((file) => ({
  file: path.relative(ROOT, file),
  doc: JSON.parse(fs.readFileSync(file, "utf8")),
}));

describe("pack data", () => {
  it("reads a non-trivial number of pack documents", () => {
    assert.ok(docs.length > 500, `only ${docs.length} documents found under ${ROOT}`);
  });

  it("every activation.save is blank or a save key", () => {
    const bad = docs
      .filter(({ doc }) => {
        const save = doc?.system?.activation?.save;
        return typeof save === "string" && save !== "" && !SAVE_KEYS.has(save);
      })
      .map(({ file, doc }) => `${file}: ${JSON.stringify(doc.system.activation.save)}`);
    assert.deepEqual(bad, []);
  });

  it("every embedded effect id is 16 alphanumeric characters", () => {
    const bad = [];
    for (const { file, doc } of docs) {
      for (const effect of doc?.effects ?? []) {
        if (!ID.test(effect._id ?? "")) bad.push(`${file}: ${effect._id}`);
      }
    }
    assert.deepEqual(bad, []);
  });
});
