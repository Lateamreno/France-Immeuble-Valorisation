# Leboncoin — ce que dit leur documentation, et ce qui en est fait

Lecture du 01/12/26. Leur site de documentation (`doc-lbc.import.prod.advgo.net`)
est derrière une connexion : tout ce qui suit vient de ce que MAV a transmis —
deux fichiers OpenAPI et deux pages recopiées. **Trois pages n'ont pas encore
été lues** (§6) ; rien de ce qu'elles décrivent n'est deviné dans le code.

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

## 6. Ce qui manque pour envoyer

| Manque | Pourquoi c'est bloquant |
|---|---|
| Page **« Authentication Flow »** | Où demander le jeton, avec quoi, comment le renouveler. Sans elle, `jetonLeboncoin()` rend `null` et tout reste en simulation |
| Page **webhook de statuts** (« feedback ») | Savoir si l'annonce est en ligne, refusée, retirée ; récupérer son adresse publique |
| Page **« broadcast monitoring »** | Relire l'état de toutes les annonces ; peut-être les statistiques |
| Identifiants | `LBC_PARTNER_NAME`, `LBC_API_KEY`, `LBC_CLIENT_ID`, `LBC_CLIENT_SECRET`, `LBC_REFRESH_TOKEN`, `LBC_USER_ID` (posés par MAV dans Vercel) |

**Statistiques** (vues, clics, contacts) : rien dans ce qui a été lu. À chercher
dans la page de suivi des diffusions, sinon à demander à Leboncoin.

Pas d'interface pour voir les annonces envoyées en environnement de test :
Leboncoin fournit des captures sur demande.

## 7. Variables

| Variable | Rôle |
|---|---|
| `LBC_PARTNER_NAME`, `LBC_API_KEY` | Nom de partenaire et clé d'API (reçus par lien à usage unique) |
| `LBC_CLIENT_ID`, `LBC_CLIENT_SECRET`, `LBC_REFRESH_TOKEN` | Les trois valeurs qui servent à obtenir le jeton d'accès. La page « Authentification » dit : « Le client_secret, client_id et refresh token sont fournis par l'équipe technique leboncoin » ; la procédure elle-même n'a pas encore été lue |
| `LBC_USER_ID` | Le compte de l'agence, à défaut de webhook de contrat |
| `LBC_WEBHOOK_SECRET` | Clé de signature du webhook de contrat |
| `LBC_LEADS_TOKEN` | Jeton des contacts poussés |
| `LBC_LIEU` | `ville` (défaut) ou `quartier` |
| `LBC_API_URL` | Autre serveur (environnement de test) |
