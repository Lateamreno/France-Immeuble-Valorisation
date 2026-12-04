import { test } from "node:test";
import assert from "node:assert/strict";
import { RESEAUX, droitReseau, motDiese, photosPour, publicationReseau } from "./reseaux.ts";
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

test("Facebook : accroche, quatre chiffres, appel à l'agent, lien, mentions, mots-dièse", () => {
  const p = publicationReseau(charge(), "facebook", { lien: "https://www.france-immeuble.fr/biens/123" });
  assert.match(p.texte, /^À vendre à Argenteuil \(95\) : immeuble de rapport de 4 lots, 192 m²\./);
  assert.match(p.texte, /• Prix : 1 200 000 € honoraires inclus/);
  assert.match(p.texte, /• Rendement potentiel : 4,7 % au loyer de marché/);
  assert.match(p.texte, /• Loyers en place : 48 000 € par an/);
  assert.doesNotMatch(p.texte, /Rendement brut/);
  assert.match(p.texte, /• 3 lots loués sur 4/);
  assert.match(p.texte, /• Taxe foncière : 4 200 € par an/);
  assert.match(p.texte, /Dossier complet sur demande auprès de Camille Martin, France Immeuble : 06 12 34 56 78\./);
  assert.match(p.texte, /https:\/\/www\.france-immeuble\.fr\/biens\/123/);
  assert.match(p.texte, /Prix hors honoraires : 1 142 857 €/);
  assert.match(p.texte, /Logement à consommation énergétique excessive : classe F\./);
  assert.match(p.texte, /#immeublederapport #investissementimmobilier #argenteuil/);
  assert.equal((p.texte.match(/#/g) ?? []).length, RESEAUX.facebook.diesesMax);
  assert.deepEqual(p.manques, []);
});

test("Instagram : pas de lien (il ne serait pas cliquable), plus de mots-dièse", () => {
  const p = publicationReseau(charge(), "instagram", { lien: "https://www.france-immeuble.fr/biens/123" });
  assert.doesNotMatch(p.texte, /https:\/\/www\.france-immeuble/);
  assert.match(p.texte, /#valdoise/);
  assert.ok(p.texte.length <= RESEAUX.instagram.texteMax);
});

test("jamais de nom de locataire, jamais de numéro dans la rue", () => {
  const c = charge({ bien: { ville: "Argenteuil", code_postal: "95100", adresse: "12 rue des Lilas" } });
  const p = publicationReseau(c, "linkedin");
  assert.doesNotMatch(p.texte, /12 rue|Lilas/);
});

test("les manques : pas d'agent, pas de portable", () => {
  const p = publicationReseau(charge({ contact: {} }), "facebook");
  assert.ok(p.manques.some((m) => m.includes("Aucun agent")));
  assert.ok(p.manques.some((m) => m.includes("portable")));
  assert.match(p.texte, /Dossier complet sur demande auprès de France Immeuble\./);
});

test("un texte trop long cède avant les mentions et les mots-dièse", () => {
  const p = publicationReseau(charge({ contact: { nom: "x".repeat(3000), telephone: "0612345678" } }), "instagram");
  assert.ok(p.texte.length <= RESEAUX.instagram.texteMax);
  assert.match(p.texte, /Géorisques/);
  assert.match(p.texte, /#franceimmeuble/);
});

test("mêmes droits qu'un portail, mots-dièse sans accent, photos plafonnées", () => {
  assert.equal(droitReseau("6", true).ok, true);
  assert.equal(droitReseau("5", true).ok, false);
  assert.equal(motDiese("Saint-Ouen-sur-Seine"), "saintouensurseine");
  assert.equal(motDiese("Val-d'Oise"), "valdoise");
  assert.equal(photosPour("instagram", Array.from({ length: 14 }, (_, i) => `u${i}`)).urls.length, 10);
  assert.ok(photosPour("facebook", []).manque);
});

test("LinkedIn : caractères réservés échappés, mots-dièse cliquables", async () => {
  const { texteLinkedin } = await import("./reseaux.ts");
  assert.equal(texteLinkedin("Rendement (brut) : 4 % #immeuble"), "Rendement \\(brut\\) : 4 % {hashtag|\\#|immeuble}");
  assert.equal(texteLinkedin("a_b*c"), "a\\_b\\*c");
});
