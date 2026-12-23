import { test } from "node:test";
import assert from "node:assert/strict";
import { dossierLogement, dpeExplique, estLogementVide, etageLisible, pieces } from "./dossier-logement.ts";

const t3 = { Destination: "Logement", Type_lot: "T3 + ext", etage: "2", surface_carrez: 61.5, surface_sol: 64, Type_bail: "", Etat: "Bon", Type_dpe: "D" };
const cave = { Destination: "Cave", Type_lot: "Cave", surface_sol: 4 };

test("un logement vide vendu seul, et rien d'autre", () => {
  assert.equal(estLogementVide({ en_copropriete: true }, [t3, cave]), true);
  assert.equal(estLogementVide({ lot_de: "imm" }, [t3]), true);
  /* Loué : le dossier de l'investisseur. */
  assert.equal(estLogementVide({ en_copropriete: true }, [{ ...t3, loyer: 900 }]), false);
  /* Un local, un immeuble entier : pas ce dossier. */
  assert.equal(estLogementVide({ en_copropriete: true }, [{ Destination: "Commerce", Type_lot: "Boutique" }]), false);
  assert.equal(estLogementVide({}, [t3]), false);
  assert.equal(estLogementVide({ en_copropriete: true }, [cave]), false);
});

test("le DPE expliqué, l'étage et les pièces lisibles", () => {
  assert.equal(dpeExplique("d"), "D — consommation de 181 à 250 kWh/m²/an");
  assert.match(dpeExplique("G") ?? "", /ne peut plus être mis en location depuis 2025/);
  assert.match(dpeExplique("F") ?? "", /à partir de 2028/);
  assert.equal(dpeExplique("n.c."), undefined);
  assert.equal(etageLisible("RDC"), "Rez-de-chaussée");
  assert.equal(etageLisible("1"), "1er étage");
  assert.equal(etageLisible("3"), "3e étage");
  assert.equal(etageLisible("104"), undefined);
  assert.equal(pieces("T3"), "3 pièces · 2 chambres");
  assert.equal(pieces("T2 + ext"), "2 pièces · 1 chambre");
  assert.equal(pieces("Studio"), "Studio");
});

test("la page « Le logement »", () => {
  const d = dossierLogement({}, [t3, cave], 0);
  assert.equal(d.nature, "Appartement");
  assert.equal(d.resume, "T3 · 2e étage");
  assert.equal(d.dpe, "D");
  assert.deepEqual(Object.fromEntries(d.lignes), {
    "Type": "Appartement T3",
    "Pièces": "3 pièces · 2 chambres",
    "Étage": "2e étage",
    "Surface Carrez": "61,5 m²",
    "Surface au sol": "64 m²",
    "Extérieur": "Oui (balcon, terrasse ou jardin)",
    "Annexes": "Cave 4 m²",
    "État": "Bon",
    "DPE": "D — consommation de 181 à 250 kWh/m²/an",
    "Occupation": "Libre à la vente",
    "Travaux à prévoir": "Aucun",
  });
  const m = dossierLogement({}, [{ Destination: "Logement", Type_lot: "Maison", surface_carrez: 95 }], 12000);
  assert.equal(m.nature, "Maison");
  assert.equal(m.resume, "Maison");
  assert.equal(Object.fromEntries(m.lignes)["DPE"], "à venir");
  assert.equal(Object.fromEntries(m.lignes)["Travaux à prévoir"], "12 000 €");
});
