import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { annonceSeLoger, telephoneInternational, typeSeLoger } from "./seloger.ts";
import { fusionnerAllOf, verificateur } from "./seloger-schema.ts";
import { annoncePortail } from "./portails.ts";
import type { ChargeUtile } from "../diffusion.ts";

const schemas = JSON.parse(readFileSync(new URL("./seloger-caas-v4.schemas.json", import.meta.url), "utf8")).components.schemas;
const verifier = verificateur(schemas);

const charge = (plus: Partial<ChargeUtile> = {}): ChargeUtile => ({
  reference: "FI:app_1",
  statut_cible: "online" as ChargeUtile["statut_cible"],
  bien: { ville: "Argenteuil", code_postal: "95100", annee_construction: 1930, copropriete: false, lat: 48.9472, lng: 2.2467 },
  prix: { prix_eur: 1_200_000, honoraires_charge: "acquereur", honoraires_eur: 57_143, honoraires_bareme_url: "https://exemple.fr/bareme.pdf", mandat_numero: "2110" },
  charges: { taxe_fonciere_eur: 4200, charges_expl_eur: 1800 },
  travaux: {},
  contact: { nom: "Camille Martin", telephone: "06 12 34 56 78", email: "c.martin@exemple.fr" },
  lots: [
    { designation: "Lot 1 — T2", type_lot: "habitation_t2", etage: 1, surface_m2: 34, statut: "occupe", type_bail: "nu_89", date_signature_bail: "2019-03-01", loyer_mensuel_hc: 850, dpe_lot: "D" },
    { designation: "Lot 2 — T3", type_lot: "habitation_t3", etage: 2, surface_m2: 58.4, statut: "occupe", type_bail: "meuble", loyer_mensuel_hc: 1150, dpe_lot: "E" },
    { designation: "Lot 3 — Boutique", type_lot: "commerce", etage: 0, surface_m2: 80, statut: "occupe", type_bail: "commercial_369", loyer_mensuel_hc: 2000 },
    { designation: "Lot 4 — Studio", type_lot: "habitation_t1", etage: 3, surface_m2: 20, statut: "libre", loyer_marche_estime: 650, dpe_lot: "F" },
    { designation: "Lot 5 — Cave", type_lot: "cave", etage: -1, statut: "libre" },
    { designation: "Lot 6 — Parking", type_lot: "parking", statut: "libre" },
  ],
  photos: [],
  ...plus,
});

const PHOTOS = Array.from({ length: 10 }, (_, i) => `https://bo.exemple.fr/api/photo?s=portails/app_1/photo-${i}.jpg`);
const construire = (c: ChargeUtile, o: Partial<Parameters<typeof annonceSeLoger>[2]> = {}) => {
  const a = annoncePortail(c, "seloger", { enCopropriete: o.enCopropriete, venduSeul: o.venduSeul });
  return annonceSeLoger(c, { titre: a.titre, texte: a.texte }, { photos: PHOTOS, mandat: { numero: "2110" }, ...o });
};

test("la fusion des allOf : un prix accepte à la fois « amount » et « priceTimeUnit », et reste fermé", () => {
  const f = fusionnerAllOf(schemas);
  const loyers = (((f.RealEstate.properties as Record<string, any>).prices.properties.buy.properties.rentalIncome) as Record<string, any>);
  assert.ok(loyers.properties.amount && loyers.properties.priceTimeUnit);
  assert.equal(loyers.additionalProperties, false);
  assert.equal(JSON.stringify(f).includes('"allOf"'), false);
});

