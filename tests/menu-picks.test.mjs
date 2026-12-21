import assert from "node:assert/strict";
import test from "node:test";
import { budgetLimit, menuPicks } from "../lib/menu-picks.ts";

test("budget options use paise and ignore unsupported query values", () => {
  assert.deepEqual(["50", "100", "150", "0", ["50"], undefined].map(budgetLimit), [5000, 10000, 15000, 0, 0, 0]);
});

test("picks combine favourites with repeat orders and skip unavailable dishes", () => {
  const items = ["tea", "rice", "idli", "milk", "dosa", "toast"].map(id => ({ id, soldOut: id === "milk" }));
  const history = new Map([["milk", 8], ["dosa", 4], ["tea", 1], ["idli", 2]]);
  assert.deepEqual(menuPicks(items, new Set(["rice"]), history), ["dosa", "rice", "idli"]);
  assert.deepEqual(menuPicks(items, new Set(), new Map()), []);
});
