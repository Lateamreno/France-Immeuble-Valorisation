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
  // Un mandat en bloc en cours ne compte pas pour le mandat par lots.
  assert.equal(e.mandat.etat, "a_faire");
  assert.equal(e.mandat.mandat, undefined);
});

test("le mandat par lots : créé à faire signer, puis fait", () => {
  const cree = Object.fromEntries(piecesOperation([], [{ _id: "m1", par_lots: true, Statut: "A rédiger", numero: 2140 }], 2).map((x) => [x.cle, x]));
  assert.equal(cree.mandat.etat, "a_faire");
  assert.deepEqual(cree.mandat.mandat, { id: "m1", numero: "2140" });
  assert.match(cree.mandat.detail, /n° 2140 créé/);
  const signe = Object.fromEntries(piecesOperation(
    [{ _id: "p", MANDAT: "m1", file_name: "Mandat-2140.pdf", path: "q" }],
    [{ _id: "m1", par_lots: true, Statut: "En cours", numero: 2140, date_signature: "2026-12-22" }, { _id: "m0", par_lots: true, Statut: "Annulé" }], 2,
  ).map((x) => [x.cle, x]));
  assert.equal(signe.mandat.etat, "fait");
  assert.equal(signe.mandat.docs[0].nom, "Mandat-2140.pdf");
});

test("sans lot occupé, pas de courrier à faire", () => {
  const e = Object.fromEntries(piecesOperation([], [], 0).map((x) => [x.cle, x]));
  assert.equal(e.courriers.etat, "a_venir");
});

test("les offres aux locataires : à faire, puis faites", () => {
  const a = Object.fromEntries(piecesOperation([], [], 2, { aFaire: 1, total: 2, texte: "1 notifiée sur 2" }).map((x) => [x.cle, x]));
  assert.equal(a.offre.etat, "a_faire");
  assert.equal(a.offre.detail, "1 notifiée sur 2");
  const f = Object.fromEntries(piecesOperation([{ _id: "o", decoupe: "offre", file_name: "Offre-locataire-lot-1.pdf", path: "p" }], [], 2, { aFaire: 0, total: 2, texte: "2 notifiées sur 2" }).map((x) => [x.cle, x]));
  assert.equal(f.offre.etat, "fait");
  assert.equal(f.offre.docs.length, 1);
});

test("le comparatif des devis : à faire, puis fait une fois fabriqué", () => {
  const a = Object.fromEntries(piecesOperation([], [], 0, undefined, { recus: 3, texte: "4 demandes · 3 devis reçus" }).map((x) => [x.cle, x]));
  assert.equal(a.devis.etat, "a_faire");
  assert.equal(a.devis.detail, "4 demandes · 3 devis reçus");
  assert.equal(a.devis.ecran, "decoupe-prestataires");
  const docs = [
    { _id: "c", decoupe: "comparatif", file_name: "Comparatif-devis.pdf", path: "p" },
    { _id: "d", decoupe: "devis", name: "Devis diagnostics — Actif", file_name: "devis.pdf", path: "q" },
  ];
  const f = Object.fromEntries(piecesOperation(docs, [], 0).map((x) => [x.cle, x]));
  assert.equal(f.devis.etat, "fait");
  assert.equal(f.devis.docs.length, 1);
  /* Un devis reçu ne passe pas pour les diagnostics eux-mêmes. */
  assert.equal(f.diagnostics.etat, "attendu");
});
