import { test } from "node:test";
import assert from "node:assert/strict";
import { atoutsDuDossier } from "./atouts-local.ts";

test("Atouts : le catalogue d'abord, puis ceux ajoutés à la main (#688), six au plus", () => {
  const a = atoutsDuDossier([
    { cle: "libre-x", libelle: "Cave voûtée", valeur: "40 m²" },
    { cle: "reserve", valeur: "au sous-sol" },
    { cle: "libre-y", libelle: "  " },
    { cle: "vitrine" },
  ]);
  assert.deepEqual(a.map((x) => [x.libelle, x.valeur]), [["Vitrine", ""], ["Réserve", "au sous-sol"], ["Cave voûtée", "40 m²"]]);
  assert.equal(atoutsDuDossier(Array.from({ length: 9 }, (_, i) => ({ cle: `libre-${i}`, libelle: `A${i}` }))).length, 6);
});
