import { test } from "node:test";
import assert from "node:assert/strict";
import { ficheDeIdentifiant, lireContactSeLoger } from "./seloger-contacts.ts";

const META = { leadId: "lead-1", ingestionDate: 1796112000, portal: "SLG-FRA", TTL: 1890720000 };

test("un message depuis une annonce : la personne, le portable vérifié, le bien", () => {
  const r = lireContactSeLoger({
    metadata: { ...META, leadCategory: "CLASSIFIED" },
    contactRequest: {
      firstName: " Camille ", lastName: "Martin", email: "C.Martin@Exemple.fr", message: "Bonjour, le bien est-il toujours disponible ?",
      phoneNumbers: [{ type: "LANDLINE", number: "0140000000" }, { type: "MOBILE", number: "0611111111" }, { type: "MOBILE", number: "0622222222", verified: true }],
    },
    property: { classifiedId: "26KDZ3KLTQBP", offererEstateId: "FI:app_1794297249954x774247483578" },
  });
  assert.ok(r.ok);
  assert.equal(r.contact.categorie, "CLASSIFIED");
  assert.equal(r.contact.prenom, "Camille");
  assert.equal(r.contact.email, "c.martin@exemple.fr");
  assert.equal(r.contact.telephone, "0622222222");
  assert.equal(r.contact.identifiantBien, "FI:app_1794297249954x774247483578");
  assert.equal(ficheDeIdentifiant(r.contact.identifiantBien), "app_1794297249954x774247483578");
});

test("un appel manqué : le numéro à rappeler, et la raison", () => {
  const r = lireContactSeLoger({
    metadata: { ...META, leadCategory: "CALL_TRACKING" },
    callDetails: { seekerPhoneNumber: "+33612345678", isVoiceMail: true, duration: 0, status: "MISSED" },
    property: { offererEstateId: "FI:app_1" },
  });
  assert.ok(r.ok);
  assert.equal(r.contact.telephone, "+33612345678");
  assert.match(r.contact.message, /Appel manqué.*messagerie.*à rappeler/);
});

test("un appel décroché : sa durée", () => {
  const r = lireContactSeLoger({
    metadata: { ...META, leadCategory: "CALL_TRACKING" },
    callDetails: { seekerPhoneNumber: "0612345678", isVoiceMail: false, duration: 125, status: "ANSWERED" },
    property: { offererEstateId: "FI:app_1" },
  });
  assert.ok(r.ok);
  assert.match(r.contact.message, /Appel reçu.*2 min 05/);
});

test("un appel masqué n'est pas rangé : personne à rappeler", () => {
  const r = lireContactSeLoger({ metadata: { ...META, leadCategory: "CALL_TRACKING" }, callDetails: { isVoiceMail: false, duration: 12, status: "ANSWERED" }, property: {} });
  assert.equal(r.ok, false);
});

test("des données effacées à la demande de la personne : rien n'est rangé", () => {
  const r = lireContactSeLoger({
    metadata: { ...META, leadCategory: "CLASSIFIED" },
    contactRequest: { firstName: null, lastName: null, email: null, phoneNumbers: [], message: null },
    property: { offererEstateId: "FI:app_1" },
  });
  assert.equal(r.ok, false);
});

test("un contact adressé à l'agence : pas de bien, et le projet quand il est dit", () => {
  const r = lireContactSeLoger({
    metadata: { ...META, leadCategory: "AGENCY", seekerIntention: "SELL" },
    contactRequest: { firstName: "A", lastName: "B", email: "a@exemple.fr", message: "J'ai un immeuble à Nanterre." },
  });
  assert.ok(r.ok);
  assert.equal(r.contact.identifiantBien, undefined);
  assert.equal(r.contact.projet, "Vendre");
  assert.match(r.contact.message, /souhaite vendre[\s\S]*Nanterre/);
});

test("une recherche déposée : ses critères en une phrase", () => {
  const r = lireContactSeLoger({
    metadata: { ...META, leadCategory: "PROPERTY_SEARCH" },
    property: { estateType: ["HOUSE"], budget: { amountMax: 1500000 }, spaces: { spaceMin: 200 }, geo: { city: "Paris", postalCodes: ["75018", "93100"], departments: ["92"] } },
    distributionType: ["BUY"],
    contactRequest: { email: "a@exemple.fr", message: "Je cherche un immeuble de rapport." },
  });
  assert.ok(r.ok);
  assert.equal(r.contact.projet, "Acheter");
  assert.match(r.contact.message, /type house ; secteur Paris, 92, 75, 93 ; budget jusqu'à 1 500 000 € ; 200 m² au moins/);
  /* La recherche est gardée telle que le BO sait la ranger : par département. */
  assert.deepEqual(r.contact.recherche, { departements: ["92", "75", "93"], ville: "Paris", prixMin: undefined, prixMax: 1500000, surfaceMin: 200, surfaceMax: undefined, types: ["HOUSE"] });
});

test("une recherche de location n'est pas gardée comme une recherche d'achat", () => {
  const r = lireContactSeLoger({
    metadata: { ...META, leadCategory: "PROPERTY_SEARCH" },
    property: { budget: { amountMax: 1200 }, geo: { postalCodes: ["75011"] } },
    distributionType: ["RENT"],
    contactRequest: { email: "a@exemple.fr", message: "" },
  });
  assert.ok(r.ok);
  assert.equal(r.contact.recherche, undefined);
  assert.equal(r.contact.projet, undefined);
});

test("un identifiant qui n'est pas le nôtre ne désigne aucune fiche", () => {
  assert.equal(ficheDeIdentifiant("AUTRE:123456"), undefined);
  assert.equal(ficheDeIdentifiant("FI:../etc"), undefined);
  assert.equal(ficheDeIdentifiant(undefined), undefined);
});
