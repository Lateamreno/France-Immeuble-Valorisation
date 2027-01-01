import { test } from "node:test";
import assert from "node:assert/strict";
import { estPaysage, ordonnerPlans, pagesDePlans, titreDuLot, titrePlan } from "./plans.ts";

const lots = [
  { id: "l3", numero: 3, Type_lot: "T2", surface_carrez: 34.2 },
  { id: "l9", numero: "9", Type_lot: "Boutique", surface_sol: 85 },
  { id: "lx" },
];

test("Le titre : saisi d'abord, sinon le niveau ou le lot", () => {
  assert.equal(titrePlan({ legende: " Appartement 3 — F3, 22 m² ", genre: "lot", lotId: "l3" }, lots), "Appartement 3 — F3, 22 m²");
  assert.equal(titrePlan({ genre: "etage", niveau: "1er étage" }, lots), "1er étage");
  assert.equal(titrePlan({ genre: "lot", lotId: "l3" }, lots), "Lot 3 — T2, 34,2 m²");
  assert.equal(titrePlan({ genre: "lot", lotId: "l9" }, lots), "Lot 9 — Boutique, 85 m²");
  assert.equal(titrePlan({ genre: "lot", lotId: "lx" }, lots), "Lot");
  assert.equal(titrePlan({ genre: "lot", lotId: "inconnu" }, lots), "");
  assert.equal(titrePlan({}), "");
  assert.equal(titreDuLot({ id: "a", Type_lot: "Cave" }), "Lot — Cave");
});

test("Un ou deux plans par page selon le format (MAV : « selon le format du plan »)", () => {
  const D = { largeur: 1500, hauteur: 2100 }; // debout
  const C = { largeur: 2200, hauteur: 1500 }; // couché
  const Q = { largeur: 1000, hauteur: 950 };  // presque carré : debout
  assert.equal(estPaysage(C), true);
  assert.equal(estPaysage(Q), false);
  assert.equal(estPaysage({}), false);
  assert.deepEqual(pagesDePlans([C, C, D, C, Q, C, C, C]).map((p) => p.length), [2, 1, 1, 1, 2, 1]);
  assert.deepEqual(pagesDePlans([]), []);
});

test("L'ordre de l'onglet, à rang égal l'ordre reçu", () => {
  const r = ordonnerPlans([{ ordre: 2, n: "c" }, { ordre: 0, n: "a" }, { ordre: 2, n: "d" }, { ordre: 1, n: "b" }]);
  assert.deepEqual(r.map((x) => x.n), ["a", "b", "c", "d"]);
});
