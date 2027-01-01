import { test } from "node:test";
import assert from "node:assert/strict";
import { entreesEnClair, lireQuartier, placer, releveDe, requeteQuartier, sorteDe, stationProche } from "./quartier.ts";
import { STATIONS_IDF } from "./stations-idf.ts";

const L = 48.891457, G = 2.334964; // 74 rue Damrémont
const el = (tags: Record<string, string>, dLat: number, dLon: number) => ({ tags, lat: L + dLat, lon: G + dLon });

test("La nature d'un point OpenStreetMap", () => {
  assert.equal(sorteDe({ railway: "station", station: "subway" }), "metro");
  assert.equal(sorteDe({ railway: "station" }), "train");
  // MAV, 16/12 : « RER que quand c'est RER, train quand c'est autre chose ».
  assert.equal(sorteDe({ railway: "station", network: "RER" }), "rer");
  assert.equal(sorteDe({ railway: "station", network: "Transilien", name: "Bécon-les-Bruyères" }), "train");
  assert.equal(sorteDe({ amenity: "parking" }), "parking");
  assert.equal(sorteDe({ amenity: "pharmacy" }), "pharmacie");
  assert.equal(sorteDe({ shop: "supermarket" }), "supermarche");
  assert.equal(sorteDe({ amenity: "fast_food" }), "rapide");
  assert.equal(sorteDe({ amenity: "bicycle_rental" }), undefined); // pas de Vélib
  assert.match(requeteQuartier(L, G), /around:450,48.891457,2.334964\)\[shop\]/);
  // MAV, 16/12 : supérette d'enseigne en gros, épicerie en petit ; écoles par niveau
  assert.equal(sorteDe({ shop: "convenience", name: "Franprix" }), "supermarche");
  assert.equal(sorteDe({ shop: "convenience", brand: "Carrefour City" }), "supermarche");
  assert.equal(sorteDe({ shop: "convenience", name: "Alimentation générale" }), "epicerie");
  assert.equal(sorteDe({ shop: "bakery" }), "bouche");
  assert.equal(sorteDe({ shop: "hairdresser" }), "boutique");
  assert.equal(sorteDe({ amenity: "school", name: "Collège Antoine Coysevox" }), "ecole_sec");
  assert.equal(sorteDe({ amenity: "school", "school:FR": "maternelle" }), "ecole_prim");
  assert.equal(sorteDe({ amenity: "university" }), "ecole_sup");
});

test("Commerces et enseignes à 150 m, stations dédoublonnées", () => {
  const r = lireQuartier([
    el({ railway: "station", station: "subway", name: "Lamarck - Caulaincourt" }, -0.0016, 0.0036),
    el({ railway: "station", station: "subway", name: "Lamarck - Caulaincourt" }, -0.0017, 0.0035),
    el({ shop: "pizza", name: "Domino's", brand: "Domino's", "brand:wikidata": "Q839466" }, 0.0003, 0.0002),
    el({ shop: "florist", name: "Monceau Fleurs", brand: "Monceau Fleurs" }, -0.0004, 0.0001),
    el({ shop: "bakery", name: "Boulangerie" }, 0.0005, -0.0003),
    el({ amenity: "restaurant", name: "Chez X" }, 0.0002, 0.0004),
    el({ amenity: "restaurant", name: "Loin" }, 0.0025, 0.0),
    el({ amenity: "parking", name: "Parking" }, 0.002, 0.001),
  ], L, G, "2026-12-14");
  assert.equal(r.commerces150, 4);
  assert.deepEqual(r.enseignes150, ["Domino's", "Monceau Fleurs"]);
  assert.equal(r.points.filter((p) => p.t === "metro").length, 1);
  assert.ok(r.points.every((p, i) => i === 0 || r.points[i - 1].d <= p.d)); // les plus proches d'abord
  assert.equal(r.points.find((p) => p.t === "bouche")?.nom, undefined); // les petits points sans nom
  assert.deepEqual(releveDe(JSON.parse(JSON.stringify(r))), r);
});

test("La station la plus proche et son trafic", () => {
  const s = stationProche(L, G, STATIONS_IDF)!;
  assert.equal(s.nom, "Lamarck - Caulaincourt");
  assert.ok(s.distance > 250 && s.distance < 450, String(s.distance));
  assert.equal(s.entrees, 2562758);
  assert.equal(entreesEnClair(s.entrees), "2,6 millions");
  assert.equal(stationProche(45.76, 4.83, STATIONS_IDF), undefined); // Lyon
});

test("Placer un point sur la carte (Mercator)", () => {
  const c = { lat: L, lon: G, z: 16, w: 640, h: 340 };
  assert.deepEqual(placer(c, L, G), { x: 50, y: 50 });
  const est = placer(c, L, G + 0.002)!;
  assert.ok(est.x > 50 && est.y === 50);
  assert.equal(placer(c, L + 0.02, G), null);
});
