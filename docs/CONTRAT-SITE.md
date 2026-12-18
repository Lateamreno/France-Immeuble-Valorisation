# Contrat entre le BO et le site France Immeuble

> Validé par MAV le 21/10/26. Ce document fait foi entre la session du BO
> (dépôt `France-Immeuble-Valorisation`) et celle du site (dépôt
> `france-immeuble-refonte-site-`). Il remplace `PROMPT-BO-DIFFUSION-ET-LEADS.md`
> et `PROMPT-BO-RECIT-VENTE.md` du dépôt du site là où ils divergent.
> Une modification se décide avec MAV et s'écrit ici d'abord.

---

## 1. Le principe

- **Le BO dépose, le site affiche.** Le BO écrit dans la base Supabase du site
  (projet « France Immeuble site », `omtkttpvfjsbnqsajcsp`) avec la clé secrète
  de ce projet. Le site ne détient **aucune** clé du BO, ni en lecture ni en
  écriture. Si quelqu'un aspire toute la base du site, il n'y trouve que ce qui
  est déjà affiché sur le site.
- **Le BO ne crée ni ne modifie aucune table du site.** Les migrations de la
  base du site vivent dans le dépôt du site, et seulement là.
- **Le sens inverse passe par une seule porte** : le site poste ses formulaires
  sur une adresse du BO qui ne sait qu'enregistrer. Elle ne rend jamais de
  données.
- **Le BO ne parle jamais directement au client.** Les échanges avec le client
  passent par le site.

## 2. Les variables

