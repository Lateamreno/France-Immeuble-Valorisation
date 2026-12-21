import { test } from "node:test";
import assert from "node:assert/strict";
import { piecesOperation } from "./documents-operation.ts";

test("les pièces faites, à faire, attendues", () => {
  const p = piecesOperation([
    { _id: "a", decoupe: "estimation", file_name: "Estimation-decoupe-2026-12-21.pdf", path: "x", "Created Date": "2026-12-21" },
    { _id: "b", decoupe: "estimation", file_name: "Estimation-decoupe-2026-12-20.pdf", path: "y", "Created Date": "2026-12-20" },
    { _id: "c", name: "Règlement de copropriété", file_name: "rcp.pdf", path: "z" },
    { _id: "d", name: "DTG Volant", file_name: "dtg.pdf", path: "w" },
  ], [{ Statut: "En cours" }], 10);
  const e = Object.fromEntries(p.map((x) => [x.cle, x]));
  assert.equal(e.estimation.etat, "fait");
  assert.equal(e.estimation.docs[0].id, "a");
  assert.equal(e.estimation.detail, "2 versions");
  assert.equal(e.grille.etat, "a_faire");
  assert.equal(e.contrat.etat, "a_faire");
  assert.equal(e.edd.etat, "fait");
  assert.equal(e.dtg.etat, "fait");
  assert.equal(e.diagnostics.etat, "attendu");
  assert.equal(e.courriers.etat, "a_faire");
  assert.match(e.mandat.detail, /1 mandat en cours/);
});

test("sans lot occupé, pas de courrier à faire", () => {
  const e = Object.fromEntries(piecesOperation([], [], 0).map((x) => [x.cle, x]));
  assert.equal(e.courriers.etat, "a_venir");
});
