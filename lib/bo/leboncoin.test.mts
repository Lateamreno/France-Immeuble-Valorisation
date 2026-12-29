import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { annonceLeboncoin, decouperSiege, referenceLeboncoin, telephoneNational, typeLeboncoin, type ReglagesLeboncoin } from "./leboncoin.ts";
import { verificateur } from "./seloger-schema.ts";
import { annoncePortail } from "./portails.ts";
import type { ChargeUtile } from "../diffusion.ts";

const schemas = JSON.parse(readFileSync(new URL("./leboncoin-annonces.schemas.json", import.meta.url), "utf8")).components.schemas;
const verifier = verificateur(schemas, "root");

const REGLAGES: ReglagesLeboncoin = {
  typeImmeuble: "22",
  userId: "3972a953-cb68-4e36-aa52-814a3b5d7ca4",
  agence: { nom: "France Immeuble", adresse: "66 avenue des Champs-Élysées", codePostal: "75008", ville: "Paris", telephone: "01.72.87.52.22" },
  lieu: "quartier",
};

const charge = (plus: Partial<ChargeUtile> = {}): ChargeUtile => ({
  reference: "FI:app_1794297249954x774247483578",
  statut_cible: "online" as ChargeUtile["statut_cible"],
  bien: { ville: "Argenteuil", code_postal: "95100", annee_construction: 1930, copropriete: false, lat: 48.9472, lng: 2.2467 },
  prix: { prix_eur: 1_200_000, honoraires_charge: "acquereur", honoraires_eur: 57_143, honoraires_bareme_url: "https://exemple.fr/bareme.pdf", mandat_numero: "2110" },
  charges: { taxe_fonciere_eur: 4200.4, charges_expl_eur: 1800 },
  travaux: {},
  contact: { nom: "Camille Martin", telephone: "+33 6 12 34 56 78", email: "c.martin@exemple.fr" },
  lots: [
    { designation: "Lot 1 — T2", type_lot: "habitation_t2", etage: 1, surface_m2: 34, statut: "occupe", type_bail: "nu_89", loyer_mensuel_hc: 850, dpe_lot: "D" },
    { designation: "Lot 2 — T3", type_lot: "habitation_t3", etage: 2, surface_m2: 58.4, statut: "occupe", type_bail: "meuble", loyer_mensuel_hc: 1150, dpe_lot: "E" },
    { designation: "Lot 3 — Boutique", type_lot: "commerce", etage: 0, surface_m2: 80, statut: "occupe", type_bail: "commercial_369", loyer_mensuel_hc: 2000 },
    { designation: "Lot 4 — Studio", type_lot: "habitation_t1", etage: 3, surface_m2: 20, statut: "libre", loyer_marche_estime: 650, dpe_lot: "F" },
    { designation: "Lot 5 — Cave", type_lot: "cave", etage: -1, statut: "libre" },
    { designation: "Lot 6 — Parking", type_lot: "parking", statut: "libre" },
  ],
  photos: [],
  ...plus,
});

const PHOTOS = ["https://x.supabase.co/storage/v1/object/public/annonces/app_1/0-a.jpg", "https://x.supabase.co/storage/v1/object/public/annonces/app_1/1-b.jpg"];
const construire = (c: ChargeUtile, o: Partial<Parameters<typeof annonceLeboncoin>[2]> = {}) => {
  const a = annoncePortail(c, "lbc", { enCopropriete: o.enCopropriete, venduSeul: o.venduSeul });
  return annonceLeboncoin(c, { titre: a.titre, texte: a.texte }, { photos: PHOTOS, mandat: { numero: "2110" }, reglages: REGLAGES, ...o });
};

test("un immeuble : type « Autre » (22), conforme au schéma de Leboncoin, rien ne manque", () => {
  const a = construire(charge());
  assert.deepEqual(a.manques, []);
  assert.deepEqual(verifier(a.corps).erreurs, []);
  const corps = a.corps as Record<string, any>;
  assert.equal(corps.partner_unique_reference, "FI-app_1794297249954x774247483578");
  assert.deepEqual(corps.site, ["leboncoin"]);
  assert.equal(corps.ad.type, "1");
  assert.equal(corps.ad.category, 1);
  assert.deepEqual(corps.ad.price, [1_200_000]);
  assert.equal(corps.ad.client_reference, "FI-2110");
  const re = corps.ad.real_estate;
  assert.equal(re.real_estate_type, "22");
  /* « 21 Building » reste possible par réglage. */
  assert.equal(typeLeboncoin(charge(), false, "21").type, "21");
  assert.equal(re.is_condominium, false);
  assert.equal(re.mandate_type, "3");
  assert.equal(re.surfaces.surface, 192);
  assert.deepEqual(re.rooms, { nb_cellars: 1, nb_parkings: 1 });
  assert.equal(re.details.building_year, 1930);
  assert.equal(re.outgoings.property_tax, 4200);
  assert.equal(re.outgoings.is_sold_rented, true);
});

