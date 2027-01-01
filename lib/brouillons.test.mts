import { test } from "node:test";
import assert from "node:assert/strict";
import { cleBrouillon, ficheDeCle, reprendre, sansEffet } from "./brouillons.ts";

const le = "2026-12-02T10:00:00.000Z";

test("la fiche n'a pas bougé : la saisie revient telle quelle", () => {
  const base = { loyer: 800, bail: "Nu" };
  const r = reprendre(base, { base, etat: { loyer: 950, bail: "Nu" }, le });
  assert.deepEqual(r, { etat: { loyer: 950, bail: "Nu" }, conflit: false });
});

test("un collègue a changé un autre champ : la saisie garde le sien, la fiche fait foi pour le reste", () => {
  const r = reprendre(
    { loyer: 800, bail: "3/6/9", dpe: "D" },
    { base: { loyer: 800, bail: "Nu", dpe: "D" }, etat: { loyer: 950, bail: "Nu", dpe: "D" }, le },
  );
  assert.deepEqual(r, { etat: { loyer: 950, bail: "3/6/9", dpe: "D" }, conflit: false });
});

test("le même champ changé des deux côtés : la saisie l'emporte, et on le signale", () => {
  const r = reprendre({ loyer: 900 }, { base: { loyer: 800 }, etat: { loyer: 950 }, le });
  assert.deepEqual(r, { etat: { loyer: 950 }, conflit: true });
});

test("des lignes avec identifiant : on ne reprend que celles que l'agent a touchées", () => {
  const base = [{ id: "a", loyer: 800 }, { id: "b", loyer: 600 }, { id: "c", loyer: 500 }];
  const maintenant = [{ id: "a", loyer: 800 }, { id: "b", loyer: 650 }, { id: "c", loyer: 500 }, { id: "d", loyer: 400 }];
  const etat = [{ id: "a", loyer: 950 }, { id: "b", loyer: 600 }, { id: "n", loyer: 0 }]; // a modifié, c retiré, n ajouté
  const r = reprendre(maintenant, { base, etat, le });
  assert.deepEqual(r.etat, [{ id: "a", loyer: 950 }, { id: "b", loyer: 650 }, { id: "n", loyer: 0 }, { id: "d", loyer: 400 }]);
  assert.equal(r.conflit, false);
});

test("une ligne modifiée des deux côtés : la saisie l'emporte, conflit signalé", () => {
  const r = reprendre(
    [{ id: "a", loyer: 900 }],
    { base: [{ id: "a", loyer: 800 }], etat: [{ id: "a", loyer: 950 }], le },
  );
  assert.deepEqual(r, { etat: [{ id: "a", loyer: 950 }], conflit: true });
});

test("des lignes sans identifiant : la saisie l'emporte, conflit si la fiche a bougé", () => {
  const r = reprendre([1, 2, 3], { base: [1, 2], etat: [1, 5], le });
  assert.deepEqual(r, { etat: [1, 5], conflit: true });
});

test("objet contenant des lignes : la fusion descend dans le champ", () => {
  const r = reprendre(
    { titre: "X", lots: [{ id: "a", s: 1 }, { id: "b", s: 2 }] },
    { base: { titre: "X", lots: [{ id: "a", s: 1 }] }, etat: { titre: "X", lots: [{ id: "a", s: 9 }] }, le },
  );
  assert.deepEqual(r.etat, { titre: "X", lots: [{ id: "a", s: 9 }, { id: "b", s: 2 }] });
  assert.equal(r.conflit, false);
});

test("les clés", () => {
  const c = cleBrouillon("1700x2", "prix");
  assert.equal(c, "fi_brouillon:v1:1700x2:prix");
  assert.equal(ficheDeCle(c), "1700x2");
  assert.equal(ficheDeCle("autre"), null);
  assert.equal(sansEffet({ a: 1 }, { a: 1 }), true);
});