test("un immeuble mixte : conforme au schéma de SeLoger, rien ne manque", () => {
  const a = construire(charge());
  assert.deepEqual(a.manques, []);
  const v = verifier(a.corps);
  assert.deepEqual(v.erreurs, []);
  assert.equal(v.conforme, true);
  const d = a.corps.data as Record<string, any>;
  // surtout d'habitation (112 m² sur 192), avec une boutique : immeuble d'habitation (MAV, 04/12)
  assert.equal(d.estateType, "HOUSE");
  assert.deepEqual(d.estateSubType, { house: "APARTMENT_HOUSE" });
  // surtout commercial : un immeuble aussi, pour ressortir dans la recherche des acquéreurs (MAV, 16/12)
  const pro = charge({ lots: [...charge().lots, { designation: "Lot 7 — Local", type_lot: "commerce", etage: 0, surface_m2: 120, statut: "libre" }] });
  assert.deepEqual(typeSeLoger(pro, false).estateSubType, { house: "APARTMENT_HOUSE" });
  assert.equal(d.distributionType, "BUY");
  assert.equal(d.prices.buy.price.amount, 1_200_000);
  assert.deepEqual(d.prices.buy.rentalIncome, { amount: 48_000, priceTimeUnit: "YEAR" });
  assert.equal(d.prices.buy.yieldFactor, undefined); // MAV, 04/12 : pas de rendement actuel sur une annonce
  assert.deepEqual(d.prices.buy.rentalIncomeExpect, { amount: 55_800, priceTimeUnit: "YEAR" });
  assert.equal(d.management.useFor, "MIXED");
  assert.equal(d.management.isRented, true);
  assert.equal(d.structure.rooms.numberOfUnits, 4);
  assert.equal(d.metaData.source.offererEstateId, "FI:app_1");
  assert.equal(d.metaData.source.offererMarketingKey, "FI-2110");
  assert.equal((a.corps.media as unknown[]).length, 10);
});

test("l'adresse : la commune seule, ou la rue sans numéro ; jamais de point sur la carte", () => {
  const d = construire(charge(), { rue: "rue de la Paix", reglages: { lieu: "ville" } }).corps.data as Record<string, any>;
  assert.equal(d.location.street, "");
  assert.equal(d.location.houseNumber, "");
  assert.equal(d.location.geometry, undefined);
  assert.equal(d.location.postalcode, "95100");
  // réglage « quartier » : la rue sans numéro, toujours en précision partielle
  const q = construire(charge(), { rue: "12 rue de la Paix", reglages: { lieu: "quartier" } });
  const l = (q.corps.data as Record<string, any>).location;
  assert.equal(l.street, "rue de la Paix");
  assert.equal(l.houseNumber, "");
  assert.equal(l.geometry, undefined);
  assert.equal(l.mapdisplayprecision, "PARTIAL");
  assert.equal(verifier(q.corps).conforme, true);
  // SeLoger (04/12) : numéro et point GPS, longitude d'abord ; jamais affichés en précision partielle
  const n = construire(charge(), { rue: "12 rue de la Paix", numero: "12", coordonnees: { lat: 48.95, lng: 2.25 }, codeInsee: "95018", reglages: { lieu: "quartier" } });
  const ln = (n.corps.data as Record<string, any>).location;
  assert.equal(ln.houseNumber, "12");
  assert.deepEqual(ln.geometry, { type: "Point", coordinates: [2.25, 48.95] });
  assert.deepEqual(ln.countrySpecific, { fr: { inseeCode: "95018" } });
  assert.equal(ln.mapdisplayprecision, "PARTIAL");
  assert.equal(verifier(n.corps).conforme, true);
  // réglage « ville » : ni numéro ni point, même fournis
  const v = construire(charge(), { rue: "12 rue de la Paix", numero: "12", coordonnees: { lat: 48.95, lng: 2.25 } });
  const lv = (v.corps.data as Record<string, any>).location;
  assert.equal(lv.houseNumber, "");
  assert.equal(lv.geometry, undefined);
});

test("honoraires charge acquéreur : pourcentage sur le net vendeur et prix hors honoraires dans la note", () => {
  const f = (construire(charge()).corps.data as Record<string, any>).prices.brokerageFee;
  assert.equal(f.feeFor, "BUYER_OR_TENANT");
  assert.equal(f.isFeeIncluded, true);
  assert.equal(f.feePercentage, 5.000013);
  assert.equal(f.feeNote.fr, "Honoraires de 5 % TTC à la charge de l'acquéreur, inclus dans le prix affiché. Prix hors honoraires : 1 142 857 €.");
  assert.equal(f.countrySpecific.fr.feeScheduleLink, "https://exemple.fr/bareme.pdf");
  assert.equal(f.amount, undefined);
});

test("honoraires charge vendeur : pas de pourcentage, la mention seule", () => {
  const c = charge({ prix: { prix_eur: 900_000, honoraires_charge: "vendeur", honoraires_eur: 40_000, honoraires_bareme_url: "https://exemple.fr/bareme.pdf" } });
  const a = construire(c);
  const f = (a.corps.data as Record<string, any>).prices.brokerageFee;
  assert.equal(f.feeFor, "SELLER_OR_LANDLORD");
  assert.equal(f.feePercentage, undefined);
  assert.equal(f.feeNote.fr, "Honoraires à la charge du vendeur.");
  assert.equal(verifier(a.corps).conforme, true);
});

