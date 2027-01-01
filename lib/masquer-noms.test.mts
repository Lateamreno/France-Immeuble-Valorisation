import { test } from "node:test";
import assert from "node:assert/strict";
import { masquerNoms, nomCherche } from "./masquer-noms.ts";

test("un nom seul entre parenthèses disparaît avec elles (MAV, 17/12)", () => {
  assert.equal(
    masquerNoms("MURS COMMERCIAUX OCCUPÉS par un restaurant (l'Osteria)\nSur deux façades", ["Osteria"]),
    "MURS COMMERCIAUX OCCUPÉS par un restaurant\nSur deux façades",
  );
  assert.equal(masquerNoms("Loué à une boulangerie « Maison Dupont ».", ["Maison Dupont"]), "Loué à une boulangerie.");
});

test("ailleurs, le nom devient « l'enseigne en place »", () => {
  assert.equal(masquerNoms("Bail signé avec L’OSTÉRIA en 2022.", ["l'Osteria"]), "Bail signé avec l'enseigne en place en 2022.");
  assert.equal(masquerNoms("Loué à Starbucks depuis 2015", ["Starbucks"]), "Loué à l'enseigne en place depuis 2015");
});

test("un nom dans un autre mot n'est pas touché, un texte sans nom non plus", () => {
  assert.equal(masquerNoms("Les postes de l'immeuble", ["Post"]), "Les postes de l'immeuble");
  const t = "Immeuble de rapport";
  assert.equal(masquerNoms(t, ["Osteria"]), t);
  assert.equal(masquerNoms(t, []), t);
});

test("noms trop courts écartés, article ôté", () => {
  assert.equal(nomCherche("U"), null);
  assert.equal(nomCherche("l'Osteria"), "Osteria");
  assert.equal(nomCherche("  "), null);
});

test("le reste du texte ne bouge pas, espaces et ponctuation compris", () => {
  const t = "OCCUPÉS par un restaurant (l'Osteria)\nSurface (certificat Diagnostis) : 259 m²  au R-2. .\nLoyer : 345 000 €";
  assert.equal(masquerNoms(t, ["Osteria"]), "OCCUPÉS par un restaurant\nSurface (certificat Diagnostis) : 259 m²  au R-2. .\nLoyer : 345 000 €");
});
