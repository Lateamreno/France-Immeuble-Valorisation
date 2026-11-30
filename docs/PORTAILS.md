# Portails d'annonces — Leboncoin et SeLoger

Demande de MAV du 30/11/26. État au 30/11 : **en preview, rien n'est branché**.

## Ce qui est fait (commun aux deux portails)

- `lib/bo/portails.ts` (pur, testé) : le titre et le texte de l'annonce, depuis la
  charge utile de la diffusion (déjà sans nom de locataire ni adresse au numéro).
  État locatif ligne à ligne, rendement, taxe foncière, charges, travaux résumés,
  appel à l'agent, mentions d'agence (honoraires, barème, DPE, logements F et G,
  Géorisques, numéro de mandat). `manques` liste ce qui empêche une annonce conforme.
- `lib/bo/photo-portail.ts` : la première photo en 1600 px avec l'étiquette
  « Rendement brut x % » (ou « Rendement potentiel », nommé comme tel, pour un
  bien vide). Police Poppins embarquée (`polices-etiquette.ts`) : pas de police
  du système sur Vercel. Aperçu : `/api/photo-portail?im=<id>`.
- `components/portails.tsx`, dans l'écran Diffusion de la fiche : une case par
  portail (décochée au départ), le texte modifiable par portail, la photo.
  Mémoire sur la fiche : `portails.<lbc|seloger>.{coche, titre, texte}`.

## Ce qui manque

| | Leboncoin | SeLoger |
|---|---|---|
| Documentation | Derrière une connexion ; les liens à usage unique reçus étaient déjà consommés ou expirés le 30/11 | Lue : `docs/PORTAILS-SELOGER.md` |
| Identifiants | `LBC_PARTNER_NAME`, `LBC_API_KEY`, plus ceux de l'OAuth2 (noms à fixer à la lecture de la doc) | `SELOGER_CLIENT_ID`, `SELOGER_CLIENT_SECRET`, identifiant d'agence (`intermediary_id`) |
| Transport | À écrire : OAuth2, API annonces v2, biens vendus | À écrire : jeton 24 h mis en cache, `POST/PUT/DELETE /classifieds` (v4) |
| Retours | Webhook de statuts + suivi global de diffusion | Webhooks `STATUSES`, `CALLBACK_URL` (l'URL publique n'arrive que par lui), `QUALITY_SCORE` |
| Statistiques | À lire dans la doc | `POST /statistics/offererEstateIds` : affichages en liste, vues de l'annonce, contacts e-mail et téléphone |
| Contacts | À lire dans la doc | API Seeker Leads (webhook + relève) |

## Points à ne pas perdre

- Les identifiants se posent dans Vercel par MAV, jamais dans la conversation ni le dépôt.
- SeLoger n'a **aucun type « immeuble de rapport »** : le type à employer est à
  faire trancher par SeLoger. Son champ de rendement est un multiple
  (`prices.buy.yieldFactor` = prix ÷ loyer annuel), pas un pourcentage.
- SeLoger prend les photos **par URL** (256 caractères au plus) : la photo
  étiquetée doit être déposée dans le seau et servie à une adresse stable.
- Le parcours SeLoger est écrit pour des éditeurs de logiciels ; rien ne dit
  qu'une agence peut être son propre logiciel. Première question à leur poser.
- Longueurs de titre et de texte (`PORTAILS` dans `lib/bo/portails.ts`) : provisoires.
- Un bien dont la photo principale est une vue Street View ne doit pas partir
  sur un portail (conditions Google, CLAUDE.md §7.8).
