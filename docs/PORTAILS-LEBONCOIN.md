# Leboncoin — ce que dit leur documentation, et ce qui en est fait

Lecture du 01/12/26. Leur site de documentation (`doc-lbc.import.prod.advgo.net`)
est derrière une connexion : tout ce qui suit vient de ce que MAV a transmis —
deux fichiers OpenAPI et deux pages recopiées. Les pages d'authentification, de retours, de suivi et de statistiques ont été
collées par MAV le 01/12 (§6 et §6 bis).

Interlocuteur : l'équipe d'intégration des partenaires immobiliers de Leboncoin
(alias à garder en copie de chaque réponse : il est dans l'e-mail reçu par MAV).

## 1. Ce qui a été lu

| Source | Contenu | Dans le dépôt |
|---|---|---|
| `real-estate-standalone.yaml` — « Real estate ads API » 1.0.0 | Créer, remplacer, supprimer une annonce | `lib/bo/leboncoin-annonces.schemas.json` (schémas seuls, descriptions retirées) |
| `import-ads-real-estate.yaml` — « import-ads-real-estate API » 1.0.0 | Déclarer les biens vendus | `lib/bo/leboncoin-vendus.schemas.json` |
| Page « Webhook Activation & Désactivation » | Notification du début et de la fin du contrat | `app/api/leboncoin/contrat/route.ts` |
| Page « Réception de leads » | Format des contacts poussés, retour sur un contact | `app/api/leboncoin/leads/route.ts` |

Serveur : `https://api-import.bon-coin.net` (variable `LBC_API_URL` pour un
autre environnement). Tous les appels portent un jeton « Bearer JWT Cognito »,
qui doit contenir le nom du partenaire (`cognito:username`).

## 2. Annonces

- `POST /api/ad/real_estate` — créer.
- `PUT /api/ad/real_estate/{partner_unique_reference}` — remplacer.
- `DELETE /api/ad/real_estate/user_id/{user_id}/{partner_unique_reference}` — supprimer.

**Asynchrone** : un 200 veut dire « acceptée », pas « en ligne ». Le sort réel
(publiée, refusée, retirée par la modération, adresse de l'annonce) arrive par
le webhook de statuts — page non lue.

Le corps (`lib/bo/leboncoin.ts`, pur, vérifié contre le schéma avant tout envoi) :

| Champ | Ce qu'on y met |
|---|---|
| `user_id` | Le compte Leboncoin de l'agence (36 caractères) : celui du webhook de contrat, sinon `LBC_USER_ID` |
| `partner_unique_reference` | `FI-<identifiant de la fiche>` (lettres, chiffres, tiret, souligné) |
| `site` | `["leboncoin"]` |
| `ad.type` / `ad.category` | `"1"` vente ; catégorie `1` (ventes) ou `4` (bureaux et commerces) |
| `ad.title` / `ad.body` | 200 et 10 000 caractères au plus, 15 au moins pour le texte |
| `ad.price` | `[prix honoraires inclus]` |
| `ad.client_reference` | `FI-<numéro de mandat>` |
| `real_estate.real_estate_type` | **21 = Immeuble** (leur liste en a un) ; 2 appartement, 1 maison, 4 parking, 14 local commercial, 19 bureau, 22 autre |
| `real_estate.is_condominium`, `mandate_type` | Copropriété ; 1 exclusif, 2 semi-exclusif, 3 simple |
| `outgoings.fees_at_the_expanse_of` | `"2"` vendeur, `"1"` acquéreur |
| `outgoings.negotiating_fees`, `fees_ratio`, `price_details.price_except_fees` | Seulement à la charge de l'acquéreur ; `agency_fees_included` vaut alors `true` (et toujours `false` à la charge du vendeur) |
| `outgoings.property_tax`, `annual_charges`, `is_sold_rented` | Taxe foncière, charges, « vendu loué » |
| `pro_rates_link` | Le barème d'honoraires |
| `surfaces.surface`, `rooms`, `details` | Surface totale ; pièces et étage pour un bien en copropriété seulement ; année de construction |
| `energy_performance_diagnostic` | **Une seule case** : la lettre la plus défavorable des lots ; le texte donne le détail |
| `ad_reply` | L'agent en charge : e-mail (exigé), portable à dix chiffres, « Nom - France Immeuble » |
| `client` | L'agence : nom, adresse, code postal, ville, téléphone (Réglages › Agence) |
| `location` | Code postal et commune. La rue (sans numéro) et le point de la carte seulement si `LBC_LIEU=quartier` |
| `media` | Les photos par adresse `https`, `type: 1`, une seule `is_principal` (la première, étiquetée) |

**Leboncoin n'a aucun champ pour les loyers ni pour le rendement** : c'est le
texte qui les porte (état locatif ligne à ligne, sans aucun nom), et la
première photo.

À faire confirmer par Leboncoin : le type d'un local commercial (leur liste dit
14, leur exemple envoie 15) ; si le portable de l'agent peut figurer dans le
texte de l'annonce.

## 3. Biens vendus

- `POST /api/import-ads-real-estate-api/v1/sold-properties` (201)
- `PUT` et `DELETE …/sold-properties/{user_id}/{external_id}`
- `GET …/accounts/{accountID}/properties` et `…/properties/external/{externalID}` — relire.

Obligatoires : `external_id`, `user_id`, `property_type`, `sale_price`,
`is_price_displayed`, `images` (une au moins), `address`, `postal_code`, `city`.
Facultatifs : `description`, `living_area`, `rooms`, `floor`,
`construction_year` (1800–2100), `sale_date` (`MM/YYYY`), `land_area`,
`sale_duration` (`very_short` … `very_long`, seuils non documentés : non renseigné).

`lib/bo/leboncoin-vendus.ts` (pur, testé) le calcule ; `declarerBienVendu` et
`retirerBienVendu` (`leboncoin-serveur.ts`) sont prêts. **Aucun écran ne les
appelle** : trois points sont à trancher d'abord.

1. `property_type` n'admet que `house`, `apartment`, `land`, `office` : **aucun
   type pour un immeuble**. Rien n'est deviné — un immeuble entier ne se
   déclare pas tant que Leboncoin n'a pas dit lequel employer.
2. Une **adresse** est exigée. Le code n'envoie que la rue, jamais le numéro.
   À MAV de dire si la rue d'un immeuble vendu peut être publique.
3. Le **prix de vente réel** est exigé ; son affichage est un choix
   (`is_price_displayed`), décoché par défaut. À MAV de dire qui décide, bien
   par bien (comme la publication d'un récit de vente : la direction ?).

## 4. Webhook de contrat (activation, résiliation)

Leboncoin appelle `POST /api/leboncoin/contrat` quand le contrat démarre
(`broadcast_action: create`) ou prend fin (`delete`). C'est par là qu'arrivent
le `user_id` du compte et le nombre d'annonces autorisées.

- Signature : `X-Auth-Hmac` = HMAC-SHA256(clé secrète, `X-Auth-Date`), en
  hexadécimal ; comparée en temps constant, et refusée si la date a plus de 24 h.
- 200 = reçu ; tout autre code fait renvoyer la notification. Rejouable sans effet.
- Le BO ne garde que : actif ou non, `user_id`, nombre d'annonces, début, fin
  (`fi_portail_etat`, clé `leboncoin_contrat`).

**À donner au chargé de projet** : l'adresse
`https://france-immeuble-valorisation.vercel.app/api/leboncoin/contrat`. La clé
secrète qu'il partage en retour se pose dans Vercel (`LBC_WEBHOOK_SECRET`).

## 5. Contacts (« leads ») — annoncé pour le premier trimestre 2027

Leboncoin pousse chaque contact sur `POST /api/leboncoin/leads`, avec un jeton
convenu : paramètre `accessToken` ou en-tête `x-api-key` (`LBC_LEADS_TOKEN`).

- Le contact (`first_name`, `last_name`, `email`, `phone`, `message`, `list_id`,
  `partner_ref`, `event_datetime`…) devient une **demande ouverte sur le bien**,
  à traiter par l'agent, source « Portail - Leboncoin » — même chemin qu'une
  demande de dossier du site, sans doublon de fiche contact.
- Le même événement reçu deux fois ne crée rien de plus.
- Un refus dit toujours pourquoi (Leboncoin journalise notre réponse telle
  quelle) : 422 = refus métier (annonce inconnue, e-mail absent), 5xx = panne.

Retour sur un contact (`POST /api/import-ads-leads-api/v1/feedback` : `status`
`in_progress` / `unreachable` / `done`, `is_sold`) : **pas écrit** — le service
n'existe pas encore, et l'accès se demande au contrat.

## 6. Authentification (page lue le 01/12)

| | Test | Production |
|---|---|---|
| Jeton (Cognito) | `https://import-pool-qa.auth.eu-west-3.amazoncognito.com/oauth2/token` | `https://import-pool-prod.auth.eu-west-3.amazoncognito.com/oauth2/token` |
| API | `https://api-import.qa3.bon-coin.net` | `https://api-import.bon-coin.net` |

- **Jeton d'accès (une heure)** : `POST /oauth2/token`, en `application/x-www-form-urlencoded`,
  `grant_type=refresh_token`, `refresh_token`, `client_id`, `client_secret`.
- **Jeton de renouvellement expiré** (il vaut un an) : `POST <API>/api/refresh-token`, corps `{}`,
  en-têtes `HTTP_AUTH_IDENTITY` (nom de partenaire), `HTTP_AUTH_DATE`, `HTTP_AUTH_HMAC` =
  HMAC-SHA256(clé d'API, date). Rend `ClientCredentials { ClientID, ClientSecret }`,
  `RefreshToken`, `ExpireIn`.

Ce que fait le BO (`jetonLeboncoin`, `lib/bo/leboncoin-serveur.ts`) : le jeton d'accès est
réutilisé tant qu'il vaut (gardé chiffré, `fi_portail_etat`). Les identifiants sont essayés
dans l'ordre : ceux que le BO a renouvelés lui-même, ceux posés dans Vercel, puis un
renouvellement par la clé d'API — seulement si Leboncoin a **refusé** les précédents, jamais
sur une panne. **Le nom de partenaire et la clé d'API suffisent donc** : `LBC_CLIENT_ID`,
`LBC_CLIENT_SECRET` et `LBC_REFRESH_TOKEN` sont facultatifs.

**Environnement** : test tant que `LBC_ENV` ne vaut pas `production`. C'est MAV qui bascule.

## 6 bis. Retours sur une annonce, suivi, statistiques (pages lues le 01/12)

- **Notification de statut** : Leboncoin appelle `POST /api/leboncoin/feedback` avec
  `{ partner_unique_reference, site, status, url?, note? }`. Statuts : `ad_online` (avec
  l'adresse de l'annonce), `ad_edited`, `ad_deleted`, `ad_rejected_technical`,
  `ad_rejected_moderation` (ces deux-là avec `note`). Réponse attendue :
  `{ result: { code, message } }`. Authentification au choix du partenaire ; le BO accepte la
  **signature HMAC** (`X-Hmac-Signature` = HMAC-SHA256(clé d'API + nom de partenaire,
  horodatage + corps), `X-Hmac-Timestamp` de moins de cinq minutes) — aucun secret de plus —
  ou un jeton (`Authorization: Bearer`, `LBC_FEEDBACK_TOKEN`). Sans l'une des deux : refusé.
  Leur page dit que les noms d'en-têtes sont « à confirmer avec votre chef de projet ».
- **Statut d'une annonce** : `GET /api/v2/ads/status/{reference}` → `{ status, url }`.
  Annonces en ligne : `GET /api/v2/ads/online/user/{user_id}`.
- **Suivi d'intégration** : `GET /api/monitoring/v1/ads/user_id/{user_id}` → date de diffusion
  et `error_message` par annonce.
- **Comptes actifs** : `GET /api/contract/partner-active-user-ids`.
- **Statistiques** : `GET /api/stats/v1/ads/user_id/{user_id}?partner_unique_references=…`
  (500 au plus) → par annonce `views`, `Phones` (numéro affiché), `Calls`, `missedCalls`,
  `Attendedcallspercentage`, `Totalmessages`, `Totalfavorites`. **Réservé aux comptes
  « éligibles »** (`GET /api/stats/v1/eligible/user_id/{user_id}`, 403 sinon) : à demander à
  Leboncoin si le compte ne l'est pas.

Un refus (technique ou modération) ne « retire » pas l'annonce côté BO : l'écran le dit avec
le message de Leboncoin, l'agent corrige et renvoie — l'annonce est alors recréée.

## 6 ter. Décisions de MAV du 01/12

- **Type d'un immeuble entier : « Immeuble » (21)** — revirement de MAV le 04/12 (le 01/12 :
  « Autre », 22) : côté acquéreur, on ne filtre que sur « Immeuble ». `LBC_TYPE_IMMEUBLE=22`
  revient à « Autre ». Une annonce envoyée avant le 04/12 garde « Autre » jusqu'à sa mise à jour.
- **La rue part, sans numéro ni point sur la carte** (`LBC_LIEU=ville` pour s'en tenir à la
  commune).
- **DPE (MAV, 09/12, revirement du 01/12)** : la case reste **vide par défaut** ; le texte
  détaille le DPE de chaque lot. L'agent peut la remplir sur la fiche (lettre + valeur, DPE et
  GES : `energy_rate_label` / `energy_rate_value`, `ges_label` / `ges_value`).
- **Biens vendus** : le prix réel s'affiche, la rue part. Pour un immeuble, le type reste
  bloqué : leur liste (maison, appartement, terrain, bureau) n'a pas « autre ».

## 6 quater. Ce qui reste

**Vu chez eux le 01/12 (essai depuis la production, environnement de test).**
Jeton, comptes rattachés (le nôtre en fait partie), statistiques ouvertes sur
le compte, envoi et mise à jour acceptés. Trois secondes après l'envoi, leur
route de statut répond `offline` ; quelques minutes plus tard, `online` avec
l'adresse. Un retrait demandé pendant ce traitement est **refusé en 400**,
« Action on progressing ad refused » : le BO le note et le refait
(`retraitEnAttente`, `lib/bo/portails-serveur.ts`). Le faux serveur le rejoue
avec `FAUX_TRAITEMENT=n`.

- Envoi, statut et statistiques éprouvés dans leur environnement de test le
  01/12 (MAV). Restent à y essayer la mise à jour et le retrait, et à voir sous
  quel type leur site range le « 22 Other » (l'adresse de l'annonce de test est
  rendue avec le statut).
- Donner à leur chef de projet l'adresse des retours, une fois le lot en ligne.
- Écran des biens vendus ; retour sur un contact (`…/import-ads-leads-api/v1/feedback`).

## 7. Variables

| Variable | Rôle |
|---|---|
| `LBC_PARTNER_NAME`, `LBC_API_KEY` | Nom de partenaire et clé d'API. Suffisent à obtenir un jeton |
| `LBC_USER_ID` | Le compte de l'agence où publier, à défaut de notification de contrat |
| `LBC_CLIENT_ID`, `LBC_CLIENT_SECRET`, `LBC_REFRESH_TOKEN` | Facultatifs : les identifiants du jeton, si on préfère les poser que laisser le BO les demander |
| `LBC_ENV` | `production` pour publier pour de bon ; sinon environnement de test |
| `LBC_FEEDBACK_TOKEN` | Facultatif : jeton des retours sur les annonces, à la place de la signature HMAC |
| `LBC_WEBHOOK_SECRET` | Clé de signature de la notification de contrat |
| `LBC_LEADS_TOKEN` | Jeton des contacts poussés |
| `LBC_LIEU` | `ville` pour ne donner que la commune ; sinon la rue sans numéro |
| `LBC_TYPE_IMMEUBLE` | absent : « Immeuble » (21, défaut depuis le 04/12) ; `22` : « Autre » |
| `LBC_API_URL`, `LBC_AUTH_URL` | Autres adresses (faux serveur d'essai : `scripts/faux-leboncoin.mts`) |
