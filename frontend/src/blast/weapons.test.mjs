import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_WEAPON_ID, WEAPONS, weaponById } from "./weapons.mjs";

test("the arsenal offers several weapons with unique ids and hotkeys", () => {
  assert.ok(WEAPONS.length >= 6);
  assert.equal(new Set(WEAPONS.map((weapon) => weapon.id)).size, WEAPONS.length);
  assert.deepEqual(WEAPONS.map((weapon) => weapon.hotkey), WEAPONS.map((_, index) => String(index + 1)));
});

test("weapons are ordered from the smallest to the largest blast", () => {
  for (let index = 1; index < WEAPONS.length; index += 1) {
    assert.ok(WEAPONS[index].blastRadius > WEAPONS[index - 1].blastRadius, WEAPONS[index].id);
  }
});

test("every crater and fireball sits inside its own blast radius", () => {
  for (const weapon of WEAPONS) {
    assert.ok(weapon.craterRadius > 0 && weapon.craterRadius < weapon.blastRadius, weapon.id);
    assert.ok(weapon.craterDepth > 0, weapon.id);
    assert.ok(weapon.fireballRadius > 0 && weapon.fireballRadius <= weapon.blastRadius, weapon.id);
  }
});

test("only nuclear weapons raise a mushroom cloud", () => {
  for (const weapon of WEAPONS) assert.equal(weapon.mushroomHeight > 0, weapon.nuclear, weapon.id);
  assert.ok(WEAPONS.some((weapon) => weapon.nuclear));
});

test("an unknown id falls back to the default weapon", () => {
  assert.equal(weaponById("missing").id, DEFAULT_WEAPON_ID);
  assert.equal(weaponById(WEAPONS[2].id), WEAPONS[2]);
});
