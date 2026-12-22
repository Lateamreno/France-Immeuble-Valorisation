import { test } from "node:test";
import assert from "node:assert/strict";
import { etapeInteret, marqueInteret, messageInteret, objetInteret } from "./relance-interet.ts";

const P = (x: Record<string, unknown> = {}) => ({ Statut: "Envoyée", mail_adresse: "a@b.fr", date_envoi: "2026-12-03T08:35:00Z", ...x });
const MARDI = new Date("2026-12-22T09:00:00Z");   // 10 h à Paris
const LUNDI = new Date("2026-12-28T09:00:00Z");

test("la marque d'intérêt : bouton RCS, téléchargement, SMS, bouton à la main", () => {
  assert.equal(marqueInteret(P(), []), undefined);
  const dl = marqueInteret(P({ rcs_dossier_le: "2026-12-03T08:54:00Z" }), [])!;
  assert.equal(dl.canal, "rcs_dossier");
  assert.equal(dl.seulementDossier, true);
  const les2 = marqueInteret(P({ rcs_interesse_le: "2026-12-03T08:48:00Z", rcs_dossier_le: "2026-12-03T08:54:00Z" }), [])!;
  assert.equal(les2.le, "2026-12-03T08:54:00.000Z");
  assert.equal(les2.seulementDossier, false);
  assert.equal(marqueInteret(P(), [{ le: "2026-12-10T10:00:00Z", canal: "sms", texte: "1" }])!.canal, "sms");
  assert.equal(marqueInteret(P(), [{ le: "2026-12-10T10:00:00Z", canal: "sms", texte: "pas intéressé" }]), undefined);
  assert.equal(marqueInteret(P({ interet_le: "2026-12-11T10:00:00Z" }), [])!.canal, "manuel");
});

test("Uzair, Corbeil : intéressé le 03/12, e-mail d'office le jour même, puis J+2, J+2, J+7, puis le lundi", () => {
  const p = P({ rcs_interesse_le: "2026-12-03T08:48:00Z", rcs_dossier_le: "2026-12-03T08:54:00Z" });
  const reps = [{ le: "2026-12-03T08:48:03Z", canal: "rcs_interesse" }, { le: "2026-12-03T08:54:05Z", canal: "rcs_dossier" }];
  const i = marqueInteret(p, reps);
  /* L'e-mail d'office « intéressé » est parti le 03/12 : c'est le premier message ; le suivant à J+2, rattrapé. */
  assert.deepEqual(etapeInteret(p, i, reps, MARDI, { nosMessages: ["2026-12-03T13:00:41Z"] }), { n: 2, depuis: "2026-12-03T13:00:41.000Z", hebdo: false });
  const r = (...les: string[]) => P({ ...p, interet_relances: les.map((le) => ({ le })) });
  const auto = { nosMessages: ["2026-12-03T13:00:41Z"] };
  /* Relancé le 22/12 : rien le 23, le suivant le 24 (J+2). */
  assert.deepEqual(etapeInteret(r("2026-12-22T08:40:00Z"), i, reps, new Date("2026-12-23T09:00:00Z"), auto), { raison: "J+1 : prochain message à J+2" });
  assert.equal(etapeInteret(r("2026-12-22T08:40:00Z"), i, reps, new Date("2026-12-24T09:00:00Z"), auto).hasOwnProperty("n"), true);
  /* Après deux relances (trois messages), sept jours. */
  const deux = r("2026-12-22T08:40:00Z", "2026-12-24T08:40:00Z");
  assert.deepEqual(etapeInteret(deux, i, reps, new Date("2026-12-29T09:00:00Z"), auto), { raison: "J+5 : prochain message à J+7" });
  assert.deepEqual(etapeInteret(deux, i, reps, new Date("2026-12-31T09:00:00Z"), auto), { n: 4, depuis: "2026-12-24T08:40:00.000Z", hebdo: false });
  /* Ensuite, le lundi seulement. */
  const trois = r("2026-12-22T08:40:00Z", "2026-12-24T08:40:00Z", "2026-12-31T08:40:00Z");
  assert.deepEqual(etapeInteret(trois, i, reps, new Date("2027-01-06T09:00:00Z"), auto), { raison: "relance hebdomadaire : le lundi" });
  assert.deepEqual(etapeInteret(trois, i, reps, new Date("2027-01-11T09:00:00Z"), auto), { n: 5, depuis: "2026-12-31T08:40:00.000Z", hebdo: true });
  /* Jamais deux fois le même jour. */
  assert.deepEqual(etapeInteret(r("2026-12-22T08:40:00Z"), i, reps, MARDI, auto), { raison: "déjà écrit aujourd'hui" });
});

