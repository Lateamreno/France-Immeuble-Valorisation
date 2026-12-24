import { test } from "node:test";
import assert from "node:assert/strict";
import { ajouterMois, etatOffre, lireSuivi, paragrapheOffre, regimeDe } from "./offre-locataire.ts";
import { L145_46_1 } from "./textes-loi.ts";

test("régimes : logement, commerce, bureaux et annexes sans droit", () => {
  assert.equal(regimeDe("Logement"), "loi1975");
  assert.equal(regimeDe("Commerce"), "commerce");
  assert.equal(regimeDe("Bureau"), "aucun");
  assert.equal(regimeDe("Cave"), "aucun");
});

test("les mois à la française : même quantième, ou dernier jour du mois", () => {
  assert.equal(ajouterMois("2026-12-21", 2), "2027-02-21");
  assert.equal(ajouterMois("2026-12-31", 2), "2027-02-28");
  assert.equal(ajouterMois("2027-01-31", 1), "2027-02-28");
  assert.equal(ajouterMois("2026-11-30", 4), "2027-03-30");
});

test("le compte à rebours part de la réception", () => {
  const s = { envoyeeLe: "2027-01-04", recueLe: "2027-01-07" };
  const e = etatOffre("loi1975", s, 285000, "2027-02-01");
  assert.equal(e.etape, "en_cours");
  assert.equal(e.finOffre, "2027-03-07");
  assert.equal(e.joursRestants, 34);
  assert.equal(e.libreAuxTiers, false);
  const c = etatOffre("commerce", s, 140000, "2027-02-01");
  assert.equal(c.finOffre, "2027-02-07");
  assert.equal(etatOffre("loi1975", s, 285000, "2027-03-08").etape, "purgee");
  assert.equal(etatOffre("loi1975", s, 285000, "2027-03-08").libreAuxTiers, true);
});

test("avant la réception : à préparer, à envoyer, envoyée, pli non retiré", () => {
  assert.equal(etatOffre("loi1975", {}, undefined, "2027-01-01").etape, "a_preparer");
  assert.equal(etatOffre("loi1975", {}, 285000, "2027-01-01").etape, "a_envoyer");
  assert.equal(etatOffre("loi1975", { envoyeeLe: "2027-01-04" }, 285000, "2027-01-10").etape, "envoyee");
  assert.equal(etatOffre("loi1975", { envoyeeLe: "2027-01-04", nonRetire: true }, 285000, "2027-02-01").etape, "non_retiree");
  assert.equal(etatOffre("aucun", {}, 1, "2027-01-01").libreAuxTiers, true);
});

test("acceptée : deux mois pour réaliser, quatre avec un prêt, puis sans effet", () => {
  const s = { envoyeeLe: "2027-01-04", recueLe: "2027-01-07", reponse: "acceptee_pret" as const, reponseLe: "2027-02-10" };
  const e = etatOffre("loi1975", s, 285000, "2027-03-01");
  assert.equal(e.etape, "acceptee");
  assert.equal(e.finRealisation, "2027-06-10");
  assert.equal(etatOffre("loi1975", { ...s, reponse: "acceptee" }, 285000, "2027-03-01").finRealisation, "2027-04-10");
  assert.equal(etatOffre("loi1975", s, 285000, "2027-06-11").etape, "caduque");
  assert.equal(etatOffre("loi1975", { ...s, venteLe: "2027-05-02" }, 285000, "2027-06-11").etape, "vendue");
});

