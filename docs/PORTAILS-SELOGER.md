# SeLoger Developer Portal — synthèse technique pour la publication d'annonces

Lu le 30/11/2026 sur `https://www.developers.seloger.com/` (portail Kong, hôte technique
`https://dd3e88edfa5c.eu.kongportals.com/`, mêmes pages). Chaque page existe en Markdown en
ajoutant `.md` au chemin ; l'index est `https://www.developers.seloger.com/llms.txt`.

Règle de lecture de ce document : tout ce qui est affirmé est écrit dans la doc ou dans une
spécification OpenAPI téléchargée. Ce qui n'y est pas est marqué **non trouvé**. Aucun appel
d'API n'a été fait (pas d'identifiants) : rien n'est vérifié en bac à sable.

Abréviations de sources :

| Abrév. | Page |
|---|---|
| [ACCUEIL] | `/` (index.md) |
| [GUIDES] | `/guides` |
| [ONB] | `/guides/how-to-onboard-on-aviv-apis` |
| [ONB-FR] | `/guides/how-to-onboard-on-aviv-apis/onboarding-path-french-apis-seloger-services` |
| [DELEG] | `/guides/how-to-onboard-on-aviv-apis/onboarding-process-myselogerpro` |
| [UC-LIST] | `/guides/business-use-cases/listings-management` |
| [UC-LEADS] | `/guides/business-use-cases/seeker-leads` |
| [APIMO] / [ORISHA] | `/guides/partners-gallery/apimo-use-case`, `/orisha-use-case` (pages faites d'une seule image, lue à l'œil) |
| [SUPPORT] | `/support` |
| [CAAS-AUTH] | `/apis/classifieds-management-v4-4-0-7/docs/m2m-authentication` |
| [CAAS-MANAGE] | `/apis/classifieds-management-v4-4-0-7/docs/use-cases/manage-classifieds` |
| [CAAS-MEDIA] | `/apis/classifieds-management-v4-4-0-7/docs/use-cases/manage-medias` |
| [CAAS-WEBHOOK] | `/apis/classifieds-management-v4-4-0-7/docs/use-cases/retrieve-classifieds-information` (2 plaquettes en image) |
| [CAAS-V3V4] | `/apis/classifieds-management-v4-4-0-7/docs/use-cases/switch-from-v3-to-v4` |
| [CAAS-NEUF] | `/apis/classifieds-management-v4-4-0-7/docs/use-cases/manage-new-builds` |
| [CAAS-SPEC] | `/apis/classifieds-management-v4-4-0-7/versions/4ee0b395-a4cb-4049-a55f-2f28811221d4` (OpenAPI 3.0.3, « Aviv Classified API » 4.0.7) |
| [LEADS-AUTH] | `/apis/seeker-leads-v1-1-5-1/docs/m2m-authentication` |
| [LEADS-WEBHOOK] | `/apis/seeker-leads-v1-1-5-1/docs/use-cases/webhook-notifications` |
| [LEADS-SPEC] | `/apis/seeker-leads-v1-1-5-1/versions/2b844217-fe08-408b-b032-9589b27539b5` (OpenAPI 3.0.1, 1.5.1) |
| [STATS-AUTH] | `/apis/supply-statistics-v1-1-3-0/docs/m2m-authentication` |
| [STATS-SPEC] | `/apis/supply-statistics-v1-1-3-0/versions/167db78f-b181-47ea-a109-37c968f04de0` (OpenAPI 3.0.1, 1.3.0) |
| [NET-AUTH] / [NET-SPEC] | `/apis/network-management-v1-1-0-4/...` (1.0.4) |
| [VAL-SPEC] | `/apis/property-valuation-v1-1-30-5/...` (1.30.5) |

Fichiers téléchargés (dossier `/tmp/claude-0/-home-user-France-Immeuble-Valorisation/7d6da58d-b3d8-5dce-9efe-e72bffc6604a/scratchpad/portails/seloger/`) :

- `specs/classifieds-management-v4-4.0.7.openapi.json` (381 Ko)
- `specs/seeker-leads-v1-1.5.1.openapi.json`
- `specs/supply-statistics-v1-1.3.0.openapi.json`
- `specs/network-management-v1-1.0.4.openapi.json`
- `specs/property-valuation-v1-1.30.5.openapi.json`
- `pages/*.md` (toutes les pages de guides et de docs, brutes)
- `images/*.png|jpg` (plaquettes webhook, témoignages Apimo et Orisha, schémas de délégation)
- `notes/caas-info-description.md` (introduction, erreurs, guides de migration, journal des versions de la spec annonces)
- `notes/caas-AvivClassified-compact.txt` (schéma d'annonce aplati, 856 lignes, un champ par ligne, `*` = obligatoire)
- `notes/caas-AvivClassified-flat.txt` (idem, non filtré, 5 939 lignes)

Les API allemandes (Immowelt) du même portail n'ont pas été lues.

---

## 1. Parcours d'accès

### 1.1 Obtenir des identifiants : pas de libre-service

- « Your credentials will be provided by our Connect teams during the onboarding phase » ;
  ce sont un `client ID` et un `client secret` [GUIDES, FAQ].
- Premier pas : écrire à **partners@groupeseloger.com**. L'équipe « Connect Success » « will
  validate your eligibility, provide initial documentation, and set up your communication
  channels (such as Slack) » [ONB-FR §1]. La spec annonces dit de son côté : « Access to the
  Aviv Classified API is currently limited. If you are interested in using this API, apply for
  access on that email address: support-caas@groupeseloger.com » [CAAS-SPEC, introduction].
- Constat technique (pas une phrase de la doc) : le portail n'a pas de connexion ni de création
  d'application. `/login` et `/register` renvoient une redirection, et l'API du portail répond
  `"authentication_enabled": false`.
- **Critères d'éligibilité : non trouvé. Contrat à signer par l'éditeur : non trouvé. Tarif :
  non trouvé. Délais annoncés : non trouvé.**

### 1.2 Les sept phases [ONB-FR §2]

1. **Information & Scoping** : réunion de lancement, réception de la documentation et de
   l'accès au bac à sable, partage de la liste des clients/agences (« RCUs ») à intégrer.
2. **Technical Setup & Credentials** : « Provisioning of your credentials (Client ID and Client
   secret) and the URL to the sandbox », canal Slack dédié, points réguliers.
3. **Integration & Development** : développement, vérification du mapping des champs, point
   hebdomadaire.
4. **Functional Testing & QA** : cas de test en bac à sable, revue finale de la logique
   d'intégration avec leurs ingénieurs.
5. **Pre-Production & Load Testing** : « Go/No-Go » final, tenue en volume, choix des agences
   pilotes.
6. **Pilot Launch** : 1 à 3 clients en production, suivi serré.
7. **Full Deployment** : montée par vagues (« 10, 30, then 50+ RCUs »).

Ordres de grandeur tirés des témoignages (pas des engagements) : Orisha parle d'« une phase de
développement de 6 mois environ, suivie d'une phase de migration de même durée » [ORISHA] ;
Apimo a décidé en 2022 et commencé ses migrations à l'été 2024 [APIMO].

### 1.3 La « délégation de droits d'agence » MySeLoger Pro [DELEG]

C'est le geste par lequel **une agence autorise un logiciel à gérer ses annonces** (création,
modification, suppression). L'écran MySeLoger Pro dit : « Permettez-vous à ce CRM de gérer vos
annonces ? » avec les boutons Autoriser / Refuser (schéma de la page).

Le logiciel affiche un bouton (« Connect MySeLoger Pro Account ») qui renvoie vers :

```
https://myselogerpro.com/allow-partner
  ?external_intermediary_id=<identifiant de l'agence dans VOTRE système>
  &scope=caas:*
  &software_client_id=<votre client_id M2M>
  &redirectUrl=<URL de retour chez vous>
```

| Paramètre | Obligatoire | Ce que dit la doc |
|---|---|---|
| `external_intermediary_id` | oui | « The unique Agency ID as known in your system » |
| `scope` | oui | « Currently, supported values include `caas:*` (Classifieds API) and `sklh:*` (Seeker Leads API), subject to future evolutions. » |
| `software_client_id` | oui | « Your unique identifier provided by SeLoger for Machine-to-Machine (M2M) authentication. » |
| `redirectUrl` | oui | URL de retour ; ses paramètres de requête sont « strictly preserved » au retour |

- Ce que renvoie le retour (code, jeton, statut) : **non trouvé** — seule la préservation des
  paramètres de `redirectUrl` est écrite.
- Deux parcours : **A. nominal** (nouvelle agence, immédiat et autonome) ; **B. en masse**,
  « manual, one-time initialization process reserved exclusively for software vendors who
  already manage a large portfolio of active agencies », sur fichier CSV (identifiant et nom
  d'agence ; le schéma liste SIRET, nom d'agence, adresse postale, téléphone, mail,
  `id_passerelle`), validé à la main par SeLoger.
- Les identifiants d'agence doivent être uniques tous pays confondus (préfixer si besoin).
- « Agency permissions and accounts are shared transparently between the **Sandbox** and
  **Live** environments » ; en revanche « Test listings sent from your sandbox will never
  appear on live production sites ».

### 1.4 Ce que l'agence doit faire elle-même

- Avoir un contrat MySeLoger Pro : le schéma du parcours nominal montre l'agent qui signe
  « Contract with My SeLogerPro and obtain credentials » d'un côté, « Contract with ABC
  Software » de l'autre [DELEG, image].
- Se connecter à MySeLoger Pro avec le **compte principal** (« Sub-accounts are strictly
  forbidden from granting partner rights ») qui a les droits de gestion des annonces, et
  cliquer Autoriser [DELEG §4]. Erreurs prévues : sous-compte, profil sans droits (compte
  « financial-only »), paramètres d'URL faux, erreur technique [DELEG §5].
- Régler l'affichage de l'adresse dans MySeLoger Pro, rubrique « Localisation des biens » :
  l'API ne le pilote pas (voir §3.10).
- Disposer d'un contrat dont les quotas ne sont pas atteints : « if quotas of customer's
  contracts are not yet reached and the classified is eligible, the classified will be
  published accordingly » [CAAS-MANAGE].

---

## 2. Authentification M2M [CAAS-AUTH]

| Élément | Valeur |
|---|---|
| URL du jeton | `POST https://auth.api.seloger.com/oauth/token`, `Content-Type: application/json` |
| Grant | `client_credentials` (OAuth 2.0) |
| Corps | `client_id`, `client_secret`, `grant_type`, `audience`, `intermediary_id` (tous obligatoires) ; `network_id` facultatif |
| `intermediary_id` | « Identifier of the intermediary agency in your system » : **un jeton par agence** |
| Réponse | `{"access_token": "...", "expires_in": 86400, "token_type": "Bearer"}` |
| Durée | 24 heures |
| Usage | `Authorization: Bearer <access_token>` |

Audiences (identiques aux URL de base) :

| API | Production | Bac à sable |
|---|---|---|
| Annonces | `https://api.seloger.com/caas/v4` | `https://api.seloger.com/sandbox/caas/v4` |
| Contacts acquéreurs | `https://api.seloger.com/seeker-leads/v1` | `https://api.seloger.com/sandbox/seeker-leads/v1` |
| Statistiques | `https://api.seloger.com/supply-statistics/v1` | `https://api.seloger.com/sandbox/supply-statistics/v1` |
| Réseau | `https://api.seloger.com/network-management/v1` | `https://api.seloger.com/sandbox/network-management/v1` |
| Estimation | `https://api.seloger.com/property-valuation/v1` | `https://api.seloger.com/sandbox/property-valuation/v1` |

Trois règles écrites en toutes lettres :

- **`User-Agent` obligatoire** : « requests without it will be blocked by the firewall ».
  Syntaxe dans la spec : `<crm-software-name>/<crm-software-version> <tool-name>/<tool-version>
  <operating-system>/<operating-system-version>`, sans `/` ni espace à l'intérieur d'une partie.
  Exemple : `MyAwesomeSoft/1.0.0 curl/7.52.1 debian/9~1.gbpf8534c`.
- **Réutiliser le jeton** : « Your implementation **must** cache and reuse the token for the
  entirety of its lifetime — do not request a new token per call. Token reuse is verified
  during the sandbox review and is a **prerequisite for production access**. »
- Ancien domaine : `auth.api.aviv-group.com` et `api.aviv-group.com` marchent encore « until
  their retirement, which we will announce in advance » ; un jeton de l'un vaut sur l'autre.

Scopes [CAAS-SPEC, « Available scopes »] : `caas:*`, `caas:classifieds:*`,
`caas:classifieds:read`, `caas:classifieds:create`, `caas:classifieds:update`,
`caas:classifieds:delete` (sensibles à la casse). Pour les contacts : `sklh:*` [DELEG].

- La demande de jeton documentée **ne contient pas de paramètre `scope`** : le scope se donne
  à la délégation. Comment restreindre un jeton à un scope fin : **non trouvé**.
- Scope de l'API statistiques : **non trouvé** (la délégation ne cite que `caas:*` et `sklh:*`).
- Délégation de réseau : `network_id` en plus de l'`intermediary_id`, sur demande au support.

---

## 3. API de gestion des annonces (« CaaS » v4)

Base : `https://api.seloger.com/caas/v4`. JSON, champs en camelCase.

### 3.1 Endpoints [CAAS-SPEC]

| Méthode et chemin | operationId | Rôle | Réponse |
|---|---|---|---|
| `POST /classifieds` | `createClassified` | Créer une annonce, médias compris | `202` + `classifiedId` (UUID) + `links[].statuses` |
| `GET /classifieds` | `getClassifieds` | Lister ; `offererEstateId`, `limit` (250 par défaut), `nextToken` | `200` `items[]`, `nextToken` |
| `GET /classifieds/{classifiedId}` | `GetClassified` | Lire une annonce ; en-tête `ETag` | `200` |
| `PUT /classifieds/{classifiedId}` | `updateClassified` | Remplacer **toute** l'annonce ; `If-Match` facultatif | `202`, `412` si l'ETag ne correspond plus |
| `DELETE /classifieds/{classifiedId}` | `deleteClassified` | Retirer l'annonce | `202` |
| `GET /classifieds/{classifiedId}/statuses` | `getClassifiedStatuses` | Suivi du traitement ; `filter=latest`, `status`, `portal`, `limit`, `nextToken` | `200` `items[]` |
| `PUT /webhooks` | `createSubscriptionToWebhook` | S'abonner aux notifications | `200` |
| `DELETE /webhooks` | `deleteSubscriptionToWebhook` | Se désabonner | `200` |
| `POST /webhooks/init` | `requestInitToWebhook` | Demander l'envoi des événements par type | `200` |

- Pas de `PATCH` : supprimé en v4, comme tous les endpoints `/classifieds/{classifiedId}/media`
  [CAAS-V3V4]. « Whenever any data of a classified needs to be added, updated or removed, full
  classified shall be sent through PUT » [CAAS-MANAGE].
- Pas d'endpoint de dépublication : « Whenever a classified shall cease to appear on our
  portals, said classified must be deleted. »
- Envoyer une mise à jour consolidée, et rien si rien n'a changé (une mise à jour identique à
  l'état précédent est ignorée).
- Erreurs au format RFC 7807, `application/json+problem`, avec `errors[] {name, reason}` et
  `errorSource` (`body`, `requestParameter`, `header`, `contentType`). Chaque réponse porte un
  en-tête `traceparent` à donner au support.
- `offererEstateId` doit être unique : sinon `400` « Duplicated classified ». Chaque URL de
  média aussi : `400` « Duplicated media ».
- Le schéma est fermé (`additionalProperties: false` presque partout) : un champ inconnu ou
  mal orthographié est rejeté en `400`.

### 3.2 Enveloppe de l'annonce

```
AvivClassified
  portals *   tableau, 1 à 5, valeurs : "SL" | "BUCOM" | "BD" | "SLC" | "SLN"
  data *      (RealEstate)
  specific    { gsl: { mainContactPerson, additionalContactPerson, mandateCoOwner1..3 }, iwt }
  media       tableau ordonné
```

Portails : `SL` seloger.com ; `BUCOM` bureaux-commerces.seloger.com ; `BD` bellesdemeures.com ;
`SLC` seloger-construire.com ; `SLN` selogerneuf.com. Une liste vide est une erreur. On ajoute
ou retire un portail par `PUT`, « as far as our offers allow it ».

### 3.3 Champs obligatoires

Obligatoires **dans le schéma** :

- `portals`, `data`
- `data.estateType`, `data.distributionType`, `data.location`, `data.prices`, `data.metaData`
- `data.location.postalcode`, `.city`, `.street`, `.houseNumber`, `.country` — des chaînes qui
  peuvent être vides (« Use an empty string for unknown value ») ; pays en ISO 3166 alpha-3
  recommandé (`FRA`)
- `data.metaData.source.sourceSystem`, `.sourceSystemVersion`, `.offererMarketingKey`,
  `.offererEstateId` (512 caractères au plus chacun)
- `data.spaces.spaceMeasureUnit` dès que `spaces` est envoyé (défaut `SQUARE_METER`)
- `media[].url`, `media[].mediaType`

Obligatoires **selon le guide** [CAAS-MANAGE], par type d'annonce :

| Type | Portail | Données exigées |
|---|---|---|
| Vente (« Resale ») | `SL` | EstateType, EstateSubType, DistributionType ; postalCode, city, country ; `prices.buy.price.amount` ; `metaData.source` et ses sous-champs |
| Location | `SL` | idem avec `prices.rent.baseRent.amount` |
| Luxe | `BD` | idem ; prix au-dessus de seuils (à demander au service client) ; au moins une photo ; surface ≥ 20 m² si fournie ; description d'au moins 160 caractères |
| Bureaux & Commerces | `BUCOM` | « Only available for classifieds with EstateType TRADING » ; `data.prices.rent.countrySpecific.fr.leaseRight` (« prix de la cession ») ; « Same data as resale and rental » |
| Neuf | `SLN`, `SLC` | voir [CAAS-NEUF] |

Écart à noter : le guide exige `EstateSubType`, le schéma ne le rend pas obligatoire.

### 3.4 Types de biens

`data.estateType` : `HOUSE`, `APARTMENT`, `PLOT`, `OFFICE`, `TRADING`, `GASTRONOMY_HOTEL`,
`STORAGE_PRODUCTION`, `AGRICULTURE_FORESTRY`, `PARKING`, `SENIOR`, `PROJECT`, `MISCELLANEOUS`.

`data.distributionType` : `BUY`, `RENT`, `COMPULSORY_AUCTION`, `BUY_AUCTION`.

`data.estateSubType` est un objet à une clé par type :

| Clé | Valeurs |
|---|---|
| `house` | `APARTMENT_HOUSE`, `BUNGALOW`, `CASTLE`, `MANOR_HOUSE`, `CHALET`, `FARMHOUSE`, `FINCA`, `GARDEN_HOUSE`, `GITE`, `LIVING_AND_COMMERCIAL`, `MULTI_FAMILY_HOUSE`, `MOUNTAIN_HUT`, `RESIDENTIAL_COMPLEX`, `RUSTICO`, `SEMIDETACHED_HOUSE`, `SINGLE_FAMILY_HOUSE`, `SPECIAL_REAL_ESTATE`, `TERRACE_HOUSE`, `CORNER_TERRACE_HOUSE`, `END_TERRACE_HOUSE`, `MID_TERRACE_HOUSE`, `TOWN_HOUSE`, `VILLA`, `MANSION`, `PROVENCAL_FARMHOUSE` |
| `apartment` | `MULTI_STOREY`, `FLATSHARING_ROOM`, `LOFT`, `PENTHOUSE`, `STUDIO`, `TERRACE`, `UNFINISHED_ATTIC_SPACE` |
| `office` | `SINGLE_OFFICE`, `OFFICE_SPACE`, `OFFICE_BUILDING`, `OFFICE_CENTRE`, `OFFICE_STORAGE_BUILDING`, `MEDICAL`, `MEDICAL_FLOOR`, `MEDICAL_BUILDING`, `LIVING_AND_COMMERCIAL_BUILDING`, `ATELIER`, `COWORKING`, `OPEN_SPACE`, `SHARED_OFFICE` |
| `trading` | `STORE`, `SHOWROOM_SPACE`, `SHOPPING_CENTRE`, `KIOSK`, `SALES_AREA` |
| `parking` | `OUTSIDE`, `STREET_PARKING`, `CARPORT`, `GARAGE`, `DOUBLE_GARAGE`, `DUPLEX`, `GARAGE_AREA`, `PARKING_AREA`, `CAR_PARK`, `UNDERGROUND_GARAGE`, `UNDERGROUND_PARKING_SPACE`, `BOAT_DOCK` |
| `storageProduction` | `WAREHOUSE_HALL`, `LOGISTICS_CENTER`, `PRODUCTION_HALL`, `GARAGE_REPAIR`, `OUTDOOR_SPACE`, `MISC_STORAGE` |
| `gastronomyHotel` | `CAFE_BAR_PUB`, `RESTAURANT`, `CLUB_DISCOTHEQUE`, `HOTEL`, `APART_HOTEL`, `LEISURE` |
| `plot` | `LIVING`, `COMMERCIAL`, `INDUSTRY`, `AGRICULTURE_FORESTRY`, `MIXED`, `LEISURE_FACILITY`, `COMMERCIAL_PARC`, `SPECIAL_USE`, `LAKESIDE_PROPERTY` |
| `project` | `MULTI_FAMILY_HOUSE`, `HOUSE_PARK`, `SINGLE_MULTI_HOUSES` (déprécié), `MISCELLANEOUS` |
| `senior`, `agricultureForestry` | voir le fichier compact |

Réponse aux questions posées :

- **« Immeuble » / « immeuble de rapport » : aucune valeur ne porte ce nom, et aucune table de
  correspondance avec les catégories françaises de SeLoger n'est publiée.** Les valeurs
  candidates sont sous `HOUSE` : `APARTMENT_HOUSE` (« a building containing multiple apartments
  with a common entrance and sometimes services »), `MULTI_FAMILY_HOUSE` (« a single building
  that is set up to accommodate more than one family living separately » ; la note du type
  `PROJECT` précise : « `HOUSE.MULTI_FAMILY_HOUSE` is one property/classified, that is also
  sold as one! »), `LIVING_AND_COMMERCIAL` (immeuble mixte habitation + commerces),
  `RESIDENTIAL_COMPLEX` (plusieurs bâtiments). Laquelle range l'annonce en « Immeuble » sur
  seloger.com : **non trouvé, à demander à SeLoger**. Indice : l'API contacts connaît une valeur
  `BUILDING` dans ses critères de recherche d'acquéreur, que le modèle d'annonce n'a pas.
- **Local commercial** : `TRADING` (sous-types ci-dessus) ; bureaux : `OFFICE` ; local
  d'activité, entrepôt : `STORAGE_PRODUCTION`.
- **Murs** : pas de type « murs ». Les champs qui en parlent : `data.management.isRented`
  (« fr: Indique si murs occupés ou murs libres pour un fonds de commerce »),
  `data.countrySpecific.fr.business.isBusinessSold` (« Is the business run inside the property
  sold ? »), `data.prices.rent.countrySpecific.fr.leaseRight` (droit au bail). Comment déclarer
  proprement « vente de murs, sans le fonds » : **non trouvé comme règle**.
- **Parking** : `PARKING` et ses sous-types.
- **Lot de copropriété** : pas de type « lot ». On publie un `APARTMENT`, `TRADING`, `PARKING`…
  avec `data.management.countrySpecific.fr.isCondo`, `numberOfUnits`, `unitDescription`, et
  `data.location.unit`. (Dans la doc, « unit » / « lot » désigne le lot d'un programme neuf.)

### 3.5 Prix et honoraires (`data.prices`)

Tous les prix partagent `PriceCommon` : `amount` (≥ 0), `vatValue`, `vatPercent` (0–100),
`isVatIncluded` ; et souvent `priceInformation` : `PRICE_ON_DEMAND` (le prix ne doit pas être
affiché) ou `BASIS_FOR_NEGOTIATION`.

| Champ | Sens (description de la spec) |
|---|---|
| `prices.currency` | ISO 4217, défaut `EUR` |
| `prices.buy.price.amount` | « the purchase price of the property » |
| `prices.buy.minBuy`, `.initialPrice` | prix plancher ; « Only for sold properties - requested price before negociations » |
| `prices.buy.pricePerSqUnit` | prix au m² |
| `prices.buy.rentalIncome` (`amount`, `priceTimeUnit` `MONTH`/`YEAR`) | « the real rental income of the latest period » |
| `prices.buy.rentalIncomeExpect` | « expected rental income in future periods » |
| `prices.buy.yieldFactor` (nombre) | « for the calculation of the return. calculation: purchase price divided by annual rental income » — un **multiple**, pas un pourcentage |
| `prices.buy.operatingCosts` (+ `accounting`, `priceTimeUnit`) | charges |
| `prices.buy.parkingPrice` (+ `parkingStyle`) | prix du stationnement |
| `prices.buy.countrySpecific.fr.isReducedNotaryFees`, `.notaryFeesFor` (`BUYER`/`SELLER`/`SHARED`), `.lifeAnnuity` | frais de notaire, viager |
| `prices.showPrice` (booléen) | afficher ou non le prix |
| `prices.priceNote.fr` | texte libre sur le prix, les taxes, les frais |
| `prices.brokerageFee.hasFee` | `YES`, `NO`, `NOT_APPLICABLE` |
| `prices.brokerageFee.feeFor` | `BUYER_OR_TENANT`, `SELLER_OR_LANDLORD`, `SHARED` |
| `prices.brokerageFee.feePercentage` | 0 à 100 |
| `prices.brokerageFee.isFeeIncluded` | « is the fee included in the buy price » |
| `prices.brokerageFee.feeNote.fr` | texte libre |
| `prices.brokerageFee.countrySpecific.fr.feeScheduleLink` | URL du barème, 2 048 caractères au plus, « Mandatory information when applicable » |
| `prices.brokerageFee` + `PriceCommon` | montant des honoraires (`amount`…), hérité par `allOf` |

- **Prix hors honoraires : aucun champ dédié.** La spec ne dit pas si `prices.buy.price.amount`
  est honoraires inclus ou net vendeur : le couple `isFeeIncluded` + `feePercentage` est le seul
  moyen décrit. Règle d'affichage côté SeLoger : **non trouvé**.
- **Rendement en pourcentage : aucun champ** ; seulement `yieldFactor` et les deux revenus
  locatifs.
- Fragilité à essayer en bac à sable : `brokerageFee` déclare `additionalProperties: false` et
  reçoit `amount` par `allOf`. Selon la sévérité du validateur, `brokerageFee.amount` peut être
  refusé.

### 3.6 Mentions légales françaises

Rien de tout cela n'est obligatoire dans le schéma. **Quelles mentions SeLoger exige pour
publier : non trouvé.**

DPE / GES — `data.energy.countrySpecific.fr.energyCertificate` :

> **Réponse de SeLoger du 08/12 (Céline Raynaud)** : DPE et GES partent
> « lettre + valeur, soit rien » ; pour un immeuble à plusieurs DPE, **rien**.
> Une annonce sans DPE est acceptée et n'affiche pas de DPE ; l'effet sur la
> note de qualité d'un immeuble commercial leur est demandé. Le BO n'a que la
> lettre de chaque lot : il n'envoie donc plus `energy`, le texte détaille
> chaque lot. Types : un immeuble d'habitation sort dans « Résidentiel », un
> immeuble commercial dans « Commercial », bureaux et locaux professionnels
> dans « Bureau ». L'abonnement au webhook des contacts fonctionne.

| Champ | Valeurs |
|---|---|
| `certificateType` | `DPE_V01_2011`, `DPE_V07_2021`, `NOT_APPLICABLE`, `EMPTY` (DPE vierge, v01 seulement) |
| `overallEnergyNeed` | kWhEP/m²/an |
| `efficiencyClass` | `A` à `G` |
| `GHGEmission` | kgCO2/m²/an |
| `GHGEmissionClass` | `A` à `G` |
| `releaseDate` | date ISO |
| `energyConsumptionCostMin`, `energyConsumptionCostMax` | €/an |
| `dateOfConsumptionCostEstimation` ; `yearsOfConsumptionCostEstimation[]` | date ; 3 années au plus, `^\d{4}$` |
| `finalConsumption` | kWh/m²/an |

Copropriété — `data.management.countrySpecific.fr` : `isCondo`, `numberOfUnits` (« nombre de
lots »), `unitDescription` (64 car.), `operatingCostsPerYear` (« Average annual amount of the
share of the provisional budget of current expenditure »), `isSyndicProcedure`,
`procedureDetails` (512 car.).

Risques — `data.countrySpecific.fr.risk` : `isPolluting`, `dateOfStatementOfRisksAndPollution`.

Mandat — `data.countrySpecific.fr.agentMandate` : `mandateNumber`, `mandateType` (`SIMPLE`,
`EXCLUSIVE`), `startDate`, `endDate`, `mandateCoOwnerId1..3`.

Bien loué ou occupé, investissement — `data.management` : `isRented`, `isForInvestment`,
`useFor` (`LIVING`, `COMMERCIAL`, `MIXED`, `OFFICE`, `INDUSTRIAL`), `marketStatus` (`SOLD`,
`RENTED`, `REFERENCE`, `RESERVED`, `UNDER_OFFER` — « fr: `UNDER_OFFER` si le bien est sous
compromis »), `isImmediatelyAvailable`, `availableFrom`.

Bail commercial — `data.management.countrySpecific.fr` : `commercialLease`
(`LEASE_3_6_9_YEARS`, `DEROGATORY`, `SHORT_TERM_LEASE`, `SERVICE_CONTRACT`),
`commercialLeaseEndDate`, `leaseBack`, `isUsageChange`, `isDestinationChange`, `ICPE`,
`certificationERP`.

Fonds et chiffres — `data.countrySpecific.fr.business` : `isBusinessSold`, `businessType`,
`businessSubType`, `revenue`, `revenueOneYearAgo`, `revenueTwoYearsAgo`, `revenueDetails`,
`netIncome…`. Ces champs s'afficheraient dans une annonce publique : à ne pas alimenter avec
les chiffres d'un locataire.

État locatif d'un immeuble — deux structures existent :
`data.countrySpecific.fr.subdivisions.buildings[].parts[]` (`partName`, `partLevel`, `partArea`,
`partType` (EstateType), `partRentPrice`, `partRentPeriod` `YEARLY`/`MONTHLY`/`WEEKLY`/`DAILY`,
`partOperatingCosts`, `partBuyPrice`, `partNumberOfParkingSpaces`…) et
`data.buildingProperty.units[]` (`propertyType`, `propertySubType`, `number`,
`unitDescription`). Aussi `data.structure.rooms.numberOfUnits` (« number of units (residential
or commercial) »). Ce que les portails en affichent : **non trouvé**.

Autres : `data.conditions.yearOfConstruction`, `buildState` ;
`data.structure.building.numberOfFloors` ; `data.spaces.*` (`overallSpace`, `usableFloorSpace`,
`plotSpace`, `buildingFront`, `residential.livingSpace`, `commercial.commercialSpace`,
`shopSpace`, `sellSpace`, `storageSpace`, `officeSpace`…) ;
`data.structure.countrySpecific.fr.coefficientOccupationDesSols`, `coefficientEmpriseAuSol`.

### 3.7 Contact de l'annonce

- `data.contact` : `userHomepage`, `preferredContactType` (`ANONYMOUS`, `BY_PHONE`, `BY_EMAIL`,
  `OWN_WEBSITE`), `contactNote.fr`, et `displayedInformation.mainContactPerson` /
  `.additionalContactPerson` — des **booléens d'affichage** (`name`, `phone`, `mobilePhone`,
  `email`, `address`, `companyName`, `fax`). « if this contact is null the default settings in
  the user profile apply ».
- `specific.gsl.mainContactPerson` et `specific.gsl.additionalContactPerson`
  (`ContactInformation`) : `name`, `phoneNumber`, `mobilePhoneNumber`, `faxNumber`, `email`,
  `companyName`, `address {street, houseNumber, postalcode, city}`. C'est là que se met
  l'agent en charge. Le journal du 17/09/2026 dit : « Remove mainContactPersonId and
  additionalContactPersonId in favor of specific.gsl.mainContactPerson and
  specific.gsl.additionalContactPerson ».
- L'annonce est rattachée à l'agence par le jeton ; les deux blocs de contact ne se cumulent
  pas : `400` « Colliding information » si `data.contact.*` et `specific.gsl.contact.*` sont
  envoyés ensemble. Le texte d'erreur écrit `specific.gsl.contact.*` alors que le schéma n'a
  que `specific.gsl.mainContactPerson` : à essayer en bac à sable.
- **Le numéro affiché est-il remplacé par un numéro de suivi d'appels ?** L'API contacts a une
  catégorie `CALL_TRACKING` (« the seeker called a tracked phone number »), mais la règle
  d'affichage du téléphone de l'agent n'est pas écrite : **non trouvé**.

### 3.8 Textes

`data.texts.headline.fr`, `description.fr`, `features.fr`, `extendedInformation.fr`, `area.fr`,
et `transportation.*` (dont `countrySpecific.fr.RER`, `SNCF`). Objets multilingues : une clé par
langue ISO 639-1.

- **Longueur maximale du titre et de la description : aucune dans le schéma.**
- Minimum connu : 160 caractères de description sur Belles Demeures.
- Le score qualité renvoie `ADD_DESCRIPTION` avec `charsNeeded` (exemple de la spec : 700).

### 3.9 Photos et médias [CAAS-MEDIA, CAAS-SPEC]

- **Par URL uniquement**, pas d'envoi de fichier. `media[].url` : `http` ou `https`, 256
  caractères au plus, téléchargée par SeLoger.
- `media[].mediaType` : `PICTURE`, `VIRTUAL_TOUR`, `PANORAMA`, `VIDEO`.
- `media[].category` et `media[].tags[]` : `BALCONY`, `BASEMENT`, `BATHROOM`, `BEDROOM`,
  `CHILDREN_ROOM`, `CORRIDOR`, `COVER_PICTURE`, `ENERGY_CERTIFICATE`, `ENTRY_HALL`,
  `FLOOR_PLAN`, `GARAGE`, `GARDEN`, `HOUSE_VIEW`, `INDOOR`, `KITCHEN`, `LIVING_ROOM`, `LOGO`,
  `MAP`, `MISC`, `OUTDOOR`, `OUTDOOR_BUILDING`, `OUTDOOR_HOUSE`, `OUTSIDE_VIEW`, `POOL`,
  `PROPERTY_INFORMATION`, `SCHEMA`, `SITE_PLAN`, `STAIRS`, `STORAGE_ROOM`, `SURROUNDING`,
  `TERRACE`, `TOILETS`, `VERANDA`, `VIEW_FROM_PROPERTY`, `WORK_ROOM`.
- `media[].title` : texte non vide.
- **Ordre = ordre de la liste** (`displayOrder` a disparu en v4). La première image est celle de
  la liste de résultats (« First picture helps increase conversion rate on search list »).
- Vidéos et visites virtuelles affichées à part ; seule la première de chaque est affichée.
- Mise à jour : renvoyer l'annonce entière avec la liste complète. Un média déjà envoyé n'est
  retéléchargé que « when its timestamp is different » — l'exemple met l'horodatage dans l'URL :
  `http://a.com/a.jpg&timestamp=2026-02-13T09:25:57`. Un média absent de la nouvelle liste est
  retiré.
- Erreurs : statut d'annonce `CREATED_WITH_MEDIA_ERROR` / `UPDATED_WITH_MEDIA_ERROR` ; statut
  de média `DOWNLOADING_FAILED` (« Once your URL is accessible and usable again, contact our
  Customer Care »).
- **Formats acceptés, poids, dimensions, nombre maximal : non trouvé.** Seul indice : l'exemple
  du score qualité donne `targetCount: 10` photos.
- Conséquence pour un back-office : les photos doivent être servies par une URL publique
  stable de moins de 256 caractères, sans jeton qui expire.

### 3.10 Géolocalisation et masquage de l'adresse

- `data.location.geometry` : GeoJSON, « WGS84 (GPS) System expected » ; `Point` avec
  `coordinates` (2 ou 3 nombres). L'ordre n'est pas rappelé dans la doc ; la norme GeoJSON est
  `[longitude, latitude]`.
- `data.location.countrySpecific.fr.inseeCode`, `location.floorNumber`, `.unit`, `.staircase`,
  `.entrance`, `.locationNote.fr`.
- **Trois niveaux d'affichage, décidés dans MySeLoger Pro et non par l'API** :
  - *Exact* : l'agence choisit « Localisation précise », l'adresse est fournie ;
  - *Neighborhood* : « Localisation partielle », adresse fournie, épingle aléatoire dans le
    quartier ;
  - *City* : « Localisation partielle », aucune adresse — « But then completude of associated
    classified will drop ».
- `data.location.showAddress` est **déprécié et sans effet** : « Configuration has to be set in
  "Localisation des biens" in MySeLogerPRO account of the customer. »
- `data.location.mapdisplayprecision` : `EXACT` (« Determines a exact map location from the
  address without exposing the specific address string for privacy ») ou `PARTIAL` (« it
  remains strictly confidential at the neighborhood level and is never displayed. Defaults to
  city-level positioning if an address is missing »). Le journal du 21/05/2026 l'écrit
  `mapDisplayPrecision`, le schéma `mapdisplayprecision` : le schéma étant fermé, l'orthographe
  compte — à essayer. Comment ce champ se combine avec le réglage MySeLoger Pro : **non trouvé**.
- Le score qualité peut renvoyer le conseil `SHOW_ADDRESS` : masquer l'adresse coûte des points.

### 3.11 Squelette d'une annonce de vente

Assemblé par moi à partir des noms de champs de la spec, pour fixer les idées. **Non testé**,
et le choix du sous-type pour un immeuble reste à confirmer par SeLoger.

```json
{
  "portals": ["SL"],
  "data": {
    "estateType": "HOUSE",
    "estateSubType": { "house": "APARTMENT_HOUSE" },
    "distributionType": "BUY",
    "location": {
      "postalcode": "92000", "city": "Nanterre", "street": "", "houseNumber": "",
      "country": "FRA",
      "geometry": { "type": "Point", "coordinates": [2.2, 48.89] }
    },
    "prices": {
      "currency": "EUR",
      "buy": { "price": { "amount": 1500000 },
               "rentalIncome": { "amount": 84000, "priceTimeUnit": "YEAR" } },
      "brokerageFee": { "hasFee": "YES", "feeFor": "SELLER_OR_LANDLORD",
                        "countrySpecific": { "fr": { "feeScheduleLink": "https://exemple.fr/bareme.pdf" } } }
    },
    "spaces": { "spaceMeasureUnit": "SQUARE_METER", "overallSpace": 420 },
    "texts": { "headline": { "fr": "…" }, "description": { "fr": "…" } },
    "energy": { "countrySpecific": { "fr": { "energyCertificate": {
      "certificateType": "DPE_V07_2021", "overallEnergyNeed": 210, "efficiencyClass": "D",
      "GHGEmission": 45, "GHGEmissionClass": "D" } } } },
    "management": { "isRented": true, "isForInvestment": true,
                    "countrySpecific": { "fr": { "isCondo": false } } },
    "metaData": { "source": { "sourceSystem": "…", "sourceSystemVersion": "1.0.0",
                              "offererMarketingKey": "REF-123", "offererEstateId": "id-interne-unique" } }
  },
  "specific": { "gsl": { "mainContactPerson": {
    "name": "…", "mobilePhoneNumber": "+33…", "email": "…" } } },
  "media": [ { "url": "https://…/photo1.jpg", "mediaType": "PICTURE", "category": "OUTDOOR_BUILDING" } ]
}
```

---

## 4. Synchronisme, statuts, modération, URL publique

- **Asynchrone.** `POST`, `PUT` et `DELETE` répondent `202 Accepted` avec
  `{ "classifiedId": "<uuid>", "links": [ { "statuses": "/classifieds/<uuid>/statuses" } ] }`.
  Seule la validation de format est synchrone (`400` détaillé). « this can takes time (from
  milliseconds to minutes), so we cannot reply synchronously » [CAAS-SPEC, « Long running
  operations »].
- **Statuts** (`GET /classifieds/{classifiedId}/statuses`) : `RECEIVING`, `RECEIVED`,
  `RECEIVING_FAILED` (sous-statuts `…_POST`, `…_PUT`, `…_DELETE`), `CREATING`, `CREATED`,
  `CREATED_WITH_MEDIA_ERROR`, `CREATING_FAILED`, `UPDATING`, `UPDATED`,
  `UPDATED_WITH_MEDIA_ERROR`, `UPDATING_FAILED`, `DELETING`, `DELETED`, `DELETING_FAILED`.
  Chaque entrée : `statusId`, `classifiedId`, `customerId`, `creationDate`, `revision`,
  `portals[]`, `status`, `subStatus`, `subStatusDetails`, `message`, `statusDate`,
  `mediaStatuses[] {url, status}`.
  Statuts de média : `ACCEPTED`, `DOWNLOADING`, `DOWNLOADING_FAILED`, `DOWNLOADED`,
  `CREATING_FAILED`, `CREATED`, `UPDATED`.
- **Webhook** : `PUT /webhooks` avec
  `{ "url": "…", "statuses": [...], "subscriptionTypes": ["STATUSES", "CALLBACK_URL", "QUALITY_SCORE"] }`.
  SeLoger appelle ensuite, en `POST`, réponse attendue `201` :
  - `{url}/classifieds/classifiedId/statuses` — corps `ClassifiedStatus` (chemin écrit ainsi
    dans la spec, sans accolades autour de `classifiedId`) ;
  - `{url}/classifieds/{classifiedId}/urlCallback` — corps `ClassifiedCallbackUrl` ;
  - `{url}/classifieds/{classifiedId}/qualityscore` — corps `ClassifiedQualityScore`.

  `POST /webhooks/init` avec `{ "subscriptionTypes": [...] }` demande l'envoi des événements.
  **Authentification des appels entrants (secret, signature), politique de reprise, nombre
  d'abonnements par agence : non trouvé** pour cette API (c'est documenté pour l'API contacts).
  Le webhook est « disponible pour les clients ayant intégré l'API annonces CaaS v4 »
  [CAAS-WEBHOOK, plaquette].
- **URL publique de l'annonce : par le webhook `CALLBACK_URL` seulement.** Corps : tableau de
  `{ portal, url, publicationState, message }`, avec `portal` parmi `Seloger`, `Logicimmo`,
  `Belles Demeures`, `Lux-Residence`, `SeLogerNeuf`, `LogicImmoNeuf`, `SeLogerConstruire`,
  `BureauxCommerces` ; exemple d'`url` : `https://www.seloger.com/idannonce=35635357`. Aucun
  `GET` ne la renvoie. `GET /classifieds/{id}` contient `data.metaData.portalWebKey` (« short id
  of the real estate classified on a public website. generated by the portal »). L'API
  statistiques renvoie `listingDetailPageUrl`, qui est la page **MySeLoger Pro**, pas l'annonce
  publique.
- **Modération** : aucun statut « en modération ». Ce qui s'en approche : `publicationState`
  (chaîne libre, exemple `BROADCAST`, valeurs possibles **non trouvées**) et `message` (« Error
  message in case of publishing issue », exemple « Price is too low ») dans le webhook d'URL.
  Le guide parle d'« Automated Quality Control: Listings are validated against platform
  standards at the point of ingestion » [UC-LIST] et, pour Belles Demeures, de « forbidden
  classifieds » à demander au service client. Délai de mise en ligne : **non trouvé** ; Apimo
  cite « synchronisation des annonces et correction des erreurs (15 minutes) » [APIMO].
- **Score qualité (LQS)** sur 100, par webhook : `qualityScore`, `hints[] { action,
  potentialGain, actionParams }`, actions `ADD_PHOTOS`, `ADD_FIELD`, `ADD_VIRTUAL_TOUR`,
  `ADD_DESCRIPTION`, `SHOW_ADDRESS`. Lecture de la plaquette : moins de 50 « à compléter »,
  50 à 79 « à améliorer », 80 et plus « à optimiser ».
- **Concurrence** : `ETag` sur le `GET`, `If-Match` sur le `PUT`, `412 Precondition Failed`.

---

## 5. Statistiques d'annonces — « Supply Statistics » 1.3.0 [STATS-SPEC]

Base : `https://api.seloger.com/supply-statistics/v1`. Deux endpoints, tous deux en `POST` :

| Chemin | Entrée |
|---|---|
| `POST /statistics/classifieds` | `classifiedIds[]` (1 à 50), références SeLoger au format `^([0-9]{2})([1-9A-NP-Z]{10})$`, ex. `12ABCDEFGHIJ` |
| `POST /statistics/offererEstateIds` | `offererEstateIds[]` (1 à 50), **vos** identifiants envoyés à la publication |

Corps commun : `startDate`, `endDate` (`AAAA-MM-JJ`, bornes incluses), `timeBucket` : `day`,
`week` (semaine ISO), `month`, `total` (défaut).

Mesures par période (`buckets[]`) :

| Champ | Définition |
|---|---|
| `cardView` | « Times the listing appeared in search results (list or map view). SeLoger only. » |
| `detailView` | « Times the detail page was opened by a unique seeker. » |
| `emailContacts` | « Emails received. » |
| `callContacts` | « Answered plus missed calls. » |
| `totalContacts` | `emailContacts + callContacts` |

Chaque élément porte aussi `classifiedId`, `listingDetailPageUrl` (page MySeLoger Pro, peut
être `null`) et, sur le second endpoint, `offererEstateId`.

- **Pas de favoris, pas de clics sur le téléphone, pas de partages, pas d'« attractivité », pas
  de position dans les résultats.** Le seul indicateur de qualité est le score qualité du §4.
- Fenêtre : 90 jours glissants au plus ; `endDate` jamais dans le futur ; sinon `400`.
- Fraîcheur : « Statistics for the previous day land around 07:00-08:00 CET, so a window ending
  today may be incomplete. »
- Granularité la plus fine : le jour. En `day`, un jour sans activité est absent (pas de zéro) ;
  `week`, `month`, `total` existent toujours.
- Les statistiques restent disponibles pour une annonce désactivée.
- Une annonce qui n'appartient pas à l'agence du jeton est omise, pas refusée. Une annonce tout
  juste publiée « may take a few minutes to resolve ».
- La référence SeLoger (12 caractères) **n'est pas** l'UUID rendu par l'API annonces : le plus
  simple est `POST /statistics/offererEstateIds`. Un même `offererEstateId` utilisé pour une
  vente et une location rend deux éléments.
- Bac à sable : « generated data, any well-formed listing reference is accepted ».
- Quels portails sont comptés hors SeLoger : la spec dit seulement « SeLoger only » pour
  `cardView` ; pour le reste **non trouvé**.

---

## 6. Contacts acquéreurs — « Seeker Leads » 1.5.1 [LEADS-SPEC, LEADS-WEBHOOK]

Base : `https://api.seloger.com/seeker-leads/v1`. Scope de délégation : `sklh:*`.

| Méthode et chemin | Rôle |
|---|---|
| `GET /leads` | Relève par fenêtre : `minDate`, `maxDate` obligatoires (secondes Unix, **7 jours au plus**), `limit` (100 au plus, défaut 100), `start` (leadId après lequel reprendre). Réponses `200` / `206` ; `metadata.count`, `links.next`, `items[]` |
| `GET /leads/{leadId}` | Un contact, coordonnées comprises |
| `POST /leads` | Créer un contact (« Creates a new lead ») — sans objet pour une agence |
| `POST /webhook/subscriptions` | S'abonner : `{ "url", "apiKey", "status": "ACTIVE" \| "INACTIVE" }` |
| `GET /webhook/subscriptions` | Lister ses abonnements |
| `PUT /webhook/subscriptions/{id}` | Changer la clé ou le statut |
| `DELETE /webhook/subscriptions/{id}` | Supprimer |
| `GET /webhook/subscriptions/{id}/audit` | Dernières livraisons (`limit` 10 par défaut, 100 au plus), statut `PENDING` / `SUCCEEDED` / `FAILED` |

**Webhook ou relève : les deux.** Le webhook n'apporte pas le contact, il l'annonce :

1. SeLoger fait `POST <votre url>` avec l'en-tête `x-api-key: <apiKey que vous avez choisie>` et
   le corps `{ eventId, leadId, customerId, ingestionDate (ISO 8601), leadCategory,
   offererEstateId? }`.
2. Vous répondez `2xx` (30 secondes au plus), puis vous appelez `GET /leads/{leadId}`.

Règles de livraison : 3 tentatives au plus, à environ une minute d'écart, puis abandon (le
contact reste lisible par `GET /leads`) ; livraison « at least once » → dédoublonner sur
`eventId`, traiter de façon idempotente sur `leadId` ; pas d'ordre garanti ; pas de signature
ni de liste d'adresses IP (« our egress addresses are not stable ») ; HTTPS obligatoire ;
accepter les champs inconnus.