test("le DPE : rien dans la case de SeLoger (lettre + valeur, ou rien — 08/12), le texte détaille", () => {
  const a = construire(charge());
  assert.equal((a.corps.data as Record<string, any>).energy, undefined);
  assert.ok(a.remarques.some((r) => /de D à F/.test(r) && /reste vide/.test(r)));
});

test("aucun DPE sur les lots ne bloque pas l'annonce (MAV, 15/12)", () => {
  const sans = charge();
  sans.lots = sans.lots.map(({ dpe_lot: _d, ...l }) => l) as ChargeUtile["lots"];
  const a = construire(sans);
  assert.equal(a.manques.some((m) => /DPE/.test(m)), false);
  assert.equal((a.corps.data as Record<string, any>).energy, undefined);
  assert.ok(a.remarques.some((r) => /Aucun DPE/.test(r) && /part quand même/.test(r)));
  const p = annoncePortail(sans, "seloger", { telephoneDansTexte: false });
  assert.equal(p.manques.some((m) => /DPE/.test(m)), false);
  assert.equal(verifier(a.corps).conforme, true);
});

test("le DPE saisi pour l'annonce part chez SeLoger, lettre et valeur", () => {
  const a = construire(charge(), { dpe: { classe: "C", conso: 160 } });
  const e = (a.corps.data as Record<string, any>).energy.countrySpecific.fr.energyCertificate;
  assert.equal(e.efficiencyClass, "C"); assert.equal(e.overallEnergyNeed, 160);
  assert.equal(verifier(a.corps).conforme, true);
});

test("aucun nom dans l'état locatif structuré, et pas d'état locatif pour un bien seul", () => {
  const a = construire(charge());
  const parts = (a.corps.data as Record<string, any>).countrySpecific.fr.subdivisions.buildings[0].parts;
  assert.equal(parts.length, 6);
  assert.deepEqual(parts[0], { partName: "Lot 1 - T2", partType: "APARTMENT", partLevel: 1, partArea: 34, partRentPrice: 850, partRentPeriod: "MONTHLY" });
  assert.deepEqual(Object.keys(parts[3]).sort(), ["partArea", "partLevel", "partName", "partType"]);
  for (const p of parts) assert.deepEqual(Object.keys(p).filter((k) => /tenant|name$/i.test(k) && k !== "partName"), []);
});

test("un local commercial en copropriété : TRADING / STORE, copropriété cochée, conforme", () => {
  const c = charge({
    bien: { ville: "Paris", code_postal: "75018" },
    lots: [{ designation: "Lot 12 — Boutique", type_lot: "commerce", etage: 0, surface_m2: 62, statut: "occupe", type_bail: "commercial_369", loyer_mensuel_hc: 2400 }],
  });
  const a = construire(c, { enCopropriete: true, reglages: { portailsPro: ["SL", "BUCOM"] } });
  const d = a.corps.data as Record<string, any>;
  assert.deepEqual(a.corps.portals, ["SL", "BUCOM"]);
  assert.equal(d.estateType, "TRADING");
  assert.deepEqual(d.estateSubType, { trading: "STORE" });
  assert.equal(d.management.countrySpecific.fr.isCondo, true);
  assert.equal(d.management.useFor, "COMMERCIAL");
  assert.equal(d.countrySpecific.fr.subdivisions, undefined);
  assert.equal(d.structure, undefined);
  assert.equal(d.energy, undefined);
  assert.deepEqual(a.manques, []);
  assert.deepEqual(verifier(a.corps).erreurs, []);
});

test("les types : immeuble d'habitation, de bureaux, studio, parking", () => {
  const seul = (type_lot: string) => charge({ lots: [{ designation: "Lot 1", type_lot, statut: "libre", surface_m2: 20 }] });
  const hab = charge({ lots: charge().lots.filter((l) => l.type_lot !== "commerce") });
  assert.deepEqual(typeSeLoger(hab, false).estateSubType, { house: "APARTMENT_HOUSE" });
  assert.equal(typeSeLoger(hab, false).aConfirmer, undefined); // confirmé par SeLoger le 04/12
  const bureaux = charge({ lots: [{ designation: "A", type_lot: "bureau", statut: "libre" }, { designation: "B", type_lot: "bureau", statut: "libre" }] });
  assert.deepEqual(typeSeLoger(bureaux, false).estateSubType, { house: "APARTMENT_HOUSE" });
  assert.equal(typeSeLoger(bureaux, false).libelle, "Immeuble (bureaux)");
  assert.equal(typeSeLoger(seul("habitation_t1"), true).estateSubType?.apartment, "STUDIO");
  assert.equal(typeSeLoger(seul("habitation_t3"), true).estateType, "APARTMENT");
  assert.equal(typeSeLoger(seul("box"), true).estateSubType?.parking, "GARAGE");
  for (const t of ["habitation_t1", "habitation_t3", "habitation_maison", "bureau", "box", "parking_ss", "parking", "cave"]) {
    const a = construire(seul(t), { enCopropriete: true });
    assert.deepEqual(verifier(a.corps).erreurs, [], t);
  }
});

