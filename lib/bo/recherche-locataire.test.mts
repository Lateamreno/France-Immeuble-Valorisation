import { test } from "node:test";
import assert from "node:assert/strict";
import { cleRue, lireLocataires } from "./recherche-locataire.ts";

test("Le nom de la rue, sans son type", () => {
  assert.equal(cleRue("Rue Damrémont"), "damremont");
  assert.equal(cleRue("Avenue de la République"), "republique");
  assert.equal(cleRue("Boulevard du Montparnasse"), "montparnasse");
});

test("L'établissement à l'adresse du bien passe devant, les fermés derrière", () => {
  const r = lireLocataires([
    { siren: "403052111", nom_raison_sociale: "BOULANGERIES PAUL", activite_principale: "10.71A", etat_administratif: "A",
      siege: { adresse: "344 AVENUE DE LA MARNE 59700 MARCQ-EN-BAROEUL", etat_administratif: "A" },
      matching_etablissements: [{ adresse: "13 RUE LEPIC 75018 PARIS", etat_administratif: "F" }] },
    { siren: "538086984", nom_raison_sociale: "BOULANGERIE ALEXINE", activite_principale: "10.71C", etat_administratif: "A",
      siege: { adresse: "40 RUE LEPIC 75018 PARIS", etat_administratif: "A" },
      matching_etablissements: [{ adresse: "40 RUE LEPIC 75018 PARIS", etat_administratif: "A", liste_enseignes: ["AU PAIN D'ALEXINE"] }] },
    { siren: "111222333", nom_complet: "SOCIETE AILLEURS", etat_administratif: "A", siege: { adresse: "1 RUE DE RIVOLI 75001 PARIS" } },
    { siren: "123", nom_complet: "SIREN FAUX" },
  ], { rue: "Rue Lepic" });
  assert.deepEqual(r.map((x) => [x.siren, x.aLAdresse, x.ouvert]), [
    ["538086984", true, true],
    ["403052111", true, false],
    ["111222333", false, true],
  ]);
  assert.equal(r[0].enseigne, "AU PAIN D'ALEXINE");
  assert.equal(r[1].adresse, "13 RUE LEPIC 75018 PARIS");
  assert.equal(r[0].naf, "10.71C");
});

test("Sans rue connue, le siège ; une enseigne égale au nom ne se répète pas", () => {
  const r = lireLocataires([{ siren: "538086984", nom_raison_sociale: "ALEXINE", etat_administratif: "A",
    siege: { adresse: "40 RUE LEPIC 75018 PARIS", liste_enseignes: ["Alexine"] } }], {});
  assert.equal(r[0].adresse, "40 RUE LEPIC 75018 PARIS");
  assert.equal(r[0].enseigne, undefined);
  assert.equal(r[0].aLAdresse, false);
});