Quatre catégories (`metadata.leadCategory`) :

| Catégorie | Contenu |
|---|---|
| `CLASSIFIED` | `contactRequest` + `property { classifiedId, offererEstateId, offererMarketingKey }` (+ `projectId…` pour un lot de programme neuf) |
| `CALL_TRACKING` | `callDetails { seekerPhoneNumber (non garanti), isVoiceMail, duration (s), status ANSWERED/MISSED }` + `property` |
| `AGENCY` | `contactRequest`, `metadata.seekerIntention` : `SELL`, `BUY`, `RENT`, `MANAGE`, `ASK_A_QUESTION` |
| `PROPERTY_SEARCH` | `contactRequest` + critères (`estateType[]`, `rooms`, `spaces`, `budget`, `geo`) + `distributionType[]` |

`contactRequest` : `firstName`, `lastName` (100 car.), `gender`, `email`, `language`,
`phoneNumbers[] { type MOBILE/LANDLINE, number, verified }`, `message`, `isOwner`.

`metadata` commun : `leadId`, `ingestionDate` (secondes Unix — alors que la notification le
donne en ISO 8601), `portal` (`SLG-FRA` SeLoger, `BCM-FRA` Bureaux et Commerces, `BDS-FRA`
Belles Demeures, `LIM-FRA` Logic-Immo, `LUX-FRA`, `SLN-FRA`, `SLC-FRA`, `LIN-FRA`, `LIC-FRA`,
`SIG-FRA`, `YSQ-FRA`), `TTL`.

