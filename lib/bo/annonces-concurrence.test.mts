import { test } from "node:test";
import assert from "node:assert/strict";
import { liensConcurrence, logementDuLot } from "./annonces-concurrence.ts";

const T2 = { Destination: "Logement", Type_lot: "T2" };

test("Retour #667 — un T2 de 34 m² à Nanterre : même commune, 2 pièces, 29 à 39 m², à la vente", () => {
  const [lbc, sl] = liensConcurrence(T2, 34, { ville: "Nanterre", cp: "92000", insee: "92050" });
  assert.equal(lbc.href,
    "https://www.leboncoin.fr/recherche?category=9&locations=Nanterre_92000&real_estate_type=2&square=29-39&rooms=2-2");
  assert.match(sl.href, /^https:\/\/www\.seloger\.com\/list\.htm\?projects=2&types=1&/);
  assert.match(sl.href, /places=%5B%7B%22ci%22%3A920050%7D%5D/);
  assert.match(sl.href, /surface=29%2F39&rooms=2&/);
  assert.equal(lbc.titre, "Annonces leboncoin : appartement 2 pièces, 29 à 39 m², Nanterre");
});

test("Studio, maison, T5 et plus, surface à virgule", () => {
  const [s] = liensConcurrence({ Destination: "Logement", Type_lot: "Studio + ext" }, 18.4, { ville: "Paris", cp: "75018", insee: "75118" });
  assert.match(s.href, /locations=Paris_75018&real_estate_type=2&square=13-24&rooms=1-1$/);
  const [m, ms] = liensConcurrence({ Destination: "Logement", Type_lot: "Maison T4" }, 90, { ville: "Montreuil", cp: "93100", insee: "93048" });
  assert.match(m.href, /real_estate_type=1&square=85-95&rooms=4-4$/);
  assert.match(ms.href, /types=2&/);
  const [g] = liensConcurrence({ Destination: "Logement", Type_lot: "T6" }, 120, { ville: "Paris", cp: "75016" });
  assert.match(g.href, /rooms=5-max$/);
});

test("Rien pour un local, une cave, un lot sans surface ou sans commune", () => {
  assert.deepEqual(liensConcurrence({ Destination: "Commerce", Type_lot: "Boutique" }, 50, { ville: "Paris" }), []);
  assert.deepEqual(liensConcurrence({ Destination: "Cave", Type_lot: "Cave" }, 5, { ville: "Paris" }), []);
  assert.deepEqual(liensConcurrence(T2, 0, { ville: "Paris" }), []);
  assert.deepEqual(liensConcurrence(T2, 30, {}), []);
});

test("Sans code INSEE, SeLoger ouvre la page de la ville ; un loft n'a pas de nombre de pièces", () => {
  const [lbc, sl] = liensConcurrence({ Destination: "Logement", Type_lot: "Loft" }, 60, { ville: "La Garenne-Colombes", cp: "92250" });
  assert.equal(sl.href, "https://www.seloger.com/immobilier/achat/immo-la-garenne-colombes-92/");
  assert.doesNotMatch(lbc.href, /rooms=/);
  assert.match(lbc.href, /locations=La%20Garenne-Colombes_92250/);
  assert.deepEqual(logementDuLot({ Destination: "Logement", Type_lot: "Chambre" }), { maison: false, pieces: 1 });
});
