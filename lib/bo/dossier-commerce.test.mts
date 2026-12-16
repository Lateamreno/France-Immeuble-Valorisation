import { test } from "node:test";
import assert from "node:assert/strict";
import { dossierCommerce, estLocalCommercial } from "./dossier-commerce.ts";

/* La fiche de la rue Damrémont, telle qu'elle est le 11/12/26, plus ce que
   MAV saisirait avec les nouveaux champs. */
const im = {
  en_copropriete: true,
  bail_local: {
    fin: "2031-03-31", tva: true, revision: "04-01", signe_le: "2021-12-15", destination: "Restauration/Traiteur",
    taxe_fonciere: "Le bailleur", charges_copro: "Le locataire", gros_travaux: "Le bailleur", paiement: "Trimestriel", dg_revisable: true,
  },
  locataire_local: {
    entree: "2013-04-01", societe: "COCORICO MONTMARTRE", enseigne: "Solyles Montmartre", activite: "Rôtisserie et traiteur",
    creee_le: "2013-08-01", resultat: 83600, ca_annee: 2024, naf: "56.10A", effectif: "10 à 19 salariés", capital: 10000, photo: "p1",
  },
  copro: {
    tantiemes_base: 1000, charges_trimestre: 710, lots_total: 25,
    lots: [
      { numero: "1", designation: "Boutique et salle de restauration", niveau: "RDC", surface: 92, tantiemes: 158 },
      { numero: "13", designation: "Réserves", niveau: "R-1", usage: "reserve", relie: true, surface: 64.45, tantiemes: 35 },
    ],
  },
  emp_commerce: { atouts: [{ cle: "vitrine", valeur: "4,5 m" }, { cle: "lumiere", valeur: "verrière" }], passants: 41000 },
};
const lots = [{ _id: "l1", Destination: "Commerce", Type_lot: "Restaurant", Type_bail: "3/6/9", loyer: 4829.08, surface_carrez: 91.98 }];
const b = { im, lots, baux: [], locataires: [], photos: [{ id: "p1", url: "/a-min.jpg", urlPleine: "/a.jpg" }] };
const o = { prixHai: 892500, chargeVendeur: true, nommerLocataire: true, aujourdHui: new Date("2026-12-14T00:00:00Z"), adresse: "74 Rue Damrémont, 75018 Paris" };

test("Un local commercial : en copropriété, avec un lot Commerce", () => {
  assert.equal(estLocalCommercial(b), true);
  assert.equal(estLocalCommercial({ im: { en_copropriete: false }, lots }), false);
  assert.equal(dossierCommerce({ ...b, im: { ...im, en_copropriete: false } }, o), null);
});

test("Les chiffres de la couverture", () => {
  const c = dossierCommerce(b, o)!;
  assert.equal(c.chiffres.surface, 156.45);
  assert.equal(c.chiffres.ponderee, 104.9);
  assert.equal(c.chiffres.loyerM2, 552);
  assert.equal(c.chiffres.prixM2, 8510);
  assert.equal(c.chargeVendeur, true);
  assert.deepEqual(c.recap.map(([k]) => k), ["Destination", "Niveaux", "Surface totale", "Surface pondérée"]);
  assert.equal(c.recap[1][1], "RDC et sous-sol");
});

test("Le local : lots pondérés, répartition, copropriété", () => {
  const c = dossierCommerce(b, o)!;
  assert.deepEqual(c.lots.map((l) => [l.numero, l.coef, l.ponderee]), [["1", 100, 92], ["13", 20, 12.89]]);
  assert.deepEqual(c.repartition.map((r) => r.pct), [59, 41]);
  assert.deepEqual(c.copro.map((t) => t.valeur), ["n° 1 et 13", "193 / 1 000", "710 €", "25 lots"]);
  assert.deepEqual(c.atouts.map((a) => a.cle), ["vitrine", "lumiere"]);
  assert.equal(c.passants, 41000);
});