- Conservation : 3 ans, puis `403`. Droit à l'effacement : les champs personnels deviennent
  `null`, `phoneNumbers` devient `[]`.
- `404` sur un contact d'une autre agence que celle du jeton, exprès.
- Le `classifiedId` d'un contact est la référence SeLoger à 12 caractères (ex. `26KDZ3KLTQBP`),
  pas l'UUID de l'API annonces : rapprocher par `offererEstateId`.
- Bac à sable : mêmes modèles, données personnelles synthétiques.
- Contact : `leads-api@aviv-group.com`.

---

## 7. Limites de débit, environnements, versions

**Limites de débit**

- API contacts : « limit calls to this endpoint to a maximum of 10 concurrent requests every
  200 milliseconds » (`GET /leads`, `GET /leads/{leadId}`, `POST /webhook/subscriptions`).
- API annonces, statistiques, réseau, estimation : **aucun chiffre publié**. Le guide dit
  seulement que la passerelle limite le trafic et « guarantees that your application gets the
  bandwidth and performance promised in your partnership tier » [GUIDES]. Aucun code `429`
  n'est décrit dans les spécifications.
- Bornes par appel : 50 identifiants (statistiques), 250 annonces par page par défaut
  (`GET /classifieds`), 100 contacts par page, fenêtre de 7 jours (contacts) et de 90 jours
  (statistiques).

