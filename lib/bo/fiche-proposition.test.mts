import { test } from "node:test";
import assert from "node:assert/strict";
import { ficheProposition, potentielDistinct, prixFiche, pctFiche } from "./fiche-proposition.ts";

const im = { prix_hai: 1_000_000, fin_loyers_an: 50_000, fin_loyers_an_max: 70_000, fin_travaux: 0 };

test("compte logements et commerces, sans caves, parkings ni lots rattachés", () => {
  const f = ficheProposition(im, [
    { Destination: "Logement", Type_bail: "Habitation vide", loyer: 800 },
    { Destination: "Logement", Type_bail: "Vide", loyer: 0 },
    { Destination: "Commerce", Type_bail: "Commercial", loyer: 2000 },
    { Destination: "Cave", Type_bail: "Rattaché à un lot" },
    { Destination: "Parking", Type_bail: "Parking", loyer: 80 },
    { Destination: "Logement", Type_bail: "Rattaché à un lot" },
  ])!;
  assert.deepEqual(f.lots, [{ destination: "Logement", n: 2 }, { destination: "Commerce", n: 1 }]);
  assert.equal(f.prixHai, 1_000_000);
  assert.equal(f.rentaActuelle, 5);
  assert.equal(f.rentaPotentielle, 7);
  assert.equal(potentielDistinct(f), true);
});

test("occupation sur les lots principaux renseignés", () => {
  const f = ficheProposition(im, [
    { Destination: "Logement", Type_bail: "Habitation vide", loyer: 800 },
    { Destination: "Logement", Type_bail: "Vide" },
    { Destination: "Logement", Type_bail: "", loyer: 0 }, // non renseigné : ne compte pas
    { Destination: "Logement", Type_bail: "n.c.", loyer: 600 }, // loyer saisi : occupé
  ])!;
  assert.equal(f.occupation, 67);
  assert.equal(f.lots[0].n, 4);
});

test("sans lots : l'occupation de la fiche ; travaux dans le potentiel", () => {
  const f = ficheProposition({ ...im, fin_travaux: 400_000, occupation_lots: 100 }, [])!;
  assert.equal(f.occupation, 100);
  assert.equal(f.rentaPotentielle, 5);
  assert.equal(potentielDistinct(f), false);
  assert.deepEqual(f.lots, []);
});

test("sans prix : rendements enregistrés, rien d'inventé", () => {
  const f = ficheProposition({ fin_renta_ba: 6.2 }, [])!;
  assert.equal(f.prixHai, undefined);
  assert.equal(f.rentaActuelle, 6.2);
  assert.equal(f.rentaPotentielle, 6.2);
  assert.equal(ficheProposition(undefined), undefined);
});

test("formats", () => {
  assert.equal(prixFiche(1_250_000), "1 250 000 €");
  assert.equal(pctFiche(6.53), "6,5 %");
});