test("Le bail : échéance trimestrielle, frise du premier bail au renouvellement, congé", () => {
  const bail = dossierCommerce(b, o)!.bail!;
  assert.equal(bail.tuiles[0].sous, "échéance trimestrielle de 14 487 €");
  assert.equal(bail.tuiles[1].valeur, "31/03/2028");
  assert.equal(bail.tuiles[2].valeur, "31/03/2031");
  assert.deepEqual(bail.frise!.segments.map((s) => [s.libelle, s.du, s.au]), [
    ["Premier bail", "01/04/2013", "31/03/2022"], ["Renouvellement", "01/04/2022", "31/03/2031"],
  ]);
  assert.deepEqual(bail.frise!.segments.map((s) => [s.duree, s.or]), [["9 ans", false], ["9 ans", true]]);
  /* MAV, 16/12 : les échéances triennales du bail en cours, la prochaine marquée. */
  assert.deepEqual(bail.frise!.triennales.map((t) => [t.date, t.prochaine]), [["31/03/2025", false], ["31/03/2028", true]]);
  assert.equal(bail.frise!.conge!.date, "30/09/2027");
  assert.ok(bail.frise!.aujourdHui! > 0.7 && bail.frise!.aujourdHui! < 0.8);
  /* MAV, 16/12 (« C1 ») : la jauge du bail en cours, ses dates, le congé. */
  const j = bail.frise!.jauge;
  assert.equal(j.du, "01/04/2022");
  assert.equal(j.au, "31/03/2031");
  assert.deepEqual(j.triennales.map((t) => [t.date, Math.round(t.x * 1000) / 1000, t.prochaine]), [["31/03/2025", 0.333, false], ["31/03/2028", 0.667, true]]);
  assert.equal(j.conge!.date, "30/09/2027");
  assert.ok(j.aujourdHui! > j.triennales[0].x && j.aujourdHui! < j.conge!.x);
  assert.match(j.ecoule!, / écoulés$/);
  assert.match(j.reste!, / restants$/);
  assert.equal(j.avant, "Bail renouvelé le 01/04/2022 (3/6/9) · premier bail du 01/04/2013 au 31/03/2022.");
  assert.deepEqual(bail.ligne, { surface: "156,5 m²", bail: "3/6/9", signe: "15/12/2021", dg: undefined, paiement: "Trimestriel", echeance: "14 487 €", loyerAnnuel: "57 949 €" });
  assert.deepEqual(bail.charges, [{ libelle: "Taxe foncière", qui: "Bailleur" }, { libelle: "Charges de copropriété", qui: "Locataire" }]);
  assert.deepEqual(bail.clauses.map((c) => [c.cle, c.valeur]), [["destination", "Restauration/Traiteur"], ["revision", "Annuelle"], ["dg", "Révisable"], ["tva", "Oui"]]);
});

test("Le locataire : ce que le registre donne, nommé ou non (MAV, 16/12)", () => {
  const n = dossierCommerce(b, o)!.locataire!;
  assert.deepEqual(n.tuiles.map((t) => [t.cle, t.valeur, t.sous ?? ""]), [
    ["societe", "Solyles Montmartre", ""], ["activite", "Rôtisserie et traiteur", "NAF 56.10A"], ["creation", "août 2013", "13 ans d'activité"],
    ["effectif", "10 à 19", "salariés"], ["capital", "10 000 €", ""], ["ca", "non publié", "comptes confidentiels"], ["resultat", "+ 83,6 k€", "exercice 2024"],
  ]);
  /* Rien de ce qui se saisit à la main : ni « dans les murs depuis », ni photo, ni chiffre déclaré. */
  const avecDeclare = dossierCommerce({ ...b, im: { ...im, locataire_local: { ...im.locataire_local, ca_declare: 900000 } } }, o)!.locataire!;
  assert.equal(avecDeclare.tuiles.find((t) => t.cle === "ca")!.valeur, "non publié");
  assert.equal(avecDeclare.tuiles.some((t) => t.cle === "effort"), false);
  const a = dossierCommerce(b, { ...o, nommerLocataire: false })!.locataire!;
  assert.deepEqual(a.tuiles.map((t) => t.cle), ["activite", "creation", "effectif"]);
});