**Environnements** : production `https://api.seloger.com/<api>/<version>`, bac à sable
`https://api.seloger.com/sandbox/<api>/<version>`. Mêmes identifiants, mêmes agences et mêmes
délégations ; seule l'audience change. Le bac à sable de l'estimation ne couvre que Montpellier
pour la France. Le témoignage Apimo parle d'« un environnement de test en Mock ».

**Versions** : annonces 4.0.7 (le journal intégré mentionne des évolutions « v4.1 » datées des
21/05, 02/09 et 17/09/2026 ; v4 du 05/11/2025) ; contacts 1.5.1 ; statistiques 1.3.0 (page mise
à jour le 30/11/2026) ; réseau 1.0.4 ; estimation 1.30.5. La version majeure est dans le
chemin ; les ajouts de champs, de paramètres facultatifs et d'endpoints sont des évolutions
mineures, sans préavis particulier. Les changements cassants sont annoncés « months before »,
l'ancienne et la nouvelle version coexistant jusqu'à une date de dépréciation [GUIDES, FAQ]. La
v3 est en cours de retrait, client par client [CAAS-V3V4].

**Support** : en développement et en test, l'équipe Connect ; en production, un ticket
[GUIDES, FAQ]. Adresse : partners@groupeseloger.com, en donnant l'organisation, l'environnement,
l'API et le code d'erreur [SUPPORT].

