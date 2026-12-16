import { test } from "node:test";
import assert from "node:assert/strict";
import { carteEmplacement, encartFrance } from "./carte-emplacement.ts";
import { cadreEmplacement, BANDEAU_LEGENDE, placer, type ReleveQuartier } from "./quartier.ts";

const L = 48.891457, G = 2.334964; // 74 rue Damrémont
const p = (t: string, dLat: number, dLon: number, d: number, nom?: string) => ({ t, nom, lat: L + dLat, lon: G + dLon, d }) as ReleveQuartier["points"][number];
const q: ReleveQuartier = {
  le: "2026-12-16", lat: L, lon: G, commerces150: 5, enseignes150: [],
  points: [
    p("restaurant", 0.0003, 0.0002, 40), p("cafe", 0.0004, 0.0001, 50), p("restaurant", 0.002, 0.001, 260),
    p("supermarche", 0.0001, 0.0019, 150, "Carrefour Market"), p("bouche", -0.0005, 0.0003, 60),
    p("banque", 0.0003, 0.0003, 45), p("bus", 0.0003, -0.0005, 52, "Damrémont - Marcadet"),
    p("metro", -0.0017, 0.0038, 336, "Lamarck - Caulaincourt"), p("ecole_prim", 0.0008, 0, 90, "École"),
  ],
};

test("Le bien est centré sur la partie visible, au-dessus de la légende", () => {
  const c = cadreEmplacement(L, G);
  const b = placer(c, L, G)!;
  assert.equal(b.x, 50);
  assert.ok(Math.abs(b.y - 50 * (1 - BANDEAU_LEGENDE)) < 0.5, String(b.y));
});

test("Local : comptes à 150 m, banques comprises, pas d'écoles ; repères en gros", () => {
  const c = carteEmplacement(q, { local: true });
  assert.deepEqual(c.legende.map((l) => [l.cle, l.n, l.libelle]), [
    ["resto", 2, "restaurants, cafés"], ["supermarche", 1, "supermarché"], ["bouche", 1, "boulangeries, boucheries, primeurs"], ["banque", 1, "banque"],
  ]);
  assert.equal(c.points.some((x) => x.t === "ecole_prim"), false);
  assert.ok(c.points.filter((x) => x.gros).map((x) => x.t).includes("metro"));
  assert.equal(c.points[c.points.length - 1].gros, true); // les gros par-dessus
});

test("Immeuble : ni comptes ni banques, les écoles par niveau", () => {
  const c = carteEmplacement(q, { local: false });
  assert.equal(c.legende.some((l) => l.cle === "banque" || l.n !== undefined), false);
  assert.deepEqual(c.legende.map((l) => l.libelle), ["Restaurants, cafés", "Supermarchés, supérettes", "Boulangeries, boucheries, primeurs", "Écoles primaires et maternelles"]);
});

test("L'encart : toute la France, le bien dedans", () => {
  const e = encartFrance(L, G);
  const b = placer(e.cadre, L, G)!;
  assert.ok(Math.abs(b.x - 50) < 5 && b.y < 35, JSON.stringify(b)); // Paris : au nord du centre
  assert.match(e.fond, /lat=46.6&lon=2.45&z=5&w=300&h=270&pin=0$/);
  assert.deepEqual(placer(encartFrance(-21.1, 55.5).cadre, -21.1, 55.5), { x: 50, y: 50 }); // La Réunion : centré sur le bien
});
