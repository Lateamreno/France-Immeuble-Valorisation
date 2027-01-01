import { test } from "node:test";
import assert from "node:assert/strict";
import { manquesDossier } from "./completude.ts";

/* MAV, 16/12 : un local commercial ne réclame ni école, ni tension locative,
   ni état technique ; il réclame le nombre de lots et l'appel de fonds. Un
   logement en copropriété garde l'état technique, sans blocage. */
const base = { parcelles: [], secteur: null, estimations: [], photos: [] };
const commerce = [{ Destination: "Commerce", Type_lot: "Boutique" }];
const cles = (im: Record<string, unknown>, lots: Record<string, unknown>[]) => manquesDossier({ ...base, im, lots });

test("Un local commercial : ni école, ni tension, ni état technique ; la copropriété réclamée", () => {
  const m = cles({ en_copropriete: true }, commerce);
  const emp = m.find((x) => x.cle === "emplacement")!;
  assert.equal(emp.champs.some((c) => c.cle.startsWith("emp_school")), false);
  assert.equal(emp.champs.some((c) => c.cle === "emp_tension_locative"), false);
  assert.equal(m.some((x) => ["annee", "materiaux", "bati"].includes(x.cle)), false);
  const copro = m.find((x) => x.cle === "copro_local")!;
  assert.equal(copro.bloquant, true);
  assert.match(copro.detail ?? "", /nombre de lots et l'appel de fonds/);
  assert.equal(cles({ en_copropriete: true, copro: { lots_total: 25, charges_trimestre: 710 } }, commerce).some((x) => x.cle === "copro_local"), false);
});

test("Un logement en copropriété : état technique signalé sans bloquer ; un immeuble le bloque toujours", () => {
  const logement = cles({ en_copropriete: true }, [{ Destination: "Habitation" }]);
  const annee = logement.find((x) => x.cle === "annee")!;
  assert.equal(annee.bloquant, false);
  assert.ok(logement.find((x) => x.cle === "emplacement")!.champs.some((c) => c.cle.startsWith("emp_school")));
  const immeuble = cles({}, [{ Destination: "Habitation" }]);
  assert.equal(immeuble.find((x) => x.cle === "annee")!.bloquant, true);
  assert.equal(immeuble.some((x) => x.cle === "copro_local"), false);
});
