import { test } from "node:test";
import assert from "node:assert/strict";
import { estDetail, etapeDetail, horsSite, manques, regrouperOperations, type LotDetail } from "./vente-detail.ts";

const now = new Date("2026-12-18T12:00:00Z");
const lot = (o: Partial<LotDetail>): LotDetail => ({
  id: "x", libelle: "Lot 1 — T2", statut: 4, archive: false, photos: 5, dossier: true, dpeManquant: false, loue: false, visites: [], prix: 300000, ...o,
});

test("une fiche de détail : née d'une scission, ou créée comme telle", () => {
  assert.equal(estDetail({ lot_de: "im1" }), true);
  assert.equal(estDetail({ vente_detail: true }), true);
  assert.equal(estDetail({ en_copropriete: true }), false, "un local en copropriété reste chez les immeubles");
  assert.equal(estDetail({}), false);
});

test("l'étape d'un lot", () => {
  assert.equal(etapeDetail(lot({ statut: 4 }), now), "preparer");
  assert.equal(etapeDetail(lot({ statut: 6 }), now), "en_ligne");
  assert.equal(etapeDetail(lot({ statut: 6, visites: ["2026-12-10T10:00:00Z"] }), now), "visites");
  assert.equal(etapeDetail(lot({ statut: 6, visites: ["2026-10-01T10:00:00Z"] }), now), "en_ligne", "une visite ancienne ne compte plus");
  assert.equal(etapeDetail(lot({ statut: 7 }), now), "offre");
  assert.equal(etapeDetail(lot({ statut: 9 }), now), "offre");
  assert.equal(etapeDetail(lot({ statut: 11 }), now), "vendu");
  assert.equal(etapeDetail(lot({ statut: 6, prixVendu: 290000 }), now), "vendu");
});

test("ce qui manque pour partir en ligne", () => {
  assert.deepEqual(manques(lot({})), []);
  assert.deepEqual(manques(lot({ prix: undefined, photos: 1, dossier: false, dpeManquant: true })), ["prix", "photos", "dossier", "DPE"]);
});

test("les lots réunis par immeuble, la maison seule à part, et les totaux", () => {
  const parents = new Map([["im1", { titre: "55 rue Volant", sousTitre: "Nanterre (92)" }]]);
  const ops = regrouperOperations([
    lot({ id: "a", lotDe: "im1", libelle: "Lot 10 — T3", statut: 6 }),
    lot({ id: "b", lotDe: "im1", libelle: "Lot 2 — T2", statut: 11, prix: 310000, prixVendu: 305000 }),
    lot({ id: "c", lotDe: "im1", libelle: "Lot 3 — Studio", statut: 4, photos: 0 }),
    lot({ id: "m", libelle: "Maison — Sens (89)", statut: 4, prix: 250000 }),
  ], parents, now);
  assert.equal(ops.length, 2);
  const volant = ops.find((o) => o.id === "im1")!;
  assert.equal(volant.titre, "55 rue Volant");
  assert.equal(volant.seul, false);
  assert.deepEqual(volant.lots.map((l) => l.id), ["b", "c", "a"], "tri naturel : Lot 2, Lot 3, Lot 10");
  assert.deepEqual(volant.totaux, { lots: 3, vendus: 1, enLigne: 1, offres: 0, realise: 305000, vise: 910000 });
  assert.deepEqual(volant.lots.find((l) => l.id === "c")!.manques, ["photos"]);
  const maison = ops.find((o) => o.id === "m")!;
  assert.equal(maison.seul, true);
  assert.equal(maison.titre, "Maison — Sens (89)");
  assert.equal(ops[0].id, "im1", "l'opération la plus avancée d'abord");
});

test("le site : aucun lot de découpe, sauf les murs occupés (MAV, 18/12)", () => {
  const appart = [{ Destination: "Logement", Type_bail: "Vide" }];
  const murs = [{ Destination: "Commerce", Type_bail: "Commercial 3/6/9", loyer: 4000 }];
  const mursVides = [{ Destination: "Commerce", Type_bail: "Vide" }];
  assert.match(horsSite({ lot_de: "im1" }, appart) ?? "", /pas sur le site/);
  assert.match(horsSite({ lot_de: "im1" }, [{ Destination: "Logement", Type_bail: "Habitation", loyer: 800 }]) ?? "", /pas sur le site/, "un logement loué non plus");
  assert.equal(horsSite({ lot_de: "im1" }, murs), undefined, "les murs occupés y vont");
  assert.match(horsSite({ vente_detail: true }, mursVides) ?? "", /pas sur le site/, "des murs vides non");
  assert.equal(horsSite({}, appart), undefined, "un immeuble n'est pas concerné");
});
