import { test } from "node:test";
import assert from "node:assert/strict";
import { lotsDuFormulaire, MAX_LOTS_FORMULAIRE, occupationDeclaree } from "./lots-formulaire.ts";

test("entièrement loué : une ligne par lot, toutes occupées, 100 %", () => {
  const r = lotsDuFormulaire({ lotsHabitation: 4, lotsCommerces: "1", occupation: "Entièrement loué" });
  assert.equal(r.total, 5);
  assert.equal(r.lots.length, 5);
  assert.equal(r.occupes, 5);
  assert.equal(r.occupation, 100);
  assert.deepEqual(r.lots.map((l) => l.Destination), ["Logement", "Logement", "Logement", "Logement", "Commerce"]);
  assert.deepEqual(r.lots.map((l) => l.Type_bail), ["Nu", "Nu", "Nu", "Nu", "3/6/9"]);
  assert.equal(r.lots[4].Type_lot, "Local commercial");
  assert.equal(r.lots[0].Type_lot, undefined);
  assert.deepEqual(r.lots.map((l) => l.numero), [1, 2, 3, 4, 5]);
  assert.match(r.lots[0].commentaire, /bail et loyer à préciser/);
});

test("libre : lignes vides, 0 %", () => {
  const r = lotsDuFormulaire({ lotsBureaux: 2, lotsActivite: 1, occupation: "Libre" });
  assert.equal(r.occupation, 0);
  assert.equal(r.occupes, 0);
  assert.deepEqual(r.lots.map((l) => [l.Destination, l.Type_lot, l.Type_bail]), [
    ["Bureau", "Bureaux", "Vide"], ["Bureau", "Bureaux", "Vide"], ["Logistique", "Local d'activites", "Vide"],
  ]);
});

test("partiellement loué : lignes « n.c. », occupation inconnue plutôt que fausse", () => {
  const r = lotsDuFormulaire({ lotsHabitation: 3, occupation: "Partiellement loué" });
  assert.equal(r.lots.length, 3);
  assert.ok(r.lots.every((l) => l.Type_bail === "n.c."));
  assert.equal("occupation" in r, false);
  assert.match(r.lots[0].commentaire, /à préciser/);
});

test("sans occupation déclarée : lignes « n.c. »", () => {
  const r = lotsDuFormulaire({ lotsHabitation: 2 });
  assert.ok(r.lots.every((l) => l.Type_bail === "n.c."));
  assert.equal("occupation" in r, false);
});

test("aucun lot, ou un nombre invraisemblable : rien n'est créé", () => {
  assert.equal(lotsDuFormulaire({ occupation: "Libre" }).lots.length, 0);
  assert.equal(lotsDuFormulaire({ lotsHabitation: -3, lotsCommerces: "abc" }).lots.length, 0);
  assert.equal(lotsDuFormulaire({ lotsHabitation: MAX_LOTS_FORMULAIRE + 1 }).lots.length, 0);
});

test("l'empreinte change avec les nombres et l'occupation, pas avec le reste", () => {
  const a = lotsDuFormulaire({ lotsHabitation: 3, occupation: "Libre", message: "x" }).empreinte;
  assert.equal(a, lotsDuFormulaire({ lotsHabitation: "3", occupation: "libre" }).empreinte);
  assert.notEqual(a, lotsDuFormulaire({ lotsHabitation: 4, occupation: "Libre" }).empreinte);
  assert.notEqual(a, lotsDuFormulaire({ lotsHabitation: 3, occupation: "Entièrement loué" }).empreinte);
});

test("occupation déclarée : les trois valeurs du site et leurs variantes", () => {
  assert.equal(occupationDeclaree("Entièrement loué"), "entier");
  assert.equal(occupationDeclaree("entierement loue"), "entier");
  assert.equal(occupationDeclaree("Partiellement loué"), "partiel");
  assert.equal(occupationDeclaree("Libre"), "libre");
  assert.equal(occupationDeclaree(""), "inconnue");
  assert.equal(occupationDeclaree(undefined), "inconnue");
  assert.equal(occupationDeclaree("je ne sais pas"), "inconnue");
});
