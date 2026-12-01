import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bienVenduLeboncoin, typeVendu } from "./leboncoin-vendus.ts";
import { verificateur } from "./seloger-schema.ts";
import type { ChargeUtile } from "../diffusion.ts";

const schemas = JSON.parse(readFileSync(new URL("./leboncoin-vendus.schemas.json", import.meta.url), "utf8")).components.schemas;
const verifier = verificateur(schemas, "SoldPropertyRequest");
const verifierMaj = verificateur(schemas, "UpdateSoldPropertyRequest");

const USER = "3972a953-cb68-4e36-aa52-814a3b5d7ca4";
const PHOTOS = ["https://x.supabase.co/storage/v1/object/public/annonces/app_1/0-a.jpg"];

const immeuble = (plus: Partial<ChargeUtile> = {}): ChargeUtile => ({
  reference: "FI:app_1794297249954x774247483578",
  statut_cible: "online" as ChargeUtile["statut_cible"],
  bien: { ville: "Argenteuil", code_postal: "95100", annee_construction: 1930 },
  prix: { prix_eur: 1_200_000 },
  charges: {},
  travaux: {},
  contact: {},
  lots: [
    { designation: "Lot 1", type_lot: "habitation_t2", etage: 1, surface_m2: 34, statut: "occupe", loyer_mensuel_hc: 850 },
    { designation: "Lot 2", type_lot: "habitation_t3", etage: 2, surface_m2: 58, statut: "occupe", loyer_mensuel_hc: 1150 },
  ],
  photos: [],
  ...plus,
});

const appartement = () =>
  immeuble({
    lots: [
      { designation: "Lot 12", type_lot: "habitation_t3", etage: 4, surface_m2: 61.5, statut: "libre" },
      { designation: "Cave", type_lot: "cave", etage: -1, statut: "libre" },
    ],
  });

test("un appartement vendu : conforme au schéma, la rue sans son numéro, le prix caché par défaut", () => {
  const v = bienVenduLeboncoin(appartement(), { prix: 412_000, date: "2026-11-27" }, { enCopropriete: true, photos: PHOTOS, rue: "12 bis, rue Damrémont", userId: USER });
  assert.deepEqual(v.manques, []);
  assert.deepEqual(verifier(v.corps).erreurs, []);
  assert.deepEqual(verifierMaj(v.corpsMaj).erreurs, []);
  assert.equal(v.corps.external_id, "FI-app_1794297249954x774247483578");
  assert.equal(v.corps.property_type, "apartment");
  assert.equal(v.corps.address, "rue Damrémont");
  assert.equal(v.corps.is_price_displayed, false);
  assert.equal(v.corps.sale_date, "11/2026");
  assert.equal(v.corps.rooms, 3);
  assert.equal(v.corps.floor, 4);
  assert.equal(v.corps.living_area, 62);
  assert.equal(v.corps.construction_year, 1930);
  /* La mise à jour ne répète ni notre référence ni le compte : ils sont dans l'adresse de l'appel. */
  assert.equal("external_id" in v.corpsMaj, false);
  assert.equal("user_id" in v.corpsMaj, false);
});

test("le prix ne s'affiche que si on le demande", () => {
  const v = bienVenduLeboncoin(appartement(), { prix: 412_000, prixAffiche: true }, { enCopropriete: true, photos: PHOTOS, rue: "rue Damrémont", userId: USER });
  assert.equal(v.corps.is_price_displayed, true);
  assert.equal("sale_date" in v.corps, false);
});

test("un immeuble entier : Leboncoin n'a pas de type, rien n'est deviné", () => {
  const v = bienVenduLeboncoin(immeuble(), { prix: 1_150_000 }, { photos: PHOTOS, rue: "rue de la Paix", userId: USER });
  assert.equal(v.manques.length, 1);
  assert.match(v.manques[0], /aucun ne désigne un immeuble/);
  assert.equal(verifier(v.corps).conforme, false);
});

test("un immeuble entier, une fois le type tranché par Leboncoin", () => {
  const v = bienVenduLeboncoin(immeuble(), { prix: 1_150_000 }, { photos: PHOTOS, rue: "rue de la Paix", userId: USER, typeImmeuble: "house" });
  assert.deepEqual(v.manques, []);
  assert.deepEqual(verifier(v.corps).erreurs, []);
  assert.equal(v.corps.property_type, "house");
  assert.equal(v.remarques.length, 1);
  /* Ni pièces ni étage pour un immeuble : ils n'auraient pas de sens. */
  assert.equal("rooms" in v.corps, false);
  assert.equal("floor" in v.corps, false);
});

test("ce qui manque se dit : prix, rue, photo, compte", () => {
  const v = bienVenduLeboncoin(appartement(), { prix: 0 }, { enCopropriete: true, photos: [] });
  assert.equal(v.manques.length, 4);
});

test("les types : maison, bureau, commerce, et ce qui n'en a pas", () => {
  const de = (type_lot: string) => typeVendu(immeuble({ lots: [{ designation: "L", type_lot, statut: "libre" }] }), true);
  assert.equal(de("habitation_maison").type, "house");
  assert.equal(de("bureau").type, "office");
  assert.equal(de("commerce").type, "office");
  assert.ok(de("commerce").remarque);
  assert.equal(de("parking").type, undefined);
  assert.ok(de("parking").manque);
});