test("Sans loyer : ni bail ni locataire", () => {
  const c = dossierCommerce({ ...b, lots: [{ ...lots[0], loyer: 0 }] }, o)!;
  assert.equal(c.bail, undefined);
  assert.equal(c.locataire, undefined);
});

test("Les surfaces par niveau de l'état locatif priment (MAV, 14/12)", () => {
  const imSansPond = { ...im, copro: { ...im.copro, lots: im.copro.lots.map((l) => ({ numero: l.numero, designation: l.designation, tantiemes: l.tantiemes })) } };
  const lotsNiv = [{ ...lots[0], niveaux: [
    { niveau: "RDC", usage: "vente", surface: 92, utilisation: "Boutique et salle" },
    { niveau: "R-1", usage: "reserve", relie: true, surface: 64.45, utilisation: "Réserves" },
  ] }];
  const c = dossierCommerce({ ...b, im: imSansPond, lots: lotsNiv }, o)!;
  assert.equal(c.chiffres.surface, 156.45);
  assert.equal(c.chiffres.ponderee, 104.9);
  assert.deepEqual(c.lots.map((l) => [l.numero, l.niveau, l.utilisation, l.coef]), [["", "RDC", "Boutique et salle", 100], ["", "R-1", "Réserves", 20]]);
  assert.equal(c.totalLots?.tantiemes, undefined);
  assert.equal(c.copro[0].valeur, "n° 1 et 13");
});

test("L'essentiel : une ligne par information, surfaces à part si la page déborde (MAV, 16/12)", () => {
  const c = dossierCommerce(b, o)!;
  assert.deepEqual(c.essentiel.bail.map((t) => [t.libelle, t.valeur]), [
    ["Loyer annuel", "57 949 €"], ["Prochaine échéance", "31/03/2028"], ["Fin du bail", "31/03/2031"],
    ["Révision", "Annuelle"], ["Dépôt de garantie", "Révisable"], ["TVA sur les loyers", "Oui"],
    ["Taxe foncière", "Bailleur"], ["Charges de copro", "Locataire"],
  ]);
  assert.equal(c.essentiel.bail[0].sous, "HT HC");
  assert.ok(!/ et /.test(c.essentiel.bail[2].sous ?? ""));
  assert.equal(c.essentiel.surfacesAPart, false);
  /* Huit niveaux : le détail des surfaces passe sur sa page. */
  const lots = [...b.lots];
  const l0 = lots[0] as Record<string, unknown>;
  const niveaux = Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, niveau: i === 0 ? "RDC" : `R+${i}`, designation: "Salle", surface: 20 }));
  const big = dossierCommerce({ ...b, lots: [{ ...l0, niveaux }, ...lots.slice(1)] }, o)!;
  assert.ok(big.lots.length >= 8);
  assert.equal(big.essentiel.surfacesAPart, true);
});

test("Impayés et procédure : imprimés seulement cochés ; la qualité de l'emplacement dans la rue (MAV, 16/12)", () => {
  const sans = dossierCommerce(b, o)!;
  assert.equal(sans.bail!.clauses.some((c) => c.cle === "impayes"), false);
  assert.equal(sans.copro.some((c) => c.cle === "procedure"), false);
  const im2 = {
    ...im,
    bail_local: { ...im.bail_local, impayes: "Aucun incident", impayes_imprimer: true },
    copro: { ...im.copro, procedure_imprimer: true },
    emp_commerce: { ...im.emp_commerce, qualite: "N° 1" },
  };
  const avec = dossierCommerce({ ...b, im: im2 }, o)!;
  assert.equal(avec.bail!.clauses.find((c) => c.cle === "impayes")!.valeur, "Aucun incident");
  assert.equal(avec.essentiel.bail.find((c) => c.cle === "impayes")!.valeur, "Aucun incident");
  assert.equal(avec.copro.find((c) => c.cle === "procedure")!.valeur, "Aucune");
  assert.deepEqual([avec.rue[0].cle, avec.rue[0].valeur], ["qualite", "N° 1"]);
});
