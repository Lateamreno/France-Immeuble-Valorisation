import { test } from "node:test";
import assert from "node:assert/strict";
import { annoncePortail, chiffresAnnonce, commentPotentiel, ligneTaxeFonciere, dansLeDepartement, droitPortail, etageCourt, etiquettePhoto, euros, ligneLot, titreAnnonce } from "./portails.ts";
import type { ChargeUtile } from "../diffusion.ts";

const charge = (plus: Partial<ChargeUtile> = {}): ChargeUtile => ({
  reference: "FI:1",
  statut_cible: "online" as ChargeUtile["statut_cible"],
  bien: { ville: "Argenteuil", code_postal: "95100", annee_construction: 1930, copropriete: false },
  prix: { prix_eur: 1_200_000, honoraires_charge: "acquereur", honoraires_eur: 57_143, honoraires_bareme_url: "https://exemple.fr/bareme.pdf", mandat_numero: "2110" },
  charges: { taxe_fonciere_eur: 4200, charges_expl_eur: 1800 },
  travaux: {},
  contact: { nom: "Camille Martin", telephone: "+33612345678" },
  lots: [
    { designation: "A", type_lot: "habitation_t2", etage: 1, surface_m2: 34, statut: "occupe", type_bail: "nu_89", date_signature_bail: "2019-03-01", loyer_mensuel_hc: 850, dpe_lot: "D" },
    { designation: "B", type_lot: "habitation_t3", etage: 2, surface_m2: 58.4, statut: "occupe", type_bail: "meuble", loyer_mensuel_hc: 1150, dpe_lot: "E" },
    { designation: "C", type_lot: "commerce", etage: 0, surface_m2: 80, statut: "occupe", type_bail: "commercial_369", loyer_mensuel_hc: 2000 },
    { designation: "D", type_lot: "habitation_t1", etage: 3, surface_m2: 20, statut: "libre", loyer_marche_estime: 650, dpe_lot: "F" },
    { designation: "E", type_lot: "cave", statut: "libre" },
    { designation: "F", type_lot: "cave", statut: "libre" },
    { designation: "G", type_lot: "parking", statut: "libre" },
  ],
  photos: [],
  ...plus,
});

test("les chiffres : loyers en place, potentiel, rendement sur le prix honoraires inclus", () => {
  const ch = chiffresAnnonce(charge());
  assert.equal(ch.lots, 4);
  assert.equal(ch.loues, 3);
  assert.equal(ch.annexes, 3);
  assert.equal(ch.surface, 192);
  assert.equal(ch.loyersAn, 48_000);
  assert.equal(ch.loyersPotentielsAn, 55_800);
  assert.equal(ch.rendement, 4);
  assert.equal(ch.rendementPotentiel, 4.7);
  assert.deepEqual(ch.dpe, { meilleur: "D", pire: "F" });
});

test("l'étiquette de la photo : toujours le rendement potentiel, nommé comme tel (MAV, 04/12), sinon rien", () => {
  assert.deepEqual(etiquettePhoto(chiffresAnnonce(charge())), { libelle: "Rendement", valeur: "4,7 %" });
  const vide = charge({ lots: [{ designation: "A", type_lot: "habitation_t2", statut: "libre", loyer_marche_estime: 6000 }] });
  assert.deepEqual(etiquettePhoto(chiffresAnnonce(vide)), { libelle: "Rendement", valeur: "6 %" });
  const rien = charge({ lots: [{ designation: "A", type_lot: "habitation_t2", statut: "libre" }] });
  assert.equal(etiquettePhoto(chiffresAnnonce(rien)), undefined);
  // un loyer annuel saisi dans la case du mois : 60 % de rendement ne s'affiche pas
  const faux = charge({ lots: [{ designation: "A", type_lot: "habitation_t2", statut: "occupe", loyer_mensuel_hc: 60_000 }] });
  assert.equal(etiquettePhoto(chiffresAnnonce(faux)), undefined);
});

test("le titre porte la nature, les lots, la surface, la ville et le rendement", () => {
  const c = charge();
  assert.equal(titreAnnonce(c, chiffresAnnonce(c), "lbc"), "Immeuble de rapport - 4 lots - 192 m² - Argenteuil (95) - rendement potentiel 4,7 %");
});

