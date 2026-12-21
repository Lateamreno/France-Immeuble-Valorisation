import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculerEstimationDecoupe, unitesDeVente, honorairesSurNet, lireReglages, lireGardee,
  FRAIS_DEFAUT, FORMULES_DEFAUT, type LigneGrille,
} from "./estimation-decoupe.ts";

const ligne = (i: number, occupe: boolean, prixHai: number, surface = 50, loyer = 12000): LigneGrille => ({
  id: `l${i}`, numero: String(i), designation: "T2", destination: "Logement", surface, occupe,
  loyerAnnuel: occupe ? loyer : 0, annexes: [], annexesIds: [], annexeSeule: false, prixHai, source: "saisi",
});

test("honoraires sur le net vendeur, pas sur le HAI", () => {
  assert.equal(honorairesSurNet(2_835_000, 5), 135_000);
  assert.equal(honorairesSurNet(105, 5), 5);
  assert.equal(honorairesSurNet(0, 5), 0);
});

test("Nanterre, à la manière de la V2 : 11 lots, 10 occupés, 2 835 000 € HAI", () => {
  const lignes = Array.from({ length: 11 }, (_, i) => ligne(i + 1, i < 10, i === 10 ? 235_000 : 260_000));
  const e = calculerEstimationDecoupe({
    lignes, bloc: { hai: 1_900_000, nv: 1_805_000 }, frais: FRAIS_DEFAUT, formules: FORMULES_DEFAUT,
  });
  assert.equal(e.decoupeHai, 2_835_000);
  assert.equal(e.occupes, 10);
  assert.equal(e.libres, 1);
  assert.equal(e.totalFrais, 22_275);
  assert.equal(e.forfait.montage, 21_500);
  assert.equal(e.forfait.signature, 5_000);
  assert.equal(e.forfait.solde, 16_500);
  assert.equal(e.forfait.commission, 135_000);
  assert.equal(e.forfait.total, 156_500);
  assert.equal(e.succes.commission, 185_467);
  assert.equal(e.bilan.bloc.net, 1_805_000);
  assert.equal(e.bilan.forfait.net, 2_835_000 - 156_500 - 22_275);
  assert.equal(e.gainForfait, e.bilan.forfait.net - 1_805_000);
  assert.equal(e.surplus, 935_000);
  assert.ok(Math.abs((e.surplusPct ?? 0) - 49.2) < 0.1);
});

test("une ligne sans prix est signalée, pas comptée", () => {
  const e = calculerEstimationDecoupe({
    lignes: [ligne(1, true, 200_000), ligne(2, false, 0)],
    bloc: { hai: 300_000, nv: 285_000 }, frais: FRAIS_DEFAUT, formules: FORMULES_DEFAUT,
  });
  assert.equal(e.decoupeHai, 200_000);
  assert.deepEqual(e.sansPrix.map((l) => l.id), ["l2"]);
});

test("unités de vente : annexes rattachées au lot, annexes libres à part", () => {
  const u = unitesDeVente([
    { _id: "a", numero: "1", Destination: "Logement", Type_lot: "T3", Type_bail: "Nu", loyer: "1000", surface_carrez: "57.9", etage: "1" },
    { _id: "b", numero: "10", Destination: "Commerce", Type_lot: "Association", Type_bail: "3/6/9", loyer: "2272", surface_carrez: "62", etage: "0" },
    { _id: "c", numero: "24", Destination: "Cave", Type_lot: "Cave", Type_bail: "Rattaché à un lot", lot_rattache: "a" },
    { _id: "d", numero: "14", Destination: "Parking", Type_bail: "Rattaché à un lot", lot_rattache: "a" },
    { _id: "e", numero: "22", Destination: "Cave", Type_lot: "Cave", Type_bail: "Vide" },
    { _id: "f", numero: "2", Destination: "Logement", Type_lot: "T2", Type_bail: "Vide", loyer: "0", archived: true },
  ]);
  assert.deepEqual(u.map((x) => x.id), ["a", "b", "e"]);
  assert.deepEqual(u[0].annexes, ["parking 14", "cave 24"]);
  assert.equal(u[0].designation, "T3 — 1er étage");
  assert.equal(u[0].occupe, true);
  assert.equal(u[0].loyerAnnuel, 12_000);
  assert.equal(u[1].designation, "Commerce (Association) — RDC");
  assert.equal(u[2].annexeSeule, true);
  assert.equal(u[2].occupe, false);
});

test("réglages relus avec les valeurs par défaut", () => {
  const r = lireReglages({ frais: { geometre: "8000", notaire: -3 }, formules: { tauxForfait: 4 } });
  assert.equal(r.frais.geometre, 8000);
  assert.equal(r.frais.notaire, FRAIS_DEFAUT.notaire);
  assert.equal(r.formules.tauxForfait, 4);
  assert.equal(r.formules.tauxSucces, 7);
  assert.equal(lireGardee({}), null);
  const g = lireGardee({ le: "2026-12-21", lignes: [{ id: "a", prixHai: "100", source: "retenu" }], bloc: { hai: 1, nv: 1 } });
  assert.equal(g?.lignes[0].prixHai, 100);
  assert.equal(g?.lignes[0].source, "retenu");
});

test("grille sans estimation : les prix retenus, lot et annexes", async () => {
  const { grilleDepuisRetenus } = await import("./estimation-decoupe.ts");
  const g = grilleDepuisRetenus([
    { _id: "a", numero: "1", Destination: "Logement", Type_lot: "T2", prix_retenu: "300000" },
    { _id: "c", numero: "9", Destination: "Cave", lot_rattache: "a", prix_retenu: 5000 },
    { _id: "b", numero: "2", Destination: "Logement", Type_lot: "T3" },
  ]);
  assert.deepEqual(g.map((l) => [l.id, l.prixHai, l.source]), [["a", 305000, "retenu"], ["b", 0, "aucun"]]);
});