| Projet Vercel | Variable | Rôle |
|---|---|---|
| BO | `SITE_FI_SUPABASE_URL` | adresse de la base du site |
| BO | `SITE_FI_SUPABASE_SECRET_KEY` | clé secrète de la base du site |
| BO | `BO_LEAD_TOKEN` | jeton attendu sur l'adresse des formulaires |
| BO | `ANTHROPIC_API_KEY` | réécriture des récits de vente |
| Site | `SITE_SUPABASE_SECRET_KEY` | la clé du site lui-même (file d'attente des leads) |
| Site | `BO_LEAD_ENDPOINT` | `https://france-immeuble-valorisation.vercel.app/api/site/lead` |
| Site | `BO_LEAD_TOKEN` | même valeur que côté BO |

Aucune clé du BO (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` du BO) ne doit
jamais être posée dans le projet du site.

## 3. Les biens à vendre (`biens_a_vendre`)

### La décision de publier

- La mise en ligne est **toujours un geste de MAV ou d'un agent** dans le BO.
  Jamais automatique.
- Deux cases à l'étape de publication et dans le panneau de diffusion :
  **Plein Bail** et **Site France Immeuble**, cochées par défaut, chacune
  décochable seule. La case dit où, le bouton « Publier » dit quand.
  Décocher retire le bien de cette destination au dépôt suivant.
- Les blocages de publication valent pour les deux destinations : mandat signé
  et numéroté, mandat qui autorise la publication en ligne (article 6.4), prix,
  descriptif, photo, état locatif, agent en charge avec un portable.
- Chaque coche, décoche, publication, retrait est journalisé dans le BO avec
  l'agent aux commandes du poste et l'heure. Ce nom ne part jamais au site.

### Le cycle de vie

| Situation dans le BO | Plein Bail | Site |
|---|---|---|
| Mandat absent, non signé, refusant la publication en ligne, expiré ou annulé | rien ou retrait | rien ou suppression |
| Statut 5 (envoyé au fichier clients) | jamais | jamais ; compté dans l'off-market |
| Statut 6 ou 7, pas encore publié à la main | rien | rien ; compté dans l'off-market |
| Statut 6, publié | en ligne | `statut = 'en_vente'` |
| Statut 7, publié | sous offre | `statut = 'sous_offre'` |
| Statuts 8 à 10 (compromis programmé, sous compromis, acte programmé), **déjà publié** | retrait | `statut = 'sous_offre'` |
| Statuts 7 à 10, **jamais publié** | rien | rien : le bien reste off-market et n'apparaît qu'une fois vendu |
| Statut 11, vendu | vendu | suppression de `biens_a_vendre` ; tâche « Vente à publier » dans le BO |
| Statut 0, archivé, ou case décochée | retrait | suppression |

### Ce qui part

Exactement ce que reçoit Plein Bail, **sans adresse** : commune et département
seulement, comme sur Plein Bail. Titre, descriptif, ville, département sur deux
caractères (`"06"`, `"2A"`), type, surface, lots, année de construction, loyers
HC annuels, prix HAI, prix au m², DPE, travaux à prévoir, photos.

- Rendement et occupation **en pourcentage** : `8.98` et `100`, jamais
  `0.0898` et `1`.
- `publie_le` n'est posé qu'à la première publication ; `maj_le` à chaque dépôt.
- Photos copiées dans le coffre `biens` du site sous un nom neutre,
  `<id>-<n>.jpg` ; supprimées au retrait.
- `slug` : généré et figé par la base du site (`immeuble-de-rapport-<commune>-<dept>`,
  puis `-2`, `-3`…). **Le BO n'envoie jamais de slug** ; il lit celui que la
  base a posé (précisé le 21/10 au soir).

## 4. Les ventes (`ventes`)

- Clé : `_id` de `bo_vente`. Les 44 ventes historiques correspondent chacune à
  un immeuble au statut « 11 - VENDU » ; le BO les y rattache. Une vente nouvelle
  crée sa ligne `bo_vente` au moment où MAV la valide.
- **La rue s'affiche, sans le numéro** (« rue des Bas-Fossés »), dans une
  colonne `rue` à part. Jamais dans le titre, le chapô, la composition ou le
  récit, que le contrôle d'anonymat de la base du site continue de vérifier.
- Rien ne part dans `ventes` sans la validation de MAV : quand un bien passe au
  statut 11, le BO crée une tâche « Vente à publier », visible au tableau de
  bord, en rouge au-delà de sept jours. Pas d'e-mail de relance.
- File « Ventes passées à enrichir » pour les 44 ventes existantes, triée du
  dossier le plus complet au plus pauvre.

### Les faits

Pré-remplis par le BO depuis le dossier, corrigeables et effaçables par MAV.
Un champ vide ne part pas.

| Fait | Source dans le BO | Règle |
|---|---|---|
| Commune, département, arrondissement | adresse de l'immeuble | arrondissement à Paris, Lyon, Marseille seulement |
| Type | destinations des lots | Immeuble de rapport, mixte ou de bureaux |
| Lots, composition | état locatif | |
| Surface | somme des lots, caves et parkings exclus | **exacte**, en m² (`surface`) ; la tranche `surface_min`/`surface_max` n'est plus remplie quand la surface l'est. Revirement de MAV du 21/10 au soir, côté site |
| Époque | année de construction | « Années 1930 » |
| DPE, occupation | fiche, état locatif | occupation en % |
| Rendement | loyers HC annuels sur le prix de l'acte | en %, entre 1 et 40 |
| Profil du vendeur | propriétaires du bien | un : Particulier ; plusieurs : Indivision ; société détentrice : Société |
| Profil de l'acquéreur | cible de la recherche de l'acquéreur | à choisir à la main si elle manque |
| Commercialisation | publication Plein Bail ou site | off-market, diffusion ou mixte |
| Acquéreurs sollicités, visites, offres | propositions, visites, offres du dossier | comptes |
| Délai | signature du mandat jusqu'au compromis | en semaines |
| Loyer potentiel | loyer annuel max de la fiche (`fin_loyers_an_max`) | en €/an, HC, tout loué |
| Délai jusqu'à l'offre | premier envoi du dossier (propositions A/B/C/D ou annonce) jusqu'à la date de l'offre « Vendu » | en jours ; **0** quand l'offre précède l'envoi ou que l'envoi n'est pas daté (MAV, 21/10) |
| Écart avec l'estimation | (**meilleure offre reçue**, retenue ou non, − estimation) ÷ estimation, honoraires inclus des deux côtés (MAV, 21/10) ; estimation = la dernière **envoyée** au propriétaire avant le mandat (ou avant l'offre si elle est arrivée plus tôt), datée par sa date d'envoi | en % ; **validé par MAV le 21/10** : affichable, et citable dans le récit |
| Prix, date, photo | la vente | photo sous un nom neutre |

### Le récit

1. Le BO propose un texte construit par un **gabarit** écrit une fois : des blocs
   (titre, chapô, ouverture, le bien, la commune, la commercialisation,
   l'acquéreur, ce que la vente enseigne), chacun en plusieurs variantes, choisies
   selon les faits et l'identifiant de la vente. Un bloc sans faits disparaît.
2. Le bouton « Proposer une réécriture » envoie **les seuls faits de l'écran**
   (jamais la fiche, l'adresse ou un nom) à l'API Anthropic, qui réécrit le texte.
3. MAV corrige et valide. `recit_valide_le` est posé à la validation ; la base du
   site refuse un récit sans cette date.

**Le ton** : naturel et descriptif, celui d'un agent qui raconte une vente.
Phrases courtes, pas de superlatif creux, pas de formule publicitaire, **pas de
tiret long à la place d'une virgule, pas de tournure du type « pour ceci, jamais
cela »**, rien qui sonne écrit par une IA.

**Le fond** : aucun fait inventé, aucun nom de personne ou de société, aucune
rue ni code postal dans le texte, aucun motif personnel de vente, aucun prix de
mandat ni écart de négociation. L'écart entre la meilleure offre et
l'estimation peut être cité (validé le 21/10). Moins de six faits
renseignés : pas de récit, seulement « Publier sans récit » ou « Ne pas publier ».

**Le contrôle d'anonymat**, avant « Valider et publier » : bloque un nom de voie,
un code postal suivi d'une commune, le nom d'une personne ou d'une société du
dossier, une mention « [à vérifier] ». Un refus de la base du site s'affiche à
l'écran, jamais en silence.

## 5. L'off-market (`offmarket`)

- Table créée par le site : `commune text`, `dept text`, `arrondissement text`
  (null hors Paris, Lyon, Marseille), `nombre integer`, `maj_le timestamptz`.
  Lecture publique, écriture par la clé secrète seulement.
- Le BO la **remplace en entier deux fois par jour, à 9 h et à 19 h** (heure de
  Paris), d'un seul geste par `POST /rest/v1/rpc/remplacer_offmarket`
  `{"lignes":[…]}` : la page ne s'affiche jamais vide pendant le dépôt, et une
  ligne invalide n'efface rien. Tant que la fonction manque (404), l'ancien
  chemin (effacer puis insérer). Au 21/10 au soir, elle est écrite dans la
  migration 0004 du site mais **pas posée** dans sa base.
- Compte comme off-market : un bien au statut 5, 6 ou 7, avec un mandat signé et
  en cours qui ne refuse pas la publication en ligne, et qui n'est en ligne ni sur
  Plein Bail ni sur le site.
- Ne part que la commune et le nombre : ni type, ni lots, ni prix.
- Le site affiche « N immeubles actuellement off-market » et une carte par
  commune, à la place des cartes d'exemple.

## 6. Les formulaires du site vers le BO

`POST BO_LEAD_ENDPOINT`, en-tête `Authorization: Bearer BO_LEAD_TOKEN`, corps
JSON. Réponse `200` : enregistré. Tout autre code : à réessayer (file
`leads_outbox` côté site). Idempotent sur `ref` : un réessai ne crée jamais de
doublon. Débit limité. Aucun e-mail ne part automatiquement vers le visiteur.

Livré le 21/10 au soir (lot 3) : `BO_LEAD_ENDPOINT` =
`https://france-immeuble-valorisation.vercel.app/api/site/lead`.
- `200 {"ok":true,"deja":false|true,"id":…}` : enregistré, ou déjà enregistré
  (réessai). Le site efface le lead de sa file.
- `422` : formulaire illisible (pas de `ref` UUID, type inconnu, ni ville ni
  code postal pour une estimation, ni e-mail ni téléphone ailleurs). Le
  renvoyer tel quel ne servira à rien ; le site peut le garder pour un humain.
- `401` jeton refusé, `429` trop d'envois, `500`/`503` : passager, à réessayer.
- Un formulaire dont la fiche a été supprimée dans le BO répond `200` « déjà »
  et ne la recrée pas.

| Formulaire | Ce que crée le BO | Source |
|---|---|---|
| Vendre / Estimer (`type: "estimation"`, `etat: "principal"` puis `"complement"`, `formulaire: "vendre"` ou `"estimer"`) | un immeuble au statut « 1 - FORMULAIRE », avec son propriétaire, **sous la même vignette** que les anciens formulaires au tableau de bord ; le complément complète la même fiche | « Site - Formulaire Vendre » ou « Site - Formulaire estimer » |
| Recherche (`type: "recherche_acquereur"`) | le contact, retrouvé par e-mail ou créé avec la **note D**, et une recherche par élément du tableau `recherches` | « Site - Formulaire recherche » |
| Contact depuis une fiche à vendre (`type: "contact"`, `bien`, `bienTitre`) | le contact (note D s'il est nouveau), sa **recherche** déduite du bien (département, 70 à 130 % du prix, destinations des lots ; gardée si le contact cherche déjà dans ce département) et une **demande de dossier** dans Questions, rattachée au bien et à son agent. L'envoi du dossier crée la proposition, rattachée à cette recherche (MAV, 21/10) | « Site - Fiche à vendre » |
| Message de contact (`type: "contact"` sans `bien`, avec `projet`) | une question dans « Formulaire site » ; le contact est créé acquéreur (note D) si le projet est « acheter », vendeur si c'est « vendre ». Ce n'est pas une demande de dossier. La suite (recherche ou estimation) s'y rattache par `refContact`, voir §16 | « Site - Formulaire Contact » |

### Les champs

- **Vendre / Estimer** : `numero`, `rue`, `codePostal`, `ville` ; `prenom`,
  `nom`, `email`, `telephone` ; `surface`, `loyerAnnuel` ; `lotsHabitation`,
  `lotsCommerces`, `lotsBureaux`, `lotsActivite` ; `occupation` parmi
  « Entièrement loué », « Partiellement loué », « Libre » ; `travaux`,
  `echeance`, `valeurEstimee`, `message`.
  **Depuis le 02/12 (MAV)**, les nombres de lots et l'occupation préremplissent
  l'état locatif : une ligne provisoire par lot déclaré (Logement, Commerce,
  Bureau, Local d'activité), « Nu » ou « 3/6/9 » si l'immeuble est entièrement
  loué, « Vide » s'il est libre, « n.c. » s'il l'est partiellement ou si rien
  n'est dit — l'occupation de la fiche vaut alors 100 %, 0 % ou reste
  inconnue. Ni surface ni loyer inventés. Ces lignes (`site_formulaire`)
  cèdent la place à l'état locatif détaillé du §11.2, sauf si un agent les a
  retouchées (`lib/bo/lots-formulaire.ts`).
- **Recherche** : `prenom`, `nom`, `email`, `telephone`, et `recherches`, un
  tableau. Chaque recherche : `cible` parmi Investisseur, Marchand de biens,
  Patrimonial, Promoteur ; `departements` (codes) ; `villes` (facultatif) ;
  `prixMin`, `prixMax` en euros ; `rendementMin` en % ; `destinations` parmi
  Logement, Commerce, Bureau, Logistique, Hôtel, Parking ; `commentaire`.
- **Contact depuis une fiche** : `prenom`, `nom`, `email`, `telephone`,
  `message`, `bien` (l'`id` de `biens_a_vendre`), `bienTitre`.

### La demande de dossier

Le visiteur d'une fiche à vendre n'a pas le dossier. Sa demande arrive dans
l'écran Questions du BO, signalée au tableau de bord de l'agent du bien par un
compteur « Demandes de dossier ». La carte met en avant le numéro à appeler,
puis trois gestes : « J'ai appelé » (note dans l'historique du contact),
« Envoyer le dossier » (l'envoi de dossier existant, validé par l'agent),
« Refuser » (avec un motif). Côté site, le message de confirmation dit :
« Merci. L'agent en charge de ce bien vous appelle pour en parler avant de vous
envoyer le dossier. »

## 7. Ce qui ne traverse jamais

- Vers le site : numéro de rue, coordonnées GPS ; l'adresse
  des biens à vendre (même la rue) ; nom, coordonnées, société ou motif du
  vendeur ; nom de l'acquéreur, des locataires, du notaire ; numéro de mandat,
  honoraires internes, notes ; identifiant d'un contact du BO ; nom de l'agent
  qui a validé ; nom de fichier d'origine d'une photo. Seule exception : une
  offre transmise par l'agent à SON propriétaire (§12.1).
- Le **code postal** des biens à vendre traverse depuis le 02/11 (§14, demande
  du site relayée par MAV) : il situe la commune, jamais le bien.
- Vers le BO : rien d'autre que les formulaires.

## 8. Robustesse

- Upsert sur `id` partout : un dépôt rejoué ne duplique rien.
- Rapprochement chaque nuit : toute ligne de `biens_a_vendre` dont le bien n'est
  plus publiable est supprimée, et ses photos avec.
- **Retraits (demande du site du 11/12/26, Montereau et Melun).** Un bien sort
  de `biens_a_vendre` s'il est archivé (quel que soit le motif), au statut 0, 5
  ou 11, case du site décochée, ou si le mandat de vente en vigueur est annulé
  ou a passé sa date de fin (`date_fin` du mandat, `bo_mandat`) ; un
  renouvellement est un **nouveau mandat signé**, qui devient le mandat en
  vigueur (le plus récent par `date_effet`). Le retrait part avec l'écriture
  qui le provoque, et un passage de **chaque heure** rattrape ce qui n'écrit
  rien sur la fiche (mandat échu). Il ne touche que ce qui doit partir et
  s'arrête s'il retirerait plus de la moitié des annonces d'un coup.
- **Témoins** (table `chiffres`), écrits à la fin du rapprochement de 3 h :
  `annonces_rapprochees_le` (secondes depuis le 01/01/1970, UTC) et
  `annonces_en_ligne` (lignes restantes dans `biens_a_vendre`).
- Un dépôt refusé par la base du site est journalisé et visible dans le panneau
  de diffusion (« à republier », dernière erreur).
- Le site relit sa base toutes les 10 minutes.

## 9. Le compte client (lot 4, validé par MAV le 22/10)

Le compte vit sur le site, pour **tous** les clients : acquéreurs et
propriétaires ont le même compte, et une même personne peut être les deux.
Le BO reste la source des données et ne parle jamais directement au client.
**Il n'y a plus d'espace client dans le BO** (décision MAV du 22/10, pour
limiter les risques de fuite) : ni espace acquéreur, ni lien propriétaire. Les
agents voient depuis le BO exactement ce que voit chaque client (§9.6).

### 9.1 Le parcours

- **Création** proposée après le formulaire de recherche, après une demande de
  dossier, après une estimation, et par « Mon compte » dans l'en-tête.
  Facultative. Le site gère tout : e-mail, mot de passe, vérification de
  l'adresse, mot de passe oublié. Le BO ne voit jamais un mot de passe.
- **Rattachement** seulement après la vérification de l'adresse par le site :
  le site envoie `compte`, le BO retrouve le contact par l'e-mail (ou le crée,
  note D) et note la clé du compte sur la fiche. Sans vérification, taper
  l'e-mail d'un autre suffirait à voir ses propositions.
- **Fermeture** : le site envoie `compte_supprime` ; le BO efface tout ce qu'il
  avait déposé pour ce compte et retire la clé de la fiche. Le contact reste
  dans le BO ; une demande d'effacement complet arrive comme une question et
  MAV la traite à la main.
- **Aucun e-mail automatique** vers le client, ni du BO ni du site, à cause du
  compte. L'agent écrit quand il envoie un dossier ; le compte montre, il
  n'annonce rien.

### 9.2 Ce que voit l'acquéreur

- Ses recherches, modifiables. Une modification met à jour la recherche du BO
  directement, avec une ligne dans l'historique du contact.
- Les biens qu'on lui a proposés, **y compris off-market**, en carte réduite :
  commune, département, type, lots, prix, rendement, date. Ni adresse, ni
  photo d'un bien off-market, ni dossier PDF (il reste dans l'e-mail de
  l'agent). Le lien vers la fiche quand le bien est en ligne.
  Trois boutons : « Intéressé », « Demander une visite », « Pas pour moi ».
- Ses demandes de dossier et leur état (en attente, dossier envoyé, close).
- Les biens **en ligne** qui correspondent à ses recherches (calcul du site,
  sur `biens_a_vendre`).

### 9.3 Ce que voit le propriétaire

MAV : inciter les propriétaires à faire eux-mêmes leurs estimations, ce qui
amène des mandats.

- **« Estimer mon immeuble »** dans le compte : le formulaire d'estimation
  détaillé (adresse, lots par type, surfaces, loyers, occupation, travaux).
  Il part au BO comme une estimation (§6) portant la clé du compte, et
  apparaît dans le compte aussitôt, « en cours d'estimation ».
- **L'estimation** apparaît dans le compte quand l'agent l'a faite et l'a
  envoyée au propriétaire depuis le BO (statut « Envoyée ») : la valeur estimée,
  le prix au m², le rendement, la date. Jamais de chiffre calculé sans un humain (§7.1 du BO,
  « validation humaine avant tout envoi »).
- **Ses immeubles** confiés : l'étape (estimation, mandat signé, en
  commercialisation, sous offre, vendu), le prix affiché, et les compteurs de
  la commercialisation (acquéreurs sollicités, visites, offres). Jamais le nom
  d'un acquéreur ni le montant d'une offre.
- **Proposer son prix** : un montant et un mot, qui arrivent dans Questions,
  à l'agent du bien.

### 9.4 Du site vers le BO

Par l'adresse des formulaires (§6), même jeton, même file, même règle sans
doublon sur `ref`. Types ajoutés :

| Type | Champs |
|---|---|
| `compte` | `compte` (UUID du site), `email` (vérifié), `prenom`, `nom`, `telephone` |
| `recherche_compte` | `compte`, `cle` (UUID du site), `action` : `enregistrer` ou `supprimer`, puis les champs d'une recherche (§6) |
| `reponse` | `compte`, `proposition` (sa `cle`), `reponse` : `interesse`, `visite` ou `pas_pour_moi`, `message` |
| `prix_proprietaire` | `compte`, `bien` (sa `cle` dans `compte_biens`), `prix`, `message` |
| `compte_supprime` | `compte` |

Les types existants `estimation`, `recherche_acquereur` et `contact` acceptent
un champ `compte` facultatif : le BO rattache alors ce qu'il crée au compte.

### 9.5 Du BO vers le site

Tables créées par la session du site, lisibles par le seul titulaire du compte
(règle d'accès de la base, pas du code), écrites par la clé secrète du BO.
Clés neutres partout : `cle` est un UUID que le BO tire et garde sur sa fiche,
jamais un identifiant du BO.

| Table | Colonnes |
|---|---|
| `compte_recherches` | `compte`, `cle`, `cible`, `departements text[]`, `villes text[]`, `prix_min`, `prix_max`, `rendement_min`, `destinations text[]`, `commentaire`, `maj_le` |
| `compte_propositions` | `compte`, `cle`, `bien` (id de `biens_a_vendre` si en ligne, sinon null), `commune`, `dept`, `type`, `lots`, `prix`, `rendement`, `propose_le`, `reponse`, `repondu_le`, `etat` (`disponible`, `sous_offre`, `vendu`, `retire`), `maj_le` |
| `compte_demandes` | `compte`, `cle`, `bien`, `titre`, `etat` (`en_attente`, `dossier_envoye`, `close`), `demande_le`, `maj_le` |
| `compte_biens` | `compte`, `cle`, `commune`, `dept`, `type`, `lots`, `etape`, `prix`, `sollicites`, `visites`, `offres`, `bien` (id de `biens_a_vendre` si en ligne), `maj_le` |
| `compte_estimations` | `compte`, `cle`, `bien_cle`, `valeur`, `prix_m2`, `rendement`, `estimee_le` |

Clé primaire `(compte, cle)` partout. Dépôt au rattachement du compte, après
chaque proposition envoyée, chaque réponse, chaque estimation validée, chaque
changement d'étape d'un bien, et une reprise complète chaque nuit. Un
`compte_supprime` efface toutes les lignes du compte.

### 9.6 Ce que voient les agents

Sur la fiche contact du BO, un panneau « Son compte sur le site » montre ce
que le client voit, lu dans les tables ci-dessus : mêmes lignes, mêmes
champs. Les réponses, demandes de visite et prix proposés arrivent dans
Questions, à l'agent du bien, avec le compteur du tableau de bord.

### 9.7 Ce qui disparaît du BO

L'espace client et le lien propriétaire du BO sont fermés : pages retirées,
fonctions `ec_*` retirées à la clé publique. Au 22/10, un seul compte y était
ouvert, aucun lien propriétaire. Les dépôts de pièces par le propriétaire ne
sont pas repris en lot 4 : c'est le lot 5 (§10).

## 10. Les pièces du propriétaire (lot 5, lancé par MAV le 22/10)

Le propriétaire dépose depuis son compte les pièces qu'on lui demande, sur
chacun de ses immeubles. Elles arrivent au **coffre de l'immeuble** dans le BO,
comme un document déposé par un agent. **Le site n'en garde aucune copie** :
une fuite de sa base ou de son stockage n'expose ni un titre de propriété, ni
un bail, ni un avis de taxe foncière.

### 10.1 Le parcours

1. Dans le compte, sur un immeuble de `compte_biens`, le propriétaire choisit
   une catégorie (§10.2) et un fichier.
2. Le site pose le fichier dans son seau **privé** `depots-proprietaires`, au
   chemin `<compte>/<uuid>-<nom du fichier>` — toujours sous la clé du compte.
3. Le site envoie le type `document` sur l'adresse des formulaires (§6), avec
   le même jeton et la même file d'attente.
4. Le BO vérifie que l'immeuble appartient bien au contact de ce compte, lit
   le fichier dans le seau, le range au coffre, ajoute une ligne au suivi de
   l'immeuble pour l'agent, **puis efface le fichier du seau du site**.
5. Le BO redépose le compte : la pièce apparaît dans `compte_documents`,
   « déposée le … ».

Tant que le BO n'a pas répondu 200, le fichier reste dans le seau et le site
réessaie. Un fichier refusé (422) est à effacer par le site, avec un message
au propriétaire.

### 10.2 Les catégories

| Clé | Ce qu'on demande |
|---|---|
| `titre` | Titre de propriété — l'acte notarié d'acquisition |
| `baux` | Baux en cours — un fichier par bail, ou un seul pour tous |
| `diagnostics` | Diagnostics — DPE, amiante, plomb, électricité, gaz, même anciens |
| `taxe` | Taxe foncière — le dernier avis |
| `charges` | Charges et travaux — appels de charges, devis, factures récentes |
| `autre` | Autre pièce |

Formats acceptés : PDF, JPEG, PNG, WebP, HEIC, Word, Excel, OpenDocument.
25 Mo au plus par fichier.

### 10.3 Du site vers le BO

| Type | Champs |
|---|---|
| `document` | `compte`, `bien` (sa `cle` dans `compte_biens`), `categorie` (§10.2), `chemin` (dans `depots-proprietaires`, commençant par `<compte>/`), `nom` (nom d'origine du fichier) |

Réponses : 200 rangé (ou déjà rangé : le BO retente alors l'effacement) ;
422 bien d'un autre compte, catégorie inconnue, chemin hors du dossier du
compte, format refusé, fichier vide ou trop lourd ; 500 fichier introuvable
ou site injoignable, à réessayer.

### 10.4 Du BO vers le site

| Table | Colonnes |
|---|---|
| `compte_documents` | `compte`, `cle`, `bien_cle`, `categorie`, `nom`, `recu_le` |

Clé primaire `(compte, cle)`, mêmes règles d'accès que les tables du §9.5.
Seules les pièces déposées **par ce compte** y figurent : ni les documents de
l'agence, ni ce qu'aurait déposé un co-indivisaire depuis son propre compte.

### 10.5 Côté site, à créer

- le seau privé `depots-proprietaires` : aucune lecture publique, écriture
  par la route du site seulement, sous `<compte>/` ;
- la table `compte_documents` ;
- dans le compte, sur chaque immeuble : la liste du §10.2, un bouton
  « Déposer » par catégorie, et les pièces déjà reçues avec leur date.


## 11. Tout ce que le client saisit entre au BO (règle du 30/10)

Demandée par la session du site et validée par MAV le 30/10, après qu'un état
locatif saisi par un vendeur est arrivé par e-mail mais pas dans le BO.

### 11.1 Ce que veulent dire les réponses

- **200** : l'envoi est **enregistré** dans le BO (ou l'était déjà). Jamais
  avant : le BO relit en base ce qu'il vient d'écrire.
- **503** : pas encore rangeable — un envoi que le BO ne sait pas encore lire
  (type ou `etat` inconnus), ou arrivé avant celui dont il dépend (le dossier
  avant le formulaire, une action de compte avant le rattachement `compte`).
  Le site le garde dans sa file et le réessaie.
- **422** : illisible tel quel (champ obligatoire absent, valeur refusée) :
  inutile de le renvoyer sans le corriger.
- **500** : erreur passagère, à réessayer.

Le BO limite le débit : 30 envois par minute et par adresse, 120 par minute en
tout, 3 000 par jour (**429** au-delà).

### 11.2 `estimation`, état `dossier` : l'état locatif du vendeur

Même `ref` que l'estimation. Répète `prenom`, `nom`, `email`, `telephone`,
`numero`, `rue`, `codePostal`, `ville`, `formulaire`. Champs propres :
`taxeFonciere` (€/an), `teom` (€, part récupérée sur les locataires),
`commentaire`, `compte` (si connecté, adresse vérifiée), `lots[]` :
`{ numero, type, etat, surfaceCarrez, statut, bail, loyerMensuelHC, dpe }`.

Ce qu'en fait le BO :
- les lots deviennent les lots de l'immeuble né de la même `ref`, **sauf** si
  un agent en a déjà saisi : ils ne sont alors pas créés, et le détail part en
  clair dans les notes de l'immeuble pour que l'agent compare ;
- la taxe foncière devient la charge « Taxe Foncière » de l'immeuble, la TEOM
  en part récupérable — jamais par-dessus une taxe déjà saisie ;
- le commentaire et un résumé du dossier entrent dans les notes, en bloc daté
  signé CLIENT ;
- un renvoi du même dossier ne crée rien de plus (200, `deja: true`).

Correspondance des valeurs du site avec les listes du BO (`bo_lot`) :

| Site `type` | `Destination` | `Type_lot` |
|---|---|---|
| `habitation_t1` … `habitation_t4` | Logement | T1 … T4 |
| `habitation_t5plus` | Logement | T5 |
| `habitation_maison` | Logement | Maison |
| `habitation` | Logement | (vide) |
| `bureau` | Bureau | Bureaux |
| `commerce` | Commerce | Local commercial |
| `local_activite` | Logistique | Local d'activites |
| `parking` / `cave` | Parking / Cave | Parking / Cave (surface au sol) |
| `autre` | Annexe | Autre |

| Site `etat` | `Etat` du BO |
|---|---|
| `bon` | Bon etat |
| `moyen` | Etat d'usage |
| `rafraichissement` | Etat d'usage (+ « à rafraîchir » en commentaire) |
| `travaux` | Travaux |

| Site `statut` / `bail` | `Type_bail` du BO |
|---|---|
| `libre` | Vide |
| `nu_89` | Nu |
| `meuble`, `mobilite` | Meuble |
| `nu_48` | Loi 48 |
| `commercial_369` | 3/6/9 |
| `professionnel` | Professionnel |
| `derogatoire`, `precaire` | Précaire |
| `civil` | Civil |
| occupé sans bail, ou `autre` | Nu (logement) ou 3/6/9 (commerce, bureau, activité), « Type de bail non précisé » en commentaire |

`conge_en_cours` et `procedure` restent des lots occupés, avec la mention en
commentaire. `dpe` : A à G dans `Type_dpe`. `loyerMensuelHC` dans `loyer`
(€/mois HC). Listes complètes du BO : `lib/referentiels.ts` (`TYPES_LOT`,
`TYPES_BAIL`, `ETATS_LOT`, `TYPES_DPE`).

### 11.3 Plans et photos du dossier vendeur

Le type `document` du §10.3 accepte une seconde porte : `estimation` (l'UUID
de l'estimation) **à la place** de `bien`. `compte` est alors facultatif ; le
`chemin` doit commencer par `<compte>/` si le vendeur est connecté, sinon par
`<estimation>/`. Deux catégories de plus : `plans` et `photos`. Le circuit ne
change pas : la pièce est rangée au coffre de l'immeuble, puis effacée du seau
du site. 503 si l'estimation n'est pas encore arrivée ; 422 si son immeuble a
été supprimé dans le BO.

Décision de MAV le 30/10 : les **photos** (catégorie `photos`, format image)
vont directement dans l'onglet Photos de l'immeuble — redressées, réduites,
converties en JPEG, « à classer » et hors du dossier de vente tant que l'agent
ne les a pas regardées. Un PDF étiqueté `photos` reste une pièce du coffre.

## 12. Compte client V2 : offres et messages (MAV, 30/10)

Deux nouvelles tables à créer **côté site**, même forme que les tables
`compte_*` du §9 (clé `(compte, cle)`, lecture réservée au titulaire du
compte, écriture réservée à la clé secrète du BO), et un seau privé. Tant
qu'elles n'existent pas, le BO les saute sans erreur : rien à coordonner.

### 12.1 `compte_offres` — les offres reçues par un vendeur

Revirement assumé du §7 : **pour le propriétaire seulement**, et seulement
pour une offre que l'agent lui a **transmise** (bouton « Transmettre au
vendeur » de la fiche bien — validation humaine, rien ne part seul), le site
montre ce que l'agence lui enverrait de toute façon avec le document d'offre.
Un acquéreur ne voit toujours ni nom ni montant d'offre.

| Colonne | Type | Contenu |
|---|---|---|
| `compte`, `cle` | uuid | comme partout |
| `bien_cle` | uuid | l'immeuble, clé de `compte_biens` |
| `acquereur` | text | le nom porté sur l'offre (la société d'abord) |
| `recue_le` | date | date de l'offre |
| `valable_jours` | int, nullable | validité en jours, quand l'offre la dit ainsi |
| `valable_jusqu_au` | date, nullable | date limite (donnée, ou date + jours) |
| `prix_hai` | numeric | prix honoraires inclus |
| `net_vendeur` | numeric | net vendeur |
| `honoraires` | numeric | honoraires TTC |
| `statut` | text | `en_cours`, `contre_offre`, `acceptee`, `refusee`, `compromis`, `vendu` |
| `document` | text, nullable | chemin du PDF dans le seau `documents-clients` |
| `transmise_le` | date | le jour où l'agent l'a transmise |
| `maj_le` | timestamptz | dépôt |

**Seau `documents-clients`** (privé) : le BO y dépose le PDF de l'offre sous
`<compte>/offres/<cle>.pdf`, une fois. Le site le sert au titulaire du compte
par un lien signé de courte durée, jamais par une adresse publique. Si l'agent
retire l'offre, la ligne disparaît au dépôt suivant ; le site peut effacer le
fichier orphelin.

### 12.2 `compte_messages` — la messagerie agent ↔ client

| Colonne | Type | Contenu |
|---|---|---|
| `compte`, `cle` | uuid | comme partout |
| `conversation` | uuid | la conversation, telle que le site l'a créée (ou le BO, si l'agent en ouvre une) |
| `titre` | text, nullable | le titre de la conversation, répété sur chaque ligne |
| `bien_cle` | uuid, nullable | l'immeuble du propriétaire concerné, s'il y en a un |
| `pieces` | text[] | noms des pièces jointes du message (rangées au BO, pas renvoyées) |
| `de` | text | `client` ou `agent` |
| `auteur` | text, nullable | prénom et nom de l'agent (null pour le client) |
| `texte` | text | 5 000 caractères au plus |
| `envoye_le` | timestamptz | |
| `maj_le` | timestamptz | dépôt |

Le fil complet est déposé, messages du client compris : c'est la source
qui fait foi. Le site peut afficher un message du client « en cours d'envoi »
tant qu'il n'est pas revenu dans la table. **Prévenir le client** d'une
réponse (e-mail « Vous avez un nouveau message ») est l'affaire du site, qui
voit arriver la ligne `de = 'agent'` ; le BO n'écrit pas au client.

### 12.3 Type `message` (site → BO)

```json
{ "type": "message", "ref": "<uuid>", "compte": "<uuid>",
  "conversation": "<uuid>", "titre": "Relevé de charges",
  "texte": "…", "bien": "<cle de compte_biens, facultatif>",
  "proposition": "<cle de compte_propositions, facultatif>",
  "pieces": [{ "chemin": "<compte>/<fichier>", "nom": "releve.pdf" }] }
```

Plusieurs conversations par client : `conversation` est l'UUID que le site
tire à la création (sans lui, le message ouvre une conversation dont la clé
est sa `ref`). `titre` n'est utile que sur le premier message. Pièces jointes :
cinq au plus, 25 Mo chacune, mêmes formats et même seau que le §10 (chemin
sous `<compte>/`) ; le BO les range (au coffre de l'immeuble s'il y en a un)
puis les efface du seau. L'e-mail « avec l'historique » envoyé au client et à
l'agence part du site, comme vous l'avez prévu.

`bien` ou `proposition` dit de quel bien parle le client ; le BO vérifie qu'il
est bien à lui (422 sinon). 503 tant que le compte n'est pas rattaché. Côté BO
le message entre au suivi du contact, dans les notes de l'immeuble (pour un
propriétaire) et dans les Questions de l'agent jusqu'à sa réponse.