**Autres API, pour mémoire** : « Network Management » sert aux réseaux et franchises (fiches
d'agences, équipes, horaires ; jeton lié à un `network_id`) — sans objet pour une agence seule.
« Property Valuation » n'estime que des appartements et des maisons (`/apartment/sell`,
`/house/sell`, `/apartment/rent`, `/house/rent`) : ni immeuble, ni local commercial.

---

## 8. Ce qui peut bloquer une agence qui s'intègre seule

1. **Tout le parcours est écrit pour un éditeur de logiciel.** Le guide de délégation s'adresse
   aux « software partners » ; les schémas montrent trois acteurs (agent, « Software ABC
   (CRM) », SeLoger) ; la migration parle d'« Editors » ; le déploiement se compte en « RCUs »
   par vagues de 10, 30, 50. Une page dit pourtant « Whether you are a small agency or a
   large-scale enterprise » [guides/business-use-cases] et la spec « enables real estate
   agencies to send classifieds in real-time ». **Aucune phrase ne dit qu'une agence peut, ou
   ne peut pas, être son propre « logiciel »** : c'est la première question à poser à
   partners@groupeseloger.com.
2. **Accès sur dossier.** L'éligibilité est validée par SeLoger, critères non publiés ; l'accès
   à l'API annonces est « currently limited ».
