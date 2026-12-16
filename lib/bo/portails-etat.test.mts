import { test } from "node:test";
import assert from "node:assert/strict";
import { appliquerNote, appliquerStatut, appliquerUrls, enLigne, lectureNote, libelleStatut, tauxContact, appliquerRetourLeboncoin, publieIci, enTraitement, annonceAbsente, textePerime } from "./portails-etat.ts";

test("le statut en français : jamais « en ligne » par défaut", () => {
  assert.deepEqual(libelleStatut(undefined), { libelle: "Pas encore envoyée", ton: "neutre" });
  assert.equal(libelleStatut({ id: "a" }).ton, "attente");
  assert.deepEqual(libelleStatut({ id: "a", statut: "CREATED" }), { libelle: "En ligne", ton: "ok" });
  assert.equal(libelleStatut({ id: "a", statut: "CREATING_FAILED" }).ton, "erreur");
  assert.equal(libelleStatut({ id: "a", statut: "CREATED_WITH_MEDIA_ERROR" }).ton, "erreur");
  assert.deepEqual(libelleStatut({ id: "a", statut: "NOUVEAU_STATUT" }), { libelle: "NOUVEAU_STATUT", ton: "attente" });
  assert.equal(libelleStatut({ id: "a", statut: "CREATED", retireLe: "2026-12-02" }).libelle, "En ligne");
  assert.equal(libelleStatut({ id: "a", statut: "DELETED", retireLe: "2026-12-02" }).libelle, "Retirée");
});

test("en ligne ou non", () => {
  assert.equal(enLigne(undefined), false);
  assert.equal(enLigne({ id: "a" }), true);
  assert.equal(enLigne({ id: "a", statut: "UPDATED" }), true);
  assert.equal(enLigne({ id: "a", statut: "CREATING_FAILED" }), false);
  assert.equal(enLigne({ id: "a", statut: "DELETED" }), false);
  assert.equal(enLigne({ id: "a", statut: "CREATED", retireLe: "2026-12-02" }), false);
});

test("un statut plus ancien n'écrase pas le plus récent ; les photos en erreur sont comptées", () => {
  let p = appliquerStatut({ id: "a" }, { status: "CREATED", statusDate: "2026-12-01T10:05:00Z", message: "" });
  assert.equal(p.statut, "CREATED");
  p = appliquerStatut(p, { status: "CREATING", statusDate: "2026-12-01T10:01:00Z" });
  assert.equal(p.statut, "CREATED");
  p = appliquerStatut(p, {
    status: "UPDATED_WITH_MEDIA_ERROR", statusDate: "2026-12-01T11:00:00Z", message: "2 media failed",
    mediaStatuses: [{ url: "a", status: "DOWNLOADING_FAILED" }, { url: "b", status: "CREATED" }, { url: "c", status: "CREATING_FAILED" }],
  });
  assert.equal(p.photosEnErreur, 2);
  assert.equal(p.message, "2 media failed");
  p = appliquerStatut(p, { status: "UPDATED", statusDate: "2026-12-01T12:00:00Z" });
  assert.equal(p.photosEnErreur, undefined);
  assert.equal(p.message, undefined);
});

test("les adresses publiques : une par site, la dernière gagne, rien qui ne soit pas en https", () => {
  let p = appliquerUrls({ id: "a" }, [
    { portal: "Seloger", url: "https://www.seloger.com/idannonce=1", publicationState: "BROADCAST" },
    { portal: "Logicimmo", url: "javascript:alert(1)" },
  ]);
  assert.deepEqual(p.urls, [{ site: "Seloger", url: "https://www.seloger.com/idannonce=1", etat: "BROADCAST", message: undefined }]);
  p = appliquerUrls(p, [{ portal: "Seloger", url: "https://www.seloger.com/idannonce=2", publicationState: "REFUSED", message: "Price is too low" }]);
  assert.equal(p.urls?.length, 1);
  assert.equal(p.urls?.[0].url, "https://www.seloger.com/idannonce=2");
  assert.equal(p.urls?.[0].message, "Price is too low");
});

test("la note de qualité et ses conseils, du plus payant au moins payant", () => {
  const p = appliquerNote({ id: "a" }, {
    qualityScore: 62.4,
    hints: [
      { action: "ADD_DESCRIPTION", potentialGain: 4, actionParams: { charsNeeded: 700 } },
      { action: "ADD_PHOTOS", potentialGain: 12, actionParams: { currentCount: 4, targetCount: 10 } },
      { action: "ADD_FIELD", potentialGain: 6, actionParams: { fieldPath: "data.energy.countrySpecific.fr.energyCertificate" } },
      { action: "SHOW_ADDRESS", potentialGain: 8 },
    ],
  });
  assert.equal(p.note, 62);
  assert.deepEqual(p.conseils?.map((c) => c.gain), [12, 8, 6, 4]);
  assert.equal(p.conseils?.[0].texte, "Ajouter des photos : 4 sur 10 attendues.");
  assert.match(p.conseils?.[1].texte ?? "", /à ne pas suivre/);
  assert.equal(p.conseils?.[2].texte, "Renseigner le diagnostic de performance énergétique.");
  assert.equal(p.conseils?.[3].texte, "Allonger le texte de 700 caractères.");
  assert.equal(lectureNote(62)?.libelle, "à améliorer");
  assert.equal(lectureNote(85)?.ton, "ok");
  assert.equal(lectureNote(undefined), undefined);
});