test("lecture du suivi et texte de l'offre", () => {
  assert.deepEqual(lireSuivi({ prix: "285000", mode: "lrar", reponse: "x", envoyeeLe: "2027-01-04T10:00:00Z" }), {
    prix: 285000, lotsEdd: undefined, envoyeeLe: "2027-01-04", mode: "lrar", reference: undefined, recueLe: undefined,
    nonRetire: undefined, reponse: undefined, reponseLe: undefined, venteLe: undefined, notes: undefined,
  });
  const p = paragrapheOffre({ regime: "loi1975", designation: "T3 — 1er étage", annexes: ["parking 204", "cave 304"], adresse: "55 rue Volant, 92000 Nanterre", prix: 285714, prixLettres: "x" });
  assert.match(p[0], /article 10, I, de la loi n° 75-1351/);
  assert.match(p[0], /avec parking 204 et cave 304/);
  assert.match(p[2], /de deux mois/);
  assert.match(p[1], /Aucun honoraire de négociation n'est à votre charge/);
});

test("le texte de l'article L. 145-46-1 : quatre alinéas, recopiés de la source", () => {
  assert.equal(L145_46_1.alineas.length, 4);
  assert.match(L145_46_1.alineas[0], /^Lorsque le propriétaire d'un local à usage commercial ou artisanal/);
  assert.match(L145_46_1.alineas[3], /sans effet\.$/);
});

test("offres d'un immeuble : prix du mandat par lots, sinon de l'opération", async () => {
  const { offresDuBien, resumeOffres } = await import("./offre-locataire.ts");
  const u = (id: string, numero: string, destination: string, occupe: boolean, prixHai = 0) => ({
    id, numero, designation: "x", annexes: [], destination, occupe, annexeSeule: false, prixHai,
  });
  const ls = offresDuBien({
    unites: [u("a", "1", "Logement", true), u("b", "10", "Commerce", true, 147000), u("c", "11", "Bureau", true), u("d", "12", "Logement", false, 100000)],
    mandat: [{ numero: "1", nv: 285714.29 }, { numero: "101", nv: 305561.9 }],
    tauxVente: 5,
    locataires: [{ LOTs: ["a"], formatted_name: "M. Fictif" }],
    suivis: { a: { envoyeeLe: "2027-01-04", recueLe: "2027-01-07" } },
    aujourdHui: "2027-01-20",
  });
  assert.equal(ls.length, 3);
  assert.equal(ls[0].prix, 285714.29);
  assert.equal(ls[0].sourcePrix, "mandat");
  assert.deepEqual(ls[0].locataires, ["M. Fictif"]);
  assert.equal(ls[0].etat.etape, "en_cours");
  assert.equal(ls[1].prix, 140000);
  assert.equal(ls[1].sourcePrix, "operation");
  assert.equal(ls[2].etat.etape, "sans_droit");
  const r = resumeOffres(ls);
  assert.equal(r.total, 2);
  assert.equal(r.aFaire, 1);
  assert.equal(r.texte, "1 notifiée sur 2 · 1 en cours");
});

test("le texte de l'article 10 : cinq alinéas, recopiés de la base LEGI", async () => {
  const { ART10_LOI_1975 } = await import("./textes-loi.ts");
  assert.equal(ART10_LOI_1975.alineas.length, 5);
  assert.match(ART10_LOI_1975.alineas[0], /^I-Préalablement à la conclusion de toute vente/);
  assert.match(ART10_LOI_1975.alineas[1], /^L'offre est valable pendant une durée de deux mois/);
  assert.match(ART10_LOI_1975.alineas[4], /nulle de plein droit\.$/);
});

test("re-notification : une offre d'un tiers sous le prix notifié, une fois le droit purgé", async () => {
  const { offresDuBien, etatRenotif, paragrapheRenotif } = await import("./offre-locataire.ts");
  const u = (id: string, numero: string, destination: string) => ({
    id, numero, designation: "x", annexes: [], destination, occupe: true, annexeSeule: false, prixHai: 0,
  });
  const offres = [
    { ficheId: "fa", lotsOrigine: ["a", "cave-a"], prixNv: 230000, statut: "En cours" },
    { ficheId: "fb", lotsOrigine: ["b"], prixNv: 200000, statut: "Refusée" },
    { ficheId: "fr", lotsOrigine: ["c", "d"], prixNv: 400000, statut: "Acceptée" },
  ];
  const ls = offresDuBien({
    unites: [u("a", "1", "Logement"), u("b", "2", "Logement"), u("c", "3", "Logement"), u("d", "4", "Commerce"), u("e", "5", "Logement")],
    tauxVente: 5, locataires: [],
    suivis: {
      a: { prix: 250000, envoyeeLe: "2026-09-01", recueLe: "2026-09-03" },                       // purgée le 03/11
      b: { prix: 260000, envoyeeLe: "2026-09-01", recueLe: "2026-09-03" },                       // offre refusée : rien
      c: { prix: 210000, envoyeeLe: "2026-09-01", recueLe: "2026-09-03", reponse: "refusee" },   // fiche réunie : à vérifier
      e: { prix: 240000, envoyeeLe: "2026-12-10", recueLe: "2026-12-12" },                       // délai en cours
    },
    aujourdHui: "2026-12-24", offresTiers: offres,
  });
  const [a, b, c, , e] = ls;
  assert.equal(a.etat.etape, "purgee");
  assert.equal(a.prixNotifie, 250000);
  assert.equal(a.renotifDue, true);
  assert.equal(a.offreTiers?.prixNv, 230000);
  assert.equal(b.renotifDue, false);
  assert.equal(c.renotifDue, false);
  assert.equal(c.renotifAVerifier, true);
  assert.equal(e.renotifDue, false, "le délai court encore : le locataire a priorité");

  // Nouvelle offre envoyée à 230 000 € : elle prend le relais, un mois après réception.
  const suite = offresDuBien({
    unites: [u("a", "1", "Logement")], tauxVente: 5, locataires: [],
    suivis: { a: { prix: 250000, envoyeeLe: "2026-09-01", recueLe: "2026-09-03", renotifs: [{ prix: 230000, envoyeeLe: "2026-12-14", recueLe: "2026-12-16" }] } },
    aujourdHui: "2026-12-24", offresTiers: offres,
  })[0];
  assert.equal(suite.etat.etape, "en_cours");
  assert.equal(suite.etat.finOffre, "2027-01-16");
  assert.equal(suite.etatPremiere.etape, "purgee");
  assert.equal(suite.prixNotifie, 230000);
  assert.equal(suite.renotifDue, false);
  // Caduque sans réponse, puis une offre plus basse encore : à refaire.
  const encore = offresDuBien({
    unites: [u("a", "1", "Logement")], tauxVente: 5, locataires: [],
    suivis: { a: { prix: 250000, envoyeeLe: "2026-09-01", recueLe: "2026-09-03", renotifs: [{ prix: 230000, envoyeeLe: "2026-10-14", recueLe: "2026-10-16" }] } },
    aujourdHui: "2026-12-24", offresTiers: [{ ficheId: "fa", lotsOrigine: ["a"], prixNv: 215000, statut: "En cours" }],
  })[0];
  assert.equal(encore.etat.libelle, "Nouvelle offre sans réponse au 16/11/2026 : caduque");
  assert.equal(encore.renotifDue, true);

  assert.equal(etatRenotif("commerce", { prix: 1 }, "2026-12-24").etape, "a_envoyer");
  assert.equal(etatRenotif("loi1975", { envoyeeLe: "2026-12-01", recueLe: "2026-12-02", reponse: "acceptee_pret", reponseLe: "2026-12-10" }, "2026-12-24").finRealisation, "2027-04-10");

  const t = paragrapheRenotif({ regime: "loi1975", designation: "T2, 2e étage", annexes: ["la cave n° 12"], adresse: "12 rue X, 94200 Ivry", premiereLe: "2026-09-01", prixPremiereLettres: "250 000 €", prixLettres: "230 000 €", conditions: "sans condition suspensive de prêt" });
  assert.match(t[0], /^Par lettre du 01\/09\/2026, nous vous avons notifié une offre de vente au prix de 250 000 €/);
  assert.match(t[0], /alinéa 4, de la loi n° 75-1351/);
  assert.match(t[1], /désormais de <b>230 000 €<\/b>.*Sans condition suspensive de prêt\. Aucun honoraire/);
  assert.match(t[2], /valable <b>un mois<\/b>/);
});

test("avant d'accepter une offre sur une fiche de lot : la question", async () => {
  const { avantAcceptation } = await import("./offre-locataire.ts");
  const lot = (id: string, numero: string, destination = "Logement", occupe = true) => ({ id, numero, destination, occupe });
  const suivis = {
    a: { prix: 250000, envoyeeLe: "2026-09-01", recueLe: "2026-09-03" },                  // purgée
    b: { prix: 250000, envoyeeLe: "2026-12-10", recueLe: "2026-12-12" },                  // court jusqu'au 12/02
  };
  assert.deepEqual(avantAcceptation({ lots: [lot("a", "1")], suivis, prixNv: 260000, aujourdHui: "2026-12-24" }), []);
  assert.deepEqual(avantAcceptation({ lots: [lot("a", "1")], suivis, prixNv: 230000, aujourdHui: "2026-12-24" }),
    ["Lot 1 : 230 000 € net, sous les 250 000 € notifiés au locataire — il faut lui notifier ce nouveau prix (un mois pour répondre), sinon la vente est nulle."]);
  assert.match(avantAcceptation({ lots: [lot("b", "2")], suivis, prixNv: 300000, aujourdHui: "2026-12-24" })[0],
    /^Lot 2 : le locataire a jusqu'au 12\/02\/2027 pour répondre — le droit du locataire n'est pas purgé\.$/);
  assert.match(avantAcceptation({ lots: [lot("c", "3")], suivis, prixNv: 1, aujourdHui: "2026-12-24" })[0], /n'a pas été notifiée/);
  assert.deepEqual(avantAcceptation({ lots: [lot("d", "4", "Logement", false), lot("e", "5", "Cave")], suivis, prixNv: 1, aujourdHui: "2026-12-24" }), []);
  assert.match(avantAcceptation({ lots: [lot("a", "1"), lot("a2", "9")], suivis: { ...suivis, a2: suivis.a }, prixNv: 400000, aujourdHui: "2026-12-24" })[0], /offre globale/);
});

test("offre au locataire : le prix du mandat par le « N° copro » (Nanterre, commerce 10 = lot 101)", async () => {
  const { offresDuBien } = await import("./offre-locataire.ts");
  const ls = offresDuBien({
    unites: [{ id: "c10", numero: "10", designation: "Commerce", annexes: [], destination: "Commerce", occupe: true, annexeSeule: false, prixHai: 0 }],
    mandat: [{ numero: "101", nv: 305561.9, annexes: ["parking 201", "parking 202"] }],
    tauxVente: 5, locataires: [], suivis: {}, aujourdHui: "2026-12-24",
    lots: [{ _id: "c10", numero: "10", lots_copro: "101" }],
  });
  assert.equal(ls[0].prix, 305561.9);
  assert.equal(ls[0].sourcePrix, "mandat");
  assert.deepEqual(ls[0].ligneMandat, { numero: "101", annexes: ["parking 201", "parking 202"] });
});