3. **Pas de certification nommée, mais une recette obligatoire** : cas de test en bac à sable,
   revue avec leurs ingénieurs, « Go/No-Go », contrôle de la réutilisation du jeton
   (« prerequisite for production access »), puis pilote.
4. **Il faut un `software_client_id`** pour la délégation, et le modèle impose de se nommer
   comme logiciel : `metaData.source.sourceSystem`, `sourceSystemVersion`, et le `User-Agent`
   `<crm-software-name>/<version>`.
5. **L'agence doit déjà être cliente MySeLoger Pro**, avec une offre qui couvre le portail visé
   et des quotas disponibles ; l'API n'ouvre aucun droit de diffusion. Pour `BUCOM` (Bureaux &
   Commerces) et `BD`, l'offre doit le permettre. Prix des offres : non trouvé.
6. **Trois réglages restent hors API** : l'affichage de l'adresse (MySeLoger Pro), la
   délégation (compte principal), les contacts par défaut du profil.
7. **Des réponses manquent pour le métier visé** : le sous-type qui classe en « Immeuble », la
   déclaration de murs commerciaux vendus sans le fonds, le prix affiché (honoraires inclus ou
   non), les mentions légales exigées, les limites des photos et des textes, le numéro de
   téléphone affiché. À obtenir de SeLoger avant de coder le mapping.
