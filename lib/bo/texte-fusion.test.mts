import { test } from "node:test";
import assert from "node:assert/strict";
import { aLeChamp, remplir, retoucher, type Morceau } from "./texte-fusion.ts";
import { gabaritAnalyse, valeursAnalyse, type SourceAnalyse } from "./analyse.ts";

const source = (hai: number): SourceAnalyse => ({
  phraseEmplacement: "idéalement situé", phraseBati: "rénové ou très bon état",
  ecartLoyers: 67, dpeLogements: ["C"], travaux: 0,
  hai, netVendeur: Math.round(hai / 1.05), rendementPotentiel: 120000 / hai * 100, m2ApresTravaux: hai / 300,
});

/** Les montants s'écrivent avec des espaces insécables : on les compare en espaces simples. */
const n = (t: string) => t.replace(/[\u202f\u00a0]/g, " ");

/** Une frappe dans la case : on remplace `de` par `par` dans le texte affiché. */
const taper = (m: Morceau[], v: Record<string, string>, de: string, par: string) => {
  const t = remplir(m, v);
  const i = n(t).indexOf(de);
  assert.ok(i >= 0, `« ${de} » absent de : ${t}`);
  return retoucher(m, v, t.slice(0, i) + par + t.slice(i + de.length));
};

test("Retour #666 — un texte retouché garde ses montants en champs : ils suivent le prix", () => {
  const v1 = valeursAnalyse(source(1_900_000));
  let m = gabaritAnalyse(source(1_900_000));
  m = taper(m, v1, "Les DPE des logements sont bons.", "Les DPE sont tous bons, toiture refaite en 2022.");
  const v2 = valeursAnalyse(source(1_800_000));
  const t = n(remplir(m, v2));
  assert.match(t, /toiture refaite en 2022/);
  assert.match(t, /nous estimons l'immeuble à 1 800 000 € HAI \(1 714 286 € net vendeur\)/);
  assert.match(t, /soit 6,7 % de rendement potentiel et 6 000 €\/m² après travaux\./);
  assert.ok(aLeChamp(m, "hai"));
});

test("Un montant retapé à la main ne bouge plus ; les autres continuent de suivre", () => {
  const v1 = valeursAnalyse(source(1_900_000));
  let m = gabaritAnalyse(source(1_900_000));
  m = taper(m, v1, "1 900 000 € HAI", "1 950 000 € HAI");
  assert.equal(aLeChamp(m, "hai"), false);
  const t = n(remplir(m, valeursAnalyse(source(1_800_000))));
  assert.match(t, /à 1 950 000 € HAI \(1 714 286 € net vendeur\)/);
});

test("Frappe lettre par lettre, effacement, collage : les champs autour restent des champs", () => {
  const v = { prix: "100 €", nv: "95 €" };
  let m: Morceau[] = ["Prix ", { champ: "prix" }, ", net ", { champ: "nv" }, "."];
  // ajout d'un mot entre les deux champs, lettre par lettre
  for (const fin of [" ", " e", " en", " env", " envi", " envir", " enviro", " environ"]) {
    m = retoucher(m, v, `Prix 100 €${fin}, net 95 €.`);
  }
  assert.deepEqual(m, ["Prix ", { champ: "prix" }, " environ, net ", { champ: "nv" }, "."]);
  // effacement d'un caractère dans le champ : il devient du texte
  m = retoucher(m, v, "Prix 10 € environ, net 95 €.");
  assert.deepEqual(m, ["Prix 10 € environ, net ", { champ: "nv" }, "."]);
  // tout remplacé par un collage
  m = retoucher(m, v, "Autre texte.");
  assert.equal(remplir(m, { nv: "1 €" }), "Autre texte.");
});

test("Sans retouche, rien ne change ; un texte vide reste vide", () => {
  const m: Morceau[] = ["A ", { champ: "x" }];
  assert.equal(retoucher(m, { x: "1" }, "A 1"), m);
  assert.deepEqual(retoucher(m, { x: "1" }, ""), []);
});