test("ce qui manque est dit, et le schéma refuse un champ mal écrit", () => {
  const a = annonceSeLoger(
    charge({ prix: { honoraires_charge: "acquereur" }, contact: {} }),
    { titre: "", texte: "trop court" },
    { photos: ["http://x.fr/a.jpg", `https://x.fr/${"a".repeat(260)}.jpg`] },
  );
  for (const m of ["prix de vente", "honoraires", "barème", "mandat", "titre", "160 caractères", "256 caractères", "https", "agent en charge"])
    assert.ok(a.manques.some((x) => x.includes(m)), m);
  const bon = construire(charge());
  const faux = structuredClone(bon.corps) as Record<string, any>;
  faux.data.location.mapDisplayPrecision = "PARTIAL";
  faux.data.distributionType = "VENTE";
  const v = verifier(faux);
  assert.equal(v.conforme, false);
  assert.ok(v.erreurs.some((e) => e.includes("mapDisplayPrecision")));
  assert.ok(v.erreurs.some((e) => e.startsWith("data.distributionType")));
});

test("le téléphone part au format international", () => {
  assert.equal(telephoneInternational("06 12 34 56 78"), "+33612345678");
  assert.equal(telephoneInternational("+33 6 12 34 56 78"), "+33612345678");
  assert.equal(telephoneInternational("0033612345678"), "+33612345678");
  assert.equal(telephoneInternational("12 34"), undefined);
  assert.equal(telephoneInternational(undefined), undefined);
});

test("honoraires charge acquéreur : le montant exact part, et le pourcentage retombe au centime (Livry-Gargan, 15/12)", () => {
  const a = construire(charge({ prix: { prix_eur: 1_500_000, honoraires_charge: "acquereur", honoraires_eur: 50_000, honoraires_bareme_url: "https://exemple.fr/bareme.pdf", mandat_numero: "2110" } }));
  const f = (a.corps.data as Record<string, any>).prices.brokerageFee;
  assert.equal(f.amount, undefined, "brokerageFee refuse amount");
  assert.equal(Math.round(1_500_000 / (1 + f.feePercentage / 100)), 1_450_000);
  for (const [hai, h] of [[9_010_000, 410_000], [2_384_000, 114_000], [763_200, 36_343]]) {
    const g = (construire(charge({ prix: { prix_eur: hai, honoraires_charge: "acquereur", honoraires_eur: h, honoraires_bareme_url: "https://exemple.fr/b.pdf", mandat_numero: "1" } })).corps.data as Record<string, any>).prices.brokerageFee;
    assert.equal(Math.round(hai / (1 + g.feePercentage / 100)), hai - h, `${hai}`);
  }
  assert.match(f.feeNote.fr, /1 450 000 €/);
  assert.equal(verifier(a.corps).conforme, true);
});

test("immeuble de bureaux : un immeuble, envoyé sur SeLoger et conforme (MAV, 16/12)", () => {
  const bureaux = charge({ lots: [
    { designation: "A", type_lot: "bureau", statut: "loue", surface_m2: 120, loyer_hc_eur: 1500 },
    { designation: "B", type_lot: "bureau", statut: "loue", surface_m2: 90, loyer_hc_eur: 1100 },
  ] });
  const a = annonceSeLoger(bureaux, { titre: "t", texte: "x".repeat(200) }, { photos: ["https://x/1.jpg"] });
  const d = a.corps.data as Record<string, any>;
  assert.equal(d.estateType, "HOUSE");
  assert.deepEqual(d.estateSubType, { house: "APARTMENT_HOUSE" });
  assert.deepEqual(a.corps.portals, ["SL"], "le site grand public, plus SeLoger Bureaux & Commerces");
  assert.deepEqual(verifier(a.corps).erreurs, []);
});

