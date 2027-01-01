import { joursOuvresDepuis, jourOuvre, dateParis } from "./creneau-legal.ts";
import {
  aRepondu, etapeDue, heureDePassage, joursDepuis, messageClasser, objetClasser, partager, phraseRelances, premierJourOuvreDeLaSemaine, relancesFaites,
} from "./relances-auto.ts";

let ko = 0;
const ok = (cond: boolean, quoi: string) => { if (!cond) ko++; console.log(`${cond ? "✓" : "✗"} ${quoi}`); };

/* Lundi 30/11/26, mardi 01/12… vendredi 25/12 férié. */
const j = (iso: string) => new Date(iso);

console.log("— Jours ouvrés (Paris) —");
ok(jourOuvre(j("2026-12-07T10:00:00Z")), "lundi 07/12 ouvré");
ok(!jourOuvre(j("2026-12-05T10:00:00Z")), "samedi non ouvré");
ok(!jourOuvre(j("2026-12-25T10:00:00Z")), "Noël non ouvré");
ok(dateParis(j("2026-12-01T23:30:00Z")) === "2026-12-02", "23 h 30 UTC = le lendemain à Paris");
ok(joursOuvresDepuis(j("2026-11-30T09:00:00Z"), j("2026-12-02T08:00:00Z")) === 2, "lundi → mercredi : 2");
ok(joursOuvresDepuis(j("2026-12-04T09:00:00Z"), j("2026-12-07T08:00:00Z")) === 1, "vendredi → lundi : 1");
ok(joursOuvresDepuis(j("2026-12-23T09:00:00Z"), j("2026-12-28T08:00:00Z")) === 2, "mercredi 23 → lundi 28, Noël sauté : 2");
ok(joursOuvresDepuis(j("2026-12-02T09:00:00Z"), j("2026-12-02T17:00:00Z")) === 0, "même jour : 0");

console.log("\n— L'étape due —");
const p = (o: Record<string, unknown> = {}) => ({
  Statut: "Envoyée", mail_adresse: "x@y.fr", date_envoi: "2026-12-01T10:00:00Z", ...o,
});
const jeudi = j("2026-12-03T09:00:00Z");
/* MAV, 17/12 : J+2, J+4, J+7 puis chaque lundi, tant que le bien est en vente. */
const r1 = etapeDue(p(), jeudi);
ok("etape" in r1 && r1.etape === 1 && !r1.hebdo, "envoyé mardi 01/12, jeudi (J+2) : 1re relance");
ok("raison" in etapeDue(p(), j("2026-12-02T09:00:00Z")), "mercredi (J+1) : trop tôt");
const r2 = etapeDue(p({ relances_n: 1, date_last_relance: "2026-12-03T09:00:00Z" }), j("2026-12-07T09:00:00Z"));
ok("etape" in r2 && r2.etape === 2, "J+4 tombé un samedi : rattrapé le lundi");
ok("raison" in etapeDue(p({ relances_n: 1, date_last_relance: "2026-12-03T09:00:00Z" }), j("2026-12-04T09:00:00Z")), "vendredi (J+3) : la 2e attend J+4");
const r3 = etapeDue(p({ relances_n: 2, date_last_relance: "2026-12-07T09:00:00Z" }), j("2026-12-08T09:00:00Z"));
ok("etape" in r3 && r3.etape === 3, "mardi 08 (J+7) : 3e relance");
ok("raison" in etapeDue(p({ relances_n: 2, date_last_relance: "2026-12-08T08:00:00Z" }), j("2026-12-08T10:00:00Z")), "déjà relancé aujourd'hui : rien");
ok("raison" in etapeDue(p({ relances_n: 3, date_last_relance: "2026-12-08T09:00:00Z" }), j("2026-12-11T09:00:00Z")), "vendredi : l'hebdomadaire attend le lundi");
ok("raison" in etapeDue(p({ relances_n: 3, date_last_relance: "2026-12-11T09:00:00Z" }), j("2026-12-14T09:00:00Z")), "lundi, relancé vendredi : moins d'une semaine");
const r4 = etapeDue(p({ relances_n: 3, date_last_relance: "2026-12-08T09:00:00Z" }), j("2026-12-14T09:00:00Z"));
ok("etape" in r4 && r4.etape === 4 && r4.hebdo && !r4.finale, "lundi 14 : 1re hebdomadaire");
const r5 = etapeDue(p({ relances_n: 9, date_last_relance: "2026-12-14T09:00:00Z" }), j("2026-12-21T09:00:00Z"));
ok("etape" in r5 && r5.etape === 10, "pas de fin : la 10e part encore le lundi suivant");
ok(premierJourOuvreDeLaSemaine(j("2027-03-30T09:00:00Z")), "lundi de Pâques férié : le mardi est le jour de l'hebdomadaire");
ok(!premierJourOuvreDeLaSemaine(j("2026-12-15T09:00:00Z")), "un mardi ordinaire : non");
const vieux = etapeDue(p({ date_envoi: "2025-03-01T10:00:00Z", relances_n: 1, date_last_relance: "2025-03-05T10:00:00Z" }), j("2026-12-14T09:00:00Z"));
ok("etape" in vieux && vieux.hebdo, "un vieux dossier encore en vente : directement l'hebdomadaire, sans repasser par J+4");
ok(joursDepuis(j("2026-12-01T23:30:00Z"), j("2026-12-03T08:00:00Z")) === 1, "jours calendaires lus à Paris");
ok("raison" in etapeDue(p({ stop_relances_yn: true }), jeudi), "relances coupées : rien");
ok("raison" in etapeDue(p({ Statut: "Intéressé" }), jeudi), "un retour noté : rien");
ok("raison" in etapeDue(p({ mail_adresse: "" }), jeudi), "sans adresse : rien");
ok("raison" in etapeDue(p(), jeudi, "2026-12-02T00:00:00Z"), "envoyé avant l'allumage : rien");
ok("etape" in etapeDue(p(), jeudi, "2026-12-01T00:00:00Z"), "envoyé après l'allumage : oui");
ok(relancesFaites({ date_last_relance: "2026-10-01" }) === 1, "ancienne relance sans compteur : 1");

