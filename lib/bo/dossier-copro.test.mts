import { test } from "node:test";
import assert from "node:assert/strict";
import { blocCopro, pageCopro } from "./dossier-copro.ts";

const copro = {
  lots_total: 16, lots_principaux: 8, syndic: "Syndicat coopératif", immatriculation: "AJ2342863", coproprietaires: 9,
  tantiemes_base: 1000, charges_trimestre: 710, procedure: "Aucune",
  lots: [{ numero: "1", tantiemes: 158 }, { numero: "13", tantiemes: 35 }],
};

test("Le bloc de la page État financier, lot comme immeuble", () => {
  const lot = blocCopro({ en_copropriete: true, copro });
  assert.deepEqual(lot.map((c) => c.cle), ["lots", "tantiemes", "appel", "coproprietaires", "syndic"]);
  assert.equal(lot[1].valeur, "193 / 1\u00a0000");
  assert.equal(lot[2].sous, "par trimestre, soit 2\u00a0840\u00a0€\u00a0par\u00a0an");
  const imm = blocCopro({ immeuble_copro: true, copro: { ...copro, lots: [] } });
  assert.deepEqual(imm.map((c) => c.cle), ["lots", "appel", "coproprietaires", "syndic"]);
  assert.deepEqual(blocCopro({ copro }), []); // ni lot ni immeuble en copropriété
});

test("La page détaillée seulement avec des travaux votés ou une AG résumée", () => {
  assert.equal(pageCopro({ en_copropriete: true, copro }), false);
  assert.equal(pageCopro({ en_copropriete: true, copro: { ...copro, travaux: [{ libelle: "Ravalement" }] } }), true);
  assert.equal(pageCopro({ immeuble_copro: true, copro: { resume: "AG du 12/06 : budget voté." } }), true);
});