test("une maison vendue seule, hors copropriété (Fontenay, 28/12) : HOUSE / SINGLE_FAMILY_HOUSE, pas un immeuble", () => {
  const c = charge({ lots: [{ designation: "Lot 1 — Maison", type_lot: "habitation_maison", surface_m2: 193.3, statut: "libre", dpe_lot: "D" }] });
  assert.equal(typeSeLoger(c, true).estateSubType?.house, "SINGLE_FAMILY_HOUSE");
  const a = construire(c, { venduSeul: true });
  assert.deepEqual(verifier(a.corps).erreurs, []);
  const data = (a.corps as Record<string, any>).data;
  assert.equal(data.estateType, "HOUSE");
  assert.equal(data.estateSubType.house, "SINGLE_FAMILY_HOUSE");
  assert.equal(data.countrySpecific?.fr?.isCondo ?? false, false);
  const t = annoncePortail(c, "seloger", { venduSeul: true });
  assert.doesNotMatch(t.texte, /immeuble entier|immeuble de rapport/i);
  assert.match(t.texte, /Maison libre à vendre/);
  // Hors copropriété : le dossier promis ne parle ni de copropriété ni de charges.
  assert.match(t.texte, /Le dossier complet \(plans, diagnostics, taxe foncière\)/);
  assert.doesNotMatch(t.texte, /copropriété, charges/);
  // MAV, 28/12 : ni locataire ni copropriété, donc ni « situation locative » ni « copropriété ».
  assert.doesNotMatch(t.texte, /SITUATION LOCATIVE|ÉTAT LOCATIF/);
  assert.doesNotMatch(t.texte, /copropriété/i);
});

test("une maison avec ses caractéristiques (28/12) : pièces, jardin, terrain, chauffage, conforme au schéma", () => {
  const c = charge({ lots: [{ designation: "Lot 1 — Maison", type_lot: "habitation_maison", surface_m2: 193.3, statut: "libre", dpe_lot: "D" }, { designation: "Lot 2 — Cave", type_lot: "cave", statut: "libre" }] });
  const logement = { typeLot: "Maison", infos: { pieces: 6, chambres: 4, salles_bain: 1, salles_eau: 1, wc: 2, niveaux: 2, jardin: "Privatif" as const, surface_jardin: 300, surface_terrain: 420,
    garages: 1, exposition: ["Sud"], chauffage: "Individuel" as const, energies: ["Gaz" as const], cuisine: "Séparée" as const, cuisine_equipee: true, etat: "Rénové" as const, annee_renovation: 2019, cheminee: true, alarme: true } };
  const a = construire(c, { venduSeul: true, logement });
  assert.deepEqual(verifier(a.corps).erreurs, []);
  const d = (a.corps as Record<string, any>).data;
  assert.equal(d.structure.rooms.numberOfRooms, 6);
  assert.equal(d.structure.building.cellar, "YES");
  assert.equal(d.structure.parkingLots.garage, 1);
  assert.equal(d.spaces.plotSpace, 420);
  assert.equal(d.spaces.residential.gardenSpace, 300);
  assert.equal(d.conditions.buildState, "FULLY_RENOVATED");
  assert.equal(d.conditions.lastModernisation, 2019);
  assert.equal(d.energy.energyType.heatMethod, "INDIVIDUAL");
  assert.equal(d.features.residential.chimney, "YES");
  const t = annoncePortail(c, "seloger", { venduSeul: true, logement });
  assert.match(t.texte, /LA MAISON\n• 6 pièces, dont 4 chambres/);
});

test("un appartement de la vente au détail : son étage part dans location.floorNumber", () => {
  const c = charge({ lots: [{ designation: "Lot 2 — T3", type_lot: "habitation_t3", etage: 2, surface_m2: 61, statut: "libre", dpe_lot: "C" }] });
  const a = construire(c, { venduSeul: true, enCopropriete: true, logement: { typeLot: "T3", infos: { ascenseur: true, balcons: 1, surface_balcon: 6 } } });
  assert.deepEqual(verifier(a.corps).erreurs, []);
  const d = (a.corps as Record<string, any>).data;
  assert.equal(d.location.floorNumber, 2);
  assert.equal(d.structure.rooms.numberOfRooms, 3);
  assert.equal(d.structure.building.elevator.person, "YES");
  assert.equal(d.spaces.residential.balconySpace, 6);
});