test("honoraires charge acquéreur : inclus, prix hors honoraires et pourcentage sur le net", () => {
  const re = (construire(charge()).corps as Record<string, any>).ad.real_estate;
  assert.equal(re.price_details.agency_fees_included, true);
  assert.equal(re.price_details.price_except_fees, 1_142_857);
  assert.equal(re.outgoings.fees_at_the_expanse_of, "1");
  assert.equal(re.outgoings.negotiating_fees, 57_143);
  assert.equal(re.outgoings.fees_ratio, 5);
});

test("honoraires charge vendeur : « inclus » toujours faux, ni montant ni prix hors honoraires", () => {
  const c = charge({ prix: { prix_eur: 900_000, honoraires_charge: "vendeur", honoraires_eur: 40_000, honoraires_bareme_url: "https://exemple.fr/bareme.pdf" } });
  const a = construire(c);
  const re = (a.corps as Record<string, any>).ad.real_estate;
  assert.deepEqual(re.price_details, { agency_fees_included: false });
  assert.equal(re.outgoings.fees_at_the_expanse_of, "2");
  assert.equal(re.outgoings.negotiating_fees, undefined);
  assert.deepEqual(a.manques, []);
  assert.equal(verifier(a.corps).conforme, true);
});

test("le lieu : la rue sans numéro, jamais de point sur la carte ; ou la commune seule", () => {
  const q = construire(charge(), { rue: "12 bis, rue de la Paix" });
  assert.deepEqual((q.corps as Record<string, any>).location, { zip_code: "95100", city: "Argenteuil", address_name: "rue de la Paix" });
  assert.equal(verifier(q.corps).conforme, true);
  const corps = construire(charge(), { rue: "rue de la Paix", reglages: { ...REGLAGES, lieu: "ville" } }).corps as Record<string, any>;
  assert.deepEqual(corps.location, { zip_code: "95100", city: "Argenteuil" });
});

test("le contact : l'agent, son portable à dix chiffres, l'agence en dessous", () => {
  const corps = construire(charge()).corps as Record<string, any>;
  assert.deepEqual(corps.ad_reply, { email: "c.martin@exemple.fr", phone_number: "0612345678", displayed_contact: "Camille Martin - France Immeuble" });
  assert.deepEqual(corps.client, { contact: "France Immeuble", zip_code: "75008", city: "Paris", address: "66 avenue des Champs-Élysées", phone_number: "0172875222" });
});

test("les photos : une seule principale, la première", () => {
  const m = (construire(charge()).corps as Record<string, any>).media;
  assert.deepEqual(m.map((x: any) => x.is_principal), [true, false]);
  assert.ok(m.every((x: any) => x.type === 1));
});

test("le DPE : case vide par défaut (MAV, 09/12), le détail de chaque lot dans le texte", () => {
  const a = construire(charge());
  assert.equal((a.corps as Record<string, any>).ad.real_estate.energy_performance_diagnostic, undefined);
  const texte = (a.corps as Record<string, any>).ad.body as string;
  assert.match(texte, /DPE D/); assert.match(texte, /DPE E/); assert.match(texte, /DPE F/);
  assert.match(texte, /consommation énergétique excessive : classe F/);
  assert.ok(a.remarques.some((r) => /de D à F/.test(r) && /reste vide/.test(r)));
});

test("le DPE saisi pour l'annonce part, lettre et valeur, DPE et GES", () => {
  const a = construire(charge(), { dpe: { classe: "C", conso: 160, ges_classe: "B", ges: 9 } });
  assert.deepEqual((a.corps as Record<string, any>).ad.real_estate.energy_performance_diagnostic,
    { energy_rate_label: "C", energy_rate_value: 160, is_dpe_subject: true, ges_label: "B", ges_value: 9 });
});

