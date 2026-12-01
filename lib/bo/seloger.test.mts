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
  const a = annoncePortail(c, "seloger", { enCopropriete: o.enCopropriete });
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
  assert.equal(d.estateType, "HOUSE");
  assert.deepEqual(d.estateSubType, { house: "LIVING_AND_COMMERCIAL" });
  assert.equal(d.distributionType, "BUY");
  assert.equal(d.prices.buy.price.amount, 1_200_000);
  assert.deepEqual(d.prices.buy.rentalIncome, { amount: 48_000, priceTimeUnit: "YEAR" });
  assert.equal(d.prices.buy.yieldFactor, 25);
  assert.deepEqual(d.prices.buy.rentalIncomeExpect, { amount: 55_800, priceTimeUnit: "YEAR" });
  assert.equal(d.management.useFor, "MIXED");
  assert.equal(d.management.isRented, true);
  assert.equal(d.structure.rooms.numberOfUnits, 4);
  assert.equal(d.metaData.source.offererEstateId, "FI:app_1");
  assert.equal(d.metaData.source.offererMarketingKey, "FI-2110");
  assert.equal((a.corps.media as unknown[]).length, 10);
});

test("l'adresse : ni rue, ni numéro, ni point sur la carte par défaut", () => {
  const d = construire(charge(), { rue: "rue de la Paix" }).corps.data as Record<string, any>;
  assert.equal(d.location.street, "");
  assert.equal(d.location.houseNumber, "");
  assert.equal(d.location.geometry, undefined);
  assert.equal(d.location.postalcode, "95100");
  // réglage « quartier » : la rue sans numéro et le point, toujours en précision partielle
  const q = construire(charge(), { rue: "rue de la Paix", reglages: { lieu: "quartier" } });
  const l = (q.corps.data as Record<string, any>).location;
  assert.equal(l.street, "rue de la Paix");
  assert.equal(l.houseNumber, "");
  assert.deepEqual(l.geometry, { type: "Point", coordinates: [2.2467, 48.9472] });
  assert.equal(l.mapdisplayprecision, "PARTIAL");
  assert.equal(verifier(q.corps).conforme, true);
});

test("honoraires charge acquéreur : pourcentage sur le net vendeur et prix hors honoraires dans la note", () => {
  const f = (construire(charge()).corps.data as Record<string, any>).prices.brokerageFee;
  assert.equal(f.feeFor, "BUYER_OR_TENANT");
  assert.equal(f.isFeeIncluded, true);
  assert.equal(f.feePercentage, 5);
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

test("le DPE : une seule case chez SeLoger, la lettre la plus défavorable, et on le dit", () => {
  const a = construire(charge());
  const e = (a.corps.data as Record<string, any>).energy.countrySpecific.fr.energyCertificate;
  assert.equal(e.efficiencyClass, "F");
  assert.ok(a.remarques.some((r) => /de D à F/.test(r)));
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
  assert.ok(typeSeLoger(hab, false).aConfirmer);
  const bureaux = charge({ lots: [{ designation: "A", type_lot: "bureau", statut: "libre" }, { designation: "B", type_lot: "bureau", statut: "libre" }] });
  assert.deepEqual(typeSeLoger(bureaux, false).estateSubType, { office: "OFFICE_BUILDING" });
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
