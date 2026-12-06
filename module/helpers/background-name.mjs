import { isPc } from "./actor-types.mjs";

/**
 * The PC sheet header shows a free-text Background (`system.details.background`). A
 * background item added to a PC writes its name there, and takes it back out when the item
 * is removed, so the drop is visible from every tab.
 *
 * Pure: returns the actor update to make, or null for none.
 *
 * A rename follows the item only while the header still holds the old name, for the same
 * reason a delete does: text the player typed there is theirs.
 *
 * @param {object} p
 * @param {string} p.itemType
 * @param {string} p.itemName
 * @param {string} [p.previousName]  The item's name before a rename.
 * @param {string} p.actorType
 * @param {string} p.current    The header field's present text.
 * @param {string[]} p.others   Names of the actor's other background items.
 * @param {"create"|"delete"|"rename"} p.action
 * @returns {Record<string, string>|null}
 */
export function backgroundNameUpdate({
  itemType, itemName, previousName, actorType, current, others = [], action,
}) {
  if (itemType !== "background" || !isPc(actorType)) return null;
  const key = "system.details.background";
  if (action === "create") return current === itemName ? null : { [key]: itemName };
  // Text the player typed over the item's name is theirs: only undo our own write.
  if (action === "delete" && current === itemName) return { [key]: others[0] ?? "" };
  if (action === "rename" && previousName !== itemName && current === previousName) {
    return { [key]: itemName };
  }
  return null;
}
