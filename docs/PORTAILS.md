# Portails d'annonces — Leboncoin et SeLoger

Demande de MAV du 30/11/26. État au 01/12 : **en preview ; toute la chaîne est
écrite, rien n'est branché** (aucun identifiant posé). Tant qu'un portail n'est
pas branché, le bouton fait une **simulation** : l'annonce est fabriquée,
vérifiée contre le schéma du portail, et rien ne part.

Lectures : `docs/PORTAILS-SELOGER.md`, `docs/PORTAILS-LEBONCOIN.md`.

## Les trois règles (tenues dans `lib/bo/portails-serveur.ts`)

1. Rien ne part sans le clic d'une personne connectée, sur un bien qui en a le
   droit (`droitPortail` : mandat de vente en cours qui autorise la publication
   en ligne, statut 6 ou 7), dont le portail est coché, et dont l'annonce est
   complète **et** conforme au schéma du portail.
2. Un bien qui perd ce droit (offre acceptée, vente, retrait, mandat échu) est
   **retiré d'office** des portails à l'enregistrement de la fiche.
3. Une fiche qui change ne modifie pas l'annonce en ligne toute seule : l'écran
   dit « La fiche a changé depuis », l'agent met à jour.

## Ce qui est fait

| | Où |
|---|---|
| Titre et texte de l'annonce, état locatif sans nom, mentions | `lib/bo/portails.ts` (pur, testé) |
| Annonce au format SeLoger (CaaS v4), vérifiée contre leur schéma | `lib/bo/seloger.ts`, `seloger-schema.ts`, `seloger-caas-v4.schemas.json` |
| Annonce au format Leboncoin, vérifiée contre leur schéma | `lib/bo/leboncoin.ts`, `leboncoin-annonces.schemas.json` |
| Bien vendu au format Leboncoin (pas d'écran) | `lib/bo/leboncoin-vendus.ts` |
| Photos : copies à 1 600 px dans le seau public `annonces`, la première étiquetée ; déposées au clic « Publier », effacées au retrait ; **captures Street View écartées** | `lib/bo/photos-portails.ts`, `photo-portail.ts` |
| Transport SeLoger : jeton de 24 h gardé chiffré (`fi_portail_etat`), créer / remplacer / supprimer, statut, statistiques, abonnement au webhook ; bac à sable tant que `SELOGER_ENV` ne vaut pas `production` | `lib/bo/seloger-serveur.ts` |
| Transport Leboncoin : appels prêts, **jeton non écrit** (page non lue) | `lib/bo/leboncoin-serveur.ts` |
| Préparer, publier, retirer, retrait d'office, relire | `lib/bo/portails-serveur.ts`, `portails-actions.ts` |
| État d'une annonce : statut en français, adresses publiques, note de qualité et conseils, vues et contacts | `lib/bo/portails-etat.ts` (pur, testé) |
| Écran : cases, texte, « Ce qui partira », conformité, suivi, boutons | `components/portails.tsx` |
| Retours SeLoger (statut, adresse publique, note) | `app/api/seloger/[secret]/classifieds/[id]/[evenement]` |
| Contrat et contacts Leboncoin | `app/api/leboncoin/contrat`, `app/api/leboncoin/leads` |
| Contacts SeLoger (message depuis une annonce, appel au numéro de l'annonce, contact adressé à l'agence, recherche déposée) : annoncés par SeLoger, lus chez eux, rangés en demande ouverte sur le bien | `lib/bo/seloger-contacts.ts` (pur, testé), `app/api/seloger/leads` |
| Relève de 8 h (cron `/api/site/tourner`) : statut et chiffres de la veille de chaque annonce en ligne, contacts que la notification n'aurait pas livrés. Lecture seule chez le portail | `releverPortails` (`lib/bo/portails-serveur.ts`) |
| Diagnostic pour Claude (lecture seule, essai en bac à sable) | `app/api/claude/portails` |
| Réglages › Portails d'annonces (direction) : ce qui est posé ou manque, les adresses à donner à Leboncoin, essai en bac à sable, abonnement aux retours de SeLoger, relève à la demande | `components/reglages-portails.tsx`, `lib/bo/portails-essai.ts` |
| Faux serveur SeLoger pour essayer la chaîne en local | `scripts/faux-seloger.mts` |

Mémoire sur la fiche : `portails.<lbc|seloger>.{coche, titre, texte, publie}` ;
chaque geste est écrit au journal de diffusion de la fiche. État technique
(jeton SeLoger chiffré, contrat Leboncoin, date de la relève) : table
`fi_portail_etat`, lue et écrite par le serveur seul — `fi_reglages` refuse
toute clé hors de sa liste.

**Un contact venu d'un portail** devient une demande ouverte sur le bien
(source « Portail - SeLoger » / « Portail - Leboncoin »), à traiter par
l'agent. Il ne crée **pas** de recherche d'office : la personne a répondu à une
annonce, rien de plus. Un appel masqué ou un contact dont les données ont été
effacées n'est pas rangé. Après le branchement, lancer une fois l'abonnement
aux retours de SeLoger (`/api/claude/portails?seloger=abonner`, sur demande
de MAV).

## Ce qui manque

| | Leboncoin | SeLoger |
|---|---|---|
| Documentation | Lue (fichiers et pages transmis par MAV le 01/12) | Lue |
| Identifiants | `LBC_PARTNER_NAME`, `LBC_API_KEY`, `LBC_USER_ID` posés par MAV le 01/12 | `SELOGER_CLIENT_ID`, `SELOGER_CLIENT_SECRET`, `SELOGER_INTERMEDIARY_ID`, puis deux secrets que nous choisissons (`SELOGER_WEBHOOK_SECRET`, `SELOGER_LEADS_KEY`, 16 caractères au moins) — MAV doit répondre à leur e-mail (nom du logiciel, les trois API) |
| Envoi | **En ligne depuis le 01/12, sur leur environnement de test tant que `LBC_ENV` ne vaut pas `production`.** Éprouvé dans leur environnement de test le 01/12 (MAV, Corbeil-Essonnes : envoi accepté, statut « online » relu avec l'adresse de l'annonce, statistiques rendues). Restent la mise à jour et le retrait. Sur la preview, il faut les trois identifiants `LBC_CLIENT_ID`, `LBC_CLIENT_SECRET`, `LBC_REFRESH_TOKEN` (pas de clé de chiffrement) | Écrit ; essayé contre un faux serveur ; à éprouver dans leur bac à sable |
| Statut de l'annonce | Écrit (notification signée + relecture) | Écrit (notification + relecture) |
| Statistiques | Écrites : ouvertures, appels, messages, favoris, numéro affiché — si le compte y est « éligible » | Écrites : affichages en recherche, ouvertures, contacts e-mail et téléphone |
| Contacts | Écrits ; service annoncé pour début 2027 | Écrits (notification + relève) |
| Biens vendus | Calculés ; pas d'écran (type d'un immeuble à faire trancher par Leboncoin) | — |

