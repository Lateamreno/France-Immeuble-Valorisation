import { test } from "node:test";
import assert from "node:assert/strict";
import { colonneDuLot, dpeExige, dpeManquant, estDetail, horsPleinBail, horsSite, manquesDuLot } from "./vente-detail.ts";

const jour = new Date("2026-12-22T10:00:00Z");

test("une fiche de détail : née d'une scission ou créée comme telle", () => {
  assert.equal(estDetail({ lot_de: "imm1" }), true);
  assert.equal(estDetail({ vente_detail: true }), true);
  assert.equal(estDetail({ Statut: "6 - Commercialisé (all)" }), false);
  assert.equal(estDetail(null), false);
});

test("la colonne suit le statut, les visites récentes et l'archivage", () => {
  assert.equal(colonneDuLot({ Statut: "4 - OK pour vendre" }), "commercialisation");
  assert.equal(colonneDuLot({ Statut: "5 - Commercialisé (A/B)" }), "commercialisation");
  assert.equal(colonneDuLot({ Statut: "6 - Commercialisé (all)" }, [], jour), "d-en-ligne");
  assert.equal(colonneDuLot({ Statut: "6 - Commercialisé (all)" }, ["2026-12-10"], jour), "d-visites");
  assert.equal(colonneDuLot({ Statut: "6 - Commercialisé (all)" }, ["2026-10-01"], jour), "d-en-ligne");
  assert.equal(colonneDuLot({ Statut: "7 - Sous offre" }), "d-offres");
  assert.equal(colonneDuLot({ Statut: "8 - Compromis programmé" }), "d-compromis");
  assert.equal(colonneDuLot({ Statut: "10 - Acte programmé" }), "d-compromis");
  assert.equal(colonneDuLot({ Statut: "11 - VENDU" }), "d-vendus");
  assert.equal(colonneDuLot({ Statut: "6", archived: true, Motif_archivage: "Vendu par France Immeuble" }), "d-vendus");
  assert.equal(colonneDuLot({ Statut: "6", archived: true, Motif_archivage: "Mandat expiré" }), null);
});

test("ce qui manque pour partir en ligne", () => {
  assert.deepEqual(manquesDuLot({ prix: 200000, photos: 3, dossier: true, dpeManquant: false }), []);
  assert.deepEqual(manquesDuLot({ photos: 1, dossier: false, dpeManquant: true }), ["prix", "photos", "dossier", "DPE"]);
  assert.equal(dpeManquant([{ Destination: "Logement", Type_dpe: "D" }, { Destination: "Cave" }]), false);
  assert.equal(dpeManquant([{ Destination: "Logement" }]), true);
  assert.equal(dpeManquant([{ Destination: "Commerce" }]), false);
});

test("le site ne prend que les murs occupés", () => {
  assert.equal(horsSite({ Statut: "6" }, []), undefined);
  assert.match(horsSite({ lot_de: "i" }, [{ Destination: "Logement", Type_bail: "Habitation vide", loyer: 800 }])!, /pas sur le site/);
  assert.equal(horsSite({ lot_de: "i" }, [{ Destination: "Commerce", Type_bail: "Commercial", loyer: 2000 }]), undefined);
  assert.match(horsSite({ lot_de: "i" }, [{ Destination: "Commerce", Type_bail: "Vide" }])!, /pas sur le site/);
});

test("Plein Bail : les lots loués seulement", () => {
  assert.equal(horsPleinBail({ Statut: "6" }, []), undefined, "un immeuble n'est pas concerné");
  assert.equal(horsPleinBail({ lot_de: "i" }, [{ Destination: "Logement", Type_bail: "Habitation vide", loyer: 800 }]), undefined);
  assert.match(horsPleinBail({ lot_de: "i" }, [{ Destination: "Logement", Type_bail: "Vide" }, { Destination: "Parking", loyer: 80 }])!, /lots loués/);
  assert.equal(horsPleinBail({ vente_detail: true }, [{ Destination: "Commerce", Type_bail: "n.c.", loyer: 1500 }]), undefined);
});

test("logement sans DPE : la publication attend", () => {
  const lot = [{ Destination: "Logement", Type_bail: "Vide" }];
  assert.deepEqual(dpeExige({ Statut: "6" }, lot, false), {});
  const r = dpeExige({ lot_de: "i" }, lot, false);
  assert.match(r.dpeLot!, /sans DPE/);
  assert.match(r.dpeAnnonce!, /case des annonces/);
  const ok = dpeExige({ lot_de: "i" }, [{ Destination: "Logement", Type_dpe: "D" }], true);
  assert.deepEqual(ok, { dpeLot: undefined, dpeAnnonce: undefined });
  assert.deepEqual(dpeExige({ lot_de: "i" }, [{ Destination: "Commerce" }], false), {}, "un local n'a pas de DPE de logement à exiger");
});

test("l'offre d'un lot : l'immeuble passe sous offre, puis vendu à la découpe", async () => {
  const { effetSurLImmeuble } = await import("./vente-detail.ts");
  const t = new Date("2026-12-23T10:00:00Z");
  assert.deepEqual(effetSurLImmeuble("Acceptée", { Statut: "6 - Commercialisé (all)" }, t, "Lot 2"),
    { Statut: "7 - Sous offre", sous_offre_par_lot: "Lot 2", sous_offre_par_lot_le: "2026-12-23T10:00:00.000Z" });
  /* Pas encore en vente en bloc, ou déjà plus loin : rien ne bouge. */
  assert.equal(effetSurLImmeuble("Acceptée", { Statut: "4 - OK pour vendre" }, t), undefined);
  assert.equal(effetSurLImmeuble("Compromis signé", { Statut: "9 - Sous compromis" }, t), undefined);
  assert.equal(effetSurLImmeuble("En cours", { Statut: "6 - Commercialisé (all)" }, t), undefined);
  assert.equal(effetSurLImmeuble("Refusée", { Statut: "7 - Sous offre" }, t), undefined);
  const vendu = effetSurLImmeuble("Vendu", { Statut: "7 - Sous offre" }, t, "Lot 2");
  assert.equal(vendu?.Statut, "0 - RETIRé");
  assert.equal(vendu?.vendu_decoupe, true);
  assert.equal(effetSurLImmeuble("Vendu", { Statut: "0 - RETIRé", vendu_decoupe: true }, t), undefined);
  assert.equal(effetSurLImmeuble("Vendu", { Statut: "6 - Commercialisé (all)", archived: true }, t), undefined);
});