test("un local commercial en copropriété : catégorie 4, conforme, sans pourcentage ni prix hors honoraires", () => {
  const c = charge({
    bien: { ville: "Paris", code_postal: "75018" },
    lots: [{ designation: "Lot 12 — Boutique", type_lot: "commerce", etage: 0, surface_m2: 62, statut: "occupe", type_bail: "commercial_369", loyer_mensuel_hc: 2400 }],
  });
  const a = construire(c, { enCopropriete: true });
  const corps = a.corps as Record<string, any>;
  assert.equal(corps.ad.category, 4);
  assert.equal(corps.ad.real_estate.real_estate_type, "14");
  assert.equal(corps.ad.real_estate.business_type, "shops&kiosks");
  assert.equal(corps.ad.real_estate.is_condominium, true);
  assert.deepEqual(corps.ad.real_estate.price_details, { agency_fees_included: true });
  assert.equal(corps.ad.real_estate.outgoings.fees_ratio, undefined);
  assert.equal(corps.ad.real_estate.details.floor_number, 0);
  assert.ok(a.remarques.some((r) => /14.*15/.test(r)));
  assert.deepEqual(a.manques, []);
  assert.deepEqual(verifier(a.corps).erreurs, []);
});

test("les types d'un bien en copropriété, tous conformes", () => {
  const seul = (type_lot: string) => charge({ lots: [{ designation: "Lot 1", type_lot, etage: 2, statut: "libre", surface_m2: 40, dpe_lot: "C" }] });
  assert.equal(typeLeboncoin(seul("habitation_t3"), true).type, "2");
  assert.equal(typeLeboncoin(seul("habitation_maison"), true).type, "1");
  assert.equal(typeLeboncoin(seul("bureau"), true).type, "19");
  assert.equal(typeLeboncoin(seul("box"), true).type, "4");
  assert.equal(typeLeboncoin(seul("cave"), true).type, "22");
  assert.equal((construire(seul("habitation_t3"), { enCopropriete: true }).corps as Record<string, any>).ad.real_estate.rooms.nb_rooms, 3);
  for (const t of ["habitation_t1", "habitation_t3", "habitation_maison", "bureau", "box", "cave"])
    assert.deepEqual(verifier(construire(seul(t), { enCopropriete: true }).corps).erreurs, [], t);
});

test("ce qui manque est dit, et le schéma refuse un champ mal écrit", () => {
  const a = annonceLeboncoin(
    charge({ prix: { honoraires_charge: "acquereur" }, contact: {} }),
    { titre: "", texte: "court" },
    { photos: [], reglages: { ...REGLAGES, userId: undefined, agence: { nom: "FI", codePostal: "", ville: "" } } },
  );
  for (const m of ["LBC_USER_ID", "prix de vente", "honoraires", "barème", "mandat", "titre", "texte", "e-mail de l'agent", "portable", "ville de l'agence", "une photo"])
    assert.ok(a.manques.some((x) => x.includes(m)), m);
  const faux = structuredClone(construire(charge()).corps) as Record<string, any>;
  faux.ad.real_estate.real_estate_type = "immeuble";
  faux.ad.rendement = 4;
  const v = verifier(faux);
  assert.equal(v.conforme, false);
  assert.ok(v.erreurs.some((e) => e.includes("rendement")));
  assert.ok(v.erreurs.some((e) => e.startsWith("ad.real_estate.real_estate_type")));
});

test("référence, téléphone, siège", () => {
  assert.equal(referenceLeboncoin("FI:app_1x2"), "FI-app_1x2");
  assert.equal(telephoneNational("+33 6 12 34 56 78"), "0612345678");
  assert.equal(telephoneNational("01.72.87.52.22"), "0172875222");
  assert.equal(telephoneNational("1234"), undefined);
  assert.deepEqual(decouperSiege("66 avenue des Champs-Élysées, 75008 Paris"), { adresse: "66 avenue des Champs-Élysées", codePostal: "75008", ville: "Paris" });
  assert.deepEqual(decouperSiege("n'importe quoi"), { codePostal: "", ville: "" });
});

test("la signature des retours : HMAC-SHA256 de X-Auth-Date avec la clé d'API (Leboncoin, 23/12)", async () => {
  const { createHmac } = await import("node:crypto");
  const { signatureRetourValide } = await import("./leboncoin.ts");
  const calc = (k: string, d: string) => createHmac("sha256", k).update(d).digest();
  const maintenant = new Date("2026-12-23T10:00:00Z");
  const date = "2026-12-23T09:58:00Z";
  const hex = calc("cle-api", date).toString("hex");
  assert.equal(signatureRetourValide(date, hex, "cle-api", maintenant, calc), true);
  assert.equal(signatureRetourValide(date, hex.toUpperCase(), "cle-api", maintenant, calc), true);
  assert.equal(signatureRetourValide(date, calc("cle-api", date).toString("base64"), "cle-api", maintenant, calc), true);
  assert.equal(signatureRetourValide(date, hex, "autre-cle", maintenant, calc), false);
  assert.equal(signatureRetourValide(date, hex, undefined, maintenant, calc), false);
  /* Une date d'il y a une heure : un vieux message rejoué. */
  const vieille = "2026-12-23T09:00:00Z";
  assert.equal(signatureRetourValide(vieille, calc("cle-api", vieille).toString("hex"), "cle-api", maintenant, calc), false);
  /* Horodatage en secondes. */
  const sec = String(Math.floor(maintenant.getTime() / 1000) - 30);
  assert.equal(signatureRetourValide(sec, calc("cle-api", sec).toString("hex"), "cle-api", maintenant, calc), true);
});

