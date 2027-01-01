import { test } from "node:test";
import assert from "node:assert/strict";
import { cleAdresse, lireRegistreCopro } from "./registre-copro.ts";

/* Lignes réelles du registre autour du 74 rue Damrémont (14/12/26). */
const lignes = [
  { nb_total_lots: 17, nb_total_lots_usage: 15, type_syndic: "professionnel", adresse_complete: "76 r damremont 75018 PARIS", raison_sociale_representant: "CANOPEE GESTION", immatriculation: "AA1380658", nom_copropriete: "SDC 76 RUE DAMREMONT", _geo_distance: 6.9 },
  { nb_total_lots: 16, nb_total_lots_usage: 8, nb_lots_habitation: 8, adresse_complete: "74 Rue Damrémont 75018 Paris", date_reglement: "1959-03-03", syndicat_cooperatif: true, immatriculation: "AJ2342863", nom_copropriete: "SDC 74 RUE DAMREMONT", periode_construction: "AVANT_1949", _geo_distance: 0 },
  { nb_total_lots: 22, nb_total_lots_usage: 22, type_syndic: "bénévole", adresse_complete: "74 r damremont 75018 PARIS", raison_sociale_representant: "Identité non partagée en Open Data", immatriculation: "AC1765452", nom_copropriete: "9541 - SDC 74 RUE DAMREMONT", _geo_distance: 0.96 },
  { nom_copropriete: "sans immatriculation" },
];

test("La même adresse d'abord, la plus proche ensuite", () => {
  assert.equal(cleAdresse("74 Rue Damrémont, 75018 Paris"), cleAdresse("74 r damremont 75018 PARIS"));
  const r = lireRegistreCopro(lignes, "74 Rue Damrémont, 75018 Paris");
  assert.deepEqual(r.map((x) => x.immatriculation), ["AJ2342863", "AC1765452", "AA1380658"]);
  assert.deepEqual(r.map((x) => x.memeAdresse), [true, true, false]);
});

test("Le syndic : le cabinet, sinon bénévole ou coopératif ; jamais « identité non partagée »", () => {
  const r = lireRegistreCopro(lignes, "");
  const par = Object.fromEntries(r.map((x) => [x.immatriculation, x]));
  assert.equal(par.AA1380658.syndic, "CANOPEE GESTION");
  assert.equal(par.AC1765452.syndic, "Syndic bénévole");
  assert.equal(par.AJ2342863.syndic, "Syndicat coopératif");
  assert.equal(par.AJ2342863.construction, "avant 1949");
  assert.equal(par.AJ2342863.lotsPrincipaux, 8);
});
