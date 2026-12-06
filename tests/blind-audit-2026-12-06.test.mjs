/**
 * Regression tests from a review of the chargen attribute step, the background item type
 * and the pack additions that came with them. Each block names the defect it pins.
 */
import "../build/foundry-shim.mjs";
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const readJson = (rel) => JSON.parse(read(rel));

/* ------------------------------------------------------------------ */
/* Foundry stand-ins for the character generator dialog               */
/* ------------------------------------------------------------------ */

const warnings = [];
const settings = new Map([["attributeMethod", "raw-order"]]);
/** Dice the stub Roll hands out, one array per evaluate(). */
let diceQueue = [];
/** Formulas every stub Roll was built with. */
const formulas = [];
/** Optional hook to hold a roll's evaluation open. */
let evaluateGate = null;

class StubRoll {
  constructor(formula) {
    this.formula = formula;
    this._formula = formula;
    formulas.push(formula);
  }

  async evaluate() {
    if (evaluateGate) await evaluateGate();
    const values = diceQueue.shift() ?? [1, 1, 1];
    const keep = /dl1$/.test(this.formula) ? values.length - 1 : values.length;
    const kept = [...values].sort((a, b) => b - a).slice(0, keep);
    let dropped = false;
    const lowest = Math.min(...values);
    this.dice = [{
      results: values.map((v) => {
        const discard = keep < values.length && !dropped && v === lowest;
        if (discard) dropped = true;
        return { result: v, active: !discard, discarded: discard };
      }),
    }];
    this.total = kept.reduce((a, b) => a + b, 0);
    this._evaluated = true;
    return this;
  }
}

globalThis.Roll = StubRoll;
globalThis.foundry.applications = {
  api: {
    HandlebarsApplicationMixin: (Base) => Base,
    ApplicationV2: class {
      constructor(options = {}) { this.options = options; }
      render() { return this; }
    },
  },
  handlebars: { renderTemplate: async () => "" },
};
globalThis.game = {
  settings: { get: (_ns, key) => settings.get(key) },
  i18n: { localize: (k) => k, format: (k) => k },
  user: { isGM: false, id: "u1" },
};
globalThis.ui = { notifications: { warn: (m) => warnings.push(m) } };
globalThis.CONFIG = {
  WWN: {
    abilityAbbreviations: { str: "STR", dex: "DEX", con: "CON", int: "INT", wis: "WIS", cha: "CHA" },
  },
  sounds: { dice: "" },
};
globalThis.ChatMessage = {
  getSpeaker: () => ({}),
  applyMode: () => {},
  create: async (data) => data,
};

const { WwnCharacterCreator } = await import("../module/dialog/character-creation.js");
const attrs = await import("../module/chargen/attributes.mjs");
const actions = WwnCharacterCreator.DEFAULT_OPTIONS.actions;

const actor = { name: "Test", img: "", getRollData: () => ({}), token: null };
const rowTarget = (ability) => ({ closest: () => ({ dataset: { ability } }) });

/** A dialog holding [9,12,15,6,18,3] placed in roll order under 3d6-in-order. */
function rolledDialog() {
  const app = new WwnCharacterCreator(actor);
  app.chargen = attrs.recordSets(attrs.createState({ method: "raw-order" }), [[9, 12, 15, 6, 18, 3]]);
  return app;
}

beforeEach(() => {
  warnings.length = 0;
  formulas.length = 0;
  diceQueue = [];
  evaluateGate = null;
  game.user.isGM = false;
});

describe("14-swap: a refused second click must not corrupt Undo", () => {
  it("Undo after a refused repeat click restores the rolled score", () => {
    const app = rolledDialog();
    actions.swapFourteen.call(app, {}, rowTarget("cha"));
    assert.equal(attrs.finalScores(app.chargen).cha, 14);

    actions.swapFourteen.call(app, {}, rowTarget("cha"));
    assert.equal(warnings.at(-1), "WWN.chargen.error.swapOnce");

    actions.clearSwap.call(app);
    assert.equal(attrs.finalScores(app.chargen).cha, 3, "Undo must put the rolled 3 back");
  });

  it("cannot be used to end up with two 14s", () => {
    const app = rolledDialog();
    actions.swapFourteen.call(app, {}, rowTarget("cha"));
    actions.swapFourteen.call(app, {}, rowTarget("cha"));
    actions.clearSwap.call(app);
    actions.swapFourteen.call(app, {}, rowTarget("int"));
    const fourteens = Object.values(attrs.finalScores(app.chargen)).filter((v) => v === 14);
    assert.equal(fourteens.length, 1, JSON.stringify(attrs.finalScores(app.chargen)));
  });
});