test("le taux de contact ne se calcule pas sur trois vues", () => {
  const s = { le: "", depuis: "", jusquA: "", affichages: 900, vues: 120, emails: 3, appels: 3 };
  assert.equal(tauxContact(s), 5);
  assert.equal(tauxContact({ ...s, vues: 12 }), undefined);
  assert.equal(tauxContact(undefined), undefined);
});

test("Leboncoin : en ligne avec son adresse, puis retirée par la modération", () => {
  const envoyee = { id: "FI-app_1", le: "2026-12-01T10:00:00Z" };
  assert.equal(libelleStatut(envoyee).ton, "attente");
  assert.equal(enLigne(envoyee), true);
  const ligne = appliquerRetourLeboncoin(envoyee, { status: "ad_online", url: "https://www.leboncoin.fr/ad/ventes_immobilieres/123" });
  assert.equal(libelleStatut(ligne).libelle, "En ligne");
  assert.deepEqual(ligne.urls, [{ site: "Leboncoin", url: "https://www.leboncoin.fr/ad/ventes_immobilieres/123" }]);
  const retiree = appliquerRetourLeboncoin(ligne, { status: "ad_rejected_moderation", note: "Annonce non conforme" });
  assert.equal(libelleStatut(retiree).ton, "erreur");
  assert.equal(retiree.message, "Annonce non conforme");
  assert.equal(retiree.urls, undefined);
  /* Elle n'est plus chez Leboncoin : le prochain envoi la recrée. */
  assert.equal(enLigne(retiree), false);
});

test("Leboncoin : une adresse qui n'est pas en https n'est pas gardée", () => {
  const p = appliquerRetourLeboncoin({ id: "FI-app_1" }, { status: "ad_online", url: "javascript:alert(1)" });
  assert.equal(p.urls, undefined);
});

test("une annonce d'essai n'est pas une annonce de production, et l'inverse", () => {
  const essai = { id: "FI-1", env: "sandbox" as const, statut: "online" };
  assert.equal(publieIci(essai, "sandbox"), essai);
  assert.equal(publieIci(essai, "production"), undefined);
  assert.equal(publieIci({ id: "FI-1", env: "production" as const }, "sandbox"), undefined);
  /* Une publication ancienne, sans environnement noté, reste la nôtre. */
  assert.deepEqual(publieIci({ id: "FI-1" }, "production"), { id: "FI-1" });
  assert.equal(publieIci(undefined, "production"), undefined);
});

test("Leboncoin traite encore l'annonce : ni « hors ligne », ni un refus ordinaire", () => {
  assert.ok(enTraitement("Action on progressing ad refused"));
  assert.ok(!enTraitement("Bad value [ad.price]"));
  assert.ok(!enTraitement(undefined));
  /* « offline », leur réponse juste après l'envoi : l'annonce reste la nôtre, en attente. */
  assert.deepEqual(libelleStatut({ id: "a", statut: "offline" }), { libelle: "Reçue par Leboncoin, pas encore en ligne", ton: "attente" });
  assert.ok(enLigne({ id: "a", statut: "offline" }));
  /* Un retrait refusé pendant le traitement se voit, et l'annonce compte toujours comme en ligne. */
  const attente = { id: "a", statut: "online", retraitEnAttente: { le: "2026-12-01T10:00:00Z", motif: "offre acceptée" } };
  assert.equal(libelleStatut(attente).libelle, "Retrait demandé, en attente chez le portail");
  assert.ok(enLigne(attente));
});

test("une annonce que Leboncoin ne connaît plus est déjà retirée", () => {
  assert.ok(annonceAbsente("Deleting a nonexistent ad refused"));
  assert.ok(!annonceAbsente("Action on progressing ad refused"));
  assert.ok(!annonceAbsente(undefined));
});

test("Retouche périmée : le prix ou l'état locatif a bougé depuis (MAV, 16/12)", () => {
  const auto = { titre: "Immeuble 4 lots", texte: "Prix : 1 000 000 €" };
  assert.equal(textePerime({ texte: "mon texte", texteAuto: "Prix : 1 000 000 €" }, auto), false);
  assert.equal(textePerime({ texte: "mon texte", texteAuto: "Prix : 1 100 000 €" }, auto), true);
  assert.equal(textePerime({ titre: "mon titre", titreAuto: "Immeuble 3 lots" }, auto), true);
  /* Une retouche d'avant le 16/12 n'a pas de repère : on la garde. */
  assert.equal(textePerime({ texte: "mon texte" }, auto), false);
  assert.equal(textePerime({}, auto), false);
});