test("le texte : état locatif ligne à ligne, taxe foncière, appel, mentions", () => {
  const a = annoncePortail(charge(), "lbc");
  assert.match(a.texte, /^À vendre à Argenteuil \(95100\) : immeuble de rapport de 4 lots, 192 m², 3 lots loués sur 4\. Rendement potentiel de 4,7 %, soit 55 800 € de loyers par an au loyer de marché\./);
  assert.match(a.texte, /• Taxe foncière : 4 200 € par an/);
  assert.match(a.texte, /\n• R\+1 - T2 - 34m² - 850 € HC\/mois \(nu\) - DPE D\n/);
  assert.match(a.texte, /\n• RDC - Local commercial - 80m² - 2 000 € HC\/mois \(3\/6\/9\)\n/);
  assert.match(a.texte, /\n• R\+3 - Studio - 20m² - Vide \(650 € HC potentiel\) - DPE F\n/);
  assert.match(a.texte, /• Annexes : 2 caves, 1 parking/);
  assert.equal(/Lot \d/.test(a.texte), false, "plus de « Lot n » : la ligne commence par l'étage (MAV, 15/12)");
  assert.match(a.texte, /Contactez Camille Martin, France Immeuble, au 06 12 34 56 78/);
  assert.match(a.texte, /dans le Val-d'Oise \(95\)/);
  assert.match(a.texte, /Prix : 1 200 000 € honoraires inclus, à la charge de l'acquéreur : 5 % TTC, soit 57 143 €\. Prix hors honoraires : 1 142 857 €\./);
  assert.match(a.texte, /DPE : de D à F selon les lots\./);
  assert.match(a.texte, /Logement à consommation énergétique excessive : classe F\./);
  assert.match(a.texte, /georisques\.gouv\.fr/);
  assert.match(a.texte, /Mandat n° 2110\./);
  assert.deepEqual(a.manques, []);
  // aucune espace insécable : un portail peut mal la rendre
  assert.equal(/[  ]/.test(a.texte + a.titre), false);
});

test("SeLoger : aucun lien dans le texte, ni la phrase Géorisques (MAV, 16/12)", () => {
  const c = charge();
  c.prix.honoraires_bareme_url = "https://www.france-immeuble.fr/honoraires";
  const sl = annoncePortail(c, "seloger");
  assert.equal(/https?:|www\.|\.fr\b|\.gouv/.test(sl.texte), false, sl.texte);
  assert.equal(/Géorisques/.test(sl.texte), false, "ni la phrase Géorisques chez SeLoger (MAV, 16/12)");
  const lbc = annoncePortail(c, "lbc");
  assert.match(lbc.texte, /georisques\.gouv\.fr/);
  assert.match(lbc.texte, /Barème d'honoraires : https:\/\/www\.france-immeuble\.fr\/honoraires/);
});

test("honoraires à la charge du vendeur, téléphone retiré du texte, manques signalés", () => {
  const a = annoncePortail(charge({
    prix: { prix_eur: 900_000, honoraires_charge: "vendeur" },
    contact: {},
    lots: [{ designation: "A", type_lot: "habitation_t2", statut: "libre" }],
  }), "seloger", { telephoneDansTexte: false });
  assert.match(a.texte, /Prix : 900 000 €\. Honoraires à la charge du vendeur\./);
  assert.match(a.texte, /libre de toute occupation/);
  assert.equal(/ au 0\d /.test(a.texte), false);
  assert.equal(a.manques.some((m) => m.includes("Aucun agent")), true);
  assert.equal(a.manques.some((m) => m.includes("DPE")), false, "pas de DPE ne bloque pas (MAV, 15/12)");
  assert.equal(a.etiquette, undefined);
});

test("un bien en copropriété vendu seul n'est ni un immeuble ni « hors copropriété »", () => {
  const a = annoncePortail(charge({
    lots: [{ designation: "A", type_lot: "commerce", etage: 0, surface_m2: 60, statut: "occupe", type_bail: "commercial_369", loyer_mensuel_hc: 5000 }],
  }), "lbc", { enCopropriete: true });
  assert.match(a.titre, /^Murs de local commercial loués - 60 m² - Argenteuil \(95\) - rendement potentiel 5 %$/);
  assert.equal(a.texte.includes("hors copropriété"), false);
  assert.match(a.texte, /SITUATION LOCATIVE/);
  assert.equal(a.manques.some((m) => m.includes("copropriété")), true);
});

test("un local commercial se dit comme tel jusqu'à l'appel, jamais « immeuble » (MAV, 17/12)", () => {
  const a = annoncePortail(charge({
    lots: [{ designation: "A", type_lot: "commerce", etage: 0, surface_m2: 60, statut: "occupe", type_bail: "commercial_369", loyer_mensuel_hc: 5000 }],
  }), "seloger", { enCopropriete: true });
  assert.match(a.texte, /Murs commerciaux à vendre à Argenteuil/);
  assert.match(a.texte, /réponse directe sur le local/);
  assert.match(a.texte, /Le dossier complet \(bail, locataire, copropriété/);
  assert.equal(/immeuble de rapport|sur l'immeuble/i.test(a.texte), false);
  const im = annoncePortail(charge(), "seloger");
  assert.match(im.texte, /réponse directe sur l'immeuble/);
});

test("euros : espaces ordinaires par milliers", () => {
  assert.equal(euros(1250000), "1 250 000 €");
  assert.equal(euros(850), "850 €");
});

test("travaux : le montant dans L'essentiel, le détail reste une raison d'appeler (MAV, 16/12)", () => {
  const a = annoncePortail(charge({ travaux: { travaux_a_prevoir: "Toiture — 25000 € · Ravalement — 30000 €", travaux_estimation_eur: 55_000 } }), "lbc");
  assert.match(a.texte, /• Travaux à prévoir : 55 000 €\n/);
  assert.equal(a.texte.includes("TRAVAUX À PRÉVOIR"), false);
  assert.equal(a.texte.includes("Ravalement"), false);
  assert.equal(a.chiffres.rendementPotentiel, 4.4);
  const sansMontant = annoncePortail(charge({ travaux: { travaux_a_prevoir: "Toiture à reprendre" } }), "lbc");
  assert.match(sansMontant.texte, /TRAVAUX À PRÉVOIR\nToiture à reprendre/);
});

test("L'essentiel validé par MAV le 16/12 : La Garenne-Colombes", () => {
  const T2 = (loyer: number | undefined, pot: number) => ({ designation: "x", type_lot: "habitation_t2", statut: loyer ? "occupe" as const : "libre" as const, loyer_mensuel_hc: loyer, loyer_marche_estime: pot });
  const c = charge({
    prix: { prix_eur: 1_995_000, honoraires_charge: "acquereur", honoraires_eur: 95_000, mandat_numero: "1" },
    charges: { taxe_fonciere_eur: 4000 },
    travaux: { travaux_estimation_eur: 160_000 },
    lots: [
      { designation: "1", type_lot: "habitation_t3", statut: "occupe", loyer_mensuel_hc: 1224, loyer_marche_estime: 1700 },
      T2(740, 1050), T2(723, 900), T2(715, 1050), T2(undefined, 900), T2(undefined, 1050), T2(undefined, 1050), T2(undefined, 900), T2(undefined, 900),
      { designation: "box", type_lot: "box", statut: "libre", loyer_marche_estime: 120 },
    ],
  });
  const t = annoncePortail(c, "lbc").texte;
  const ess = t.slice(t.indexOf("L'ESSENTIEL"), t.indexOf("\n\n", t.indexOf("L'ESSENTIEL")));
  assert.equal(ess, [
    "L'ESSENTIEL",
    "• Prix : 1 995 000 € HAI",
    "• Loyers actuels : 40 824 € HC/an",
    "• Loyers si loué à 100 % : 115 440 € HC/an",
    "• Travaux à prévoir : 160 000 €",
    "• Rendement actuel : 2,0 % brut · 1,8 % net · 1,7 % net acte en main",
    "• Rendement potentiel : 5,4 % brut · 5,2 % net · 4,8 % net acte en main (en relouant les 5 lots vides et le box, et en comptant 160 000 € de travaux dans le prix)",
    "• Taxe foncière : 4 000 € par an (non récupérable)",
    "• Construction : 1930",
    "• Immeuble entier, hors copropriété : ni syndic, ni charges de copropriété",
  ].join("\n"));
});

test("taxe foncière récupérable, en partie ou pas ; parenthèse du potentiel", () => {
  assert.equal(ligneTaxeFonciere(18_162, 18_162), "18 162 € par an (récupérable)");
  assert.equal(ligneTaxeFonciere(12_000, 8000), "12 000 € par an (dont 8 000 € récupérables)");
  assert.equal(ligneTaxeFonciere(4000), "4 000 € par an (non récupérable)");
  assert.equal(commentPotentiel({ videsReloues: { lots: 1, annexes: {} } }), "en relouant le lot vide");
  assert.equal(commentPotentiel({ videsReloues: { lots: 0, annexes: {} }, travaux: 50_000 }), "en comptant 50 000 € de travaux dans le prix");
  assert.equal(commentPotentiel({ videsReloues: { lots: 2, annexes: { cave: 2, parking: 1 } } }), "en relouant les 2 lots vides, les 2 caves et le parking");
  assert.equal(commentPotentiel({ videsReloues: { lots: 0, annexes: {} } }), "");
});

test("le droit d'être sur un portail : mandat qui l'autorise, statut 6 ou 7 seulement", () => {
  assert.equal(droitPortail("6 - Commercialisé", true).ok, true);
  assert.equal(droitPortail("7 - Offre reçue", true).ok, true);
  assert.equal(droitPortail("6 - Commercialisé", true, true).ok, false);
  assert.equal(droitPortail("6 - Commercialisé", false).ok, false);
  assert.match(droitPortail("5 - Commercialisation A/B", true).motif ?? "", /statut 5/);
  for (const s of ["0 - Retiré", "4 - OK pour vendre", "8 - Offre acceptée", "10 - Acte programmé", "11 - Vendu", ""]) assert.equal(droitPortail(s, true).ok, false, s);
});

test("une ligne courte par lot, les exemples de MAV (15/12)", () => {
  assert.equal(ligneLot({ designation: "x", type_lot: "habitation_t2", etage: 2, surface_m2: 35, statut: "occupe", type_bail: "meuble", loyer_mensuel_hc: 890, dpe_lot: "G" }), "• R+2 - T2 - 35m² - 890 € HC/mois (meublé) - DPE G");
  assert.equal(ligneLot({ designation: "x", type_lot: "habitation_t1", etage: 0, surface_m2: 25, statut: "libre", loyer_marche_estime: 750, dpe_lot: "C" }), "• RDC - Studio - 25m² - Vide (750 € HC potentiel) - DPE C");
  assert.equal(ligneLot({ designation: "x", type_lot: "habitation_t3", etage: 1, surface_m2: 50.4, statut: "occupe", type_bail: "meuble", loyer_mensuel_hc: 950 }), "• R+1 - T3 - 50,4m² - 950 € HC/mois (meublé)");
  assert.equal(etageCourt(-1), "Sous-sol");
  assert.equal(etageCourt(undefined), undefined);
});

test("l'état locatif de l'annonce va du RDC vers le haut (MAV, 15/12)", () => {
  const t = annoncePortail(charge(), "lbc").texte;
  const etat = t.slice(t.indexOf("ÉTAT LOCATIF"), t.indexOf("• Annexes"));
  assert.ok(etat.indexOf("• RDC") < etat.indexOf("• R+1") && etat.indexOf("• R+1") < etat.indexOf("• R+3"), etat);
});

test("le département prend son article, et la phrase de l'agence nomme Paris (MAV, 15/12)", () => {
  assert.equal(dansLeDepartement("Yvelines"), "dans les Yvelines");
  assert.equal(dansLeDepartement("Seine-Saint-Denis"), "dans la Seine-Saint-Denis");
  assert.equal(dansLeDepartement("Essonne"), "dans l'Essonne");
  assert.equal(dansLeDepartement("Val-d'Oise"), "dans le Val-d'Oise");
  assert.equal(dansLeDepartement("Hauts-de-Seine"), "dans les Hauts-de-Seine");
  assert.equal(dansLeDepartement("Haute-Garonne"), "dans la Haute-Garonne");
  assert.match(annoncePortail(charge(), "lbc").texte, /spécialiste de la vente d'immeubles à Paris, en Île-de-France et partout en France\./);
});

test("un logement vide vendu seul : à habiter ou à louer, pas « murs à vendre » (lot D, 22/12)", () => {
  const lots = [{ designation: "2", type_lot: "habitation_t3", etage: 2, surface_m2: 61, statut: "libre" as const, dpe_lot: "D" }];
  const a = annoncePortail(charge({ lots }), "lbc", { enCopropriete: true });
  assert.match(a.texte, /Appartement libre à vendre à Argenteuil.*: à habiter ou à louer\./);
  assert.match(a.texte, /plans, diagnostics, copropriété, charges, taxe foncière/);
  assert.equal(/murs à vendre/.test(a.texte), false);
  const loue = annoncePortail(charge({ lots: [{ ...lots[0], statut: "occupe", loyer_mensuel_hc: 900 }] }), "lbc", { enCopropriete: true });
  assert.match(loue.texte, /murs à vendre/, "un logement loué reste un investissement");
});
