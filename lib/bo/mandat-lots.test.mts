import { test } from "node:test";
import assert from "node:assert/strict";
import {
  grilleMandat, lireGrilleMandat, libelleLigne, netDepuisHai, noteParLots, pagesGrilleMandat,
  paragrapheParLots, LIGNES_PREMIERE, LIGNES_SUITE,
} from "./mandat-lots.ts";
import type { LigneGrille } from "./estimation-decoupe.ts";

const ligne = (numero: string, occupe: boolean, prixHai: number, annexes: string[] = []): LigneGrille => ({
  id: `l${numero}`, numero, designation: "T2 — 1er étage", destination: "Logement", surface: 40, occupe,
  loyerAnnuel: occupe ? 9600 : 0, annexes, annexesIds: [], annexeSeule: false, prixHai, source: "retenu",
});

test("honoraires pris sur le net vendeur, lot par lot", () => {
  const g = grilleMandat([ligne("1", true, 315000), ligne("2", false, 210000, ["cave 12"])], 5);
  assert.equal(g.lignes[0].nv, 300000);
  assert.equal(g.lignes[0].honos, 15000);
  assert.equal(g.lignes[1].nv, 200000);
  assert.deepEqual(g.totaux, { nv: 500000, honos: 25000, hai: 525000 });
  assert.deepEqual(g.sansPrix, []);
  assert.equal(netDepuisHai(105000, 5), 100000);
});

test("un lot sans prix est signalé et ne compte pas", () => {
  const g = grilleMandat([ligne("1", true, 315000), ligne("3", false, 0)], 5);
  assert.deepEqual(g.sansPrix, ["3"]);
  assert.equal(g.totaux.hai, 315000);
  assert.equal(g.lignes[1].nv, 0);
});

test("relue sur le mandat seulement s'il est par lots", () => {
  const g = grilleMandat([ligne("1", true, 315000)], 5);
  assert.equal(lireGrilleMandat({ grille_lots: g.lignes }), null);
  const lu = lireGrilleMandat({ par_lots: true, grille_lots: g.lignes, honos_taux: 5 });
  assert.ok(lu);
  assert.equal(lu.totaux.hai, 315000);
  assert.equal(lu.lignes[0].occupe, true);
});

test("libellés et pagination de l'annexe", () => {
  assert.equal(libelleLigne({ ...grilleMandat([ligne("2", false, 1, ["cave 12"])]).lignes[0] }), "Lot 2 — T2 — 1er étage + cave 12");
  const n = LIGNES_PREMIERE + LIGNES_SUITE + 3;
  const pages = pagesGrilleMandat(Array.from({ length: n }, (_, i) => i));
  assert.deepEqual(pages.map((p) => p.length), [LIGNES_PREMIERE, LIGNES_SUITE, 3]);
  assert.equal(pagesGrilleMandat([1, 2]).length, 1);
});

test("les phrases : copropriété, préemption au net, rappel de l'article 8 bis", () => {
  const g = grilleMandat([ligne("1", true, 315000), ligne("2", false, 210000)], 5);
  assert.match(paragrapheParLots(g), /2 unités de vente<\/b>, dont 1 occupée/);
  const note = noteParLots(g);
  assert.match(note, /prix net vendeur, non majoré d'honoraires/);
  assert.match(note, /article 8 bis du contrat de mission/);
  assert.doesNotMatch(noteParLots(grilleMandat([ligne("2", false, 210000)], 5)), /8 bis/);
});
