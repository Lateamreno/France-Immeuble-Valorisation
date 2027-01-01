import { test } from "node:test";
import assert from "node:assert/strict";
import { courriersDesLots, paragrapheDroit, introParDefaut } from "./courrier-locataires.ts";
import type { LigneGrille } from "./estimation-decoupe.ts";

const l = (id: string, dest: string, occupe: boolean, prixHai: number, annexeSeule = false): LigneGrille => ({
  id, numero: id, designation: dest, destination: dest, surface: 40, occupe, loyerAnnuel: 0,
  annexes: [], annexesIds: [], annexeSeule, prixHai, source: "retenu",
});

test("un courrier par lot principal occupé, avec ses locataires, au prix net", () => {
  const c = courriersDesLots(
    [l("1", "Logement", true, 315_000), l("2", "Logement", false, 200_000), l("10", "Commerce", true, 0), l("22", "Cave", true, 5_000, true)],
    [{ LOTs: ["1"], formatted_name: "Monsieur Dominique AUFRAY" }, { LOTs: ["1"], formatted_name: "Madame Sarah HAVEZ" }],
    5,
  );
  assert.deepEqual(c.map((x) => x.lotId), ["1", "10"]);
  assert.deepEqual(c[0].destinataires, ["Monsieur Dominique AUFRAY", "Madame Sarah HAVEZ"]);
  assert.equal(c[0].prixNet, 300_000);
  assert.equal(c[0].nature, "logement");
  assert.equal(c[1].anonyme, true);
  assert.equal(c[1].destinataires[0], "Au locataire du lot n° 10");
  assert.equal(c[1].prixNet, undefined);
  assert.equal(c[1].nature, "commerce");
});

test("le droit du locataire selon le lot", () => {
  assert.match(paragrapheDroit("logement").texte, /article 10 de la loi n° 75-1351/);
  assert.match(paragrapheDroit("commerce").texte, /L\. 145-46-1/);
  assert.equal(paragrapheDroit("autre").titre, "Vos droits");
});

test("l'intro par défaut", () => {
  assert.equal(introParDefaut("l'indivision BOURICHON", "55, rue Volant", "Nanterre").slice(0, 46), "L'indivision BOURICHON, propriétaire de l'imme");
});
