import { test } from "node:test";
import assert from "node:assert/strict";
import { lotsParPersonne, nomContact } from "./propositions-lots.ts";
import { detailDesLots } from "./particuliers.ts";

const lot = (id: string, prix: number, typeLot: string, etage: string) => ({
  id,
  criteres: {
    immeubleId: id, prix, ville: "Ivry-sur-Seine", departement: "94", lot: true,
    repartition: { revenus: {}, surfaces: {}, detail: detailDesLots([{ Destination: "Logement", Type_lot: typeLot, etage, surface_carrez: 50 }]) },
  },
});
const lots = [lot("l1", 210000, "T2", "1"), lot("l2", 320000, "T3", "2"), lot("l3", 450000, "T4", "0")];
const contacts = new Map<string, Record<string, unknown>>([
  ["c1", { "prénom": "Claire", nom: "Moreau", email: "Claire@Exemple.fr", particulier: true }],
  ["c2", { "prénom": "Karim", nom: "Benali", email: "k@exemple.fr" }],
  ["c3", { nom: "Supprimé", archived: true }],
]);

test("les lots réunis par personne, un lot déjà proposé ne revient pas", () => {
  const recherches = [
    { _id: "r1", ACHETEUR: "c1", particulier: true, villes: ["Ivry-sur-Seine (94)"], prix_max: 350000, pas_rdc: true },
    { _id: "r2", ACHETEUR: "c2", ok_lots: true, dpts: ["94"], prix_max: 500000 },
    { _id: "r3", ACHETEUR: "c2", prix_max: 3000000 },
    { _id: "r4", ACHETEUR: "c3", particulier: true },
  ];
  const p = lotsParPersonne(lots, recherches, contacts, new Set(["c2:l3"]));
  assert.deepEqual(p.map((x) => [x.nom, x.lots, x.rechercheId, x.particulier, x.email]), [
    ["Claire MOREAU", ["l1", "l2"], "r1", true, "claire@exemple.fr"],
    ["Karim BENALI", ["l1", "l2"], "r2", false, "k@exemple.fr"],
  ]);
});

test("ni recherche en attente, ni confrère, ni contact supprimé", () => {
  const recherches = [
    { _id: "r1", ACHETEUR: "c1", particulier: true, standby: true },
    { _id: "r2", ACHETEUR: "c2", ok_lots: true, agent: true },
    { _id: "r4", ACHETEUR: "c3", particulier: true },
  ];
  assert.deepEqual(lotsParPersonne(lots, recherches, contacts, new Set()), []);
  assert.equal(nomContact({ entreprise_nom: "SCI Essai" }), "SCI Essai");
});