### 12.4 `compte_agent` — l'agent attitré et « appelé » (point 4 du 30/10)

Une ligne par compte. `appele` est vrai dès qu'un agent a appelé le client
(sa fiche n'est plus notée D et un agent la suit) : c'est lui qui ouvre les
biens off-market. **La lettre ne part jamais.** Tant que `appele` est faux,
les champs de l'agent sont nuls.

| Colonne | Type | Contenu |
|---|---|---|
| `compte`, `cle` | uuid | comme partout |
| `appele` | bool | |
| `agent_nom`, `agent_poste` | text, nullable | |
| `agent_tel` | text, nullable | sa ligne directe (portable) |
| `agent_email` | text, nullable | |
| `agent_photo` | text, nullable | adresse https de sa photo, quand la fiche agent en a une |
| `maj_le` | timestamptz | dépôt |

## 13. Les envois du compte v2 : rendez-vous, offre, profil (lus depuis le 30/10)

Un type que le BO ne lit pas encore reçoit **503** (règle du §11.1), jamais
422 : le site le garde en file. Ces trois-là sont lus ; `bienTitre`, ajouté
par le site pour la lisibilité, est ignoré.

```json
{ "type": "rendez_vous", "ref": "<uuid>", "compte": "<uuid>",
  "date": "2026-11-04", "creneau": "matin | apres_midi | soir | 14:30",
  "objet": "visite | estimation | signature | autre", "texte": "…",
  "bien": "<cle de compte_biens, facultatif>",
  "proposition": "<cle de compte_propositions, facultatif>" }
```
Une demande : elle entre dans les Questions (« Demande de rendez-vous ») avec
deux boutons, Confirmer et Annuler ; la réponse revient par le dépôt
(`compte_rendez_vous`, §13.1). 422 si la date n'est pas `AAAA-MM-JJ` ou le
créneau illisible.

```json
{ "type": "offre_acquereur", "ref": "<uuid>", "compte": "<uuid>",
  "proposition": "<cle de compte_propositions>",
  "montant": 480000, "conditions": "Sous condition suspensive de prêt…",
  "financement": "comptant | pret | mixte", "apport": 120000,
  "validite_jours": 10,
  "pieces": [{ "chemin": "<compte>/offre.pdf", "nom": "offre.pdf" }] }
```
Le bien est désigné par la proposition (un acquéreur ne connaît pas
l'immeuble autrement). Le BO crée l'offre « En cours » sur la fiche, rattachée
à l'acquéreur (qui passe en B), avec la première pièce PDF comme document
d'offre ; `montant` est le prix offert honoraires inclus, net vendeur et
honoraires sont répartis au prorata du prix affiché et l'agent les vérifie.
L'agent est prévenu dans les Questions. Le vendeur ne la voit que si l'agent
la lui transmet (§12.1).

```json
{ "type": "profil_investisseur", "ref": "<uuid>", "compte": "<uuid>",
  "achat_en": "nom_propre | societe", "societe": "SCI Exemple", "siren": "123456789",
  "immeubles_detenus": 3, "budget": 1500000, "apport": 300000,
  "financement": "comptant | pret | mixte", "presentation": "…",
  "pieces": [{ "chemin": "<compte>/presentation.pdf", "nom": "presentation.pdf" }] }
```
Rangé sur la fiche contact (l'agent le lit dans « Son compte sur le site ») ;
un nouvel envoi remplace le précédent, l'historique garde la trace de chaque
envoi.

**Demande d'appel.** Un `message` dont le titre est « Demande d'appel » devient
une question de nature « appel », **en tête des Questions** tant qu'elle est
ouverte. Le geste « J'ai appelé » sort le contact du D (en C), lui donne
l'agent qui a appelé s'il n'en avait pas, et redépose son compte :
`compte_agent.appele` passe à vrai avec les champs de l'agent.

### 13.1 Les projections v2 bis (feu vert du BO, 30/10)

Même forme que les autres `compte_*` : clé `(compte, cle)`, lecture par le
seul titulaire, écriture par le BO. Les PDF vont dans `documents-clients`,
sous `<compte>/…` ; le site les sert après avoir vérifié la ligne et le
préfixe, comme vous l'avez prévu.

| Table | Colonnes déposées |
|---|---|
| `compte_biens` (ajout) | `mandat_le`, `offre_acceptee_le`, `compromis_le`, `acte_le` (date, nullables) — §13.2 ter |
| `compte_rendez_vous` | `date` (date), `creneau` (text), `objet` (text), `etat` (`demande` / `confirme` / `annule`), `bien_cle` (uuid, nullable : seulement pour un immeuble du propriétaire), `maj_le` |
| `compte_mandats` | `bien_cle`, `etat` (`envoye` / `signe`), `signe_le` (date, nullable), `document` (text, nullable : `<compte>/mandats/<cle>.pdf`), `maj_le` |
| `compte_visites` | `bien_cle`, `visite_le` (date), `etat` (`confirmee` / `effectuee`), `retour` (text, nullable), `interet` (`faible` / `moyen` / `fort`, nullable), `maj_le` |
| `compte_dossiers_bien` | `proposition` (uuid : la `cle` de `compte_propositions`), `nom`, `categorie` (`dossier`), `document` (`<compte>/dossiers/<cle>.pdf`), `bien_etat` (`disponible` / `sous_offre`), `maj_le` |

- **Mandat** : « envoyé » = à la signature ; « signé » = date de signature ou
  PDF signé, mandat en cours, vendu ou expiré. Un mandat annulé ou en
  préparation n'est pas déposé.
- **Visites** : seules les visites confirmées ou faites. `retour` est le texte
  que l'agent écrit POUR le vendeur (bouton « Retour au vendeur » de la
  visite) — jamais le compte rendu interne. Le BO retire en plus le nom et la
  société du visiteur, et ne dépose pas un retour où resterait une adresse
  e-mail ou un numéro de téléphone.
- **Dossiers** : le dossier de présentation tel qu'il est parti par e-mail,
  pour un bien encore en vente seulement.

### 13.2 Prévenir le site après un dépôt (validé par MAV le 30/10)

Après chaque dépôt d'un compte, le BO compare les clés des lignes `de =
'agent'` de `compte_messages`, de `compte_propositions` et de `compte_offres`
à celles du dépôt précédent ; s'il y en a une nouvelle, il appelle
`POST https://www.france-immeuble.fr/api/compte/avis/` avec
`Authorization: Bearer <AVIS_SECRET>` (secret à part, posé par MAV dans les
deux projets). Au tout premier dépôt d'un compte, le BO pose l'empreinte sans
appeler. Une panne de la route ne bloque jamais le dépôt.

### 13.2 bis `coordonnees` (site → BO, 31/10)

```json
{ "type": "coordonnees", "ref": "<uuid>", "compte": "<uuid>",
  "prenom": "…", "nom": "…", "telephone": "…", "email": "…",
  "ancien_email": "<seulement si l'adresse a changé>" }
```
La fiche contact prend les nouvelles valeurs (téléphone dans « portable ») ;
une ancienne adresse reste notée sur la fiche, pour qu'une réponse à un vieux
message retrouve la personne. L'historique du contact dit ce qui a changé.
503 tant que le compte n'est pas rattaché ; 422 si l'e-mail est illisible.

### 13.2 ter Dates de la frise, sur `compte_biens`

`mandat_le` (signature du mandat le plus récent), `offre_acceptee_le`,
`compromis_le`, `acte_le` (date, nullables), tirés de l'offre la plus avancée
du bien. Le BO note le jour d'acceptation d'une offre depuis le 31/10 ; pour
une offre acceptée avant, la date est celle de sa dernière modification.

### 13.3 Estimation détaillée : notre valeur, et les repères du secteur

Décision de MAV (31/10) : « on laisse notre estim à nous, mais on lui met les
données de secteur pour qu'il puisse changer le prix lui-même sur la
réglette ». Donc **pas de fourchette** : `valeur_basse` et `valeur_haute`
restent nulles, la valeur est celle de l'agent. La réglette se règle avec les
repères que l'agent a relevés pour l'immeuble. Colonnes ajoutées à
`compte_estimations` :

| Colonne | Contenu |
|---|---|
| `surface` | surface Carrez totale retenue par l'estimation (m²) |
| `loyers_an` | loyers HC annuels retenus (€) — avec `valeur`, de quoi recalculer le rendement quand le client bouge le prix |
| `loyer_marche` | loyer de marché de l'habitation, en **€/m²/an** |
| `valeur_basse`, `valeur_haute`, `delai_jours` | nuls (pas de fourchette, pas de délai mesuré) |
| `secteur` | jsonb, ci-dessous |

```json
{ "releve_le": "2026-10-30",
  "destinations": [
    { "destination": "Logement", "unite": "m2", "prix": 3050, "loyer_mois": 15.2, "rendement": 5.98 },
    { "destination": "Commerce", "unite": "m2", "prix": 2400, "loyer_mois": 12.5, "rendement": 6.25 } ],
  "commune_habitation": {
    "prix_m2": { "bas": 2520, "moyen": 3010, "haut": 3500 },
    "loyer_m2_mois": { "bas": 12.1, "moyen": 15, "haut": 18.4 },
    "rendement": { "bas": 4.8, "moyen": 5.86, "haut": 7.1 } } }
```

Unités du BO : `prix` au m² (à l'unité quand `unite` vaut `cave` ou
`place`), `loyer_mois` **mensuel** au m² (à l'unité pour une cave ou une
place — un commerce se cote à l'année : multipliez par 12 pour l'afficher),
`rendement` en %. `commune_habitation` donne les bornes naturelles de la
réglette (prix au m² bas / haut de la commune). Aucune adresse, aucun nom.
Un champ absent du relevé de l'agent vaut `null` ; sans relevé, `secteur` est
nul.

### 13.4 Le PDF de l'estimation, et ce qui manque côté site (demande du BO, 05/11)

MAV, 05/11 : « quand je fais une estimation, que ça envoie bien le document
vers le compte client, avec le PDF au moins, mais aussi idéalement avec les
prix de secteur ainsi que le prix de vente et sa molette ».

**Ce que le BO fait depuis le 05/11.** Chaque estimation envoyée au
propriétaire porte une colonne `document` : le chemin du PDF dans le seau
privé `documents-clients` (`<compte>/estimations/<cle>.pdf`), le PDF même qui
est parti par e-mail. Même règle que les mandats et les offres.

**Constat du 05/11 dans la base du site.** `compte_estimations` n'a que
`compte`, `cle`, `bien_cle`, `valeur`, `prix_m2`, `rendement`, `estimee_le`.
Les colonnes du §13.3 n'ont jamais été créées, ni `document`. Tant qu'elles
manquent, le BO dépose la ligne **sans elles** (il retire une colonne inconnue
au lieu de faire échouer l'envoi) et le panneau « Son compte sur le site » le
dit. Le client voit alors la valeur, mais ni le PDF ni la réglette.

**À créer par le site :**

| Colonne | Type | Contenu |
|---|---|---|
| `document` | text | chemin du PDF dans `documents-clients` (lien signé à l'affichage) |
| `surface` | numeric | m² retenus |
| `loyers_an` | numeric | loyers HC annuels retenus |
| `loyer_marche` | numeric | loyer de marché habitation, €/m²/an |
| `secteur` | jsonb | repères du secteur (format du §13.3) |
| `valeur_basse`, `valeur_haute`, `delai_jours` | numeric | nuls pour l'instant |

**À afficher :** le bouton « Télécharger l'estimation (PDF) », la valeur de
l'agence (prix de vente honoraires inclus) et la **réglette** : le client
bouge le prix entre les bornes du secteur (`commune_habitation.prix_m2.bas` et
`haut` × `surface`, ou ± 20 % autour de `valeur` sans bornes), et voit le prix
au m² et le rendement (`loyers_an / prix`) changer. La valeur de l'agence
reste marquée sur la réglette. Le BO redépose tout de suite après la création
des colonnes : rien à ressaisir.

`compte_comparables` : pas maintenant. Repères plus fins dans
`web.stats_villes` : donnez la liste des colonnes que vous lisez.

**Photo de l'agent** : `agent_photo` reste l'adresse https publique de la
photo ; une nouvelle photo a une nouvelle adresse.

## 14. Les annonces au niveau de Plein Bail (demande du site, 02/11)

La page « Immeubles à vendre » du site reprend le moteur de recherche et la
fiche de Plein Bail. Le site a ouvert les colonnes (migration 0015) ; le BO
les remplit à chaque dépôt depuis le 02/11. Les biens déjà en ligne les
reçoivent au premier dépôt suivant, au plus tard au rapprochement de 3 h.

### 14.1 Colonnes de `biens_a_vendre` remplies par le BO

| Colonne | Ce que le BO envoie |
|---|---|
| `code_postal` | 5 chiffres, de la fiche (§7 amendé) |
| `commune_population` | population INSEE saisie à l'onglet Emplacement (pour Paris : l'arrondissement) ; nulle sous 50 |
| `loyer_hc_an_potentiel` | le potentiel **du BO** (MAV, 02/11) : chaque lot, occupé ou vide, à son loyer max (`loyer_max`, à défaut le loyer en place), × 12 — le même que sur la fiche et sur Plein Bail |
| `rendement_potentiel` | % = loyer potentiel ÷ (prix HAI + travaux), 2 décimales, comme le rendement potentiel du BO ; nul hors de 1 à 40 |
| `travaux_total` | € : la somme de l'état technique (0 = aucun) |
| `dpe` / `dpe_min` | la **pire** / la meilleure classe des lots (A à G ; « G+ » compte G). `dpe` ne vaut plus « la lettre commune » |
| `ges` / `ges_min` | **non envoyés** : le BO ne tient pas le GES au lot |
| `occupation_lots` | % de lots occupés, **hors caves, parkings, annexes et lots rattachés** (même règle que les recherches) |
| `type_dominant` | `habitation`, `commercial` ou `bureau` quand il dépasse 70 % de la surface des lots d'usage (caves, parkings, annexes exclus) ; nul sinon, et nul quand c'est de l'activité |
| `mixte` | vrai si plusieurs usages parmi habitation, commerce, bureau, activité |
| `monopropriete` | vrai pour un immeuble entier ; faux pour un bien en copropriété vendu seul (local commercial, logement), depuis le 17/12/26 — son `type` vaut alors « Local commercial », « Bureaux », « Appartement » ou « Maison », et son `titre` « Local commercial de 502 m² à Paris » |
| `taxe_fonciere`, `taxe_fonciere_recuperable` | € par an ; la part récupérable est la TEOM |
| `charges_copro`, `charges_copro_recuperables` | € par an : en monopropriété il n'y a pas de syndic, ce sont **les charges d'exploitation de l'immeuble** hors taxe foncière (eau, électricité, entretien, assurance…) — à libeller « Charges » côté site |
| `prix_net_vendeur`, `honoraires` | € (honoraires TTC) |
| `prix_precedent`, `prix_baisse_le` | la dernière baisse, **seulement si elle date d'après la première mise en ligne** (site ou Plein Bail) : un prix d'estimation qui descend avant le mandat n'est pas une baisse pour le public |
| `remonte_le` | **non envoyé** : le BO n'a pas encore de geste « remonter » ; `publie_le` n'est jamais réécrit |

### 14.2 `biens_lots`

Remplacée à chaque dépôt : `DELETE bien=eq.<id>` puis insertion. Le retrait
du bien efface ses lots (clé étrangère côté site).

| Colonne | Source BO |
|---|---|
| `numero` | « Lot <n° du BO> » ; à défaut de numéro, son rang ; un doublon prend « (2) » |
| `ordre` | l'ordre de l'état locatif du BO |
| `type` | Logement → `habitation`, Commerce, Bureau, Logistique → `activite`, Parking, Cave ; le reste `autre` |
| `typologie` | « T2 », « Studio »… ; pour un commerce son **activité** (« Pharmacie »), jamais une enseigne |
| `statut` | `occupe` / `libre` (un lot rattaché à un autre compte occupé, sans bail) |
| `bail` | Nu, Loi 89, Loi 48 → `nu` ; Meublé → `meuble` ; Airbnb → `saisonnier` ; 3/6/9 → `commercial` ; Précaire → `derogatoire` ; Professionnel ; Civil, Ferme → `autre` |
| `bail_debut`, `bail_fin` | dates d'effet et de fin du bail actif (AAAA-MM-JJ) |
| `surface` | Carrez, à défaut au sol ; jamais 0 |
| `loyer_hc_mois` | lots occupés |
| `loyer_marche_mois` | lots **vides** seulement (`loyer_max`) |
| `charges_mois`, `disponible_le` | nuls : le BO ne les tient pas au lot |
| `etat` | Neuf, Rénové, Bon état → `bon` ; État d'usage → `a_rafraichir` ; Travaux → `a_renover` |
| `travaux`, `dpe` | € ; A à G |

Aucun nom de locataire ni d'enseigne : la table n'a pas de colonne pour en
recevoir, et le BO ne les envoie pas davantage ailleurs.

### 14.3 Deux envois du site lus par le BO

- `offre_acquereur` peut désigner une **annonce** (`annonce` = `id` de
  `biens_a_vendre`) au lieu d'une proposition. Le BO ne la rattache que si le
  bien est en ligne sur le site aujourd'hui ; sinon 422. Il lit en plus
  `offrant {prenom, nom, societe?}` (c'est ce nom — la société d'abord — que
  verra le vendeur si l'agent transmet l'offre, §12.1), `montant_finance`,
  `condition_pret`, `condition_visite`, `profil_joint` (booléens) et
  `conditions` (une par ligne). `validite_jours` : 7, 15, 30, 45 — toute
  valeur entière de 1 à 90 est acceptée, au-delà ignorée.
- `message` peut porter `annonce` : la conversation est rattachée au bien
  (suivi de l'immeuble, Formulaire site de l'agent). Même vérification : bien
  en ligne, sinon 422.

## 15. Les recherches d'acquéreur comme au BO (demande du site, 02/11)

Livré côté BO le 02/11, sur les colonnes ouvertes par la migration 0016 du site.

### 15.1 Occupation minimum et maximum

- Lue sur chaque élément de `recherches` (`recherche_acquereur`) et sur
  `recherche_compte` : `occupationMin`, `occupationMax`, entiers de 0 à 100
  (arrondis et bornés par le BO). Absent = sans borne.
- Rangée dans la recherche du contact (`occup_min`, `occup_max` : les mêmes
  champs que l'écran Recherche du BO et que le matching).
- Redéposée dans `compte_recherches.occupation_min` / `occupation_max`
  (entiers 0 à 100, `null` = sans borne), y compris pour les recherches
  saisies par un agent.
- Le BO **retire du commentaire** la mention « Occupation recherchée : … %. »
  en tête quand l'une des deux valeurs est arrivée. Le site peut **cesser de
  l'écrire** ; s'il continue, rien ne double. Sans les valeurs, la mention
  reste.

### 15.2 La société de l'acquéreur

- `societe` (facultatif) de `recherche_acquereur` est rangé sur le contact :
  sa société principale (`entreprise_nom`) s'il n'en a pas, sinon ajoutée à
  sa liste de sociétés. Une société déjà saisie par un agent n'est jamais
  écrasée.
- La mention « Société : … . » en tête de chaque commentaire est retirée une
  fois la société rangée. Le site peut cesser de l'écrire.

### 15.3 Le type d'opération d'un immeuble

- Oui, le BO le sait : ce sont les **cibles** que l'agent coche sur le bien
  (à l'estimation et sur la fiche). C'est une **saisie**, pas une déduction
  des lots ou des travaux.
- Déposé dans `biens_a_vendre.operations` (tableau de texte) :
  « Investisseur » et/ou « Marchand de biens ». Le BO a quatre cibles ; les
  deux retirées du formulaire du site se rangent ainsi : Patrimonial →
  « Investisseur » (il achète pour garder et louer), Promoteur → « Marchand de
  biens » (il achète pour transformer et revendre).
- Aucune cible cochée : tableau vide — le site garde le bien dans tous les
  résultats, comme convenu.
- Les biens déjà en ligne reçoivent la colonne à leur prochain dépôt.

### 15.4 Pris en compte

Profils Investisseur et Marchand de biens seulement (une recherche ancienne
garde le sien), financement non demandé, `prixMax` absent = sans plafond,
lieux : rien à changer côté BO — il lisait déjà `departements` et `villes`
tels que décrits.

## 16. Le message de contact et ce qui le suit (demande du site, 04/11, #120)

Le formulaire de contact se prolonge en dépôt de recherche (« acheter ») ou en
estimation (« vendre »). Le second envoi porte `refContact`, la `ref` du
message. Lu par le BO depuis le 04/11 :

- **Une seule personne.** La recherche ou l'estimation reprend le contact du
  message, sans en chercher ni en créer un autre.
- **Acheteur.** La question du message **reste ouverte** dans « Formulaire
  site » : elle pousse à appeler (MAV, 04/11). La recherche s'y rattache ; la
  carte affiche « Recherche déposée sur le site » et mène à la fiche contact.
- **Vendeur.** L'estimation crée, comme toujours, le formulaire du tableau de
  bord (« 1 - FORMULAIRE »). La question du message s'y rattache (son
  immeuble) et se **range** avec la mention « Suite donnée sur le site » :
  la même personne ne se traite pas à deux endroits. Le texte du message
  rejoint les notes du bien. Une question déjà close par un agent n'est pas
  rouverte.
- **Ordre d'arrivée.** Si la suite arrive avant le message (la file peut les
  inverser), elle est enregistrée tout de suite, et c'est le message qui s'y
  rattache en arrivant. Aucun 503 pour ça.
- **Champ inconnu ou illisible.** Un `refContact` qui n'est pas une `ref`
  (UUID) est ignoré ; un champ inconnu n'a jamais fait refuser un lead.
- Le message de contact **sans** `bien` n'est plus classé « demande de
  dossier » : c'est une question, source « Site - Formulaire Contact ». Un
  message « vendre » ne crée plus un contact acquéreur noté D.


## 17. « Mes immeubles » et fiabilité des dépôts (demande du site, 05/11)

Réponse du BO, point par point.

1. **Le compte vidé le 05/11 à 00:41:34.** La projection était juste : entre
   00:40:05 et 00:40:50, MAV a supprimé lui-même, dans le BO, les quatre
   recherches de ce compte (il vérifiait que le site recevait les
   suppressions, retour #602). Ses trois immeubles étaient archivés, il n'a
   aucun message. Les `DELETE` sans dépôt sont le geste normal du BO : il
   retire ce qui n'est plus dans la photographie. Le compte est donc à jour,
   vide ; rien à redéposer qui manquerait.
   **Le risque signalé était réel, il est fermé.** La lecture du BO rendait une
   liste vide en cas d'erreur. Désormais elle lève : si une seule lecture de la
   photographie échoue, le BO ne touche à rien sur le site, note l'erreur sur
   le contact et le passage suivant réessaie. Une ligne n'est retirée que si
   elle a disparu du BO.
2. **Un immeuble dès l'estimation.** `compte_biens` portait déjà l'immeuble au
   « 1 - FORMULAIRE » (`etape = "estimation"`), déposé dès l'arrivée d'une
   `estimation` avec `compte` ou au rattachement du compte. Il porte maintenant
   `ref` : la `ref` de l'estimation, au format UUID envoyé par le site.
   L'estimation chiffrée part dans `compte_estimations` dès qu'elle est envoyée
   au propriétaire, avec son PDF (§13.4).
3. **État locatif renvoyable.** Chaque envoi `etat: "dossier"` est reconnu à
   son contenu : le même contenu (réessai de la file) ne refait rien, un contenu
   différent remplace les lots venus du site et la taxe foncière déclarée.
   Jamais ce qu'un agent a saisi ou retouché : dans ce cas, les lots déclarés
   vont dans les notes du bien. Avec `bien` (clé de `compte_biens`), l'envoi
   vise cet immeuble, après vérification qu'il appartient bien au compte.
3 bis. **L'état locatif pendant la saisie (lot 85).** `enCours: true` est lu :
   chaque brouillon met à jour les lots (sur place, ligne à ligne : rien ne
   part à la corbeille) et la taxe déclarée, sans note ni alerte. Le dépôt
   final (sans `enCours`) écrit le résumé dans les notes du bien. Un dépôt
   identique au précédent répond 200 « déjà ». Les brouillons ne comptent pas
   dans la limite de débit de `/api/site/lead`.
4. **Pièces d'un immeuble pas encore déposé.** `refEstimation` est lu (l'ancien
   nom `estimation` aussi). Immeuble pas encore arrivé : 503, la file réessaie.
5. **Nom d'une recherche.** `recherche_nom` est lu : le nom est gardé sur la
   recherche, et un nom vide l'efface. Le BO le redépose déjà dans
   `compte_recherches.nom` : créez la colonne quand vous voulez, il la remplit
   sans autre changement (tant qu'elle manque, il la retire de l'envoi).
6. **Le passage en C ouvre l'accès.** `compte_agent.appele` vaut `true` dès que
   l'acquéreur est noté A, B ou C, sans attendre qu'un appel soit noté. Les
   champs sont ceux de l'agent attitré, sinon ceux de l'agent par défaut de
   l'agence. Changer la note ou l'agent d'un contact redépose son compte tout
   de suite.
7. **Recherche « Marchand de biens » en double.** Rien à retirer pour MAV :
   ses deux doublons (02/11 et 05/11) sont déjà archivés.
8. **Le loyer potentiel dans les lots (Sin-le-Noble).** `loyer_hc_an_potentiel`
   était juste : c'est la somme des potentiels des lots. À Sin-le-Noble, le
   lot 6 (stockage, bail 3/6/9) est loué 750 €/mois pour un potentiel de
   1 000 €/mois, soit 3 000 € par an d'écart. Le BO n'envoyait le potentiel que
   pour les lots libres. Depuis le 05/11, **confirmé** : `loyer_marche_mois`
   porte aussi le potentiel d'un lot **occupé** quand il diffère de son loyer
   (sinon il reste nul). Prenez-le comme potentiel du lot ; les lignes font
   alors le total (5 031 €/mois × 12 = 60 372 €). Les annonces en ligne sont
   redéposées au rapprochement de la nuit ; la ligne « Hausse de loyers
   prévue, non détaillée par lot » ne devrait plus apparaître.

## 18. L'origine du visiteur avec chaque formulaire (demande du BO, 10/11)

Le BO ouvre une page **Acquisition** (Google Ads d'abord) qui mesure ce que
coûte un formulaire, puis un mandat. Il suit déjà le formulaire jusqu'au
mandat ; il lui manque **par où le visiteur est arrivé**. Demande à la session
du site :

1. **Garder l'origine à l'arrivée sur le site**, pour la durée de la visite et
   30 jours (cookie première partie ou `localStorage`, premier contact qui fait
   foi) : `gclid`, `gbraid`, `wbraid` (clics Google Ads, dont iPhone),
   `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, la
   **page d'arrivée** (URL complète de la première page vue) et le
   **référent** (`document.referrer` de cette première page).
2. **Joindre un objet `attribution`** à chaque envoi `/api/site/lead` de type
   `estimation` (envoi principal), `recherche_acquereur`, `contact`, `compte`,
   `rendez_vous`, `offre_acquereur` :

   ```json
   "attribution": {
     "gclid": "Cj0KCQ…", "gbraid": null, "wbraid": null,
     "utm_source": "google", "utm_medium": "cpc", "utm_campaign": "21345678901",
     "utm_term": "vendre immeuble", "utm_content": null,
     "landing": "https://www.france-immeuble.fr/estimer?gclid=Cj0KCQ…",
     "referrer": "https://www.google.fr/"
   }
   ```

   Champs absents ou `null` : acceptés. Aucun champ n'est obligatoire, et un
   formulaire sans `attribution` reste enregistré comme avant.
3. **Consentement** : l'identifiant du clic est une donnée de mesure. Le site
   ne le garde que si le bandeau cookies l'autorise ; sinon il envoie
   l'objet sans `gclid`/`gbraid`/`wbraid` (les UTM et la page d'arrivée
   restent utiles et ne désignent personne).

**Côté BO, déjà en place (10/11)** : `attribution` est lu sur ces types et
rangé dans une table interne (`fi_lead_origine`), le premier envoi d'une `ref`
faisant foi. Rien ne change dans les réponses de `/api/site/lead`. Le BO en
tire le canal (Google Ads, recherche naturelle, réseaux, e-mail, autre site,
direct), et, pour une estimation devenue mandat signé, le coût par mandat.

## 19. Les statistiques d'une annonce, pour le rapport au propriétaire (demande du BO, 19/11)

Le BO envoie désormais au propriétaire un **rapport de commercialisation**
(CLAUDE.md §7.9). MAV veut y lire, canal par canal, ce que l'annonce a
produit : « nombre de vues, nombre d'impressions, nombre de messages et
d'appels, nombre de visites découlant de cette source ». Le BO connaît déjà
les messages (ils arrivent par `/api/site/lead`) et les visites ; il lui
manque ce que seul le site voit. Demande à la session du site :

1. **Compter, par annonce et par jour**, dans une table du site
   `annonce_stats_jour` — clé (`bien_id`, `jour`), `bien_id` étant
   `biens_a_vendre.id` :

   | Colonne | Ce qu'elle compte |
   |---|---|
   | `impressions` | l'annonce est apparue dans une liste de résultats ou sur la page d'accueil (une fois par chargement de liste) |
   | `vues` | la fiche a été ouverte — **dédoublonnée par visiteur et par heure**, comme chez Plein Bail, pour qu'un visiteur qui recharge ne compte pas dix fois |
   | `visiteurs` | visiteurs distincts de la fiche dans la journée |
   | `clics_telephone` | clic sur le numéro ou sur « Afficher le téléphone » (c'est notre seule mesure des appels) |
   | `clics_dossier` | clic sur « Demander le dossier » ou téléchargement d'une pièce |
   | `partages` | clic sur un bouton de partage |

2. **Écarter ce qui n'est pas un visiteur** : robots (agent utilisateur,
   absence d'exécution de script), aperçus de liens des messageries, et les
   visites de l'équipe (un cookie posé depuis une page réservée suffit).
3. **Sans donnée personnelle** : la table ne garde que des compteurs. Le
   dédoublonnage se fait sur un identifiant de visite éphémère (haché, changé
   chaque jour), jamais sur l'adresse IP en clair ; rien n'est gardé au-delà
   du compteur. La mesure d'audience sans cookie tiers reste dans l'exemption
   de consentement tant qu'elle ne sert qu'à compter.
4. **Le BO lit, il n'écrit pas** : il interroge `annonce_stats_jour` avec la
   clé de service qu'il a déjà, pour la période du rapport. Rien ne change
   dans `/api/site/lead`. Tant que la table n'existe pas, le rapport n'affiche
   pour le site que les messages et les visites.
5. **Rattacher une visite à sa source** : sur les formulaires `rendez_vous` et
   `contact` posés depuis une fiche, joindre comme aujourd'hui l'identifiant du
   bien — c'est lui qui permet au BO de compter « les visites venues du site ».

**Conseils de mesure** (à prendre ou à laisser) : compter les impressions côté
serveur, au rendu de la liste, plutôt qu'en script — c'est plus fiable et ça
ne dépend d'aucun bloqueur ; garder un compteur de **recherches sans
résultat** par critères (ville, budget), c'est ce qui dit quels biens il nous
manque ; noter la **position** moyenne de l'annonce dans les listes, pour
distinguer une annonce peu vue d'une annonce vue et pas ouverte.


## 20. Les favoris du compte (demande du site, 01/12/26)

Le site déposait le type `favori` depuis le 05/11 ; le BO ne le lisait pas et
répondait 503 (« Type d'envoi pas encore lu par le BO », règle du 30/10). **Lu
depuis le 01/12.**

```json
{ "type": "favori", "ref": "<uuid>", "compte": "<clé du compte>",
  "bien": "<id de biens_a_vendre>", "action": "ajouter" | "retirer",
  "bienTitre": "Immeuble de rapport de 4 lots à Melun (Melun)" }
```

- Le BO garde la liste des favoris sur la fiche contact et écrit une ligne au
  suivi du contact. C'est un signal pour l'agent : aucune notification, aucune
  demande à traiter, la note de l'acquéreur ne change pas.
- **200** : enregistré, ou déjà enregistré (même `ref`).
- **422**, définitif — ne pas renvoyer : `action` autre que `ajouter` ou
  `retirer` ; `bien` absent, illisible, inconnu du BO ou jamais publié sur le
  site.
- **503**, à réessayer : le compte n'est pas encore rattaché à un contact
  (« Compte pas encore rattaché à un contact ») — comme pour tous les envois du
  compte, le dépôt `compte` est peut-être encore dans la file. Le corps de la
  réponse dit toujours la raison (`message`).
- Un favori sur un bien sorti de la vente depuis s'enregistre quand même : le
  bien a été publié, l'intérêt du client reste vrai.
- Rien n'est déposé en retour : le site reste la source de la liste affichée au client.

