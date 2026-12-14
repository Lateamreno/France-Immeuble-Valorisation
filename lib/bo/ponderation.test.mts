import { test } from "node:test";
import assert from "node:assert/strict";
import { coefPropose, coefRetenu, niveauxDesLots, niveauxEnClair, surfacePonderee, totauxPonderation } from "./ponderation.ts";
import { atoutsDuDossier } from "./atouts-local.ts";

test("Coefficient proposé par niveau (Charte de l'expertise)", () => {
  assert.equal(coefPropose({ niveau: "RDC" })?.coef, 100);
  assert.equal(coefPropose({ niveau: "RDC", usage: "reserve" })?.coef, 100);
  assert.equal(coefPropose({ niveau: "R-1", usage: "reserve" })?.coef, 20);
  assert.equal(coefPropose({ niveau: "R-1", usage: "vente", relie: true })?.coef, 35);
  assert.equal(coefPropose({ niveau: "R-1", usage: "vente" })?.coef, 25);
  assert.equal(coefPropose({ niveau: "R-2" })?.coef, 10);
  assert.equal(coefPropose({ niveau: "R+3" })?.coef, 10);
  assert.equal(coefPropose({}), null);
});

test("Le coefficient de l'agent l'emporte", () => {
  assert.equal(coefRetenu({ niveau: "R-1", usage: "reserve", ponderation: 30 }), 30);
  assert.equal(coefRetenu({ niveau: "R-1", usage: "reserve" }), 20);
  assert.equal(surfacePonderee({ niveau: "R-1", usage: "reserve", surface: 64.45 }), 12.89);
});

test("Damrémont : 92 m² au RDC et 64,45 m² de réserves au sous-sol", () => {
  const t = totauxPonderation([
    { niveau: "RDC", surface: 92 },
    { niveau: "R-1", usage: "reserve", relie: true, surface: 64.45 },
  ])!;
  assert.equal(t.surface, 156.45);
  assert.equal(t.ponderee, 104.9);
  assert.equal(t.coefMoyen, 67);
  assert.deepEqual(t.repartition.map((r) => [r.libelle, r.pct]), [["Rez-de-chaussée", 59], ["Sous-sol", 41]]);
  assert.equal(niveauxEnClair(t.niveaux), "RDC et sous-sol");
  assert.ok(t.ponderee! >= 92, "la pondérée n'est jamais sous le RDC");
});

test("Sans niveau, pas de pondérée ; sans surface, rien", () => {
  assert.equal(totauxPonderation([{ surface: 50 }])!.ponderee, undefined);
  assert.equal(totauxPonderation([{ niveau: "RDC" }]), null);
});

test("Les atouts cochés, dans l'ordre du catalogue, six au plus", () => {
  const a = atoutsDuDossier([{ cle: "lumiere", valeur: "verrière " }, { cle: "vitrine", valeur: "4,5 m" }, { cle: "inconnu" }, { cle: "clim" }]);
  assert.deepEqual(a.map((x) => [x.cle, x.valeur]), [["vitrine", "4,5 m"], ["clim", ""], ["lumiere", "verrière"]]);
  assert.equal(atoutsDuDossier(Array.from({ length: 10 }, (_, i) => ({ cle: ["vitrine", "hauteur", "extraction", "erp", "places", "pmr", "reserve", "cuisine"][i % 8] }))).length, 6);
  assert.deepEqual(atoutsDuDossier(undefined), []);
});

test("Les niveaux saisis à l'état locatif (MAV, 14/12)", () => {
  const lots = [
    { Destination: "Commerce", niveaux: [
      { niveau: "RDC", usage: "vente", surface: 92, utilisation: "Boutique et salle" },
      { niveau: "R-1", usage: "reserve", relie: true, surface: 64.45 },
      "n'importe quoi", { autre: 1 },
    ] },
    { Destination: "Logement", niveaux: [{ niveau: "R+1", surface: 40 }] },
  ];
  const n = niveauxDesLots(lots);
  assert.equal(n.length, 2);
  const t = totauxPonderation(n)!;
  assert.equal(t.surface, 156.45);
  assert.equal(t.ponderee, 104.9);
});