8. **Les photos doivent être publiques** : SeLoger les télécharge par URL (256 caractères au
   plus). Un lien signé qui expire ou une URL longue ne passe pas.
9. **Deux webhooks à héberger** (annonces et contacts), en HTTPS public ; celui des annonces
   n'a pas de mécanisme d'authentification documenté.
10. **Durée** : deux témoignages d'éditeurs parlent de mois, pas de semaines.

---

## 9. Ce qui n'a pas pu être lu ou vérifié

- **Aucun appel d'API** : pas d'identifiants. Rien de ce document n'est confirmé par un essai en
  bac à sable ; les fragilités signalées (`brokerageFee.amount`, `mapdisplayprecision`,
  `specific.gsl.contact.*`) sont des lectures de schéma.
- **Page d'état** `/support/status-page` : rendue par JavaScript, contenu non lu.
- **`https://www.developers.seloger.com/apis.md`** : bloqué par un contrôle anti-robot (403) ;
  la même page a été lue sur l'hôte Kong. Les autres pages ont été lues sur l'un ou l'autre.
- **Pages « operations » rendues** (`…/operations/createClassified` etc.) : non ouvertes ; la
  spécification OpenAPI qu'elles affichent a été lue en entier à la place.
- **Captures d'écran des erreurs de délégation** (4 images) : non regardées ; le texte qui les
  accompagne a été lu.
- **Témoignages Apimo et Orisha, plaquettes webhook, schémas de délégation** : ce sont des
  images, lues à l'œil ; une erreur de lecture d'un chiffre reste possible.
- **API allemandes** (Immowelt) : non lues.
- **Schéma d'annonce** : lu en entier pour les sections localisation, prix, surfaces, état,
  énergie (France), structure, textes, gestion, spécificités France, métadonnées, contact,
  liens, médias ; les équipements (`data.features`, environ 150 champs) n'ont été que parcourus,
  et les blocs propres à l'Allemagne, la Belgique et l'Autriche écartés.
- **Non trouvé dans la doc**, rappel : critères d'éligibilité, contrat et tarif, délais ; scope
  de l'API statistiques ; correspondance des types avec les catégories françaises ; règle du
  prix affiché ; mentions légales exigées ; longueurs de texte ; formats, poids et nombre de
  photos ; téléphone affiché ; authentification et reprises du webhook annonces ; valeurs de
  `publicationState` ; délai de mise en ligne ; limites de débit hors API contacts.
