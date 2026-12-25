import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aSavoirAvant, concerne, copiePour, docFicheLot, ficheDeLUnite, ficheLotDe, libelleLot, rangStatut,
  regrouperLots, reglementAuCoffre, statutInitial, unitesDeVente, ventiler,
} from "./scission.ts";

const LOTS = [
  { _id: "a", numero: 1, Destination: "Commerce", Type_lot: "Boutique", etage: "0", surface_carrez: 58, loyer: 1800, prix_retenu: 310000 },
  { _id: "b", numero: 2, Destination: "Logement", Type_lot: "T2", etage: 2, surface_carrez: 34.25, loyer: 950, prix_retenu: 189000 },
  { _id: "c", numero: 12, Destination: "Cave", vente_avec: "b", prix_retenu: 4000 },
  { _id: "d", numero: 3, Destination: "Logement", Type_lot: "T3", etage: 3, surface_carrez: 61 },
  { _id: "e", numero: 20, Destination: "Parking", prix_retenu: 15000 },
  { _id: "f", numero: 21, Destination: "Parking", vente_avec: "disparu", prix_retenu: 15000 },
];

test("unités de vente : une cave rattachée part avec son lot, un parking seul se vend seul", () => {
  const u = unitesDeVente(LOTS);
  assert.deepEqual(u.map((x) => x.id), ["a", "b", "d", "e", "f"]);
  const t2 = u[1];
  assert.deepEqual(t2.lotIds, ["b", "c"]);
  assert.equal(t2.libelle, "Lot 2 — T2, 2e étage, 34,3 m² + cave 12");
  assert.equal(t2.prixHai, 193000);
  assert.equal(t2.loyer, 950);
  assert.ok(t2.loue);
  assert.equal(u[0].libelle, "Lot 1 — Boutique, rez-de-chaussée, 58 m²");
  assert.equal(u[3].libelle, "Lot 20 — Parking");
  assert.equal(u[4].lotIds.length, 1, "un rattachement vers un lot disparu est ignoré");
});

test("unités de vente : sans prix retenu, pas de total, et on dit lequel manque", () => {
  const t3 = unitesDeVente(LOTS)[2];
  assert.equal(t3.prixHai, undefined);
  assert.deepEqual(t3.sansPrix, ["Lot 3 — T3, 3e étage, 61 m²"]);
  assert.equal(t3.loue, false);
  assert.match(aSavoirAvant(t3)[0], /Sans prix retenu/);
  assert.deepEqual(aSavoirAvant(unitesDeVente(LOTS)[0]), []);
});

test("libellé d'un lot : ce qu'on a, sans trou", () => {
  assert.equal(libelleLot({ numero: 4 }), "Lot 4");
  assert.equal(libelleLot({ Destination: "Logement", etage: "-1" }), "Lot — Logement, sous-sol 1");
  assert.equal(libelleLot({ numero: 7, Type_lot: "Studio", etage: 1, surface_sol: 18 }), "Lot 7 — Studio, 1er étage, 18 m²");
});

test("statut de départ : celui de l'immeuble avant la vente, jamais commercialisé d'office", () => {
  assert.equal(statutInitial("2 - Estimation"), "2 - Estimation");
  assert.equal(statutInitial("6 - Commercialisé (all)"), "4 - OK pour vendre");
  assert.equal(statutInitial("11 - VENDU"), "4 - OK pour vendre");
  assert.equal(statutInitial(undefined), "4 - OK pour vendre");
  assert.equal(rangStatut("10 - Acte programmé"), 10);
});

test("prix : honoraires inclus ventilé au taux du mandat de l'immeuble", () => {
  assert.deepEqual(ventiler(210000, 5), { nv: 200000, honos: 10000 });
  assert.deepEqual(ventiler(193000, 4), { nv: 185577, honos: 7423 });
});

const IMMEUBLE = {
  _id: "im1", Statut: "6 - Commercialisé (all)", AGENT: "ag1", PROPRIETAIRE: "c1", source: "Réseau",
  adresse_ville: "Nanterre", adresse_rue: "rue Volant", adresse_numero_rue: "55", adresse_zipcode: "92000",
  emp_population: 96000, photo_main_compressed: "x.jpg", year_constru: 1930,
  prix_hai: 2400000, descriptif: "L'immeuble entier", plu_zone: "UA", ter_surface: 400, LOTs: ["a"], MANDATs: ["m1"],
  site_statut: "en_ligne", archived: false, etude_decoupe: { lots: {} },
};