const TOUT_MAISON = {
  pieces: 6, chambres: 5, salles_bain: 1, salles_eau: 2, wc: 2, niveaux: 3, surface_sejour: 45,
  mitoyennete: "Mitoyenne d'un côté" as const, combles: "Aménageables" as const, plain_pied: false, sous_sol: true, veranda: true, tennis: true,
  jardin: "Privatif" as const, surface_jardin: 300, surface_terrain: 542, garages: 1, places_parking: 2,
  etat: "Bon état" as const, chauffage: "Individuel" as const, energies: ["Gaz" as const, "Pompe à chaleur" as const], diffusion: ["Radiateurs" as const, "Plancher chauffant" as const],
  cuisine: "Séparée" as const, cuisine_equipee: true, buanderie: true, wc_separes: true, placards: true, parquet: true, lave_linge: true, lave_vaisselle: true,
  fibre: true, tv_cable: true, pmr: true, monument: true, prestige: true, alarme: true, piscine: true, cheminee: true,
};

test("toutes les options d'une maison (29/12) : conformes au schéma SeLoger, sous-type « jumelée », combles, véranda, fibre", () => {
  const c = charge({ lots: [{ designation: "Lot 1 — Maison", type_lot: "habitation_maison", surface_m2: 193.3, statut: "libre", dpe_lot: "D" }] });
  const logement = { typeLot: "Maison", infos: TOUT_MAISON };
  const a = construire(c, { venduSeul: true, logement, dpe: { classe: "D", conso: 204, ges_classe: "D", ges: 44, cout_min: 2760, cout_max: 3780, cout_annee: 2021 } });
  assert.deepEqual(verifier(a.corps).erreurs, []);
  const d = (a.corps as Record<string, any>).data;
  assert.equal(d.estateSubType.house, "SEMIDETACHED_HOUSE");
  assert.equal(d.structure.building.attic, "CONVERTIBLE");
  assert.equal(d.features.residential.veranda, "YES");
  assert.equal(d.features.residential.laundryRoom, "YES");
  assert.equal(d.features.residential.tv, "CABLE");
  assert.equal(d.features.floorCovering.parquet, "YES");
  assert.equal(d.features.internet.internetAvailability.opticalFiber, true);
  assert.equal(d.energy.energyType.heatForm.underfloor, true);
  assert.equal(d.energy.energyType.energyGeneration.heatpump, true);
  assert.equal(d.energy.countrySpecific.fr.energyCertificate.energyConsumptionCostMin, 2760);
  assert.equal(d.energy.countrySpecific.fr.energyCertificate.yearOfConsumptionCostEstimation, 2021);
  const t = annoncePortail(c, "seloger", { venduSeul: true, logement, dpe: { classe: "D", conso: 204, cout_min: 2760, cout_max: 3780, cout_annee: 2021 } });
  assert.match(t.texte, /Maison mitoyenne d'un côté sur 3 niveaux/);
  assert.match(t.texte, /Sous-sol, combles aménageables, véranda/);
  assert.match(t.texte, /Montant estimé des dépenses annuelles d'énergie pour un usage standard : entre 2 760 € et 3 780 € par an\. Prix moyens des énergies indexés au 1er janvier 2021/);
});

test("un appartement en duplex au dernier étage (29/12) : sous-type MULTI_STOREY, ROOF_STOREY, conforme", () => {
  const c = charge({ lots: [{ designation: "Lot 2 — T4", type_lot: "habitation_t4", etage: 5, surface_m2: 90, statut: "libre", dpe_lot: "C" }] });
  const a = construire(c, { venduSeul: true, enCopropriete: true, logement: { typeLot: "T4", infos: { disposition: "Duplex" as const, dernier_etage: true, ascenseur: true, gardien: true, parquet: true } } });
  assert.deepEqual(verifier(a.corps).erreurs, []);
  const d = (a.corps as Record<string, any>).data;
  assert.equal(d.estateSubType.apartment, "MULTI_STOREY");
  assert.equal(d.structure.building.locationInBuilding, "ROOF_STOREY");
});

test("un logement vendu seul sans dépenses d'énergie : signalé (mention obligatoire)", () => {
  const c = charge({ lots: [{ designation: "Lot 1 — Maison", type_lot: "habitation_maison", surface_m2: 100, statut: "libre", dpe_lot: "D" }] });
  const t = annoncePortail(c, "seloger", { venduSeul: true });
  assert.ok(t.manques.some((m) => m.includes("dépenses annuelles d'énergie")));
});