describe("14-swap: the row's value control shows the 14 that will be saved", () => {
  it("the swapped row's selected option reads 14, not the discarded roll", async () => {
    const app = rolledDialog();
    actions.swapFourteen.call(app, {}, rowTarget("cha"));
    const ctx = await app._prepareContext({});
    const cha = ctx.abilities.find((a) => a.id === "cha");
    assert.equal(cha.value, 14);
    assert.equal(cha.options[cha.slot], 14, `dropdown shows ${cha.options[cha.slot]}`);
  });

  it("other rows still list the rolled values", async () => {
    const app = rolledDialog();
    actions.swapFourteen.call(app, {}, rowTarget("cha"));
    const ctx = await app._prepareContext({});
    const str = ctx.abilities.find((a) => a.id === "str");
    assert.deepEqual(str.options, [9, 12, 15, 6, 18, 3]);
  });
});

describe("rolling: the house method's chat roll uses its real formula", () => {
  it("rolls 4d6dl1, so the posted totals match the assigned scores", async () => {
    const app = new WwnCharacterCreator(actor);
    app.chargen = attrs.createState({ method: "table" });
    diceQueue = Array.from({ length: 18 }, () => [6, 6, 6, 6]);
    await actions.rollScores.call(app);
    assert.equal(formulas.length, 18);
    assert.ok(formulas.every((f) => f === "4d6dl1"), `formulas: ${[...new Set(formulas)]}`);
    assert.deepEqual(app.chargen.sets[0], [18, 18, 18, 18, 18, 18]);
  });

  it("3d6 in order still rolls 3d6", async () => {
    const app = new WwnCharacterCreator(actor);
    diceQueue = Array.from({ length: 6 }, () => [1, 2, 3]);
    await actions.rollScores.call(app);
    assert.ok(formulas.every((f) => f === "3d6"));
    assert.deepEqual(app.chargen.sets[0], [6, 6, 6, 6, 6, 6]);
  });
});

describe("rolling: a roll that finishes after a method change is discarded", () => {
  it("does not restore the method the roll started under", async () => {
    const app = new WwnCharacterCreator(actor);
    let release;
    const held = new Promise((r) => { release = r; });
    let first = true;
    evaluateGate = async () => {
      if (first) { first = false; await held; }
    };
    const pending = actions.rollScores.call(app);
    app.chargen = attrs.setMethod(app.chargen, "raw-array");
    release();
    await pending;
    assert.equal(app.chargen.method, "raw-array");
    assert.deepEqual(app.chargen.sets, [], "the stale 3d6 result must not be installed");
    assert.equal(warnings.at(-1), "WWN.chargen.error.staleRoll");
  });

  it("keeps a GM override toggled while the roll was in flight", async () => {
    const app = new WwnCharacterCreator(actor);
    let release;
    const held = new Promise((r) => { release = r; });
    let first = true;
    evaluateGate = async () => {
      if (first) { first = false; await held; }
    };
    const pending = actions.rollScores.call(app);
    app.chargen = { ...app.chargen, override: true };
    release();
    await pending;
    assert.equal(app.chargen.override, true);
    assert.equal(app.chargen.sets.length, 1);
  });
});

/* ------------------------------------------------------------------ */
/* Manifest, settings, item types                                     */
/* ------------------------------------------------------------------ */

describe("system.json: background descriptions are sanitized server-side", () => {
  const manifest = readJson("system.json");

  it("declares the background description as an HTML field", () => {
    assert.deepEqual(manifest.documentTypes.Item.background.htmlFields, ["description"]);
  });

  it("every document type declares an htmlFields list", () => {
    for (const [doc, types] of Object.entries(manifest.documentTypes)) {
      for (const [type, def] of Object.entries(types)) {
        assert.ok(Array.isArray(def.htmlFields), `${doc}.${type} has no htmlFields`);
      }
    }
  });
});