test("fiche du lot : ce qu'elle reprend de l'immeuble, et ce qu'elle ne reprend pas", () => {
  const u = unitesDeVente(LOTS)[1];
  const doc = docFicheLot(IMMEUBLE, u, 5, "2026-11-22T08:00:00.000Z");
  assert.equal(doc.lot_de, "im1");
  assert.deepEqual(doc.lots_origine, ["b", "c"]);
  assert.equal(doc.lot_libelle, u.libelle);
  assert.equal(doc.en_copropriete, true);
  assert.equal(doc.Statut, "4 - OK pour vendre");
  assert.equal(doc.AGENT, "ag1");
  assert.equal(doc.PROPRIETAIRE, "c1");
  assert.equal(doc.adresse_rue, "rue Volant");
  assert.equal(doc.emp_population, 96000);
  assert.equal(doc.prix_hai, 193000);
  assert.equal(doc.prix_nv, 183810);
  assert.equal(doc.prix_honos_ttc, 9190);
  for (const k of ["_id", "descriptif", "plu_zone", "ter_surface", "LOTs", "MANDATs", "site_statut", "etude_decoupe", "photo_main_compressed"]) {
    assert.ok(!(k in doc), `${k} ne doit pas être repris`);
  }
  const sansPrix = docFicheLot(IMMEUBLE, unitesDeVente(LOTS)[2], 5, "2026-11-22T08:00:00.000Z");
  assert.ok(!("prix_hai" in sansPrix));
});

test("copies : rattachées à la fiche, renvois traduits, lien vers l'origine", () => {
  const corr = new Map([["b", "b2"], ["c", "c2"], ["loc1", "loc2"]]);
  const cave = copiePour({ ...LOTS[2], IMMEUBLE: "im1", site_rang: 3, "Created By": "x" }, "fiche", "t", corr);
  assert.equal(cave.IMMEUBLE, "fiche");
  assert.equal(cave.origine, "c");
  assert.equal(cave.vente_avec, "b2");
  assert.ok(!("site_rang" in cave) && !("_id" in cave) && !("Created By" in cave));
  const bail = copiePour({ _id: "bail1", IMMEUBLE: "im1", LOTs: ["b", "z"], LOCATAIREs: ["loc1"], loyer_init: 900 }, "fiche", "t", corr);
  assert.deepEqual(bail.LOTs, ["b2"]);
  assert.deepEqual(bail.LOCATAIREs, ["loc2"]);
  assert.equal(bail.loyer_init, 900);
  const seul = copiePour({ _id: "x", lot_rattache: "ailleurs" }, "fiche", "t", corr);
  assert.equal(seul.lot_rattache, null, "un renvoi hors de l'unité tombe");
  assert.ok(concerne({ LOTs: ["z", "c"] }, ["b", "c"]));
  assert.ok(!concerne({ LOTs: ["z"] }, ["b", "c"]));
  assert.ok(!concerne({}, ["b"]));
});

test("fiches déjà créées : retrouvées par le lot principal, une fiche archivée ne compte plus", () => {
  const u = unitesDeVente(LOTS)[1];
  const fiches = [
    ficheLotDe({ _id: "f0", lots_origine: ["b", "c"], archived: true, Statut: "0 - RETIRé" }),
    ficheLotDe({ _id: "f1", lot_libelle: "Lot 2", lots_origine: ["b", "c"], Statut: "4 - OK pour vendre", prix_hai: 193000 }),
  ];
  assert.equal(ficheDeLUnite(u, fiches)?.id, "f1");
  assert.equal(ficheDeLUnite(unitesDeVente(LOTS)[0], fiches), undefined);
});

test("règlement de copropriété : reconnu à son nom", () => {
  assert.ok(reglementAuCoffre([{ name: "Règlement de copropriété 2024.pdf" }]));
  assert.ok(reglementAuCoffre([{ file_name: "EDD - état descriptif de division.pdf" }]));
  assert.ok(!reglementAuCoffre([{ name: "Règlement intérieur.pdf" }, { name: "Bail lot 2.pdf" }]));
});

test("tableau de bord : les lots se rangent sous leur immeuble, le reste ne bouge pas", () => {
  const c = (id: string, lotDe?: string) => ({ id, lotDe });
  assert.deepEqual(regrouperLots([c("x"), c("l1", "im"), c("y"), c("im"), c("l2", "im")]).map((k) => k.id), ["x", "y", "im", "l1", "l2"]);
  assert.deepEqual(regrouperLots([c("x"), c("l1", "im"), c("y"), c("l2", "im")]).map((k) => k.id), ["x", "l1", "l2", "y"], "immeuble absent : à la place du premier lot");
  const sans = [c("a"), c("b")];
  assert.equal(regrouperLots(sans), sans);
  const n = (id: string, lot: string) => ({ id, lotDe: "im", lot });
  assert.deepEqual(regrouperLots([n("c", "Lot 10 — T3"), n("a", "Lot 2 — T2"), { id: "im" }, n("b", "Lot 1 — Boutique")]).map((k) => k.id),
    ["im", "b", "a", "c"], "entre eux, dans l'ordre des numéros");
});

