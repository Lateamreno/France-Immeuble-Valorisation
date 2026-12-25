import { test } from "node:test";
import assert from "node:assert/strict";
import { carteEmplacement, encartFrance, lignesAPied, pointsAjoutes, sorteDeGare, sorteEcole } from "./carte-emplacement.ts";
import { cadreEmplacement, cleRepere, BANDEAU_LEGENDE, placer, type ReleveQuartier } from "./quartier.ts";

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

test("Un repère retiré de la carte n'est plus dessiné, mais reste compté", () => {
  const metro = q.points.find((x) => x.t === "metro")!;
  const bus = q.points.find((x) => x.t === "bus")!;
  const c = carteEmplacement({ ...q, masques: [cleRepere(metro), cleRepere(bus)] }, { local: true });
  assert.equal(c.points.some((x) => x.t === "metro" || x.t === "bus"), false);
  assert.ok(c.points.some((x) => x.t === "supermarche"));
});

test("Un point ajouté à la main et mis sur la carte se dessine en gros avec son picto", () => {
  const ajoutes = pointsAjoutes([
    { type: "autre", name: "Marché couvert", geo: `${L + 0.0005},${G + 0.0005}`, carte: true, picto: "supermarche" },
    { type: "autre", name: "Sans position", carte: true },
    { type: "autre", name: "Pas sur la carte", geo: `${L},${G}` },
  ]);
  assert.deepEqual(ajoutes.map((a) => [a.t, a.nom]), [["supermarche", "Marché couvert"]]);
  const c = carteEmplacement(q, { local: false, ajoutes });
  const m = c.points.find((x) => x.nom === "Marché couvert");
  assert.ok(m && m.gros && m.t === "supermarche");
});

test("Gares : RER, train ou métro ; écoles par niveau", () => {
  assert.equal(sorteDeGare("RER A - Nanterre-Ville", [], "92000"), "rer");
  assert.equal(sorteDeGare("Gare de Bois-Colombes", [], "92270"), "train");
  assert.equal(sorteDeGare("Lamarck - Caulaincourt", [], "75018"), "metro");
  assert.equal(sorteDeGare("Nanterre-Ville", [{ t: "rer", nom: "Nanterre-Ville" }], "92000"), "rer");
  assert.equal(sorteEcole("Lycée Paul Lapie"), "ecole_sec");
  assert.equal(sorteEcole("Université Paris Nanterre"), "ecole_sup");
  assert.equal(sorteEcole("École maternelle Voltaire"), "ecole_prim");
});

test("La liste « À pied » : cases gardées, parking s'il est rempli, points ajoutés gardés", () => {
  const im = {
    emp_gare_name: "La Garenne-Colombes", emp_gare_time: 6, emp_gare_moyen: "à pied",
    emp_bus_name: "Charlebourg", emp_bus_time: 3,
    emp_parking_name: "", emp_school_name: "Collège Les Champs-Philippe", emp_school_time: 7,
    emp_com_name: "Monoprix", emp_com_time: 4,
    emp_hors_dossier: ["bus"],
    emp_points: [
      { type: "gare", name: "RER A - La Défense", time: 18, moyen: "en voiture", picto: "rer" },
      { type: "autre", name: "Parc Lagravère", time: 9, dossier: false },
    ],
  };
  const l = lignesAPied(im, { local: false, points: [], cp: "92250" });
  assert.deepEqual(l.map((x) => [x.t, x.libelle, x.nom]), [
    ["train", "Gare", "La Garenne-Colombes"],
    ["ecole_sec", "Collège, lycée", "Collège Les Champs-Philippe"],
    ["supermarche", "Supermarché", "Monoprix"],
    ["rer", "RER", "RER A - La Défense"],
  ]);
  // Un local : ni école ni « autre » ; une case vide obligatoire reste (n.c.).
  const loc = lignesAPied({ emp_gare_name: "Lamarck" }, { local: true, points: [], cp: "75018" });
  assert.deepEqual(loc.map((x) => x.cle), ["gare", "bus", "com"]);
});