describe("settings: every user-facing setting is reachable from a menu", () => {
  it("attributeMethod and every other named setting sits in a submenu section", async () => {
    const { WWN_SETTING_MENUS } = await import("../module/settings/menu-config.mjs");
    const src = read("module/settings.mjs");
    const named = [...src.matchAll(/registerWwnSetting\("([^"]+)",\s*\{([\s\S]*?)\n {2}\}\);/g)]
      .filter((m) => /\bname:/.test(m[2]))
      .map((m) => m[1]);
    assert.ok(named.includes("attributeMethod"), "probe did not find attributeMethod");
    const inMenu = new Set(Object.values(WWN_SETTING_MENUS).flatMap((menu) =>
      menu.sections.flatMap((s) => s.settings.map((e) => (typeof e === "string" ? e : e.key)))
    ));
    const missing = named.filter((k) => !inMenu.has(k));
    assert.deepEqual(missing, []);
  });
});

describe("item create dialog offers backgrounds", () => {
  it("CREATABLE_ITEM_TYPES lists background", () => {
    const src = read("module/documents/item.mjs");
    const block = src.slice(src.indexOf("const CREATABLE_ITEM_TYPES"), src.indexOf("]);", src.indexOf("const CREATABLE_ITEM_TYPES")));
    assert.match(block, /"background"/);
  });
});

/* ------------------------------------------------------------------ */
/* Packs                                                              */
/* ------------------------------------------------------------------ */

/** Foundry's own rule (common/data/validators.mjs isValidId). */
const VALID_ID = /^[a-zA-Z0-9]{16}$/;

function walkJson(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkJson(p, out);
    else if (e.name.endsWith(".json")) out.push(p);
  }
  return out;
}

describe("packs: every document id passes Foundry's id validator", () => {
  it("no source document carries an id Foundry would reject", () => {
    const bad = [];
    for (const file of walkJson(path.join(ROOT, "packs", "source"))) {
      const doc = JSON.parse(fs.readFileSync(file, "utf8"));
      if (doc._id !== undefined && !VALID_ID.test(doc._id)) {
        bad.push(`${path.relative(ROOT, file)}: ${doc._id}`);
      }
    }
    assert.deepEqual(bad, []);
  });
});

describe("packs: Final Repose", () => {
  const doc = readJson(
    "packs/source/abilities-wwn/Arts_Ppg5oHycFyEz3YFx/Healer_UGutV2IRZNIuA87t/Final_Repose_wwnArtFinalRep01.json"
  );

  it("offers no saving throw button — the art imposes a penalty, it allows no save", () => {
    assert.equal(doc.system.activation.save, "");
  });
});

/* ------------------------------------------------------------------ */
/* The `pc` actor alias                                               */
/* ------------------------------------------------------------------ */

describe("pc alias: the generator gate", () => {
  it("isNew accepts a pc actor with Character Creation ticked", async () => {
    const { WwnActor } = await import("../module/documents/actor.mjs");
    const pc = { type: "pc", system: { details: { chargen: true } } };
    assert.equal(WwnActor.prototype.isNew.call(pc), true);
  });
});

describe("background header sync", () => {
  const KEY = "system.details.background";
  const base = { itemType: "background", itemName: "Artisan", current: "", others: [] };

  it("covers the pc alias", async () => {
    const { backgroundNameUpdate } = await import("../module/helpers/background-name.mjs");
    assert.deepEqual(
      backgroundNameUpdate({ ...base, actorType: "pc", action: "create" }),
      { [KEY]: "Artisan" }
    );
  });

  it("follows a rename when the header still holds the old name", async () => {
    const { backgroundNameUpdate } = await import("../module/helpers/background-name.mjs");
    assert.deepEqual(
      backgroundNameUpdate({
        ...base, itemName: "Guild Artisan", previousName: "Artisan", current: "Artisan",
        actorType: "character", action: "rename",
      }),
      { [KEY]: "Guild Artisan" }
    );
  });

  it("leaves header text the player typed alone on a rename", async () => {
    const { backgroundNameUpdate } = await import("../module/helpers/background-name.mjs");
    assert.equal(
      backgroundNameUpdate({
        ...base, itemName: "Guild Artisan", previousName: "Artisan", current: "Exiled potter",
        actorType: "character", action: "rename",
      }),
      null
    );
  });

  it("the item document captures the old name and syncs on update", () => {
    const src = read("module/documents/item.mjs");
    const hook = (name) => {
      const at = src.indexOf(`  ${name}(`);
      assert.notEqual(at, -1, `${name} is not defined on the item document`);
      return src.slice(at, src.indexOf("\n  }", at));
    };
    assert.match(hook("async _preUpdate"), /this\.name/);
    assert.match(hook("_onUpdate"), /_syncBackgroundName\("rename", userId/);
  });
});