test("une maison vendue seule, hors copropriété (Fontenay, 28/12) : type « Maison » (1), pas « Immeuble »", () => {
  const c = charge({ lots: [{ designation: "Lot 1 — Maison", type_lot: "habitation_maison", surface_m2: 193.3, statut: "libre", dpe_lot: "D" }] });
  const a = construire(c, { venduSeul: true });
  assert.equal(a.type.libelle, "Maison");
  assert.equal((a.corps as Record<string, any>).ad.type, "1");
  assert.equal((a.corps as Record<string, any>).ad.is_condominium ?? (a.corps as Record<string, any>).ad.details?.is_condominium ?? false, false);
  assert.deepEqual(verifier(a.corps).erreurs, []);
});

test("une maison avec ses caractéristiques (28/12) : conforme au schéma de Leboncoin", () => {
  const c = charge({ lots: [{ designation: "Lot 1 — Maison", type_lot: "habitation_maison", surface_m2: 193.3, statut: "libre", dpe_lot: "D" }] });
  const logement = { typeLot: "Maison", infos: { pieces: 6, chambres: 4, salles_bain: 1, salles_eau: 1, wc: 2, niveaux: 2, jardin: "Privatif" as const, surface_terrain: 420, garages: 1, piscine: true, meuble: true, calme: true } };
  const a = construire(c, { venduSeul: true, logement });
  assert.deepEqual(verifier(a.corps).erreurs, []);
  const re = (a.corps as Record<string, any>).ad.real_estate;
  assert.equal(re.real_estate_type, "1");
  assert.equal(re.rooms.nb_rooms, 6);
  assert.equal(re.rooms.nb_bedrooms, 4);
  assert.equal(re.rooms.has_pool, true);
  assert.equal(re.surfaces.land_plot_surface, 420);
  assert.equal(re.details.nb_floors, 2);
  assert.equal(re.details.is_quiet, true);
  assert.equal(re.details.floor_number, undefined);
  assert.equal(re.is_furnished, true);
});

test("toutes les options d'une maison (29/12) : conformes au schéma Leboncoin, mitoyenne, plain-pied, monument, énergie", () => {
  const c = charge({ lots: [{ designation: "Lot 1 — Maison", type_lot: "habitation_maison", surface_m2: 193.3, statut: "libre", dpe_lot: "D" }] });
  const infos = { pieces: 6, chambres: 5, salles_bain: 1, salles_eau: 2, wc: 2, niveaux: 1, surface_sejour: 45, mitoyennete: "Mitoyenne des deux côtés" as const, plain_pied: true,
    sous_sol: true, combles: "Aménagés" as const, tennis: true, wc_separes: true, placards: true, parquet: true, lave_linge: true, lave_vaisselle: true, pmr: true, monument: true, prestige: true };
  const a = construire(c, { venduSeul: true, logement: { typeLot: "Maison", infos }, dpe: { classe: "D", conso: 204, cout_min: 2760, cout_max: 3780, cout_annee: 2021 } });
  assert.deepEqual(verifier(a.corps).erreurs, []);
  const re = (a.corps as Record<string, any>).ad.real_estate;
  assert.equal(re.details.is_terraced_house, true);
  assert.equal(re.details.is_single_storey, true);
  assert.equal(re.details.is_listed_building, true);
  assert.equal(re.details.has_separated_wc, true);
  assert.equal(re.rooms.has_basement, true);
  assert.equal(re.rooms.has_attic, true);
  assert.equal(re.surfaces.living_room_surface, 45);
  assert.equal(re.energy_performance_diagnostic.annual_energy_budget_min, 2760);
  assert.equal(re.energy_performance_diagnostic.annual_energy_budget_year, 2021);
});

test("un appartement en loft (29/12) : is_loft, conforme au schéma Leboncoin", () => {
  const c = charge({ lots: [{ designation: "Lot 2 — T3", type_lot: "habitation_t3", etage: 0, surface_m2: 80, statut: "libre", dpe_lot: "C" }] });
  const a = construire(c, { venduSeul: true, enCopropriete: true, logement: { typeLot: "T3", infos: { disposition: "Loft" as const, fibre: true } } });
  assert.deepEqual(verifier(a.corps).erreurs, []);
  assert.equal((a.corps as Record<string, any>).ad.real_estate.rooms.is_loft, true);
});