**Décisions de MAV du 01/12** : la rue part, sans numéro ni point sur la carte ; la case DPE
porte la meilleure lettre, le texte détaille chaque lot ; immeuble = « Autre » chez Leboncoin ;
pas de recherche créée d'office pour un contact de portail, sauf si le portail transmet la
recherche elle-même (elle est alors gardée, le contact entre en note D) ; prix réel affiché et
rue transmise pour un bien vendu.

## Points à ne pas perdre

- Les identifiants se posent dans Vercel par MAV, jamais dans la conversation ni le dépôt.
- SeLoger n'a **aucun type « immeuble de rapport »** : le type à employer est à
  faire trancher par SeLoger. Son champ de rendement est un multiple
  (`prices.buy.yieldFactor` = prix ÷ loyer annuel), pas un pourcentage.
- SeLoger et Leboncoin prennent les photos **par URL** (256 caractères au plus
  chez SeLoger) : d'où le seau public `annonces`. Il ne contient que des images
  d'annonces publiées, jamais un document.
- Le jeton SeLoger doit être **réutilisé 24 h** (ils le contrôlent avant
  d'ouvrir la production) : il est gardé chiffré, jamais redemandé à chaque appel.
- Le parcours SeLoger est écrit pour des éditeurs de logiciels ; rien ne dit
  qu'une agence peut être son propre logiciel. Première question à leur poser.
- Longueurs de titre et de texte : 200 et 10 000 chez Leboncoin (leur schéma) ; SeLoger n'en publie aucune (100 et 4 000 par prudence).
- Un bien dont la photo principale est une vue Street View ne doit pas partir
  sur un portail (conditions Google, CLAUDE.md §7.8).