test("le prix signé au mandat par lots l'emporte sur les prix retenus", () => {
  const u = unitesDeVente(LOTS, [{ numero: "2", hai: 205000 }, { numero: "3", hai: 0 }]);
  assert.equal(u[1].prixHai, 205000);
  assert.equal(u[1].source, "mandat");
  assert.deepEqual(u[1].sansPrix, []);
  assert.equal(u[2].prixHai, undefined, "une ligne à 0 € ne fixe rien");
  assert.equal(u[0].source, "retenus");
});

test("une offre sur plusieurs lots : une fiche qui les réunit (MAV, 20/11)", async () => {
  const { docFicheReunie, refusReunion } = await import("./scission.ts");
  const f1 = { _id: "f1", lot_de: "imm", lot_libelle: "Lot 1 — T2", lots_origine: ["l1"], Statut: "6 - Commercialisé (all)", prix_hai: 210000, prix_nv: 200000, prix_honos_ttc: 10000, adresse_ville: "Ivry-sur-Seine", AGENT: "a1", vente_detail: true, photo_main_compressed: "x" };
  const f2 = { _id: "f2", lot_de: "imm", lot_libelle: "Lot 2 — T3", lots_origine: ["l2", "c12"], Statut: "7 - Sous offre", prix_hai: 315000, prix_nv: 300000, prix_honos_ttc: 15000 };
  const d = docFicheReunie([f1, f2], "2026-12-23T10:00:00Z");
  assert.equal(d.lot_libelle, "Lots réunis : Lot 1 — T2 + Lot 2 — T3");
  assert.deepEqual(d.lots_origine, ["l1", "l2", "c12"]);
  assert.deepEqual(d.lots_reunis, ["f1", "f2"]);
  assert.equal(d.prix_hai, 525000);
  assert.equal(d.prix_nv, 500000);
  assert.equal(d.Statut, "7 - Sous offre");
  assert.equal(d.lot_de, "imm");
  assert.equal(d.AGENT, "a1");
  assert.equal(d.adresse_ville, "Ivry-sur-Seine");
  assert.equal(d.photo_main_compressed, undefined);
  /* Un prix manquant : pas de somme fausse. */
  assert.equal(docFicheReunie([f1, { ...f2, prix_hai: undefined }], "x").prix_hai, undefined);
  assert.equal(refusReunion([f1], "imm"), "Choisissez au moins deux lots.");
  assert.equal(refusReunion([f1, { ...f2, lot_de: "autre" }], "imm"), "Ces lots ne sont pas tous de cet immeuble.");
  assert.equal(refusReunion([f1, { ...f2, Statut: "9 - Sous compromis" }], "imm"), "Un de ces lots est déjà sous compromis ou vendu.");
  assert.equal(refusReunion([f1, f2], "imm"), undefined);
});

test("Nanterre : le numéro au mandat se lit au « N° copro », les annexes rattachées suivent leur lot", async () => {
  const { unitesDeVente, numerosAuMandat } = await import("./scission.ts");
  const lots = [
    { _id: "c10", numero: "10", Destination: "Commerce", lots_copro: "101", loyer: 2272.61 },
    { _id: "c11", numero: "11", Destination: "Commerce", lots_copro: "102", loyer: 883.08 },
    { _id: "p19", numero: "19", Destination: "Parking", Type_bail: "Rattaché à un lot", lot_rattache: "c11" },
    { _id: "l1", numero: "1", Destination: "Logement", loyer: 1180 },
    { _id: "p12", numero: "12", Destination: "Parking" },
  ];
  const grille = [
    { numero: "1", hai: 300000, annexes: [] },
    { numero: "101", hai: 320840, annexes: ["parking 201", "parking 202"] },
    { numero: "102", hai: 147000, annexes: ["parking 208"] },
  ];
  assert.deepEqual(numerosAuMandat(lots[0]), ["101", "10"]);
  const u = unitesDeVente(lots, grille);
  const c10 = u.find((x) => x.id === "c10")!;
  const c11 = u.find((x) => x.id === "c11")!;
  assert.equal(c10.prixHai, 320840);
  assert.equal(c10.mandat?.numero, "101");
  assert.match(c10.ecartAnnexes ?? "", /^Au mandat, le lot 101 se vend avec parking 201, parking 202 ; à l'état locatif, aucune annexe ne lui est rattachée/);
  assert.equal(c11.prixHai, 147000);
  assert.deepEqual(c11.lotIds, ["c11", "p19"], "le parking rattaché part avec le commerce");
  assert.equal(c11.ecartAnnexes, undefined);
  assert.equal(u.find((x) => x.id === "l1")?.prixHai, 300000);
  assert.equal(u.find((x) => x.id === "p12")?.source, undefined, "parking seul sans N° copro : pas de prix du mandat");
});
