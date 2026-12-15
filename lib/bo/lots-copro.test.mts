import { test } from "node:test";
import assert from "node:assert/strict";
import { cleLotsCopro, lotsCoproDuBien, tantiemesDuBien } from "./lots-copro.ts";

test("la clé d'un ou plusieurs lots de copropriété", () => {
  assert.equal(cleLotsCopro("12 et 13"), "12, 13");
  assert.equal(cleLotsCopro(" lot 13 "), "13");
  assert.equal(cleLotsCopro(""), "");
});

/* Le cas de MAV (15/12) : un restaurant, la salle (lot 1), et au sous-sol un
   seul lot de copro (13) scindé en cuisine et cave, pondérées différemment. */
const restaurant = {
  numero: 1, Type_lot: "Restaurant", Destination: "Commerce",
  niveaux: [
    { utilisation: "Espace de vente", niveau: "RDC", surface: 92, lots_copro: "1", tantiemes: 158, tantiemes_sur: 1000 },
    { utilisation: "Cuisine", niveau: "R-1", surface: 30, lots_copro: "13", tantiemes: 35, tantiemes_sur: 1000 },
    { utilisation: "Cave", niveau: "R-1", surface: 34, lots_copro: "13" },
  ],
};

test("deux parties du même lot de copro : un seul montant de tantièmes", () => {
  const l = lotsCoproDuBien({ en_copropriete: true }, [restaurant]);
  assert.equal(l.length, 2);
  assert.deepEqual(l[1], {
    numero: "13", designation: "Cuisine, sous-sol et Cave, sous-sol", tantiemes: 35, sur: 1000,
    porte: "Lot 1 — Restaurant › Cuisine ; Lot 1 — Restaurant › Cave", source: "etat",
  });
  assert.deepEqual(tantiemesDuBien(l), { total: 193, sur: 1000, bases: 1 });
});

test("tout porté par le lot (le bail), et la page complète ce qu'elle seule connaît", () => {
  const l = lotsCoproDuBien(
    { en_copropriete: true, copro: { tantiemes_base: 10000, lots: [{ numero: "7", designation: "Boutique" }, { numero: "31", designation: "Cave", tantiemes: 12 }] } },
    [{ numero: 2, Type_lot: "Boutique", lots_copro: "7", tantiemes: 420 }],
  );
  assert.deepEqual(l.map((x) => [x.numero, x.designation, x.tantiemes, x.source]), [["7", "Boutique", 420, "etat"], ["31", "Cave", 12, "page"]]);
  assert.deepEqual(tantiemesDuBien(l, 10000), { total: 432, sur: 10000, bases: 1 });
});

test("des bases différentes ne s'additionnent pas en une base", () => {
  assert.equal(tantiemesDuBien([{ tantiemes: 10, sur: 1000, source: "etat" }, { tantiemes: 5, sur: 10000, source: "etat" }]).sur, undefined);
});