test("le premier message : le jour même d'un « Intéressé », le lendemain d'un téléchargement", () => {
  const int = P({ rcs_interesse_le: "2026-12-22T07:00:00Z" });
  assert.deepEqual(etapeInteret(int, marqueInteret(int, []), [], MARDI), { n: 1, depuis: "2026-12-22T07:00:00.000Z", hebdo: false });
  const dl = P({ rcs_dossier_le: "2026-12-22T07:00:00Z" });
  assert.deepEqual(etapeInteret(dl, marqueInteret(dl, []), [], MARDI), { raison: "téléchargé aujourd'hui : premier message demain" });
  assert.equal("n" in etapeInteret(dl, marqueInteret(dl, []), [], new Date("2026-12-23T09:00:00Z")), true);
});

test("on se tait : offre, visite, refus, relances coupées, nouvelle réponse ; une note de l'agent fait repartir le compte", () => {
  const base = { rcs_interesse_le: "2026-12-10T08:00:00Z" };
  const i = marqueInteret(P(base), [])!;
  const auto = { nosMessages: ["2026-12-10T09:00:00Z"] };
  assert.deepEqual(etapeInteret(P({ ...base, Statut: "Visite programmée" }), i, [], MARDI), { raison: "statut « Visite programmée »" });
  assert.deepEqual(etapeInteret(P({ ...base, Statut: "Refusée (sans offre)" }), i, [], MARDI), { raison: "statut « Refusée (sans offre) »" });
  assert.deepEqual(etapeInteret(P({ ...base, stop_relances_yn: true }), i, [], MARDI), { raison: "relances coupées" });
  assert.deepEqual(etapeInteret(P(base), i, [{ le: "2026-12-15T10:00:00Z", canal: "email" }], MARDI, auto), { raison: "a répondu depuis (email)" });
  /* Un second clic RCS n'est pas une conversation. */
  assert.equal("n" in etapeInteret(P(base), i, [{ le: "2026-12-15T10:00:00Z", canal: "rcs_dossier" }], MARDI, auto), true);
  /* L'agent a noté un échange hier : on attend deux jours. */
  assert.deepEqual(etapeInteret(P(base), i, [], MARDI, { ...auto, notesAgent: ["2026-12-21T16:00:00Z"] }), { raison: "J+1 : prochain message à J+2" });
  /* Notre dernier message est plus récent que sa réponse : on peut relancer. */
  assert.equal("n" in etapeInteret(P(base), i, [{ le: "2026-12-12T10:00:00Z", canal: "email" }], MARDI, { nosMessages: ["2026-12-13T09:00:00Z"] }), true);
});

test("le message : intéressé, téléchargé, plusieurs dossiers", () => {
  const sig = { nom: "Marc-Antoine Voci", tel: "+33630768381" };
  const g = { resume: "Grigny (91), 725 m², 8,4 %, 1,6 M€ HAI", court: "Immeuble de Grigny (91) - 8,4 % - 1,6 M€", lien: "https://transfer.it/t/x", seulementDossier: false };
  const un = messageInteret("Bonjour Monsieur KHAN", [g], sig);
  assert.equal(un, [
    "Bonjour Monsieur KHAN,", "",
    "Vous avez marqué votre intérêt pour le dossier de Grigny (91), 725 m², 8,4 %, 1,6 M€ HAI. Dossier, photos et plans : https://transfer.it/t/x", "",
    "Êtes-vous disponible dans la journée pour échanger sur ce dernier ?", "",
    "Cordialement", "", "Marc-Antoine VOCI", "France Immeuble", "06 30 76 83 81",
  ].join("\n"));
  assert.match(messageInteret(undefined, [{ ...g, seulementDossier: true }]), /^Bonjour,\n\nVous avez consulté le dossier de Grigny/);
  const deux = messageInteret("Bonjour Madame X", [g, { resume: "Sens (89), 479 m², 9 %, 840 k€ HAI", seulementDossier: true }]);
  assert.match(deux, /Vous avez marqué votre intérêt pour ces 2 dossiers :\n\n  1\. Grigny.*\n  2\. Sens \(89\), 479 m², 9 %, 840 k€ HAI\.\n\nÊtes-vous disponible dans la journée pour échanger à leur sujet \?/);
  assert.equal(objetInteret([g]), "Re : Immeuble de Grigny (91) - 8,4 % - 1,6 M€");
  assert.equal(objetInteret([g, g]), "Re : Vos 2 dossiers en cours");
});