console.log("\n— A-t-il répondu ? —");
ok(aRepondu(p(), [{ le: "2026-12-02T20:00:00Z", canal: "e-mail" }]) === "e-mail", "un e-mail la veille au soir : oui");
ok(aRepondu(p(), [{ le: "2026-11-20T20:00:00Z", canal: "e-mail" }]) === undefined, "une réponse d'avant l'envoi : non");
ok(aRepondu(p({ rcs_dossier_le: "2026-12-01T12:00:00Z" }), []) !== undefined, "a touché « Télécharger le dossier » : oui");
ok(aRepondu(p({ retour_sms_le: "2026-12-02T12:00:00Z" }), []) === "SMS", "a répondu par SMS : oui");

console.log("\n— Le passage —");
ok(heureDePassage(j("2026-12-07T08:45:00Z")) === null, "lundi 9 h 45 Paris : oui");
ok(heureDePassage(j("2026-12-07T07:00:00Z")) !== null, "8 h Paris : pas encore");
ok(heureDePassage(j("2026-12-05T10:00:00Z")) !== null, "samedi : non");

console.log("\n— Une personne, un e-mail par jour —");
const pa = partager([{ finale: true, id: "a" }, { finale: false, id: "b" }]);
ok(pa.genre === "relance" && pa.lignes.length === 1 && pa.reportees.length === 1, "ordinaire + finale : l'ordinaire part, la finale attend");
ok(partager([{ finale: true }]).genre === "classer", "finale seule : « puis-je classer »");

console.log("\n— La 4e : objet et texte —");
const c = {
  contactId: "c", nom: "M. X", email: "x@y.fr", joursMax: 10,
  immeubles: [{ propositionId: "p", immeubleId: "i", libelle: "Sens", court: "Immeuble de Sens (89) - 9 % - 840 k€", autresIds: [] }],
};
ok(objetClasser(c) === "Immeuble de Sens (89) - 9 % - 840 k€ : puis-je classer le dossier ?", "objet de la 4e");
const m = messageClasser(c, { nom: "Romain V", tel: "06 00 00 00 00" });
ok(m.includes("puis-je classer le dossier de l'immeuble de Sens (89) ?") && m.includes("France Immeuble"), "texte court, signé");
ok(phraseRelances({ Statut: "Envoyée", relances_n: 3 }) === "3 relances sans réponse", "la carte : 3 relances sans réponse");
ok(phraseRelances({ Statut: "Intéressé", relances_n: 3 }) === undefined, "un retour noté : pas de compteur");

if (ko) { console.log(`\n${ko} échec(s)`); process.exit(1); }
console.log("\nTout est vert.");
