# CLAUDE.md — Cockpit Découpe (nom de travail)

> Fichier de contexte racine pour Claude Code.
> Produit interne du **Groupe Grey Stone Capital** — service découpe de **France Immeuble**.
> Version de spec : v2 · juillet 2026 (calée sur le schéma réel du projet Supabase « Plein Bail »).

---

## 0. Comment lire ce fichier

Ce document est la source de vérité du projet. Avant toute session de code :
1. Lire ce fichier en entier.
2. Lire le schéma réel de la base **avant** d'écrire la moindre migration (voir §4). Ne jamais inventer une table qui existe déjà sous un autre nom.
3. Ne jamais élargir le périmètre d'un milestone sans validation explicite.
4. Respecter les **garde-fous** de la section 8 comme des invariants non négociables (conformité Hoguet, RGPD locataires, doctrine préemption). Une violation de garde-fou est un bug bloquant, pas un arbitrage de style.
5. À chaque fin de milestone : déployer sur preview Vercel, attendre validation humaine avant le milestone suivant.
6. À chaque **lot de modifications livré**, produire le document avant / après (§0 bis). Ce n'est pas une option.

---

## 0 bis. Le document avant / après — à chaque lot livré

> Règle générale de travail avec MAV, valable sur **tous** ses projets (une copie
> vit dans son contexte permanent utilisateur). Elle est répétée ici parce que le
> contexte utilisateur ne survit pas à un conteneur neuf, alors que ce fichier,
> lui, est dans le dépôt.

Dès qu'un **lot de modifications** est livré — plusieurs corrections d'un coup,
qu'elles soient arrivées **en direct dans la conversation** ou **via l'outil de
correction** (`bo_feedback`) — le travail n'est pas fini tant que le document
n'est pas publié en **Artifact** et le lien donné. Sans le demander.

Le document contient, dans cet ordre :

1. **Le relevé** — une ligne par modification, dans la numérotation de MAV quand
   elle existe, avec sa mention « vérifié ».
2. **Les comparaisons avant / après** — des captures **réelles**, prises au
   navigateur sur les **deux versions construites** : l'ancienne servie depuis un
   worktree du commit d'avant, la nouvelle depuis le build courant, sur le même
   écran et les mêmes données. Les deux commits sont cités dans le document.
3. **Ce qu'il faut savoir** — les arbitrages pris sans lui, les vrais défauts
   trouvés en chemin, ce qui reste en pause.

Règles non négociables :

- **Aucune capture fabriquée ni décorative.** Si un écran n'existait pas avant,
  le volet « avant » est un **texte** qui dit ce que faisait l'ancienne version —
  avec le libellé exact de l'alerte ou du message s'il y en avait un — jamais une
  image de rien.
- **Écarter les paires trompeuses** : deux captures identiques au pixel près (le
  changement est un comportement, pas un dessin), ou une capture qui ne montre
  pas ce dont parle la légende. Mieux vaut huit comparaisons vraies que douze
  dont trois mentent.
- **Pas de données personnelles inutiles** dans les captures : une liste qui
  étale des e-mails et des téléphones sans rien démontrer n'y a pas sa place
  (cohérent avec le §8.3).
- **Un revirement de MAV se dit dans le document**, pas seulement dans le commit :
  la ligne du relevé porte la mention, et la capture « après » est refaite.
- Le document se **met à jour à la même adresse** quand un retour arrive après
  coup — jamais un second lien.
- **Il ne montre que le dernier lot** (MAV, 16/12 : « montre-moi que ce que
  t'as modifié dans notre dernière conversation, pas tout l'historique, c'est
  compliqué à lire ») : à chaque lot, la page est réécrite avec ce lot seul,
  à la même adresse. L'historique reste dans les commits et dans ce fichier.

**Après chaque fusion dans `main` : attendre que le déploiement Vercel soit
« Ready » et le dire dans le récap.** Le 16/10, deux déploiements ont échoué
sans que personne ne le voie (un fichier Deno versionné sous `supabase/`
faisait tomber la vérification TypeScript de Next) : la prod est restée trois
jours sur l'ancienne version alors que le lot était annoncé livré. Un lot n'est
livré que quand le déploiement de `main` est passé.

Recette éprouvée pour les captures (à reprendre telle quelle) : `git worktree add`
sur le commit d'avant, `npm run build` puis `next start` sur deux ports distincts,
puis puppeteer-core (`executablePath: "/opt/pw-browsers/chromium"`, `--no-sandbox`)
qui cadre chaque scène sur le sélecteur qui compte. Les images partent en
**data: URI base64** dans la page — la CSP des Artifacts bloque toute image
externe. Nettoyer le worktree ensuite (`git worktree remove`), il pèse ~900 Mo.

---

## 1. Objectif produit

Un **cockpit d'opération de vente à la découpe** : un immeuble = un cycle de vie complet, du mandat à l'encaissement du dernier lot. L'outil pilote la mise en copropriété, les prestataires, les locataires, les travaux, la commercialisation et la facturation d'une opération de découpe, et capitalise sur chaque opération pour accélérer la suivante.

Ce n'est **pas** un CRM généraliste ni un logiciel de gestion locative. C'est un outil d'orchestration d'opérations, mono-métier (découpe d'immeubles de rapport), pensé pour un opérateur qui enchaîne les dossiers.

**Utilisateur principal :** Marc-Antoine VOCI (admin). **Utilisateurs secondaires :** Romain (agent co), commercialisateur (accès restreint), indivisaires-vendeurs (extranet lecture seule), locataires (extranet V2, très restreint).

**Opérations de référence pour les tests :** 55 rue Volant Nanterre (11 lots principaux + caves/parkings), Maison-Alfort (5 lots), Montreuil.

---

## 2. Stack technique

- **Frontend :** Next.js (App Router) + Tailwind + shadcn/ui. PWA responsive mobile-first (un seul code = web + mobile).
- **Backend :** Supabase **« Plein Bail »** — projet mutualisé avec la marketplace « biens loués », déjà en production. PostgreSQL + RLS + Storage + Edge Functions.
  - Project ID : `fkfwucqpdhbkgkouccyi` · région `eu-west-1`.
- **Auth :** Supabase Auth (table `profiles` déjà en place, extension de `auth.users`). Rôles applicatifs (voir §3.2).
- **Email :** deux routes (§7.1). Un-à-un : boîte dédiée `devis@` (domaine à décider — **jamais** la boîte France Immeuble premium) via **Gmail API**, envoi + réception threadée. Masse : relais **SendGrid** en SMTP, sur un **sous-domaine d'envoi dédié**, plafonné à 4 000 messages par jour.
- **Signature (V2) :** Docusign (connecteur déjà disponible).
- **Données de marché :** DVF + loyers **déjà chargés dans Plein Bail** (voir §4.3). Pas d'API externe à brancher.
- **Diffusion :** Ubiflow (pont marketplace).
- **Déploiement :** Vercel (preview par milestone).

Règle héritée des autres projets du groupe : `company_id` (ou équivalent de cloisonnement) sur les tables du cockpit dès le jour 1.

---

## 3. Principes d'architecture

### 3.1 Mutualisation Supabase — le cockpit se greffe sur le schéma existant

Décision actée : **un seul projet Supabase, « Plein Bail »**, partagé entre le cockpit découpe (interne) et la marketplace « biens loués » (publique, marque autonome éditeur).

**IMPORTANT — le bien et les lots existent déjà, ne pas les recréer :**

- Le **bien** = table **`listings`** (déjà 20 lignes en prod). Un immeuble en opération découpe = un `listing`, éventuellement **non publié** côté marketplace.
- Les **lots + état locatif** = table **`listing_lots`** (déjà 65 lignes). L'état locatif (statut occupé/libre, bail, loyer, dates) y est déjà porté. C'est le modèle « lot » ET « bail » du cockpit.
- Les **photos** = `listing_photos` (déjà utilisée). Les **documents** = `listing_documents` (vide aujourd'hui) → à étendre pour le coffre-fort, pas de table parallèle.

Le cockpit **n'ajoute que sa couche « opération »** au-dessus de ce socle :

```
listings  (le bien — DÉJÀ EN PROD, partagé marketplace + cockpit)
   ├── listing_lots  (lots + état locatif — DÉJÀ EN PROD, réutilisé tel quel)
   ├── listing_photos / listing_documents  (médias & coffre — étendus)
   │
   └── operations  (NOUVELLE : le bien EN OPÉRATION découpe FI)
          ├── owners, providers, provider_quotes
          ├── mandates, preemptions, notices, negotiations
          ├── price_grids, estimations, proposals, contracts, clause_library
          ├── works, deeds, acquirers, invoices
          └── tasks, calendar_events, reminders, email_threads, emails
```

- Un `listing` peut porter une `operation` (cockpit) **et/ou** être publié comme annonce (marketplace), ou ni l'un ni l'autre.
- **Pont produit :** quand un `listing_lot` d'une opération devient « prêt à vendre », il est publié côté marketplace (flag de publication + génération flux Ubiflow). Même objet lot, deux vitrines.
- La marketplace publie aussi des `listings` de tiers **sans** opération FI : `operations` reste vide pour ceux-là.
- **NE PAS introduire de table `properties` abstraite.** Le schéma marketplace a déjà tranché : `listings` est l'entité bien. Migrer les 20 listings + 65 lots existants serait une perte pure.

### 3.2 Rôles

| Rôle | Portée |
|---|---|
| `admin` | Tout (MAV). |
| `agent` | Saisie + lecture sur toutes opérations (Romain). |
| `commercialisateur` | Lecture des lots en vente + pipeline acquéreurs, sur opérations autorisées uniquement. |
| `vendeur` (extranet) | Lecture seule de **son** opération (avancement, jalons, documents partagés). |
| `locataire` (extranet, V2) | Accès très restreint à **son** lot : offre de vente le concernant, statut de son dossier, messagerie encadrée. |

RLS par rôle + par appartenance, **cohérente avec le RLS marketplace déjà en place** sur `listings`/`listing_lots` (toutes les tables du projet ont déjà `rls_enabled = true`). Un `listing` en opération non publié ne doit jamais fuiter côté API publique marketplace.

### 3.3 Moteur de séquencement

Créer une opération instancie automatiquement un **template de phases** (les 7 phases du dossier type : urbanisme, DTG+géomètre, EDD+règlement, syndic, locataires, diagnostics+pricing, commercialisation+actes). Chaque phase génère des `tasks` datées et des `calendar_events`. Le template est éditable mais fournit le squelette par défaut.

---

## 4. Modèle de données

### 4.1 Ce qui existe déjà dans Plein Bail (à lire avant de coder — NE PAS recréer)

Tables en production (extrait pertinent) :

- `profiles` — utilisateurs (particulier / société / agence / marchand de biens), extension de `auth.users`.
- `listings` — **le bien**. Agrégats locatifs maintenus par triggers depuis `listing_lots`.
- `listing_lots` — **lots + état locatif** (statut, bail, loyer, dates…).
- `listing_photos`, `listing_documents` — médias & documents.
- `geo_pays`, `geo_regions`, `geo_departements`, `geo_communes` — référentiel géo.
- `pricing`, `orders`, `subscriptions` — monétisation marketplace (freemium + options).
- `saved_searches`, `wishlist_items`, `reports`, `contact_requests`, `phone_reveals`, `assisted_requests`, `offres`, `leads_financement`, `conversations`, `messages` — fonctionnel marketplace (plusieurs vides en v1).
- **Données de marché (déjà chargées) :** `dvf_annuel` (~102 900 lignes), `dvf_benchmarks` (~42 700), `loyers_benchmarks` (~144 000), `villes_stats` (~35 000), `references_marche` (132).

> Avant M1 : exécuter un `list_tables` verbeux sur le schéma `public` de Plein Bail et récupérer le DDL réel de `listings` et `listing_lots`. Toute la couche cockpit se cale sur leurs colonnes existantes.

### 4.2 Tables ajoutées par le cockpit

Colonnes communes : `id uuid pk`, `created_at`, `updated_at`, cloisonnement interne (les tables cockpit sont réservées aux rôles internes + extranets, jamais exposées à l'API publique marketplace). RLS activée partout.

**operations** — le cycle de vie découpe
`listing_id fk → listings`, `status` (enum : `prospection`/`mandat`/`montage`/`commercialisation`/`cloture`), `mandate_id fk?`, `bloc_value`, `decoupe_value_target`, `phase_template_id`, `opened_at`, `closed_at`, `fi_notes` (interne).

**owners** — propriétaires / indivisaires
`operation_id fk`, `name`, `type` (physique/morale), `address`, `email`, `phone`, `quote_share`, `is_signatory bool`, `portal_access bool`.

**providers** — annuaire prestataires (grandit à chaque opération)
`type` (enum : `geometre`/`diagnostiqueur`/`notaire`/`syndic`/`commissaire_justice`/`courtier`/`autre`), `name`, `email`, `phone`, `zone`, `notes`, `rating`.

**provider_quotes** — devis reçus + **historique prix cherchable**
`provider_id fk`, `operation_id fk`, `service_label`, `amount_ht`, `amount_ttc`, `delay_days`, `status` (`demande`/`recu`/`retenu`/`ecarte`), `received_at`, `document_id fk?`.
→ Requêtable par type + montant pour les affaires suivantes.

**email_templates** — modèles enregistrés
`code`, `label`, `channel`, `subject`, `body` (variables de fusion `{{listing.address}}`, `{{owner.name}}`…). Seed : les 7 modèles du dossier Volant (géomètre, diagnostiqueur, notaire, syndic, commissaire de justice, locataire, mairie).

**email_threads** / **emails** — messagerie opérationnelle
Thread rattaché à `operation_id` + `provider_id?` + `owner_id?`. `emails` : `direction` (in/out), `from`, `to`, `subject`, `body`, `gmail_message_id`, `sent_at`, `attachments jsonb`. Synchro Gmail API boîte `devis@`.

**price_grids** — grilles de prix (lignes par `listing_lot`)
`operation_id fk`, `listing_lot_id fk`, `value_free`, `value_occupied`, `net_seller_price`, `dvf_median_m2` (depuis `dvf_benchmarks`/`dvf_annuel`), `gap_vs_dvf`. Honos **charge vendeur** imposé (voir §8.2).

**estimations** — moteur bloc vs découpe
`operation_id fk`, `mode` (`lecture_vendeur` / `interne_marchand`), inputs + outputs. Mode vendeur : sans IS ni TVA sur marge. Mode interne : bilan marchand complet (TVA sur marge + IS). Absorbe les 2 outils HTML existants (bilan prévisionnel + Offre V4).

**clause_library** — bibliothèque de clauses réutilisables
`code`, `label`, `body`, `tags`. Seed : Article 8 bis travaux, Article 9 durée purpose-based, honos charge vendeur, mission de structuration…

**proposals** / **contracts** — génération de documents
`operation_id fk`, `type` (propal/mission/mandat), `clauses` (composées depuis clause_library), `generated_document_id fk`, `signature_status` (V2 Docusign).

**mandates** — registre des mandats (CONFORMITÉ HOGUET, §8.1)
`operation_id fk`, `mandate_number` (**séquentiel, immuable, sans trou**, attribué par la base), `type`, `signed_at`, `expiry`, `net_seller_fees_pct`.

**preemptions** — tracker à compte à rebours
`listing_lot_id fk`, `type` (`locataire_75`/`commercial_pinel`/`dpu_mairie`), `notified_at`, `deadline` (2 mois, +2 si prêt), `days_left` (calculé), `status` (`a_notifier`/`en_cours`/`purge`/`exercee`).

**notices** — congés & notifications (journal horodaté)
`listing_lot_id fk`, `type` (`conge_vente`/`offre_vente`/`notif_commercial`), `sent_at`, `method` (LRAR/commissaire), `commissaire_id fk?`, `document_id fk`.

**negotiations** — négos locataires
`listing_lot_id fk`, `scenario` (`achat_occupant`/`depart_indemnise`/`reste_en_place`), `notes`, `amount`, `status`, `agreement_document_id fk?`.

**works** / **work_quotes** — travaux (pont Greystone Bâtiment)
`operation_id fk`, `listing_lot_id fk?`, DCE, devis (emails-types), photos, `start_date`, `end_date`, `cost`, `provider`. Alerte spéciale lots DPE F.

**deeds** — suivi des actes
`listing_lot_id fk`, `stage` (`compromis`/`acte_authentique`), `notary_id fk`, `date`, `price`, `fees_triggered bool`.

**acquirers** — pipeline commercialisation
`listing_lot_id fk`, `name`, `source` (offmarket_FI/commercialisateur/ubiflow/marketplace), `contacted_at`, `offer_amount`, `status`.

**invoices** — facturation 3 natures **taguées par société émettrice**
`operation_id fk`, `nature` (`honos_transaction_FI` / `honos_montage_FI` / `chantier_greystone`), `issuing_company`, `amount`, `due_date`, `status` (prevu/emis/encaisse).

**tasks** / **calendar_events** / **reminders**
Générés par le moteur de séquencement + saisie manuelle. Le calendrier agrège **toutes** les échéances de **toutes** les opérations (fenêtres de congé, délais de préemption, relances devis, dates d'actes, jalons travaux).

### 4.3 Données de marché déjà disponibles (rapprochement DVF gratuit dès le MVP)

`dvf_annuel`, `dvf_benchmarks`, `loyers_benchmarks`, `villes_stats`, `references_marche` sont **déjà chargées** dans Plein Bail. Les grilles de prix consomment ces tables directement pour `dvf_median_m2` et `gap_vs_dvf` — aucun import ni API externe à prévoir. Le module estimation peut aussi s'en servir pour croiser loyers de marché et potentiel locatif.

---

## 5. Modules fonctionnels (récap)

1. **Dashboard** — todo + calendrier unifié multi-opérations, alertes échéances.
2. **Immeubles & lots** — sur `listings`/`listing_lots`, multi-propriétaires, coffre documentaire.
3. **États locatifs & baux** — compte à rebours fenêtre de congé par lot (depuis `listing_lots`).
4. **Moteur d'estimation** bloc vs découpe (2 modes).
5. **Grilles de prix** + rapprochement DVF (données déjà là).
6. **Propal / contrat / mandat** — fusion données + bibliothèque de clauses (+ Docusign V2).
7. **Annuaire prestataires** + historique prix cherchable + génération de liens/recherche d'emails géolocalisés.
8. **Emails & devis** — modèles, envoi 1-clic avec PJ, réception threadée, comparateur de devis.
9. **Préemptions** — tracker à compte à rebours (loi 75 / Pinel / DPU).
10. **Congés & négociations** — génération, suivi, journal horodaté.
11. **Registre des mandats** + suivi des actes.
12. **Travaux / DCE** — pont Greystone Bâtiment.
13. **Commercialisation** — pipeline acquéreurs + pont marketplace/Ubiflow.
14. **Facturation & honoraires** — 3 natures par société, échéancier.
15. **Extranet vendeur** (lecture seule) + **Extranet locataire** (V2, restreint).
16. **Analytics inter-opérations** — durée moyenne, marge, meilleur presta par type, taux de préemption réel (moat cumulatif).

---

## 6. Périmètre MVP vs V2

**MVP (le noyau qui crée de la valeur immédiate) :**
- Couche `operations` au-dessus de `listings`/`listing_lots` + rôles + RLS + dashboard/calendrier/tasks.
- Moteur d'estimation bloc vs découpe (2 modes).
- Grilles de prix avec rapprochement DVF (données déjà chargées → pas de stub).
- Annuaire prestataires + historique prix.
- Emails & demandes de devis (boîte `devis@`, modèles seedés, envoi + réception threadée) + comparateur.
- Générateur propal/contrat/mandat + registre des mandats + bibliothèque de clauses.
- Coffre documentaire (extension `listing_documents` : plans, photos, docs joignables aux devis).

**V2 (tous validés) :**
- Tracker de préemptions à compte à rebours.
- Congés & négociations + journal horodaté.
- Travaux / DCE (pont Greystone Bâtiment).
- Suivi des actes + facturation 3 natures + échéancier.
- Signature Docusign.
- Pont marketplace / Ubiflow (publication des lots prêts à vendre).
- Extranet vendeur, puis extranet locataire (le plus sensible, en dernier).
- Analytics inter-opérations.
- Lien facturation ↔ module tréso de la plateforme CM IA.

---

## 7. Intégrations

### 7.1 Email — deux routes, jamais une seule

Le BO écrit à deux publics très différents, et confondre leurs routes est le
meilleur moyen de griller le domaine. D'où deux chemins distincts, décidés au
seul endroit qui décide (`lancerSalve` dans `lib/bo/mails-actions.ts`).

**Route nominative — le un-à-un.** Estimation au propriétaire, demande de devis
à un prestataire, réponse à un locataire.
- Boîte **dédiée** `devis@`, jamais la boîte FI premium.
- Gmail API : envoi (avec PJ depuis le coffre) + réception, threading rattaché à `operation_id`/`provider_id`.
- Part de l'adresse de l'agent : c'est une conversation, elle doit avoir un visage.

**Route de masse — les salves.** Diffusion d'un dossier à un vivier
d'acquéreurs, projets annexes.
- Relais **SendGrid** en SMTP (`smtp.sendgrid.net`, identifiant littéral `apikey`,
  mot de passe = la clé d'API). Variables `MASSE_SMTP_*`, puis `MASSE_DOMAINE`
  (une adresse par agent) ou `MASSE_FROM` (adresse de service unique).
- Adresse d'expédition sur un **sous-domaine dédié** (`agence.france-immeuble.fr`),
  jamais sur le domaine courant : une campagne qui tourne mal n'entame alors rien
  de la messagerie de tous les jours. Sous-domaine et non domaine cousin —
  un nom de domaine proche de la marque et sans historique est le motif même du
  phishing, c'est lui qui se fait signaler.
  - Nom du sous-domaine : **neutre et durable**. `dossiers.` deviendrait faux le
    jour d'une salve « projets annexes » ; `communication.` est long (il s'affiche
    dans chaque expéditeur, tronqué sur mobile) et sonne publipostage.
    `agence.` reste vrai quoi qu'on envoie — c'est le nom retenu et authentifié
    chez SendGrid, il ne change plus.
  - **Une adresse par agent** sur ce sous-domaine, à sa convention habituelle :
    `r.voci@agence.france-immeuble.fr` (`MASSE_DOMAINE`). Une salve garde un
    visage. Attention à deux illusions : ça ne cloisonne PAS la réputation entre
    agents — les messageries la calculent au niveau du domaine signataire, pas de
    l'adresse ; et chaque adresse doit **exister en renvoi** vers la vraie boîte
    de l'agent, sinon une réponse qui ignore le `Reply-To` part dans le vide.
  - Le **nom affiché** fait l'essentiel : c'est lui que montrent presque tous les
    clients de messagerie, l'adresse ne venant qu'après.
- SPF + DKIM + DMARC publiés sur ce sous-domaine. Sans DKIM aligné, le reste ne
  sert à rien.
  - **État au 12/10/26, en pause par MAV** : le sous-domaine porte les clés DKIM
    SendGrid et le DMARC, mais **ni MX, ni SPF**. Une réponse adressée à
    `ma.voci@agence.france-immeuble.fr` rebondit en « adresse erronée » (cas
    « Répondre à tous », messagerie qui ignore le `Reply-To`, adresse recopiée).
    Le BO le détecte et l'affiche en rouge (Réglages › Envois, fenêtre de salve,
    relance groupée). Chez OVH, le sous-domaine est déclaré dans Email Pro
    (0 compte) alors que ma.voci est sur Exchange ; le minimum pour clore :
    ajouter le domaine dans Exchange en « configuration recommandée », alias
    `ma.voci`, puis TXT `agence` = `v=spf1 include:mx.ovh.com include:sendgrid.net ~all`.
    Ne pas relancer MAV dessus sans qu'il le demande.
- `Reply-To` = l'agent : la réponse lui revient à LUI, quel que soit
  l'expéditeur affiché. C'est ce qui permet à la route de masse de rester
  compatible avec « le commercial gère les retours ».
- `List-Unsubscribe` + `List-Unsubscribe-Post` sur chaque message. Sans eux, le
  bouton « désabonnement » des messageries devient « signaler comme spam ».
- **Plafond du jour : `PLAFOND_JOUR` (4 000 par défaut).** Au-delà de 5 000 par
  jour, Gmail classe l'expéditeur en « masse » et lui impose ses obligations :
  on s'arrête avant, avec une marge. Le compteur s'affiche à l'écran de salve
  et le bouton se ferme quand la salve ferait franchir la ligne.
- Connexion SMTP mutualisée, cadence tenue à 4 messages/seconde. Une rafale de
  connexions se fait limiter aussi sûrement qu'un volume excessif.
- Montée en charge sur un domaine neuf : 20 le premier jour, 50, 100, puis le
  régime normal à partir de la deuxième semaine. C'est le démarrage à froid qui
  se fait signaler, pas le volume.

**Module Mailing (27/10/26)** — les campagnes commerciales (Plein Bail, la
team réno, bloc ou découpe) à un public choisi dans tout le fichier
(`/mailing`, `lib/bo/campagnes.ts`). Une campagne est une salve de nature
« campagne » : chaque message est fusionné d'avance dans `fi_salve_envoi` avec
un jeton, puis la file est vidée par le cron de chaque minute
(`/api/relances/tourner`) sous le plafond du jour — fermer la page n'arrête
rien, le plafond atteint la suite part le lendemain. Le jeton est dans le
Message-ID : une réponse le cite, la relève (`fi_mail_entrant`) suffit à
compter les réponses (sinon même adresse dans les 30 jours). Chaque message
porte un lien de désinscription (obligation de la prospection commerciale) ;
les refus vont dans `fi_desabonnement` et sortent de **toutes** les salves.
Lancer une campagne est réservé à la direction.

**Le dossier « Envoyés » d'une boîte (19/11/26).** MAV ne voyait pas les envois
du BO dans son webmail ni sur son téléphone : sa boîte Exchange porte deux
dossiers d'envoi, « Sent Items » (le vrai) et un « Éléments envoyés » laissé
par un ancien logiciel — de même pour les brouillons et la corbeille. Exchange
ne désigne aucun dossier en IMAP ; la bibliothèque devine d'après les noms et
marque les deux (`specialUseSource: "name"` veut dire « deviné », pas
« désigné »). Règle (`lib/mails/dossiers.ts`) : le dossier désigné par le
serveur, sinon celui qui parle la langue des dossiers sans doublon (« Junk
Email » : anglais), le nombre de messages en dernier — le doublon de MAV en
contient plus que le vrai. Les boîtes réapprennent leurs dossiers quand
`VERSION_DOSSIERS` change, et ce qu'elles montrent est journalisé
(« [mails] dossiers vus »).

Les envois que le BO avait rangés dans le doublon avant la correction
(estimations comprises, avec leur pièce jointe) se rapatrient d'un clic depuis
Mails › Ma boîte e-mail : le réglage dit combien de messages dorment dans le
doublon depuis le branchement de la boîte, et les déplace dans le vrai dossier
(`envoisAilleurs`, `rapatrierEnvois`). Rien d'automatique, rien de supprimé.
Une estimation envoyée a toujours sa copie complète dans « Envoyés ».

**Envois individuels (MAV, 19/11/26).** Une proposition faite à la main
(jusqu'à cinq personnes) et la relance d'une seule personne sont de la
correspondance : copiées dans « Envoyés » (revirement partiel du retour #479,
qui reste vrai pour les salves et les relances groupées). Un message individuel
part de la boîte de l'agent **ou ne part pas** (`boiteObligatoire`) : plus de
repli sur une adresse de service.

**Relance d'une personne sans lien (MAV, 26/11, retour #642, revirement de la
règle du 28/09).** « C'est pas obligé de mettre le lien si on envoie le
dossier. » La relance d'UNE personne part dès que le PDF du dossier est joint ;
elle n'est retenue que s'il n'y a ni lien valable ni PDF. Le SMS, qui ne peut
rien joindre, et la **relance groupée** d'un bien exigent toujours le lien
(MAV, 01/12 : « ok pour la relance groupée avec un lien, il suffit de
l'ajouter »). Les **envois à quelques personnes** qui joignent le PDF
(proposition faite à la main, relance directe depuis la fiche contact en
e-mail seul) n'exigent pas de lien (MAV, 01/12).

**La signature, une seule partout (MAV, 10/12/26).** Tout e-mail qui part à
un client finit par :

    Cordialement

    Prénom NOM
    France Immeuble
    06 30 76 83 81

Une seule source : `signatureMail` (`lib/signature.ts`, pur, testé) — le nom de
famille en capitales (`nomSignature`), le téléphone à espaces (`telSignature`,
`+33` ramené à `0`). Branchée sur : la fenêtre « Relancer » (propriétaires),
les relances d'acquéreurs (à la main et automatiques), la proposition et la
commercialisation, l'estimation, l'offre transmise au propriétaire, la mise en
attente, le rapport de commercialisation, les e-mails de la vente (notaires),
les modèles de campagne (`{{agent}}`, `{{agent_tel}}` formatés à la fusion).
Victoire garde sa ligne « Assistante de … » et sa « Ligne directe » ; l'e-mail
« hors secteur » garde « France Immeuble & Pleinbail » (les deux exceptions
confirmées par MAV le 10/12). Tout nouvel e-mail client passe par
`signatureMail`.

**Commun aux deux routes :** doctrine héritée du netlinking — **validation
humaine avant tout envoi**. L'app prépare, MAV/agent envoie. Aucun envoi
automatique, jamais.

### 7.2 DVF / loyers
Déjà en base (§4.3). Consommation directe, aucune API externe.

### 7.3 Ubiflow / marketplace
Un `listing_lot` « prêt à vendre » → publication marketplace et/ou flux XML Ubiflow. Réutilise l'architecture flux unique déjà décidée.

**Le numéro de l'annonce est celui de l'agent en charge, jamais le standard**
(décision MAV 20/10/26). La charge utile envoie le contact du dossier
(`b.im.AGENT` → nom, poste, e-mail, portable) ; côté Plein Bail,
`reveler_telephone()` le révèle en priorité (migration `telephone_agent`) et
ne retombe sur le téléphone du compte France Immeuble qu'à défaut. Un bien
sans agent, ou dont l'agent n'a pas de portable, est **bloqué** à la
publication (`blocages`, clés `agent` / `agent_tel`).

### 7.3 bis Site France Immeuble — seconde destination

Décidé avec MAV le 21/10/26, contrat complet dans `docs/CONTRAT-SITE.md` (il
fait foi entre la session du BO et celle du site). L'essentiel : le BO **dépose**
dans la base Supabase du site (`omtkttpvfjsbnqsajcsp`, variables
`SITE_FI_SUPABASE_*`), le site ne lit jamais le BO ; le site poste ses
formulaires sur `/api/site/lead` (jeton `BO_LEAD_TOKEN`), qui ne sait
qu'enregistrer. Le BO ne crée aucune table dans la base du site. Le statut 5
n'est jamais en ligne, ni sur le site ni sur Plein Bail.

**Une fiche archivée sort de partout (11/12/26).** Montereau et Melun,
archivées « vendu » mais restées au statut 6, sont restées plus d'un mois sur
le site et sur Plein Bail : la diffusion ne lisait que le statut. `ficheArchivee`
(`lib/diffusion.ts`) passe avant tout dans `statutSite`, `statutCible` et
`droitPortail`. Le cron du site (`/api/site/tourner`) fait chaque heure les
retraits seuls (site : `rapprocherSite({ retraitsSeuls })` ; Plein Bail et
portails : `lib/bo/retraits-office.ts`), pour qu'un mandat échu sorte le jour
même ; à 3 h le rapprochement complet écrit les témoins `annonces_rapprochees_le`
et `annonces_en_ligne` dans `chiffres` (contrat §8).

### 7.4 Docusign (V2)
Mandats, contrats de mission, protocoles de départ locataire.

### 7.5 SMS — MailingVox, et lui seul

Décidé le 11/09/26. **Les SMS partent de MailingVox ; les e-mails restent sur
SendGrid.** MAV a MailingVox, et pour de la France métropolitaine c'est le bon
outil : STOP opérateur, horaires légaux et prix au SMS y sont natifs. Twilio a
servi de premier pont et n'a rien laissé derrière lui — tout tenait dans
`lib/bo/sms.ts`.

MailingVox a bien une API e-mail (pièces jointes, programmation, `email_reponse`
qui ferait le `Reply-To` agent), **mais la route de masse reste SendGrid** :
arbitrage de MAV, ne pas y revenir sans lui.

- `POST https://v3.mailingvox.com/api/envoyer/sms`, toute la liste en **un**
  appel. Réponse `{resultat: 1, id}` ou `{resultat: 0, erreurs: "24,38"}`.
- Variables : `MAILINGVOX_KEY`, `MAILINGVOX_EXPEDITEUR` (11 caractères,
  lettres et chiffres seulement), `MAILINGVOX_PLAFOND` (250), `MAILINGVOX_STOP`.
- **Programmation, pas automatisme.** MAV : « ce que je veux faire c'est une
  programmation ». Le contenu, la liste ET l'heure sont validés dans le même
  geste ; la machine attend, elle ne décide de rien. La doctrine §7.1 tient.
- **Horaires légaux** : lundi–samedi, 8 h – 22 h, hors jours fériés. MailingVox
  reporte d'office un envoi programmé hors créneau, il ne l'annule pas.
- **Tranché par MAV le 02/11/26 :**
  - le **numéro STOP** est le **36200** (celui de leur documentation, valeur
    par défaut de `MAILINGVOX_STOP`) ; le 36111 n'est plus utilisé ;
  - l'expéditeur RCS « France Immeuble » est **vérifié** chez MailingVox ;
  - le lien du dossier reste un lien **transfer.it** (pas de lien
    france-immeuble.fr). Reste à surveiller l'**erreur 61** (un lien dans le
    corps d'un SMS peut bloquer la campagne) sur le premier envoi.
- **Premier envoi RCS (02/11/26)** : un seul modèle pour l'instant, « un
  immeuble correspondant à votre recherche » — photo principale, type, ville
  (département), surface, renta potentielle, prix HAI, et trois boutons
  Intéressé / Pas intéressé / Télécharger le dossier. Texte et maquette :
  artifact « RCS clients France Immeuble ».
  - Code : `lib/bo/rcs.ts` (préparer la carte, créer le modèle chez
    MailingVox `/rcs/model/create` avec la photo en multipart, envoyer
    `/envoyer/rcs` type `single` avec un SMS de repli ≤ 145 car., lien
    transfer.it compris — MAV 02/11 : « il passait de mon côté »).
    Essai à un seul numéro dans Réglages › Envois, au compte de MAV seul.
  - **SMS de repli (MAV, 25/11, #635)** : il garde **toujours le rendement** ;
    la surface, puis le prix, sautent avant lui quand les 145 caractères
    manquent. Plus de « 3 = visite ».
  - Les boutons touchés arrivent en POST JSON sur `/api/mailingvox/rcs`
    (`traiterEvenementsRcs`), adresse à coller **à la main** dans le compte
    MailingVox (leur API ne la pose pas ; bouton « Copier l'adresse du
    webhook RCS »). **« Pas intéressé »** (bouton, ou « 2 » au SMS de repli)
    **refuse la proposition et coupe ses relances** (MAV, 02/11) ; une
    proposition déjà en visite / offre / vente ne recule pas. « Intéressé »
    est rangé sur la proposition, sans automatisme.
- **Réponses** : MailingVox les pousse sur `/api/mailingvox/{reponses,stops,accuses}`
  (secret `MAILINGVOX_WEBHOOK_SECRET`), rangées dans `fi_sms_entrant` et
  rattachées à la proposition. Les e-mails de réponse que MailingVox envoie
  en plus ne sont qu'un doublon.
- **Désinscrits** : `/api/stops` est lu avant chaque envoi, et
  `/api/contacts/blacklist` reçoit nos oppositions. C'est légitime — MailingVox
  est **sous-traitant** au sens du RGPD, pas un tiers : lui transmettre une
  opposition est la seule façon de la faire respecter par l'outil qui envoie.
  On ne pousse QUE des numéros, et QUE des oppositions — jamais une liste de
  contacts, jamais une adresse e-mail (celles-là regardent SendGrid).

### 7.6 Acquisition — Google Ads, puis tests, articles, réseaux

Décidé avec MAV le 10/11/26 : un menu **Acquisition**, à part du module
Mailing (« rester à part pour mailing »). **Réservé à MAV seul**
(ma.voci@france-immeuble.fr, revirement du 10/11 : « que la page et le menu
Acquisition ne soient disponibles que pour moi ») : menu, page, actions et
connexion Google passent par `estMav` / `exigerMav` (lib/auth/comptes.ts),
pas par le rôle direction. Quatre lots : 1 lire,
2 ajuster d'un clic (« À valider »), 3 tests A/B jugés aux mandats, 4 articles
du site et réseaux sociaux.

- **Lot 1 (livré le 10/11), lecture seule** : `app/acquisition/page.tsx`,
  `lib/bo/google-ads.ts`. Les jetons développeur ont disparu le 09/09/26 :
  l'accès passe par le projet Google Cloud (niveau API « Explorer »).
  **Connexion OAuth** (revirement du 10/11) : l'organisation Google de FI
  interdit les clés de compte de service (`iam.disableServiceAccountKeyCreation`),
  donc MAV clique « Connecter Google Ads » sur la page Acquisition ; le jeton
  de renouvellement est gardé chiffré (`MAIL_CRYPTO_KEY`) dans `fi_google_ads`
  (`lib/bo/google-ads-oauth.ts`, routes `/api/google-ads/{connexion,retour}`).
  Variables `GOOGLE_ADS_OAUTH_CLIENT_ID` / `_SECRET`, `GOOGLE_ADS_CUSTOMER_ID`,
  `GOOGLE_ADS_LOGIN_CUSTOMER_ID` (MCC, facultatif), `GOOGLE_ADS_API_VERSION`
  (v26). La voie compte de service (`GOOGLE_ADS_SA_JSON`) reste lue si une clé
  existe un jour. Posées par MAV lui-même ; guide : artifact « Brancher Google
  Ads au BO ».
- **Ciblage voulu par MAV (10/11)** : n'apparaître que sur « estimer / vendre
  immeuble Paris » et proches, jamais sur « vendre immeuble » seul ni pour la
  province. Moyens : mots-clés en correspondance exacte / expression qui
  contiennent la ville, exclusions, zone géographique en « Présence » seule.
  À proposer à MAV dès la connexion, puis appliquer sur son accord.
- **Le coût par mandat** vient de l'origine des formulaires : le site joint
  `attribution` (gclid, UTM, page d'arrivée, référent) à chaque formulaire
  (contrat site §18), rangé dans `fi_lead_origine` ; une estimation du site
  devient l'immeuble `app_site_<ref>`, dont on lit le mandat signé.
- **Lot 2 (livré le 10/11) : l'écriture, depuis le BO ET depuis Claude**
  (MAV : « je veux aussi l'écriture […] depuis Claude qui a accès au BO, tu
  pourras lire dans cette conversation et modifier au besoin les annonces »).
  Une seule porte : `lib/bo/google-ads-ecriture.ts` (`appliquer`), garde-fous
  purs dans `google-ads-changements.ts`, journal `fi_ads_journal` (source
  `bo` ou `claude`, motif, geste inverse → bouton « Annuler »). Le BO : boutons
  de la page Acquisition › Google Ads, chacun confirmé. Claude :
  `/api/claude/ads` (GET lit, POST applique ; clé `BO_CLAUDE_TOKEN` injectée
  par l'environnement, jamais vue). **Claude ne modifie que sur une demande
  de MAV dans la conversation**, avec un `motif` qui la cite, et peut d'abord
  vérifier sans rien changer (`essai`). C'est la validation humaine du §7.1,
  donnée dans la conversation au lieu d'un clic.
- **Garde-fous (mêmes pour le BO et Claude)** : un plafond de dépense par
  jour (somme des budgets actifs), posé par MAV dans le BO seul —
  sans lui, aucune hausse ni réactivation ; +30 % de budget et 30 points de
  modulation d'enchère au plus par changement ; pas de requête large ; une
  annonce n'envoie que vers france-immeuble.fr ; les listes d'exclusions
  partagées et les budgets partagés se modifient dans Google Ads.

### 7.6 bis Réponses des acquéreurs — la cloche (12/11/26)

Décidé avec MAV le 12/11 (maquettes A, B, C et D, toutes retenues). Une
réponse d'acquéreur à un envoi de dossier — e-mail relevé et rattaché à la
proposition, SMS, bouton de la carte RCS (Intéressé, Télécharger le dossier,
Pas intéressé), réponse depuis le compte du site — devient une ligne de
`fi_reponse`, créée par des **déclencheurs de la base** (migration
`reponses_acquereurs`) : aucun chemin d'entrée n'a à y penser.
- **Qui est prévenu : l'agent qui a envoyé le dossier** (AGENTs de la
  proposition, sinon son créateur).
- Une réponse reste **à traiter jusqu'au clic « Traité »** ; l'ouvrir ne
  suffit pas. « Noter un retour » et « Refuser » depuis la notification la
  traitent aussi.
- A : la cloche « Réponses » **en tête du menu de gauche** (toujours visible),
  panneau avec les gestes ; le nom ouvre la fiche contact habituelle.
  B : pastille sur « Propositions » de la fiche du bien, bandeau, étiquette
  « Nouveau » sur la carte. C : bloc du tableau de bord. D : **e-mail
  récapitulatif à l'agent seulement**, à 8 h et 14 h (cron de chaque minute),
  pas de notification sur le téléphone.
- Toutes sonnent (son « réponse », dans components/sons.tsx).
- Le tri des propositions du bien suit le dernier retour, tous canaux
  (retour #437 étendu le 12/11).
- **Remercier depuis la réponse (#691, MAV, 17/12)** : « répondre directement
  depuis le BO au client pour le remercier, avec un bouton qui génère le mail
  automatique […] dans un petit popup, pas dans l'onglet e-mail ». Bouton
  « Remercier » sur chaque réponse (cloche, fiche du bien, tableau de bord :
  `LigneReponse`, `components/cloche.tsx`) : une petite fenêtre préremplie —
  « Bonjour Monsieur NOM, / Merci beaucoup pour votre retour, c'est bien
  noté. » et la signature commune (`messageRemerciement`,
  `objetRemerciement`, `lib/bo/remerciement.ts`, purs, testés) —, retouchable ;
  « Envoyer et traiter » (`envoyerRemerciement`, `lib/bo/reponses-actions.ts`)
  part de la boîte de la personne connectée (boîte obligatoire), **dans le fil**
  de l'e-mail reçu quand la réponse en est un (`inReplyTo` / `references` via
  `envoyerPourAgent`), objet « RE : … » sans doublon ; note au suivi du contact,
  réponse traitée. Un contact supprimé ou sans e-mail : refusé.
- **Après un refus, proposer de remercier (MAV, 18/12)** : « quand je les
  refuse, qu'il me propose d'écrire un e-mail pour remercier du retour ». Le
  bouton « Refuser » d'une réponse, une fois le refus fait, demande « Écrire
  à … pour le remercier de son retour ? » et ouvre la même petite fenêtre (la
  ligne reste affichée tant qu'elle est ouverte). **L'e-mail reçu passe en
  « lu » et « répondu »** dans la boîte qui l'a reçu dès que le remerciement
  part (`marquerRecuLu`, `lib/mails/marquer-recu.ts`, d'après
  `fi_mail_entrant.boite` et `uid`) : « qu'il ne reste pas en non lu alors que
  j'ai répondu ». Un message déplacé depuis la relève n'a plus son UID : rien
  n'est marqué, sans erreur.
- **Le remerciement demande aussi l'avis sur les autres dossiers (MAV,
  18/12)** : « demande en plus leur avis sur tous les immeubles sur lesquels
  ils n'ont pas répondu. Des cases à cocher pour enlever certains immeubles,
  qui enlèveront la phrase dans le texte ». Après le merci : « Je profite de ce
  message pour vous demander votre avis sur les autres dossiers que je vous ai
  adressés : » puis une puce par bien (la ligne des relances et son lien
  transfer.it valable). Les dossiers : propositions « Envoyée » du contact,
  relances non coupées, bien encore à proposer (`biensEnVente`), sans réponse
  ni offre, hors le bien de la réponse (`autresDossiersSansReponse`,
  `lib/bo/remerciement-serveur.ts`). Cochés au départ ; une case décochée ôte
  sa ligne **même dans un texte retouché** (`avecDossiers`,
  `lib/bo/remerciement.ts`, pur, testé), le paragraphe disparaît avec le
  dernier. **La liste du BO** (MAV, 18/12 : une phrase réécrite à la main
  faisait ajouter une seconde liste à chaque case touchée) : celle qu'annonce
  la phrase du BO, sinon la dernière liste faite des seuls dossiers du contact
  (sa phrase réécrite est gardée). **Une liste écrite par l'agent** (#696,
  « deux dossiers très similaires : … ») ne bouge jamais. La fenêtre fait
  820 px et rien n'en déborde (#696).
- **Répondre comme à son e-mail, depuis « Traité » et « Refuser » aussi (MAV,
  18/12)**. Le bouton devient « Répondre ». La réponse part avec **son message
  cité dessous** (« Le 18/12/2026 à 10:12, Jean Dupont <…> a écrit : » puis
  « > … », `citation` / `avecCitation`, `lib/bo/interesse.ts`, purs, testés ;
  sa propre citation ôtée par `sansCitation`), montré à part dans la fenêtre.
  **« Traité »** ouvre la même fenêtre quand on peut écrire au contact, avec
  « Traiter sans répondre » ; **« Refuser »** l'ouvre d'office une fois le
  refus fait (« Fermer sans répondre »), sans la question d'avant. Sur un
  « intéressé » par SMS ou RCS, la fenêtre propose le message « intéressé »
  ci-dessous plutôt qu'un merci (sauf s'il est déjà parti d'office).
  **La vraie réponse à son e-mail (MAV, 18/12 : « je ne veux pas que ça fasse
  comme si c'était une réponse, je veux que ce soit la réponse à son e-mail »
  — dans son fil chez lui, et dans le mien).** Elle part de la boîte de la
  personne connectée avec `In-Reply-To` et `References` (son Message-ID et
  les siens), copie dans « Envoyés », son e-mail marqué lu et répondu ; l'objet
  est désormais **celui de son e-mail, tel quel** s'il commence déjà par une
  marque de réponse (« Re: », « RE : », « Réf. : »…), sinon « RE: » devant
  (`objetRemerciement`) — revirement du #691, qui réécrivait l'objet en
  « RE : … » et pouvait sortir la réponse de la conversation chez Gmail ou
  Outlook. En-tête `Thread-Topic` (`sujetConversation`, passé par
  `envoyerPourAgent` › `entetes`) pour la conversation d'Outlook.
  **La fenêtre de réponse vit dans la cloche du menu** (MAV, 18/12 : « j'ai
  cliqué sur refuser […] une fenêtre qui a fini par disparaître avant que je
  fasse quoi que ce soit ») : elle était posée dans la ligne de la réponse ;
  une fois la réponse traitée, la liste se rechargeait et l'emportait.
  `ouvrirReponse` (événement `bo:repondre`) → `HoteReponse`, monté dans
  `Cloche` (le menu, présent sur toutes les pages). #695 : dans le bloc du
  tableau de bord, une réponse traitée faisait s'étirer sa voisine et ses
  boutons (`.rep-l`, `.rep-c`, `.rep-gestes` alignés en haut).
- **E-mail d'office à qui répond « intéressé » (MAV, 18/12)** : « aux gens qui
  tapent 1 ou écrivent intéressé par RCS, depuis la boîte de l'agent, pas
  SendGrid […] on leur renvoie le lien et le dossier et on leur demande s'ils
  sont disponibles pour échanger dans la journée ». Exception voulue à la
  validation humaine (§7.1), comme les relances automatiques. `estInteresse`
  (bouton RCS « Intéressé », ou SMS « 1 », « oui », « intéressé », phrase
  courte qui ne le nie pas), `messageInteresse` (texte fixe, PDF joint, lien
  transfer.it, signature commune), `lib/bo/interesse.ts` ; envoi
  `passageInteresses` (`lib/bo/interesse-serveur.ts`, cron de chaque minute),
  **de la boîte de l'agent du dossier** (boîte obligatoire), entre 8 h et 20 h
  du lundi au samedi hors fériés, une fois par dossier et par semaine, pour les
  réponses reçues depuis la mise en ligne (`DEPUIS`) et de moins de trois
  jours. Rien ne part pour un contact supprimé ou sans e-mail, un bien qui
  n'est plus à proposer, un dossier sans PDF ni lien. La réponse garde ce qui
  est parti ou pourquoi rien n'est parti (`fi_reponse.auto_mail`,
  `auto_mail_le`, migration `reponses_mail_interesse`) ; la cloche l'affiche
  sous la réponse (« E-mail envoyé … », texte au clic), et une note va au
  suivi du contact. La réponse reste **à traiter**.
- **E-mail d'office à qui répond « pas intéressé » (MAV, 18/12)** : « pour
  ceux qui répondent négativement par SMS ce serait bien que l'e-mail soit
  envoyé automatiquement car ça prend beaucoup de temps à traiter. Il doit
  toujours partir de la boîte e-mail des agents. » Bouton RCS « Pas
  intéressé » (ou « 2 » au repli) et SMS courts qui disent non (`estNon` :
  « 2 », « non », « pas intéressé », « pas pour moi »… ; une question ou un
  long message se lit à la main). **Trois versions validées par MAV**, A (la
  sienne), B et D (`messageNon`, `objetNon`, `lib/bo/merci-non.ts`, purs,
  testés) : merci, à quoi sert sa réponse (les retours aux propriétaires,
  moins de relances), puis son avis sur les autres dossiers sans réponse
  (`autresDossiersSansReponse`, 15 au plus) ; une même personne ne reçoit
  jamais deux fois de suite la même (`choisirVersion`). La phrase sur sa
  recherche ne sort qu'avec plus de cinq autres dossiers, ou aucun, et au plus
  une fois par mois (`avecPhraseRecherche`). Sans autre dossier ni cette
  phrase, une dernière ligne propre à chaque version (« Je reviens vers vous
  dès qu'un dossier correspond à votre recherche. », MAV, 18/12) : l'e-mail
  ne finit jamais sur le merci seul. `passageNon`
  (`lib/bo/merci-non-serveur.ts`, cron de chaque minute) : 8 h – 20 h, lundi au
  samedi hors fériés ; les « non » d'une personne attendent dix minutes et
  partent en un e-mail ; un e-mail par personne et par semaine ; **de la boîte
  de l'agent** (boîte obligatoire), copie dans ses « Envoyés ». Un « non » écrit
  par SMS refuse la proposition comme le bouton (`refuserPasInteresse`).
  **L'e-mail parti, la réponse passe « traitée »** (`traite_par` = `auto`,
  confirmé par MAV le 18/12) — c'est le temps gagné ; sans boîte ou sans e-mail, elle reste à traiter.
  `fi_reponse.auto_mail` garde le texte (`type` = `merci_non`, `version`,
  `phrase`), une note va au suivi. Réponses reçues depuis le 18/12 à 18 h.
- **Réponses aux relances (16/11)** : la relance partait sans jeton, sa
  réponse restait « à choisir » et ne sonnait pas (32 réponses en souffrance
  depuis le 25/09). Chaque relance porte désormais un jeton dans son
  Message-ID (`relance_jeton` + `relance_objet` sur la proposition), que la
  relève reconnaît ; à défaut, l'objet de la relance, puis la ville **et** la
  relance des 21 jours qui précèdent la réponse départagent (`choisirParObjet`).
  « Paris 18 » vaut « Paris 18e ». Reprise faite le 16/11 : 30 rattachées,
  remises à traiter seulement si la proposition était encore « Envoyée ».

### 7.7 Relances clients — cadrées le 04/12/26

« Certaines catégories mériteraient qu'on fasse en automatique […] peut-être
tout en automatique si on valide les messages et qu'on ne fait pas d'actions
trop répétitives. Il faut qu'il y ait tout dans le suivi pour que je sache ce
qu'on a envoyé et quand. […] voir si le client répond à nos e-mails (comme dans
l'onglet suivi de vente) et ce qu'il répond. » C'est une **exception à
cadrer** à la règle « validation humaine avant tout envoi » (§7.1) : messages
validés une fois par catégorie, cadence plafonnée, chaque envoi et chaque
réponse visibles dans le suivi du contact.

**Cadrage validé par MAV le 04/12** (artifact « Relances et décisions », ses
réponses relues dans sa base) :
- **Fenêtre « Relancer »** en tête du tableau de bord, une colonne par message
  type, biens rangés d'office selon le statut et la dernière action, étape 2
  pour relire chaque message. Mêmes gestes, bien par bien, dans les trois
  petits points (estimation : « Lui envoyer un message » — faire le point,
  avis sur l'estimation, documents pour le mandat, documents à réunir après un
  appel ; commercialisation : « Envoyer le dossier à un acquéreur »,
  « Relancer les acquéreurs de ce bien », « Faire le point avec le
  propriétaire »).
- **Dossiers envoyés : automatique** (exception assumée au §7.1, messages
  validés une fois), J+2, +2, +3, +4 jours ouvrés depuis l'envoi précédent ;
  la 4e change d'objet et demande, très court, si l'on peut classer. **Jamais
  de relance à quelqu'un qui a répondu** (e-mail, SMS, RCS), même la nuit
  précédente : la vérification se fait juste avant l'envoi, et ces personnes
  vont dans la fenêtre, préparées, envoi ou abandon en un clic.
- **Classer reste à la main.** La carte dit « n relances sans réponse ». Une
  note en **étoiles** mesurera qui répond et qui ne répond pas, à côté des
  lettres A–D (qui restent).
- **Victoire, l'assistante (MAV, 04/12)** : les estimations non urgentes
  qu'un agent ne veut pas relancer lui-même passent à Victoire Vauclair, en
  relances **100 % automatiques** ; elle se présente comme **l'assistante de
  l'agent à qui la fiche appartient**. Dès qu'un client répond, la fiche
  revient à l'agent avec une alerte et les relances s'arrêtent.
- **Estimations envoyées** : J+2 « bonne réception, votre avis, un échange
  pour faire le point », la même à J+7 puis J+15 sans réponse. On ne classe
  jamais sans un non ferme ; ensuite, une estimation offerte chaque année.
  MAV ne veut rater aucune opportunité.
- **E-mails types** : trois modèles à cases (après un appel, après
  l'estimation, après le mandat) ; ce qui est au coffre arrive décoché ; le
  texte se retouche avant l'envoi. **Seul MAV modifie les modèles.**
  - Mandat : acte ou attestation de propriété ; pièce d'identité de chaque
    propriétaire, ou K-bis et pièce d'identité du gérant.
  - Dossier : état locatif à jour (surface, typologie, loyer hors charges) ;
    baux idéalement ; dernière taxe foncière ; plans et diagnostics
    idéalement ; photos intérieures, extérieures, parties communes ;
    dernières quittances s'ils en ont ; en copropriété, règlement, dernier PV
    d'AG, dernier appel de fonds, idéalement dernière régularisation.

**Lot 1 codé le 04/12 : la cadence des dossiers envoyés** —
`lib/bo/relances-auto.ts` (pur, testé), `relances-auto-serveur.ts`,
`relances-auto-actions.ts`, bloc Réglages › Envois « Relances automatiques »
(`components/reglages-relances-auto.tsx`).
- **Interrupteur éteint au départ, MAV seul** (`fi_reglages`, clé
  `relances_auto` : `active`, `depuis`). Seuls les dossiers envoyés depuis la
  date choisie à l'allumage sont relancés : la machine ne reprend pas
  l'historique. « Voir ce qui partirait aujourd'hui » montre les vrais
  textes, les comptes par étape et qui est gardé, sans rien écrire. **Ne pas
  allumer sans MAV** (pas de clic d'essai : le réglage est celui de la prod).
- Un **passage par jour ouvré** (lun.–ven. hors fériés), à partir de 9 h 30
  de Paris, rattrapé jusqu'à 18 h, par le cron de chaque minute ; la ligne du
  jour dans `fi_relance_auto_jour` est le verrou et garde le bilan. Une salve
  par agent signataire (`AGENTs` de la proposition) dans la file des relances
  (`fi_relance_salve`, `charge.auto` = le jour), par le relais SendGrid, sous
  le plafond du jour, PDF du dossier joint, **lien transfer.it exigé** (règle
  de la relance groupée) ; récapitulatif à l'agent en fin de salve.
- **Un e-mail par personne et par jour** : ses dossiers dus réunis ; une 4e
  qui tombe avec une relance ordinaire attend le jour ouvré suivant.
  Relances 1 à 3 = le texte de relance validé le 28/09 (`messageRelance`) ;
  4e = « … : puis-je classer le dossier ? », deux lignes (`messageClasser`),
  **texte à faire valider par MAV**.
- **Gardés sans envoi** (ils iront dans la fenêtre « Relancer ») : réponse
  depuis l'envoi du dossier — `fi_reponse`, tout e-mail reçu du contact ou de
  son adresse, SMS, bouton RCS, tous biens confondus —, pas de lien
  valable, pas d'agent. **Revérifié juste avant chaque e-mail**
  (`envoyerRelances`, option `auto`, `raisonDeSeTaire`) : retenu, pas compté
  en échec.
- Toute relance (à la main ou automatique) tient sur la proposition
  `relances_n` et `relances` (les dix dernières : date, rang, objet,
  automatique). Avant le 04/12, une `date_last_relance` vaut une relance. La
  carte dit « Relancé le … · n relances sans réponse », l'historique au
  survol.

**Nouvelle cadence, tranchée par MAV le 17/12** (revirement de la cadence
J+2, +2, +3, +4 jours ouvrés et de la 4e « puis-je classer ? ») : « toutes
les relances de dossier envoyé à J+2, J+4 et J+7, puis toutes les semaines ;
après J+7, grouper toutes les relances d'un client sur un e-mail ».
- `etapeDue` (`lib/bo/relances-auto.ts`, pur, testé) : jours **calendaires**
  depuis l'envoi (`joursDepuis`, heure de Paris), relances 1 à 3 à J+2, J+4,
  J+7 (`JOURS_DEBUT`), envoyées un jour ouvré ; ensuite **chaque lundi**
  (premier jour ouvré de la semaine, `premierJourOuvreDeLaSemaine`), au moins
  six jours après la précédente, **tant que le bien est en vente** (statut 5
  ou 6, non archivé : `biensEnVente`). Plus de 4e « puis-je classer ? » :
  chaque relance demande déjà si l'on peut archiver (`messageClasser` reste
  dans le code, plus appelé).
- **Périmètre au départ : tous les dossiers des biens encore en vente** (MAV),
  pas seulement ceux envoyés après l'allumage — case « Tous les dossiers des
  biens en vente » de Réglages › Envois (`depuis = "tous"`). Essai à blanc du
  17/12 sur les vraies fiches : ~300 relances le jour même, ~670 e-mails le
  premier lundi (jusqu'à 8 dossiers par e-mail) ; ~1 670 dossiers gardés faute
  de lien transfer.it valable.
  **Pas de relance sur un bien en attente ou sans mandat vivant** (MAV, 18/12 :
  « Brueil le mandat est fini […] et Drancy est en pause ») : `biensEnVente`
  (`relances-auto-serveur.ts`) suit la règle des biens à proposer
  (`proposable`, `lib/bo/a-proposer.ts`) — statut 5 ou 6, pas en attente,
  mandat de vente ou délégation « En cours » non échu. L'alerte des liens
  transfer.it lit la même liste.
  **Le récapitulatif de chaque salve automatique** (MAV, 18/12) va à l'agent
  qui signe **et en copie à MAV**, et donne chaque message distinct avec ses
  destinataires (`messagesDeLaSalve`, `relances-file.ts` ; `messages`,
  `copieA` de `recapSalveRelances`). Premier passage, 18/12 : 233 e-mails
  (299 dossiers), 26 gardés. **Allumé le 17/12 à 18 h 37 à la demande de MAV**
  (« allume les relances automatiques »), sans date de départ ; premier passage
  le vendredi 18/12 à 9 h 30. Victoire reste éteinte.
- **Le lundi, un e-mail par personne** réunit tous ses dossiers dus, **numérotés**,
  avec « Pour me répondre sur l'un d'eux, il suffit d'indiquer son numéro »
  (`messageRelance`) ; un e-mail groupé ne joint pas les PDF (liens seuls,
  sinon la pièce dépasserait le raisonnable). Chaque proposition garde son
  rang dans l'e-mail (`relance_rang`).
- **Rattacher une réponse à un e-mail groupé** (question de MAV, 17/12) : le
  jeton du Message-ID désigne le groupe ; `dossiersCites`
  (`lib/bo/rattachement.ts`, pur, testé) lit la réponse sans la citation : un
  numéro (« le 2 », « dossier 3 », « 2 » en tête), une ville ou une rue d'un
  seul des dossiers → rattachée à lui ; ~~sinon, « à choisir » parmi les seuls
  dossiers de cet e-mail (Mails)~~ — **revirement de MAV le 18/12** : « il faut
  que tu mettes la notification avec le retour de ce gars-là à chaque
  commercial, pour qu'il puisse noter le retour sur son bien ». Une réponse qui
  cite plusieurs dossiers, ou aucun, devient une réponse **à chacun** : une
  ligne de `fi_reponse` par dossier visé (les cités, sinon tous ceux de
  l'e-mail), chacune chez l'agent de son bien, texte précédé de « [Réponse
  commune à n dossiers] ». `reconnaitre` rend `groupe: true` et les
  `candidats` ; la relève l'écrit sur `fi_mail_entrant.groupe` ; le
  déclencheur `fi_reponse_mail` (migration `reponses_groupees_chaque_dossier`)
  crée les lignes, `source_id` = « id du mail:proposition ». Chaque dossier
  visé compte comme ayant répondu (plus de relance automatique dessus).

**Relancer les intéressés tant qu'ils n'ont pas fait d'offre (MAV, 22/12/26)**
— revirement partiel de « jamais de relance à quelqu'un qui a répondu » :
« il faut relancer les clients quand ils sont intéressés tant qu'ils n'ont pas
fait d'offre […] vous avez marqué votre intérêt par e-mail ou RCS pour ce
dossier, êtes-vous disponible dans la journée pour échanger sur ce dernier ? »
(cas d'Uzair KHAN, intéressé par Corbeil-Essonnes le 03/12, jamais relancé).
- **Qui** : une proposition « Envoyée » d'un bien encore à proposer
  (`biensEnVente`) qui porte une marque d'intérêt — bouton RCS « Intéressé »
  **ou « Télécharger le dossier »** (MAV : « oui bien sûr »), SMS « 1 » /
  « intéressé » (`estInteresse`), ou le bouton **« Intéressé »** posé à la main
  sur une réponse par e-mail ou du site dans la cloche (`marquerInteresse`,
  `lib/bo/reponses-actions.ts` : `interet_le`, la première marque gardée).
- **Cadence (MAV, 22/12 au soir : « pas tous les jours »)** : le premier
  message **le jour même** d'un « Intéressé » (c'est l'e-mail d'office de
  `passageInteresses` ; à défaut, le premier passage), **le lendemain** d'un
  simple téléchargement ; puis **2 jours, 2 jours, 7 jours** après le message
  précédent (`DELAIS_SUIVANTS`), puis **chaque lundi** (confirmé par MAV
  le 22/12 : « garder chaque lundi »). Comptent comme nos
  messages : les relances d'intérêt (`interet_relances` sur la proposition),
  l'e-mail d'office « intéressé » (`fi_reponse.auto_mail.envoye_le`) et la
  réponse de l'agent depuis la cloche (`fi_reponse.mail_envoye_le`). Une note
  « Manuel » d'un agent sur ce contact et ce bien fait repartir le compte.
- **Arrêt** : offre déposée (`couplesAvecOffre`), proposition qui n'est plus
  « Envoyée » (visite, refus, « pas intéressé »), relances coupées, contact
  supprimé, bien qui n'est plus à proposer, et **toute nouvelle réponse de sa
  part sur ce dossier** depuis notre dernier message (un clic RCS de plus ne
  compte pas) : il est en conversation avec l'agent.
- **Le message** (`messageInteret`, `objetInteret`, `lib/bo/relance-interet.ts`,
  pur, testé) : « Vous avez marqué votre intérêt pour le dossier de … »
  (« Vous avez consulté le dossier de … » pour un simple téléchargement), lien
  transfer.it, « Êtes-vous disponible dans la journée pour échanger sur ce
  dernier ? », signature commune ; plusieurs dossiers d'une même personne et
  d'un même agent : un e-mail, numérotés, liens seuls ; un seul dossier sans
  lien : le PDF joint.
- **Envoi** (`passageInterets`, `lib/bo/relance-interet-serveur.ts`, cron de
  chaque minute) : un passage par jour ouvré, 9 h 30 – 18 h, **sous
  l'interrupteur des relances automatiques**, verrou et bilan
  `fi_relance_interet_jour` (migration `relance_interet_jour`) ; **de la boîte
  de l'agent du dossier** (boîte obligatoire, copie dans ses « Envoyés ») ;
  noté sur la proposition et au suivi du contact. Réglages › Envois : « Voir
  les intéressés qui seraient relancés aujourd'hui » (MAV seul, rien n'est
  écrit) et les derniers passages.
- Essai à blanc du 22/12 sur les vraies fiches (pour le passage du 23/12) :
  42 dossiers dus, 39 e-mails (3 groupés), 29 sur un simple téléchargement ;
  marques d'intérêt de novembre et décembre 2026.

**Liens transfer.it à expiration (MAV, 18/12 : « envoie un e-mail à chaque
commercial quand ses liens arrivent à expiration pour qu'il les modifie »).**
Sans lien valable, la relance automatique d'un dossier ne part pas.
`lib/bo/liens-rappel.ts` (pur, testé), `liens-rappel-serveur.ts`
(`passageLiens`), dans le cron de chaque minute : un passage par jour ouvré,
de 8 h à midi (Paris), verrou `fi_lien_alerte_jour`. Biens au statut 5 ou 6
non archivés, lien du dernier dossier ; agent du mandat en cours, sinon de la
fiche, sinon MAV. Deux alertes par date de lien : à **sept jours** de
l'expiration (« j7 ») et une fois **périmé** (« fin »), marquées sur le
dossier (`lien_alertes`, marque posée avant l'envoi, rendue s'il échoue) ; un
nouveau lien, une nouvelle date, le compteur repart. L'e-mail (interne, à
l'agent) liste aussi ses autres biens en vente **sans aucun lien** — qui, eux,
ne déclenchent jamais un e-mail à eux seuls.

**Lot 2 codé le 04/12 : Victoire Vauclair, les vendeurs** (MAV, 04/12 :
« automatique pour les vendeurs avec Victoire, et avec les acquéreurs
automatique direct » ; « une vraie boîte »). `lib/bo/victoire.ts` (pur,
testé), `victoire-serveur.ts`, `victoire-actions.ts`.
- **On lui confie une fiche par « Transférer à un collègue › Victoire
  Vauclair — relances automatiques »** (carte du tableau de bord, fiches au
  statut 3 au plus ; mêmes droits qu'un transfert). `AGENT` ne bouge pas : la
  fiche reste à l'agent, Victoire se présente comme **son assistante**. La
  fiche porte `victoire` (`en_cours` / `rendue` / `terminee`, départ,
  relances). Pastille violette « Victoire · n/3 » sur la carte ; menu
  « Reprendre la main ».
- **Trois e-mails au propriétaire, J+2, J+7, J+15** (jours calendaires) depuis
  l'envoi de l'estimation, ou depuis le transfert s'il est plus récent ;
  envoyés un jour ouvré entre 9 h 30 et 18 h, **depuis SA boîte**
  (v.vauclair@…, à créer par MAV chez OVH et brancher dans Mails › Réglages,
  ligne « Victoire Vauclair », MAV seul ; rangée dans `fi_boite_agent` sous
  `VICTOIRE.id` = `fi_victoire`, relevée comme les autres). Sans boîte, rien
  ne part. Textes (`messageVictoire`) **à faire valider par MAV**.
- **Elle rend la fiche** (`rendue`, alerte e-mail à l'agent avec le message du
  propriétaire recopié, pastille orange jusqu'à « C'est noté ») au premier
  signe de vie depuis le départ : e-mail du propriétaire reçu dans n'importe
  quelle boîte, réponse rattachée, SMS, réponse d'un acquéreur ou e-mail
  rattaché au bien, statut passé à 4 ou plus, archivage. Trois relances sans
  réponse, sept jours après la dernière : `terminee`, rien n'est classé.
- **Son onglet au tableau de bord** (MAV, 10/12 : « voir ce qu'elle gère en
  ce moment ») : « Immeubles confiés à Victoire (relances) » dans le choix de
  l'agent (`VUE_VICTOIRE`, `/?agent=victoire`). Ses relances en cours, plus ce
  qu'elle a rendu ou terminé tant que l'agent n'a pas cliqué « C'est noté »
  (`dansLaVueVictoire`) ; chaque carte porte les initiales de l'agent à qui la
  fiche appartient. Ni fenêtre « Relancer », ni réponses d'acquéreurs, ni
  demandes du site : ce n'est pas un portefeuille. Défaut corrigé en chemin :
  le tableau de bord ne lisait pas le champ `victoire` des fiches (liste de
  clés de `getDashboardLive`), la pastille violette ne pouvait pas s'afficher.
- Passage toutes les cinq minutes dans le cron de chaque minute
  (`passageVictoire`). **Interrupteur « Victoire » éteint au départ, MAV seul**
  (`fi_reglages` › `relances_auto.victoire`, Réglages › Envois › Relances
  automatiques, avec « Lire ses trois messages »).
- Pas encore fait : l'estimation offerte chaque année après un silence, et
  les relances automatiques aux vendeurs sans Victoire (MAV : « on verra plus
  tard à l'usage »).

**Lot 3 codé le 06/12 : la fenêtre « Relancer » et les trois petits points**
— `lib/bo/fenetre-relancer.ts` (pur, testé), `fenetre-relancer-serveur.ts`,
`fenetre-relancer-actions.ts`, `components/fenetre-relancer.tsx`.
- Bouton « Relancer » dans la barre du tableau de bord (grisé sur la vue
  « tous les agents »). Colonnes : Dossier envoyé sans réponse, Avis sur
  l'estimation, Faire le point, Documents à réunir (après un appel), pour le
  mandat, pour le dossier. **Pas de colonne « Peut-on classer ? » côté
  propriétaire** (« on ne classe jamais sans un non ferme ») : la demande de
  classement est la 4e relance d'un acquéreur, dans la colonne Dossier.
- Rangement (`ranger`) : statut 3 avec estimation envoyée depuis moins de
  30 jours → avis à J+2, J+7, J+15 ; propriétaire qui a répondu, trois avis
  sans réponse, estimation plus ancienne ou sans envoi → Faire le point,
  **coché seulement entre 21 et 60 jours sans nouvelles** (sur les vraies
  fiches, une quarantaine d'estimations de 2019–2023 partaient sinon d'un
  clic) ; statut 4 → documents pour le mandat, puis pour le dossier une fois
  le mandat signé ; statuts 5–6 → les acquéreurs à la cadence des relances
  automatiques (`analyserRelances`, la même lecture que la machine), dus
  cochés, gardés décochés avec leur motif et « Ne plus le relancer ». Rien
  pour un bien en attente, confié à Victoire, sous offre, ou en 1–2. Un
  propriétaire à qui l'on a écrit depuis moins de 5 jours n'est pas coché.
  Relances automatiques allumées : la fenêtre ne montre pas ce qu'elles
  envoient (dossiers partis depuis l'allumage), pour ne pas doubler.
- **Mandat et dossier : une seule ligne, un seul e-mail (MAV, 09/12)** —
  « en général c'est un seul e-mail qui fait les deux ». La colonne et le menu
  disent « Documents pour le mandat et le dossier » (`docs-vente`) ; l'e-mail
  a deux parties, « Pour le mandat » puis « Pour le dossier », sur le ton des
  e-mails de MAV ; mandat déjà signé, il ne reste que la partie dossier. Les
  messages partis sous les anciens noms (`docs-mandat`, `docs-dossier`)
  comptent comme celui-ci. Listes reprises de ses e-mails : K-bis, identité du
  gérant ou de chaque propriétaire, justificatif de propriété ; surfaces Carrez
  et loyers HC, baux, diagnostics, taxe foncière recto verso, taxe sur les
  bureaux (s'il y a des bureaux), charges annuelles, plans, photos.
  **Le texte est celui que MAV a écrit le 09/12, mot pour mot** : « Suite à
  notre rendez-vous, vous trouverez ci-après les éléments… », « Pour le
  mandat, qui nous permettra de présenter le bien à nos clients : », « Pour la
  constitution du dossier : », puis la signature commune (§7.1). La partie mandat finit par « Le prix
  net vendeur dans l'état (j'avais noté 1,9 M€) » — le `prix_nv` de la fiche,
  sans parenthèse à défaut. Une case cochée ou décochée ajoute ou retire sa
  ligne **même dans un texte déjà retouché** (`basculerPiece`), à sa place ;
  une partie vidée perd son titre.
- Pièces des e-mails de documents (`piecesDemandees`) ; « après un appel »
  demande la liste du dossier. Ce qui est au
  coffre (reconnu au nom du fichier) arrive décoché. Le texte suit les cases
  tant qu'il n'est pas retouché. Les modèles sont dans le code : **seul MAV
  les change** (par une demande, pas d'éditeur de modèles pour l'instant).
- Envoi : au propriétaire, de la boîte de la **personne connectée**
  (boîte obligatoire), noté au suivi du bien (« E-mail « … » envoyé à … ») et
  sur la fiche (`relances_proprio`, 20 derniers) ; aux acquéreurs, par la file
  des relances (`lancerSalveRelances`), signé de l'agent de la fiche, une salve
  pour tous les biens cochés. Une personne due sur deux biens le même jour
  reçoit deux e-mails (pas de fusion entre biens dans la fenêtre).
- Menu d'une carte : statuts 2–4, « Lui envoyer un message… » (faire le
  point, avis à partir de 3, documents pour le mandat, pour le dossier en 4,
  documents après un appel) ouvre la fenêtre sur ce seul bien, étape 2 ;
  statuts 5–7, « Relancer les acquéreurs de ce bien » ouvre la relance groupée
  de la fiche (`/bien/<id>?ecran=propositions&relancer=1`) et « Faire le point
  avec le propriétaire » la fenêtre.

### 7.8 Étude de découpe — DVF autour de l'immeuble (15/11/26)

Onglet « Étude découpe » de l'état locatif (option A « par typologie », choisie
par MAV). `lib/bo/etude-decoupe.ts` calcule (pur, testé), `etude-decoupe-serveur.ts`
va chercher, `/api/etude-decoupe` sert l'écran, `/api/facade-dvf` les façades.
- Ventes DVF géolocalisées (data.gouv.fr) d'un seul local, gardées par commune
  et par année dans `fi_dvf_cache` ; années de construction BDNB (API ouverte,
  10 lignes par appel : paginer) par clé d'adresse BAN.
- **Décisions de MAV** : historique **6 mois, 12 au plus** (comptés depuis la
  dernière vente publiée par DVF, qui a plusieurs mois de retard) ; rayon
  **300 m** au départ (450, puis 600 m si moins de 8 ventes) ; surface ±20 % ;
  ventes **avec annexes gardées mais signalées** ; on écarte une vente **ou tout
  un immeuble** ; valeur **libre et occupée** (rendement type par typologie) ;
  ventes à la même adresse gardées ; caves et parkings **au forfait saisi**
  (DVF ne les distingue pas).
- Façades Street View : **à l'écran seulement**, jamais dans un dossier ni une
  annonce (conditions Google). Chaque façade est facturée une fois puis gardée
  dans le seau (`dvf-facades/`).
- Les réglages (exclusions, rendements, forfaits) vivent sur la fiche,
  `etude_decoupe`, et s'enregistrent par le bouton **Enregistrer** comme
  l'état locatif (saisie gardée en mémoire, §10 nonies ; MAV, 10/12, #667).
- **La recherche est gardée** (MAV, 10/12, #667) : la première recherche de
  ventes est rangée dans `fi_dvf_cache` sous `etude:<immeuble>` (serveur
  seul, `etudeGardee`) et ne se refait que sur « Refaire la recherche ».
- Chaque vente a un lien **Street View** (Google Maps, nouvel onglet, #665) ;
  chaque logement de l'évaluation lot par lot a ses liens **leboncoin** et
  **SeLoger** : même commune, appartement ou maison, même nombre de pièces,
  surface ± 5 m², à la vente (`lib/bo/annonces-concurrence.ts`, pur, testé).
  Des liens seulement : le BO ne lit pas les portails. Le lien SeLoger
  (`list.htm`, commune par son code INSEE à six chiffres) n'a pas pu être
  essayé depuis le BO : à défaut de code INSEE, la page de la ville.
- **Évaluation lot par lot (MAV, 15/11)** : chaque lot reçoit une prédiction
  (surface × prix au m² du secteur, médiane de sa typologie) que l'agent ajuste
  en % — étage, état, extérieur (balcon, terrasse), autre, avec une note
  (`etude_decoupe.lots`). Les totaux suivent les lots ajustés. Un **local
  commercial loué s'évalue au rendement** (loyer / rendement de la ligne
  Locaux), comparé au prix au m² du secteur ; libre, au prix du secteur.
- **Vue « Valeurs » de l'état locatif (MAV, 15/11)** : « un état locatif dans
  lequel j'ai une prédiction du prix que tu me proposes, et moi je mets à la
  main le prix qui me plaît, lot par lot ». Colonnes Prédiction (celle de
  l'étude, `components/predictions-lots.ts`), **Prix retenu** (champ
  `prix_retenu` du lot, `bo_lot`, enregistré avec le bouton Enregistrer) et
  €/m² avec l'écart à la prédiction. La flèche ↓ reprend la prédiction arrondie
  au millier.
- **Vue « Copropriété » (MAV, 15/11)** : tantièmes (`tantiemes`), « Vendu
  avec » (`vente_avec` : une cave ou un parking rattaché à un appartement pour
  la vente, **au cas par cas**, seul par défaut), prédiction, **prix HAI** (le
  prix retenu est **honoraires inclus**, tranché par MAV), honoraires et net
  vendeur. **Un seul mandat pour l'immeuble** : son `honos_taux` ventile chaque
  prix HAI (HAI ÷ (1 + taux)), 5 % sans mandat ; le minimum du barème n'est pas
  appliqué lot par lot. Prochain lot : publier chaque lot sur les portails
  (SeLoger, Leboncoin…) — « publipostage » au sens de MAV — par un
  multidiffuseur, compte de FI à fournir.

---

### 7.8 bis Dossier de présentation — un tableau de charges trop long (20/11/26)

La page « État financier » porte quatre tableaux : à l'interligne normal elle
ne tient que cinq lignes de charges (avec deux lignes de revenus). Argenteuil,
douze charges, perdait son tableau « Rendement » sous le pied de page. Règle
tranchée par MAV (`lib/bo/dossier-charges.ts`, pur, testé) :
- **d'abord resserrer les lignes** (classe `tasse` : 9,5 → 7,1 mm), polices
  inchangées (retours #223 à #239) — seulement quand la page déborderait ;
- **au-delà de treize charges**, la page ne garde que les **taxes** une à une
  (foncière, bureaux, balayage…) et réunit le reste sur « Autres charges
  (n postes, détail page suivante) » ; une page **« Détail des charges »** suit.
Les totaux ne bougent pas. Un dossier déjà enregistré garde son PDF : il faut
en refaire une version pour profiter de la correction.

Les lignes de même type ne sont **pas** réunies (MAV : « non, garde »). Pour
les distinguer, toute charge peut porter une **précision** (`type_autre`,
ouverte à tous les types le 20/11) que le dossier imprime : « Entretien —
chaudière » ; une ligne « Autre » précisée ne garde que sa précision
(`nomCharge`).

**La longueur de façade a disparu du BO** (MAV, 20/11, revirement du retour
#241 : « ça ne sert à rien et ça nous rajoute une action ») : ni demandée, ni
saisie, ni imprimée. `ter_facade` reste en base sur les anciennes fiches.

---

### 7.9 Rapport de commercialisation — le point envoyé au propriétaire (19/11/26)

Décidé avec MAV le 19/11 (maquettes : artifact « Rapport de commercialisation »).
Un bouton en tête du **Suivi de la vente** (`components/rapport-commercialisation.tsx`),
en trois temps : **contrôle** (« as-tu bien tout noté ? »), **rédaction**,
**aperçu et envoi**. Rien ne part sans le clic de l'agent.
- `lib/bo/rapport-commercialisation.ts` calcule (pur, testé) : actions, chiffres,
  retours, visites, offres, baromètre et **contrôles** — une offre écrite dans
  un retour de visite et jamais saisie, des réponses non traitées, un
  « Intéressé » sans suite, une visite passée ni faite ni annulée.
  `rapport-serveur.ts` lit, `rapport-contenu.ts` fait le premier jet,
  `rapport-html.ts` met en forme, `rapport-actions.ts` porte les gestes.
- **Format** : un e-mail mis en forme (« l'essentiel » : quatre chiffres, trois
  paragraphes) **sans aucune image** — tableaux et styles sur chaque balise,
  600 px au plus, lisible sur mobile — et un **PDF joint** (compte rendu
  complet, puis diagnostic). L'aperçu appelle les mêmes fonctions que l'envoi.
- **Aucun nom d'acquéreur** dans le rapport : initiales du prénom et du nom,
  et profil (« M. D. — marchand de biens », retour #626). Le nom complet
  n'apparaît qu'à l'écran de l'agent (contrôle et rédaction), jamais dans
  ce qui part ni dans ce qui est gardé. La **note A à D** est affichée, avec la légende de MAV : A a
  déjà acheté ; B a déjà visité ou fait une offre, ou acteur reconnu ; C nous
  avons déjà échangé, sans visite ni offre ; D inscrit de lui-même sur le site,
  sans échange.
- **« Ce qui plaît / ce qui bloque », les pistes, les prix cités** : l'IA
  propose (elle ne reçoit que des retours sans nom et des chiffres), l'agent
  corrige. Chaque retour et chaque visite se décoche : une note interne n'est
  pas pour le propriétaire (la visite a `commentaire_externe`, pris en
  priorité ; à défaut `rex_fi`, signalé « à relire »).
- **Rien de rédigé ne part sans avoir été relu** (MAV, 19/11) : chaque bloc
  que l'IA peut écrire — ce qu'on retient, ce qui plaît, ce qui bloque, les
  prix cités, chaque piste, la suite — a sa case. Ce que l'IA propose arrive
  **décoché** ; un bloc décoché ne part pas, et l'aperçu le rappelle. Ces
  listes se saisissent en texte libre et ne se découpent qu'au départ (#625 :
  les redécouper à chaque frappe avalait les espaces).
- Destinataires : **les vendeurs du bien seulement** (vérifié côté serveur). Le
  rapport part de la boîte de celui qui l'écrit, et reste rangé dans
  `fi_rapport_commercialisation` (le PDF se refait à la demande).
- **Diffusion** : les retombées Plein Bail sont demandées **sur la période du
  rapport** (`retombeesAnnonces(refs, { depuis, jusquA })`, action `retombees`
  avec `depuis` / `jusqu_a`). Depuis le 19/11, Plein Bail rend en plus
  `periode`, `visiteurs`, `position_moyenne`, `alertes`, `sources` (recherche,
  alerte, direct, moteur, site, externe) et `serie` ; `blocPleinBail`
  (`rapport-contenu.ts`) les met en tuiles et en une phrase d'origine. Un
  compteur absent ne s'affiche pas — jamais « 0 » pour « on ne sait pas ». La
  série par jour n'est pas encore dessinée.
- **Une proposition fermée d'office n'est pas une réponse** (20/11) : une
  proposition « Refusée » dont le motif est administratif (`motifAdministratif` :
  « annulée automatiquement » à l'acceptation d'une offre, doublon, ancien
  dossier, mise à jour) ne compte ni comme un répondant ni comme un refus, et
  son motif ne part pas au propriétaire. Sur les vraies fiches, 2 459
  annulations d'office gonflaient les répondants (387 sur 408 pour un bien).
- **Le rappel du lundi (20/11)** : chaque lundi à 8 h de Paris, un e-mail **à
  l'agent** — jamais au propriétaire — liste ses biens en vente sous mandat
  (statuts 5 à 7, mandat de vente « En cours », agent du mandat sinon de la
  fiche) : rapport à envoyer et ce qu'il y a de nouveau depuis le dernier,
  biens sur lesquels il ne s'est rien passé, biens à jour (rapport de moins de
  sept jours). Rien si tout est à jour. Un bien sans agent actif va à la
  direction. `lib/bo/rapport-rappel.ts` (pur, testé),
  `rapport-rappel-serveur.ts`, cron `/api/rapports/rappel` (toutes les dix
  minutes le lundi matin, l'heure de Paris lue dans le code), une ligne de
  `fi_rapport_rappel` par agent et par semaine. Essai à sa seule adresse :
  Réglages › Envois, « M'envoyer le mien maintenant ».
- **Reste à faire** : les vues et impressions du site France Immeuble (le site
  ne les transmet pas) ; SeLoger et Leboncoin quand le multidiffuseur
  existera ; borner un rapport au mandat en cours quand un bien a été
  commercialisé plusieurs fois (aujourd'hui il remonte au tout premier envoi).

### 7.9 bis Raisons de refus et prix indicatifs (31/12/26)

Décidé avec MAV les 30 et 31/12 (artifact « Rapport hebdomadaire au
propriétaire », trois tours). Un refus d'acquéreur se saisit en **raisons**,
plus en texte libre : c'est ce qui permettra au rapport de dire ce qui bloque,
et au propriétaire d'entendre qu'il faudra baisser le prix.
- **Huit raisons et « Autre »** (`RAISONS`, `lib/bo/raisons-refus.ts`, pur,
  testé), en deux familles : le bien (prix / rendement, emplacement, locatif /
  composition, état / travaux, immeuble / produit) et l'acquéreur (hors de sa
  recherche, n'achète plus, sans justification). Plusieurs raisons possibles ;
  sur chacune une précision **facultative**, texte prérempli d'un clic
  (« Trop cher », « Trop de commerce », « Bail trop court »…) ou ses mots.
  Gardées sur la proposition : `refus_raisons` (`[{cle, texte}]`),
  `refus_raisons_le`, `refus_raisons_par` ; `motif_refus` reste écrit
  (`resumeRaisons`) pour tout ce qui l'affiche.
- **Une seule fenêtre** (`FenetreRefus`, `components/refus-raisons.tsx`) :
  fiche du bien, carte de proposition (fiche contact), cloche (montée dans
  `HoteReponse`, comme la fenêtre de réponse). Une ligne « fermer sans raison »
  garde les fermetures administratives de l'ancien menu (doublon, mise à jour
  du dossier, ancienne commercialisation). La raison que suggère le message
  reçu est choisie d'office (mots-clés, `raisonDuTexte`) — **sans IA, aucun
  token** (MAV, 31/12).
- **« Prix / rendement » demande à l'acquéreur à combien il se
  positionnerait** : case cochée au départ (MAV, 31/12), e-mail visible dans la
  fenêtre, parti de la boîte de l'agent au clic du refus, dans le fil de son
  e-mail depuis la cloche (`refuserAvecRaisons`, `messagePrix`,
  `lib/bo/refus-actions.ts`) ; `prix_demande_le` sur la proposition, note au
  suivi. Sa réponse : le montant est repéré (`montantCite`, « 850 000 »,
  « 850 k€ », « 0,85 M€ ») et la cloche propose « Prix indicatif : 850 000 € ?
  Confirmer » → `prix_indicatif` (`confirmerPrixIndicatif`). Le mot « prix
  cité » de la maquette a été remplacé par **prix indicatif** (MAV : « on
  comprend pas trop »). Il ira dans le rapport au propriétaire (MAV : « au
  propriétaire »).
- **D'office** : bouton RCS « Pas intéressé », SMS « non » / « 2 », « pas pour
  moi » du compte du site → « Sans justification ». L'e-mail automatique
  « pas intéressé » ajoute une ligne qui demande ce qui l'a arrêté
  (`LIGNE_RAISON_NON`, MAV : « oui, une ligne »).
- **Onglet « Retours » de la fiche** (`EcranRetours`,
  `components/retours-bien.tsx`, `chargerRetoursDuBien`) : barres par raison
  (clic = filtre), prix indicatifs, liste des refus ; « Corriger » rouvre la
  fenêtre en mode correction (`corrigerRaisons`). **L'historique n'est pas
  réécrit** : un refus d'avant les raisons est classé à l'affichage d'après son
  motif écrit (`classerTexte`), marqué « classé d'office ».
- **Ce que disent les 7 715 motifs du fichier** (relevé du 30/12, fermetures
  administratives écartées, 3 918 restants) : côté bien, prix / rendement 33 %,
  locatif 31 %, emplacement 26 %, état 5 %, immeuble 5 % ; côté acquéreur,
  n'achète plus 861, hors recherche 712, sans justification 434.
- **Le site France Immeuble** (demande du 30/12 : « ce que recherchent nos
  investisseurs en murs ») : `fi_chiffres_murs()` (migration
  `chiffres_murs_site`) calcule `acheteurs_murs_<type>`, budgets en déciles
  (`_budget_min`, `_median`, `_max`), `_rendement_min` (1er décile), et sur
  douze mois `_refus_total` et `_refus_<motif>` (prix, rendement, emplacement,
  locataire, bail, travaux, taille ; `fi_motif_site`, mêmes règles que le BO) ;
  `deposerChiffres` les ajoute à la table `chiffres` à 9 h et 19 h. Types :
  `commerce`, `bureaux`, `activite` (destination Logistique) — une recherche
  compte quand elle accepte la destination **sans le logement** ; pas de
  `retail`, que le BO ne distingue pas du commerce. Un bien de murs = des lots
  sans logement. L'export CSV des retours (partie 2) reste à faire.
- **Reste** : le rapport au propriétaire R2 (lettre, tableau « cette semaine /
  depuis le début », échelle des prix avec l'estimation et les prix
  indicatifs, phrase « Ce que ça dit du prix ») et son annexe « Retours des
  acquéreurs ».

### 7.10 Notes des acquéreurs — elles montent toutes seules (20/11/26)

La légende de MAV (19/11) fait foi : **A** a déjà acheté ; **B** a déjà visité
ou fait une offre, ou acteur reconnu ; **C** nous avons déjà échangé, sans
visite ni offre ; **D** inscrit de lui-même sur le site, sans échange.

- **Une seule note, sur le contact** (`bo_contact.data.Note`). Chaque
  recherche en porte la copie, tenue par un déclencheur — c'est elle que lisent
  les salves. Avant, les montées d'office ne touchaient que le contact : la
  salve suivante continuait de lire l'ancienne note.
- **Une seule porte pour monter : `fi_note_monter(contact, note, motif)`**
  (migrations `notes_acquereurs_*`). Des déclencheurs de la base l'appellent :
  offre « Vendu » → A ; visite « Effectuée » ou offre déposée → B ; suivi
  « Manuel » écrit par un agent → C. Le BO l'appelle aussi pour la visite
  programmée (retour #523, antérieur). Ne pas écrire `Note` par un autre chemin
  pour une montée d'office.
- **Saisi à la main → C (MAV, 01/12, #646)** : un acquéreur créé par un agent
  (`createContact`, case « Acheter », sans source Site ni Portail, sans note
  choisie) et une recherche saisie par un agent (`enregistrerRecherche` sans
  `origine`) appellent `fi_note_monter(…, 'C')`. Une fiche née du site ou d'un
  portail reste D.
- **On ne fait que monter.** Une note qu'un agent **baisse à la main** garde la
  trace (`note_baissee`) et ne remonte pas d'office au niveau d'où elle vient ;
  un acte plus fort la remonte quand même (baissée de B à C : une vente la
  passe en A).
- **Le C ne classe que des acquéreurs** (#605) : case « Acheter » cochée ou au
  moins une recherche. Piège vécu le 20/11 : `not (x = 'true' or …)` vaut NULL
  quand la case est absente, et un `if NULL` ne garde rien — 277 fiches de
  vendeurs sont passées en C quelques minutes. Toujours `coalesce`.
- **C sur simple réponse d'un acquéreur (accord de MAV le 01/12)** : e-mail,
  SMS, « Intéressé » de la carte RCS, compte du site — déclencheur
  `trg_fi_note_reponse` sur `fi_reponse` (migration
  `notes_acquereurs_c_sur_reponse`). Sortir du D donne l'agent attitré et
  l'off-market sur le compte du site (`compte-site.ts`). Reprise faite le 01/12
  (deux contacts).
- **Inscrit du site jamais contacté → D** (MAV, 01/12 : « attention à ce que ce
  ne soient pas des robots »). `fi_note_monter` ne pose que A, B ou C ; un D
  sur un contact sans note s'écrit avec `fi.note_auto` et une ligne au journal.
  Un formulaire au contenu absurde (« hghg ») n'est pas classé : on le signale.
- `fi_note_journal` garde chaque passage (de, à, motif, date), ceux faits à la
  main compris. La fiche contact dit d'où vient la note affichée, et
  n'enregistre la note que si l'agent l'a changée (une fiche restée ouverte
  remettrait sinon l'ancienne valeur, lue comme une baisse voulue).
- Le compte du site reçoit une note montée d'office à la reprise de 3 h
  (`deposerTousLesComptes`), pas dans la minute.

### 7.11 Vente par lot — découpe et locaux commerciaux (cadrage du 20/11/26)

Cadrage : artifact « Vendre des lots : appartements à la découpe et locaux
commerciaux » ; maquettes de l'étape 1 : artifact « Dossier local commercial ».
MAV a répondu à tout le 20/11 et donné son accord pour l'étape 1.

**Le principe : une fiche = une chose à vendre.** Un lot mis en vente est une
fiche comme les autres, rattachée à son immeuble ; propositions, visites,
offres, annonces, suivi de la vente et tableau de bord ne changent pas.

**Ce qui décide des pages (fiche et dossier) : la copropriété, pas le
contenu.** Un bien en copropriété reçoit les pages « Copropriété » et « Bail
et locataire » ; commerce, bureaux ou local d'activité, c'est le même dossier.
Un immeuble mixte garde le dossier d'immeuble, **sans** page Bail et
locataire. Seule exception à venir : le dossier d'un appartement vide (plans,
exposition, écoles et commerces, diagnostics expliqués, frais d'acte estimés,
rendement, travaux).

**Locaux commerciaux.** Toujours les murs, loués ou vides — jamais un fonds
ni un droit au bail. Un mandat par local. La société locataire se préremplit
depuis son SIREN (registre public, déjà utilisé par le BO) ; le chiffre
d'affaires donné de vive voix se saisit à part. Enseigne, société et chiffre
d'affaires dans le dossier : « si on peut, mais pas forcément tout le temps »
— un choix à chaque dossier, et jamais dans une annonce publique (§8.3). Les
renseignements arrivent au fil de l'eau : une ligne vide ne s'imprime pas.

**Étape 1, livrée le 20/11 : le bien en copropriété vendu seul.**
- **Un seul renseignement sur la fiche** (`bo_immeuble`) : `en_copropriete`.
  Il se pose à la création (« Que vend-on ? » : un immeuble entier, ou un bien
  en copropriété) et se corrige par la puce sous le prix, en tête du menu de la
  fiche. **Revirement de MAV le 20/11** : la « nature » (local commercial,
  appartement…) demandée à la création le matin a disparu — « le type de bien
  se lit dans la partie état locatif », et on dit « logement », pas
  « appartement » (ce peut être une maison).
- `en_copropriete` ouvre « Bail et locataire » et « Copropriété » ; un lot
  « Commerce » à l'état locatif y ajoute « Emplacement commercial »
  (`components/lot-copro.tsx`). Blocs enregistrés entiers sur la fiche :
  `bail_local`, `locataire_local`, `copro`, `emp_commerce` (`updateLotCopro`).
- **Les lots de copropriété ne sont pas les lignes de l'état locatif** (MAV,
  20/11, rue Damrémont : deux lots aux tantièmes différents sous un seul
  bail). Ils se saisissent sur la page Copropriété (`copro.lots` : numéro,
  désignation, tantièmes) ; l'état locatif garde une ligne par chose louée.
- Un bien en copropriété **ne renseigne ni terrain ni PLU** : la fabrication
  du dossier ne les réclame pas et le dossier n'imprime pas le bloc.
- **L'état locatif reste la source** du loyer, du type de bail, de la date
  d'effet, du dépôt et de l'indice : la page les relit
  (`etatLocatifDuLot`), elle ne les recopie pas. Elle n'ajoute que les clauses
  et la société. Les loyers de l'état locatif sont **mensuels**.
- `lib/bo/lot-copro.ts` (pur, testé) : échéances triennales (la veille de
  l'anniversaire), congé six mois avant, durée ferme restante, rendement,
  taux d'effort (comptes publiés d'abord, chiffre déclaré à défaut et nommé
  comme tel), lecture du registre (`societeDuSiren`).
- Dossier : `lib/bo/dossier-lot.ts` (pur, testé) ajoute « Le bail », « Le
  locataire et les chiffres » et « Copropriété » après l'état locatif. Le
  locataire n'est nommé que si la case « Nommer le locataire dans ce dossier »
  est cochée à la fabrication (`locataire_nomme` sur `bo_dossier`, décochée
  au départ). Le dirigeant, la note interne et les concurrents ne s'impriment
  jamais.
- Pas encore fait : résumé du procès-verbal par l'IA, transports et commerces
  voisins proposés d'office, dépôt du bail depuis la page, couverture propre
  au local, version « local libre » de la page.

**Étape 2, première tranche (22/11/26 ; en ligne avec le lot D le 22/12) : scinder.**
- État locatif › vue Copropriété d'un immeuble entier : le panneau « Vendre
  les lots à part » (`components/scission.tsx`) liste les **unités de vente**
  — un lot, et les caves ou parkings « vendus avec » lui ; une cave non
  rattachée se vend seule — avec un bouton par unité et un bouton pour toutes.
  Rappel si le règlement de copropriété n'est pas au coffre (reconnu à son
  nom de fichier) ; il ne bloque pas.
- `scinderLots` (`lib/bo/scission-actions.ts`, calcul pur et testé dans
  `lib/bo/scission.ts`) crée **une fiche `bo_immeuble` par unité** :
  `lot_de` (l'immeuble), `lots_origine`, `lot_libelle` (« Lot 2 — T2, 2e
  étage, 34 m² + cave 12 »), `en_copropriete`, adresse, propriétaire, agent,
  données d'emplacement ; prix = somme des `prix_retenu` (HAI), ventilé au
  taux du mandat de l'immeuble. Ni terrain, ni PLU, ni descriptif du bloc.
- **La fiche du lot a ses propres lignes** : copie du lot, de son bail, de son
  locataire et de l'adresse, chacune avec `origine` (la ligne de l'immeuble).
  Choix assumé : tout ce qui lit « les lots d'une fiche » marche sans rien
  changer, version en ligne comprise. **Les lignes restent synchronisées
  (MAV, 25/12 : « Go synchro après scission »)** : une ligne et ses copies
  forment un groupe (`origine`) ; tout champ modifié sur l'une — par
  n'importe quel écran, la reprise Bubble comprise — passe aux autres,
  renvois traduits vers la ligne du même groupe dans chaque fiche (`LOTs`,
  `LOCATAIREs`, `BAILs`, `BAUXs`, `lot_rattache`, `vente_avec`), puis la fiche
  visée se recalcule (`bo_recompute_immeuble`). Un déclencheur de la base,
  pour `bo_lot`, `bo_bail`, `bo_locataire` : `fi_synchro_lignes`,
  `fi_copie_dans` (migration `synchro_lignes_scission`) ; chaque ligne mise à
  jour porte `synchro_le` et `synchro_de`. Une copie modifiée remonte à
  l'origine et redescend aux autres copies (fiche réunie comprise). **Ne passent
  pas** : une ligne ajoutée ou supprimée, l'adresse, et un rattachement vers un
  lot que l'autre fiche n'a pas (il y devient vide). L'état locatif le dit en
  tête (`SynchroLignes`, `components/scission.tsx`). Essayé sur des lignes
  d'essai (supprimées) : loyer, DPE, rattachement, lots d'un bail, nom d'un
  locataire, dans les deux sens, deux copies, deux lignes d'un coup.
- **Statut de départ** : celui de l'immeuble avant la vente, « 4 - OK pour
  vendre » au-delà. Jamais commercialisé d'office.
- **Un seul mandat** : les fiches créées sont ajoutées aux `IMMEUBLEs` du
  mandat en vigueur de l'immeuble. Le registre n'est pas touché.
- **Qui reçoit un lot** : `correspond` (`lib/bo/matching.ts`) refuse une fiche
  de lot à toute recherche qui n'a pas `ok_lots` — la case « D'accord pour des
  lots de copropriété » de la fenêtre de recherche, décochée pour tous au
  départ. Ne vaut que pour les fiches nées d'une scission (`lot_de`), pas
  pour un bien en copropriété créé seul (Sébastopol, Damrémont).
- Tableau de bord : la carte d'un lot porte son libellé et se range sous son
  immeuble dans la colonne (`regrouperLots`). Fiche : « ‹ Lot de l'immeuble »
  sous le prix d'un lot, « n lots en vente à part » sous celui de l'immeuble.
- **La preview écrit dans la base de la version en ligne**, qui ne connaît ni
  `lot_de` ni `ok_lots` : une fiche de lot y est une fiche ordinaire, et entre
  dans les « à proposer » de tous dès qu'elle passe au statut 5. Tant que ce
  n'est pas en ligne, n'essayer que sur un immeuble d'essai ou ne pas
  commercialiser un lot.
- Essayé au navigateur sur un immeuble d'essai (supprimé ensuite) ; le
  rattachement au mandat n'a pas été essayé — pas de mandat d'essai, pour ne
  pas consommer un numéro du registre.

**Découpe (suite, décidée mais pas codée).**
- Le plus souvent **un seul mandat pour tous les lots**, avec un prix par lot
  (Nanterre) : faire signer un mandat par lot à des indivisaires serait trop
  lourd.
- L'immeuble reste proposé **en bloc** pendant que ses lots sont en vente. À
  la première offre acceptée sur un lot, le bloc passe « sous offre » ; ce lot
  vendu, le bloc est retiré et l'immeuble devient « vendu à la découpe ».
- Une offre peut porter sur plusieurs lots à un prix global : on choisit les
  lots depuis la fiche de l'immeuble, ils se réunissent en une seule fiche pour
  le suivi de la vente.
- Lot occupé : proposé d'abord au locataire, puis vendu occupé. **Un seul
  prix**, celui du mandat, libre ou occupé. Le compte à rebours de préemption
  part de l'envoi du recommandé ou de l'acte du commissaire de justice.
- Budget, charges par lot et syndic provisoire ne sont connus qu'après la
  division, pas au mandat.
- Tableau de bord : les lots regroupés sous leur immeuble dans chaque colonne,
  chacun reconnaissable (plusieurs lots à la même adresse). Rapport au
  propriétaire : **un par immeuble**, tous ses lots dedans.
- Acquéreurs d'appartements : dans le fichier, mais **complètement à part** —
  ce ne sont pas des acheteurs d'immeubles, aucune communication France
  Immeuble ne leur part. Un acheteur d'immeubles peut cocher « d'accord pour
  des lots de copropriété » et reçoit alors les lots, libres ou occupés, qui
  lui correspondent.
- Portails : Leboncoin signé ; SeLoger écarté (trop cher).

**Réponses de MAV du 04/12 au plan de découpe** (artifact « Relances et
décisions ») :
- Noms « Estimation de découpe » (proposition) et « Grille de prix » (après
  l'avis des agences, au mandat) ; **dix étapes** à la place des sept phases.
- Nanterre : Claude reporte sur les lots les prix et rattachements du mandat
  **n° 2106**, qui reste ; le 2080 était la vente en bloc, à un autre prix.
- Agences et prestataires : **pas d'API Google payante** — des liens de
  recherche préremplis (« diagnostiqueur <ville> »), gratuits, MAV choisit.
  Comparables Leboncoin / SeLoger : comptés à la main, avec des liens de
  recherche préremplis (comme pour le prix des caves).
- Honoraires de départ : **montage 2 000 € par lot occupé, 1 500 € par lot
  libre, plus 5 % sur la vente des lots** (confirmé le 04/12). Pas d'autre
  formule.
- Offre au locataire : **recommandé d'abord**, commissaire de justice si le
  pli n'est pas retiré. Le locataire se voit proposer le **net vendeur**
  (le vendeur paie les honoraires, §8.2), éventuellement un prix plus
  avantageux pour encourager la vente. Si le lot se vend ensuite à un tiers à
  des conditions plus avantageuses que l'offre, le locataire doit en être
  re-notifié (loi de 1975).
- Compte à rebours : il part de la **réception** du recommandé, ou de la
  **remise par le commissaire de justice** (MAV, 04/12 : « de mémoire »).
- Pas de commission d'apporteur aux locataires tant qu'un avocat ne l'a pas
  validée. Bloc « sous offre », offre sur plusieurs lots, lot proposé d'abord
  au locataire : validés.

**Vente au détail — réponses de MAV du 18/12 au soir** (cadrage en cours :
artifact « Vente au détail », six questions ouvertes, rien de codé) :
- Un **public à part** pour les lots à la découpe, souvent vides, et pour une
  maison à vendre : une partie du BO dédiée, vente **quasi exclusivement sur
  Leboncoin et SeLoger**, peu ou pas de relances à la base ; une **base
  d'acquéreurs séparée** (« faut vraiment que ce soit séparé »), rarement
  récurrents. L'occasion d'approfondir le **tableau de bord de la découpe**.
- Plusieurs lots d'un immeuble pour une même personne : **un e-mail, tous les
  lots** (une proposition par lot pour le suivi).
- Lot occupé avant la fin du délai du locataire : **proposable avec la réserve
  du droit de préemption** ; seule l'acceptation d'une offre attend la purge.
- Le dossier joint est **celui du lot**, différent de l'habituel : comme celui
  d'un lot de copropriété, mais pour un logement vide **ni locataire ni état
  financier** — axé sur les photos, la proximité des commerces et écoles, les
  plans ; la **taxe foncière passe dans la partie copropriété** (avec les
  charges).

**Vente au détail, lot 1 — codé sur la branche de travail, PAS en ligne,
mis en pause par MAV le 18/12 au soir** (« attends avant de coder quoi que ce
soit, j'ai envie de voir où est-ce que ce sera et à quoi ça ressemblera […]
les biens qui peuvent potentiellement y être, les immeubles à démarcher […]
pas de répartition par agent ») : maquette du mode « Détail » de bout en
bout (prospection, montage, commercialisation, ventes ; choix de l'agent ;
dix étapes proposées) dans l'artifact « Vente au détail », six questions
ouvertes. Ce qui suit décrit l'essai de la branche, à reprendre après ses
réponses. (Cadrage du 18/12 : « Valider et lancer », mes recommandations
retenues.) Le mode du menu « Découpe »
devient **« Détail »** (« Vente au détail ») : son tableau de bord (`/decoupe`,
`components/vente-detail.tsx`, `getVenteDetail`) range les fiches de détail
par **opération** — un immeuble découpé et ses lots, ou un bien vendu seul —
en cinq étapes : à préparer (ce qui manque : prix, photos, dossier, DPE),
en ligne, visites (30 jours), offre · compromis, vendu ; en tête, l'avancement
et le réalisé sur le visé (`etapeDetail`, `regrouperOperations`,
`lib/bo/vente-detail.ts`, pur, testé). L'avancement des opérations de
découpe (phases) reste sous « Opérations ».
- **Fiche de détail** (`estDetail`) : née d'une scission (`lot_de`), ou créée
  comme telle (`vente_detail` : « Une maison » / « Un appartement » à la
  création, ou la case « Vente au détail » de la puce sous le prix). Elle
  **quitte le tableau de bord des immeubles** et ne part qu'aux recherches qui
  acceptent les lots (`CriteresBien.lot` = `estDetail`).
- **Le site France Immeuble (MAV, 18/12)** : « aucun lot à la découpe, loué
  ou non, ne doit aller sur notre site, sauf les murs occupés, qui iront dans
  la partie du site qui correspond aux murs occupés » (`horsSite`, dans
  `statutSite`). Plein Bail : les lots loués seulement (lot 3).
- **Dossier du logement (lot 2)** : la page Copropriété et les Conditions
  fusionnent en **« Conditions financières et copropriété »**, qui récapitule
  tout (MAV, 18/12).
- Décisions retenues : menu « Vente au détail » ; base des particuliers
  gardée **trois ans** après le dernier échange ; la maison se vend dans cet
  espace ; **publication bloquée sans DPE** pour un logement ; ordre :
  lot 1 tableau de bord et scission en ligne, lot 2 dossier du logement,
  lot 3 portails lot par lot et base des particuliers, lot 4 propositions
  multi-lots et offre au locataire.
- La **scission** (étape 2 ci-dessus, en preview depuis le 22/11) passe en
  ligne avec ce lot.

**Maquette du mode Détail, réponses de MAV du 18/12 au soir** (captures
d'essai faites dans le BO sur des données d'exemple :
`app/decoupe/maquette`, `app/decoupe/acquereurs`, branche de travail seule,
**ne pas livrer**) :
- **Une carte par lot dès la commercialisation**, sous son immeuble. Nanterre
  (découpe lancée, mandat n° 2106) sert d'exemple.
- **L'immeuble encore proposé en bloc apparaît dans les deux tableaux de
  bord** (Bloc et Détail).
- **Les honoraires de montage comptent dans le réalisé.** Partage : l'agent
  qui a **rentré le mandat** a droit à **20 %** des honoraires de montage ;
  l'**agent vendeur** d'un lot n'a **rien** sur le montage.
- **Prospection dans les deux modes** (Bloc et Détail).
- **Montage en trois colonnes** : recherche des prestataires, réalisation des
  prestations choisies, offre aux locataires.
- **Une carte par lot avec sa propre photo** (photos rattachées au lot).
- **Recherche d'un acquéreur de lot** (« penser acquéreur de lots
  individuels ») : type de bien (appartement, maison, commerce), nombre de
  chambres pour l'habitation, critères (balcon, étage, ascenseur, cave,
  parking…), budget, surface ; pas de rendement ni d'occupation à l'investisseur.
- MAV veut **générer dans le BO** la proposition commerciale de découpe (outil
  d'artifact qu'il utilisait), le contrat de mission de structuration, le
  mandat exclusif par lots, la grille de prix, le comparatif des devis, le
  courrier d'information aux locataires : modèles reçus le 18/12 (Nanterre).
- Grille prévisionnelle de Nanterre (deux avis d'agences, prix moyen HAI,
  valeurs libres) : 2 825 255 € HAI, 2 690 719 € net vendeur, commerces
  numérotés 101 et 102.
- **« À prospecter » (MAV, 19/12)** : dans le BO Bloc, MAV trie les immeubles
  et les met « à prospecter en découpe » d'un bouton, en les **attribuant à un
  agent** ; ils arrivent dans « À prospecter » du tableau de bord Détail de cet
  agent. **Un immeuble ne quitte pas le BO Bloc** : il est dans les deux, même
  fiche, chacun remplit l'autre.
- **Honoraires de la proposition de découpe : 5 % du net vendeur** (comme le
  mandat), pas du HAI.
- **Le tableau de bord Détail montre tout** à l'agent (ses opérations et les
  lots qu'il vend).
- **Offre au locataire** (MAV, 19/12, de mémoire, légalité demandée) : on lui
  propose le **net vendeur** ; honoraires **charge vendeur** (le prix HAI des
  tiers les contient), payés par le propriétaire, **réduits de 20 %** si le
  locataire achète (mandat 2106 : 4 % au lieu de 5 %).
  **Légalité vérifiée le 19/12** (arrêts de la Cour de cassation, pas un avis
  d'avocat) : offre au net vendeur sans mention d'honoraires = obligatoire
  (3e civ., 17 déc. 2008, n° 07-15.943) ; HAI charge vendeur aux tiers = sans
  risque tant que le prix de l'acte reste ≥ net notifié ; **les 4 % dus par le
  vendeur quand son locataire achète sont incertains** (3e civ., 3 juil. 2013,
  n° 12-19.442 : le locataire « n'a pas à être présenté par l'agent »).
  **MAV, 19/12 : si c'est permis, mettre cette rémunération dans le contrat
  de mission de structuration** plutôt que dans le mandat. À rédiger comme la
  rémunération d'un service (préparation et notification de l'offre, suivi
  jusqu'à l'acte), pas comme une commission sur la vente au locataire, et à
  faire valider par un avocat avant usage. MAV, 19/12 : **service rendu, 4 %
  préférés** (un fixe par lot ferait trop perdre ; une grille forfaitaire par
  tranche de prix est son autre option), et **un rappel dans le mandat** pour
  que la clause ne se perde pas.
- **Estimation bloc et estimation de découpe (MAV, 19/12)** : l'étude de
  découpe se fait sur la même fiche que l'estimation bloc, dans le BO classique.
  **Deux PDF dans le même e-mail** au propriétaire, et chacune peut aussi partir
  **seule**. **La grille de prix** doit figurer quelque part : proposé, en page
  de l'estimation de découpe (prix lot par lot) et comme document à part de
  l'opération. La découpe reprend la structure de la proposition V2 de Nanterre
  (bloc contre découpe, frais, formules de montage, déroulé, bilan net
  vendeur), honoraires de vente à 5 % du net vendeur.
- **Un immeuble trouvé par l'agent** : barre du bas › Immeuble (et Contact),
  comme aujourd'hui ; en mode Détail, la fenêtre aura une case « À prospecter
  en découpe » qui le range dans le « À prospecter » de l'agent connecté.
- **L'écran de l'opération** : la fiche du bien avec son rail de droite (MAV :
  « pratique, la sidebar de droite »), une entrée « Découpe » et ses
  sous-entrées, et un **récapitulatif des documents** (« un menu de recap
  comme ça c'est top »).

**Lot A, livré le 19/12 : la mise en prospection découpe et le tableau de
bord Détail.** (Rien de la maquette — `app/decoupe/maquette`,
`app/decoupe/acquereurs` — n'est livré ; la scission reste en preview.)
- **Mettre « à prospecter en découpe »** : liste Immeubles (BO Bloc), une case
  sur chaque carte, barre « n immeubles cochés › Prospecter en découpe… »,
  fenêtre avec le choix de l'agent (`FenetreProspecter`,
  `components/prospecter-decoupe.tsx`). Une pastille « Découpe · AB » sur les
  cartes déjà en prospection ; la même fenêtre les retire. La fiche porte
  `prospection_decoupe` (`agent`, `le`, `par`) et **ne quitte pas le BO
  Bloc**. Un agent n'attribue qu'à lui-même ; la direction à qui elle veut
  (`prospecterEnDecoupe`, `retirerProspectionDecoupe`, `lib/bo/actions.ts`).
- **Barre du bas › Immeuble** : ligne « Vente au détail » avec la case « À
  prospecter en découpe », cochée d'office en mode Détail, à l'agent du
  « Suivi par » (pas pour un bien en copropriété).
- **Mode « Détail »** (bouton « Bloc / Détail », « Vente au détail ») : menu
  Dashboard, **Prospection** (dans les deux modes), Opérations, Mails,
  Contacts.
- **Tableau de bord Détail** (`/decoupe`, `getTableauDetail`) : les cartes du
  BO Bloc (le même objet, `cartesDuParc`), rangées en quatre blocs —
  Prospection (À prospecter, Estimations de découpe, Mandats à signer),
  Montage (Recherche des prestataires, Prestations en cours, Offre aux
  locataires), Commercialisation (Lots à préparer ; « Lots en ligne » et
  « Visites » vides jusqu'à la scission), Ventes (vides jusqu'à la vente des
  lots). Choix de l'agent (`TopBar` `base="/decoupe"`, `sansVues`) ; la vue
  de tous porte les initiales. Pas de compteurs de vente en bloc sur ces
  cartes.
- **Le bouton d'une carte fait avancer d'une étape** (`passerEtapeDetail`) :
  « Estimation de découpe » ouvre l'opération (`bo_operation`, avec `etape` et
  `agent` = celui de la prospection), puis « Mandat », « Mandat signé »,
  « Prestataires choisis », « Offre aux locataires », « Commercialiser ». Le
  statut de vente du BO Bloc ne bouge jamais. L'étape vit sur l'opération
  (`etape`) ; le statut de l'opération la suit (`statutOperation`). Les
  opérations d'avant n'ont pas d'étape : elle se déduit du statut et de la
  phase (`etapeDeLOperation`, `lib/bo/detail-etapes.ts`, pur, testé) ; changer
  statut ou phase depuis la fiche efface l'étape enregistrée (`majOperation`).
  Pas encore de retour en arrière par le menu d'une carte.

**Lot B, livré le 21/12 : l'estimation de découpe et la grille de prix.**
- **Sur la fiche, sous la liste des estimations** (Documents › Estimations,
  `EstimationDecoupeBloc`, `components/estimation-decoupe.tsx`) : « Faire
  l'estimation de découpe » ouvre la grille par **unité de vente** — un lot et
  les caves ou parkings rattachés (« Rattaché à un lot » ou « vendu avec »),
  les annexes libres à part (`unitesDeVente`). Prix HAI : le prix retenu de la
  vue Valeurs, à défaut la **prédiction de l'étude de découpe** (valeur libre,
  arrondie au millier) ; une case remplie ici prime, pour cette estimation
  seulement (elle n'écrit pas `prix_retenu`). Puis le prix en bloc (net
  vendeur au barème), les frais d'opération (prix médians de la V2 :
  géomètre 6 000, notaire 3 500, DTG 2 100, DPE 1 750, 375 € par lot, 150 €
  par lot occupé, syndic 200 € par lot et par an sur 18 mois, évictions 0) et
  les deux formules (forfaitaire : 2 000 € par lot occupé, 1 500 € par lot
  libre, 5 000 € à la signature, 5 % du net vendeur ; au succès : 5 000 € et
  7 % du net vendeur), tous retouchables. Saisie gardée en mémoire (§10 nonies,
  écran `estimation-decoupe`).
- **Calcul pur et testé** (`lib/bo/estimation-decoupe.ts`) : honoraires de
  vente = HAI − HAI ÷ (1 + taux) — **sur le net vendeur**, la V2 de Nanterre
  les prenait sur le HAI ; bilan bloc / forfaitaire / au succès, gains, lignes
  sans prix signalées et non comptées.
- **« Enregistrer et fabriquer les PDF »** (`fabriquerEstimationDecoupe`,
  `lib/bo/actions.ts`) garde le tout sur la fiche (`estimation_decoupe`) et
  range au coffre **deux PDF** (`bo_app_document`, `decoupe` = `estimation` /
  `grille`, chemin `estimations-decoupe/<bien>/<horodatage>-…pdf`) : 
  l'estimation (`/bien/<id>/estimation-decoupe/imprimer`, 7 pages : écart de
  valeur, deux voies et obligations, frais et travaux, mission et formules,
  déroulé signé de l'agent, bilan, grille) et la **grille seule** (`?quoi=grille`).
  La grille se pagine d'elle-même (`pagesGrille`), les annexes vendues seules
  d'une même nature tiennent sur une ligne. `?apercu=1` montre l'estimation
  telle qu'elle sortirait de l'état locatif, sans rien écrire.
  `components/estimation-decoupe-doc.tsx`, `app/estimation-decoupe.css`.
- **Envoi, chacune seule ou les deux ensemble** : « Écrire au propriétaire »
  (cases estimation / grille) ouvre l'e-mail flottant (`ouvrirRedaction`),
  pièces jointes, texte prérempli, signature commune, rien ne part sans le
  clic ; l'étape d'envoi de l'**estimation bloc** propose « Joindre
  l'estimation de découpe » et « Joindre la grille de prix » : deux PDF dans
  le même e-mail.
- Pas dans le document : la réduction de 20 % des honoraires quand le
  locataire achète (phrase de la V2), en attente de l'avis d'avocat et du
  contrat de mission.
- Défauts trouvés en chemin : la pastille d'une salve en cours (« Relances
  automatiques du … ») s'imprimait dans les PDF fabriqués pendant la salve —
  masquée à l'impression (`@media print`) ; la page imprimée relisait la fiche
  en cache juste après l'écriture (« Aucune estimation de découpe sur cette
  fiche ») — elle relit `estimation_decoupe` sans cache.
- Essayé de bout en bout sur un immeuble d'essai (supprimé ensuite, fichiers
  compris) ; l'envoi lui-même n'a pas été fait.

**Lot C, première tranche, livrée le 21/12 : l'opération dans la fiche,
le contrat de mission et les courriers aux locataires.**
- **Rail de la fiche** : sous « Découpe » (fiche qui porte une opération),
  trois sous-entrées — **Avancement** (l'écran d'avant), **Pièces du
  dossier**, **Locataires** (`ONGLETS_DECOUPE`, `components/bien-fiche.tsx` ;
  écrans dans `components/decoupe-onglets.tsx`).
- **Pièces du dossier** : le récapitulatif des documents de l'opération
  (`piecesOperation`, `lib/bo/documents-operation.ts`, pur, testé) —
  estimation de découpe, grille de prix, contrat de mission, mandat par lots,
  courriers aux locataires, DTG, diagnostics, EDD et règlement, offre aux
  locataires, devis ; chacun « Fait » (avec Ouvrir), « À faire dans le BO »,
  « Attendu » (pièce d'un prestataire, reconnue au nom du fichier du coffre)
  ou « Bientôt dans le BO » (mandat par lots, offre, devis : tranches
  suivantes).
- **Contrat de mission de structuration** (`redigerContratMission`,
  `lib/bo/contrat-mission.ts`, pur, testé ; page
  `/bien/<id>/contrat-mission/imprimer`) : parties (une indivision se nomme
  « Indivision NOM » et prend l'article 16 « pluralité de clients »), exposé,
  mission, honoraires de montage de l'estimation de découpe (forfait par lot
  occupé / libre, acompte à la signature, solde, en lettres, annexe 2
  échéancier), frais d'opération (annexe 1). **Article 8** : honoraires de
  vente **5 % TTC du net vendeur**, charge vendeur, prix notifié au locataire
  = net vendeur, jamais majoré. **Article 8 bis** (MAV, 19/12) : assistance à
  la vente au locataire en place, **service rendu à 4 % TTC du net vendeur**
  (préparation et notification de l'offre, suivi jusqu'à l'acte), à la charge
  du Client, jamais répercuté sur le locataire, non cumulable avec l'article 8
  — **à faire valider par un avocat avant usage**. Les mandants viennent du
  mandat de référence de l'immeuble, sinon des propriétaires de la fiche
  (`entreeContrat`, `lib/bo/operation-documents-serveur.ts`).
- **Courriers d'information aux locataires** (`courriersDesLots`,
  `paragrapheDroit`, `lib/bo/courrier-locataires.ts`, pur, testé ; page
  `/bien/<id>/courriers-locataires/imprimer`, `?lot=` pour un seul) : un par
  lot principal occupé, nom du locataire tiré de l'état locatif (« Au
  locataire du lot n° … » sans nom). Le droit cité : **article 10 de la loi du
  31 décembre 1975** pour un logement, **article L.145-46-1 du code de
  commerce** pour un local. Paragraphe d'ouverture, géomètre, diagnostiqueur et
  case « prix net indicatif » réglés dans l'écran Locataires (fiche,
  `courrier_locataires`, brouillon `courriers-locataires`). Le courrier
  **informe, il ne vaut pas offre** : l'offre se notifie plus tard. Prix net
  indicatif = HAI de la grille ÷ (1 + taux), arrondi au millier ; sans
  estimation enregistrée, la grille se fait des prix retenus de la vue Valeurs
  (`grilleDepuisRetenus`, `lib/bo/estimation-decoupe.ts`).
- **Fabriquer** (`fabriquerDocumentOperation`, `lib/bo/actions.ts`) range le
  PDF au coffre (`bo_app_document`, `decoupe` = `contrat` / `courriers`,
  chemin `operations/<bien>/<horodatage>-<quoi>.pdf`). Rien n'est envoyé.
  Mise en page : `components/documents-decoupe.tsx`,
  `app/documents-decoupe.css`.
- Écart volontaire avec le courrier de Nanterre : il citait l'article 10-1
  (vente en bloc de plus de cinq logements), qui ne vise pas une vente lot par
  lot ; ses annexes (financement) ne sont pas reprises.
- Essayé de bout en bout sur un immeuble d'essai (supprimé ensuite, fichiers
  compris) : contrat 8 pages, courriers 4 pages.
- Tranches suivantes : ~~mandat exclusif par lots~~, ~~offre au locataire~~,
  ~~comparatif des devis et messages aux prestataires~~ (livrés, ci-dessous).

**Lot C, deuxième tranche, livrée le 21/12 : le mandat exclusif de vente par
lots.** Un seul mandat pour tous les lots, chacun à son prix (Nanterre,
mandat n° 2106).
- **Un mandat du registre comme les autres** (`bo_mandat`, numéro réservé par
  la base depuis la page du mandat, `bo_reserve_mandat_numero`) qui porte
  `par_lots: true` et la grille **figée** `grille_lots` (une ligne par unité de
  vente : lot et annexes vendues avec lui, occupation, net vendeur, honoraires,
  HAI), `grille_lots_le`. `prix_nv`, `honos_ttc`, `prix_hai` = les totaux ;
  `Charge_hono` = Vendeur, toujours (§8.2) ; `Type_exclu` = Exclusif par
  défaut. Calcul pur et testé : `lib/bo/mandat-lots.ts` (`grilleMandat`,
  `lireGrilleMandat`, honoraires = HAI − HAI ÷ (1 + taux), 5 % du net vendeur).
- **Créé depuis Découpe › Pièces du dossier** (ligne « Mandat exclusif de vente
  par lots » : « Aperçu », « Créer », puis « Ouvrir le mandat ») :
  `creerMandatParLots` (`lib/bo/actions.ts`) passe par `createMandat`
  (mandants repris du mandat précédent ou du propriétaire), puis pose la grille
  de l'opération (`grilleMandatDeLOperation`, `mandatParLotsEnMemoire`,
  `lib/bo/operation-documents-serveur.ts` : estimation de découpe, sinon prix
  retenus ; durées, cadastre et publication du mandat de référence). Il naît
  « Attente infos », **sans numéro** ; un lot sans prix est un manque de
  l'onglet Prix (`manques`, `lib/mandat.ts`).
- **Aperçu sans rien écrire** : `/bien/<id>/mandat-lots/apercu/imprimer`
  compose le mandat en mémoire — aucun numéro consommé.
- **Page du mandat, onglet Prix** (`OngletPrixLots`, `components/mandat-lots.tsx`) :
  la grille figée et ses totaux, « Reprendre la grille de l'opération »
  (`reprendreGrilleMandat`, refusé une fois le mandat verrouillé), lien vers
  l'estimation de découpe. L'en-tête dit « Vente Exclusif par lots ».
- **Le document** : le même moteur que le mandat en bloc
  (`redigerMandatBloc`, `components/mandat-doc.tsx`), qui lit la grille :
  titre « Mandat exclusif de vente par lots », « Vente lot par lot », un
  paragraphe de plus à la désignation (mise en copropriété, unités de vente,
  numérotation et tantièmes définitifs constatés par avenant après l'EDD),
  prix totaux en vignettes (sans le registre des prix), puis la clause : prix
  par lot selon la grille, offre possible sur plusieurs lots, honoraires
  charge vendeur dus lot par lot à chaque acte, **prix notifié au locataire =
  net vendeur non majoré**, et **le rappel de l'article 8 bis** — « si un lot
  est acquis par son locataire en place, aucun honoraire n'est dû au titre du
  présent mandat pour ce lot ; seule s'applique, le cas échéant, la
  rémunération de l'article 8 bis du contrat de mission » (absent sans lot
  occupé). **Annexe « Grille des prix par lot »** après les signatures,
  paraphée et comptée dans les pages (`pagesGrilleMandat` : 26 lignes puis
  32) ; le formulaire de rétractation devient l'annexe B.
- Pas encore : avenant de prix d'un lot sous mandat signé (l'avenant de baisse
  de prix vise le mandat entier), case « par lots » sur un mandat existant.
  **Nanterre (MAV, 21/12 : « marquer le 2106 »)** : le mandat n° 2106 (signé
  le 24/08/26 hors du BO, PDF au Drive commun « Mandat 2106 - Exclusif par
  lots - 55 rue Volant Nanterre (4).pdf » ; le lien Bubble de `pdf_signed` ne
  sert plus le fichier) porte désormais `par_lots` et sa grille signée,
  article 4.1, recopiée telle quelle (`grille_lots_source`) : 15 lots, 9
  logements, commerces 101 et 102, parkings 207 et 209, caves 302 et 309 vendus
  seuls ; 2 912 590 € HAI, 2 773 895,23 € net vendeur, 138 694,77 €
  d'honoraires. Le 2080 (bloc) n'est pas touché. **Écart à connaître** : le
  2106 signé prévoit dans le MANDAT, article 4.3.1, des honoraires minorés à
  4 % quand le locataire achète (et son article 8.1 les dit dus) ; le modèle
  du BO, suivant la décision du 19/12, met ces 4 % dans le contrat de mission
  (article 8 bis) et le mandat dit qu'aucun honoraire n'est dû au titre du
  mandat. Le document que le BO rendrait pour le 2106 n'est donc pas le texte
  signé : le texte signé fait foi.
- Essayé de bout en bout sur un immeuble d'essai (supprimé ensuite) :
  création, onglet Prix, PDF de 7 pages sans débordement ; **aucun numéro
  réservé**, le registre n'a pas bougé.

**Lot C, troisième tranche, livrée le 21/12 : l'offre de vente au locataire.**
- **Découpe › Locataires › « Offres de vente aux locataires »**
  (`OffresLocataires`, `components/decoupe-onglets.tsx`) : une ligne par lot
  principal occupé — locataire, droit (« Préemption · 2 mois » pour un
  logement, « Préférence · 1 mois » pour un commerce ou un local artisanal,
  rien pour des bureaux ou une annexe), prix offert, où en est l'offre et le
  compte à rebours (« J-46 », rouge à dix jours). « Suivre » ouvre la fenêtre
  du lot : prix offert (net vendeur de la grille par défaut — mandat par lots
  quand le numéro du lot y figure, sinon l'opération au taux de vente ; un
  prix plus bas se tape), lots de l'EDD, envoi (date, recommandé / commissaire
  de justice / main propre, n°), réception, pli non retiré, réponse (acceptée,
  acceptée avec un prêt, refusée) et sa date d'envoi, vente signée, notes ;
  aperçu et « Fabriquer le PDF » ; **historique horodaté** des changements
  (`enregistrerOffreLocataire`, `lib/bo/actions.ts`, fiche
  `offres_locataires[lot]`, 30 derniers).
- **Calcul pur et testé** (`lib/bo/offre-locataire.ts`) : `regimeDe`,
  `etatOffre` (à préparer, à notifier, envoyée, pli non retiré, en cours,
  acceptée, refusée, purgée, caduque, vendue ; « libre aux tiers » seulement
  refusée, purgée ou caduque), délais **à compter de la réception** (MAV,
  04/12), mois à la française (`ajouterMois`, article 641 du CPC) ; acceptée,
  deux mois pour réaliser, quatre avec un prêt, depuis l'envoi de la réponse.
  `offresDuBien`, `resumeOffres` (« 2 notifiées sur 3 · 2 en cours ») ; la
  ligne des Pièces du dossier les suit (« Fait » quand tout est notifié).
- **Le document** (`/bien/<id>/offres-locataires/imprimer?lot=`,
  `OffreLocataireDoc`, `components/documents-decoupe.tsx`) : **au nom des
  bailleurs** (mandants du mandat de référence, sinon propriétaires), signé
  d'eux — France Immeuble n'y figure pas (mandat 2106, article 5.2 : le
  Mandataire prépare, ne signe pas). Prix au **net vendeur**, en chiffres et
  en lettres, « Aucun honoraire de négociation n'est à votre charge », frais
  d'acte à l'acquéreur, délai de réponse, réponse au premier bailleur par
  recommandé. Puis la **reproduction des alinéas que la loi impose « à peine
  de nullité »**, recopiés par programme, jamais retapés
  (`lib/bo/textes-loi.ts`) : **article 10, I, de la loi n° 75-1351**, cinq
  alinéas (base LEGI de la DILA, LEGIARTI000038834666, en vigueur depuis le
  01/09/2019 ; archive du 08/11/2026 et ses 46 mises à jour jusqu'au 19/12
  vérifiées) ; **article L. 145-46-1 du code de commerce**, quatre alinéas
  (version de la loi n° 2026-403 du 26 mai 2026, codes.droit.org, édition du
  19/12/2026). Légifrance refuse les accès automatiques : ne pas y chercher le
  texte depuis une session. À refaire si la loi change.
- Le courrier d'information (première tranche) dit désormais que l'offre est
  notifiée par recommandé, plus « par le notaire ».
- **L'alerte des délais (livrée le 23/12)** : en tête du tableau de bord
  Détail, un bandeau « Délais des locataires » liste ce qui demande un geste
  ou une date à tenir — pli non retiré (commissaire de justice), réception à
  noter, réponse du locataire attendue avant le …, vente au locataire à signer
  avant le … —, rouge à dix jours, les plus pressés d'abord, chaque ligne
  ouvrant Découpe › Locataires de la fiche ; la carte de l'opération porte
  « Locataire(s) J-n » à la place de son statut (`alertesOffres`,
  `pastilleOffres`, `lib/bo/delais-locataires.ts`, pur, testé ; lu dans
  `getTableauDetail`). Rien pour un lot à préparer ou à notifier, refusé,
  purgé, caduc ou vendu. Le BO n'a pas de calendrier : pas d'alerte ailleurs.
- **La re-notification (livrée le 24/12, MAV : « Go re-notification du
  locataire »)** : l'offre purgée (refusée, sans réponse, caduque), si le lot
  se vend à un tiers « à des conditions ou à un prix plus avantageux pour
  l'acquéreur », le locataire doit en recevoir notification, à peine de
  nullité de la vente (loi de 1975, art. 10, I, al. 4 ; code de commerce,
  art. L. 145-46-1, al. 3). Elle vaut offre, valable **un mois** après
  réception dans les deux régimes ; acceptée, deux mois pour signer, quatre
  avec un prêt. **Le BO la détecte** : une offre non refusée sur la fiche du
  lot (vente au détail, `offresTiersDesFiches`, `lib/bubble/server.ts`) à un
  net vendeur (`prix_nv`) plus bas que le dernier prix notifié — message
  rouge sur la ligne du lot, dans la fenêtre « Suivre » et en tête du
  bandeau « Délais des locataires » (« À re-notifier » sur la carte). Une
  offre sur une fiche réunie (plusieurs lots, prix global) est signalée « à
  vérifier » ; des conditions plus avantageuses (sans prêt, délai…) ne se
  lisent pas dans une offre : l'agent ouvre la nouvelle offre à la main.
  « Suivre » › **Nouvelle offre** : prix (prérempli au net de l'offre du
  tiers), conditions, envoi, réception, pli non retiré, réponse, vente ; elle
  ne s'ouvre qu'une fois la notification d'avant purgée, et se répète si le
  prix baisse encore (`renotifs` du suivi, la dernière fait foi ; historique
  horodaté). La lettre (`?renotif=1`, `paragrapheRenotif`, PDF
  `fabriquerDocumentOperation(…, "renotif")`) cite la notification d'avant,
  donne le nouveau prix en lettres et les conditions, et reproduit les mêmes
  alinéas de la loi. Calcul pur et testé : `etatRenotif`, `prixNotifie`,
  `aRenotifier` (`lib/bo/offre-locataire.ts`). Le prix de la première offre
  est figé à l'envoi (la grille peut bouger ensuite).
  **Avant d'accepter une offre sur une fiche de lot, une question (MAV,
  24/12 : « poser une question », pas un blocage)** : « Accepter » relit le
  droit du locataire de chaque lot vendu par la fiche (`avantAcceptationOffre`,
  `lib/bo/actions.ts` ; `avantAcceptation`, `lib/bo/offre-locataire.ts`, pur,
  testé) — offre pas notifiée, délai qui court ou pli non retiré (droit pas
  purgé, décision du 18/12 : « seule l'acceptation d'une offre attend la
  purge »), ou net vendeur de l'offre sous le prix notifié (re-notifier) ; une
  offre sur plusieurs lots est signalée « globale, à vérifier ». S'il y a
  quelque chose, une fenêtre le liste avec « Accepter quand même » / « Ne pas
  accepter » ; sinon l'offre est acceptée sans question.
- **Le numéro au mandat se lit au « N° copro » (MAV, 24/12 : « Go prix du
  commerce de Nanterre »).** La grille du mandat par lots se rapproche d'un lot
  par ses lots de copropriété (`lots_copro`, colonne « N° copro » de l'état
  locatif, vue Copropriété) d'abord, puis par son numéro (`numerosAuMandat`,
  `ligneDuMandat`, `lib/bo/scission.ts`, purs, testés) — pour la scission et
  pour l'offre au locataire. Nanterre : commerces 10 et 11 de l'état locatif =
  lots 101 et 102 du mandat n° 2106 (mêmes surfaces, 186,17 et 35,67 m²),
  « N° copro » posé le 24/12 (`lots_copro_pose_le`, `lots_copro_motif`) ;
  prix au mandat : 320 840 € HAI (305 561,90 € net) et 147 000 € HAI
  (140 000 € net). **La scission suit la règle de l'estimation** : une cave
  ou un parking part avec son lot par « Vendu avec », sinon par « Rattaché à
  un lot » (avant : « Vendu avec » seulement — à Nanterre, toutes les annexes
  seraient parties seules). Quand le mandat et l'état locatif ne comptent pas
  les mêmes annexes avec un lot, le panneau de scission le dit
  (`ecartAnnexes`) : le lot 101 se vend au mandat avec les parkings 201 et
  202, qu'aucun parking de l'état locatif ne rejoint encore. La fenêtre de
  l'offre dit « mandat par lots, lot 101, avec parking 201 et parking 202 ».
  **Écart à connaître** : la grille signée dit le lot 101 libre, l'état
  locatif le dit loué (association, bail 3/6/9 de 2011, 2 272,61 €/mois).
  **Annexes de Nanterre (MAV, 24/12 : « Go rattacher les parkings 201 et 202
  au commerce 10 »)** : l'état locatif numérote les parkings 12 à 20 et les
  caves 21 à 29, le mandat 201 à 209 et 301 à 309 — un décalage constant
  (+189, +280), vérifié sur les neuf annexes déjà rattachées (parking 14 =
  203 avec le lot 6, cave 24 = 304 avec le lot 1…). Les parkings 12 et 13
  (= 201, 202) sont rattachés au commerce 10 (`lot_rattache`, « Rattaché à
  un lot », `rattache_le`), et chaque annexe porte son « N° copro »
  (`lots_copro_motif`) : les vendus seuls 18, 20, 22, 29 (= 207, 209, 302,
  309) ont désormais le prix du mandat (15 000 et 6 000 € HAI).
  **Nanterre scindée le 24/12 (MAV : « Go scinder Nanterre »)**, par le
  bouton du panneau : 15 fiches de lots au statut « 4 - OK pour vendre »
  (rien d'envoyé ni de publié), 2 912 590 € HAI au total (le total signé),
  29 lignes d'état locatif copiées, toutes couvertes par le mandat n° 2106
  (`IMMEUBLEs`). L'immeuble reste proposé en bloc. Restent : le règlement de
  copropriété à déposer au coffre, photos et dossier de chaque lot. Le même
  jour (MAV : « Avancer l'opération »), l'opération est passée de
  « Estimations de découpe » à « Commercialisation » (`etape`, `statut`,
  `etape_posee_le`, `etape_motif`) : sa carte est en tête de « Lots à
  préparer », au-dessus de ses lots. Les offres aux locataires restent « à
  notifier » (aucun suivi saisi), et le montage ne compte pas au réalisé :
  la fiche n'a pas d'estimation de découpe enregistrée.
- Essayé de bout en bout sur un immeuble d'essai (supprimé ensuite, PDF
  compris) : saisie, compte à rebours, historique, PDF d'un logement (deux
  pages) et d'un commerce (une page).

**Lot C, quatrième tranche, livrée le 22/12 : les intervenants, leurs devis
et le comparatif** (modèles de Nanterre : « Comparatif des devis » et les
modèles de messages n° 1 à 5 et 7 du dossier « Mise en copropriété »).
- **Découpe › Prestataires** (`PrestatairesOperation`,
  `components/decoupe-prestataires.tsx`) : un bloc par poste — géomètre,
  notaire, diagnostics, syndic provisoire, commissaire de justice, mairie
  (renseignements d'urbanisme, sans devis). Liens de recherche gratuits près
  de l'immeuble (Google Maps, Google ; MAV, 04/12 : pas d'API payante). Une
  ligne par intervenant : statut (à consulter, devis demandé, reçu, à valider,
  retenu, écarté), montant TTC, note Google et nombre d'avis **recopiés à la
  main**, dates de demande et de réception, délai de réponse.
- **« Suivre »** ouvre la fenêtre de l'intervenant : coordonnées, mention
  (« OGE »…), volet (« Copropriété », « Appartements » quand un devis est en
  plusieurs morceaux), prestations imprimées, montant, dates, notes, **dépôt
  du devis au coffre** (`deposerDevisRecu` : `bo_app_document`, `decoupe` =
  `devis`, rattaché à la consultation ; reçu le jour même à défaut de date).
  En tapant le nom, les **intervenants déjà consultés sur une autre
  opération** sont proposés avec leur dernier devis et sa ville
  (`annuaireIntervenants`, `annuaire` : l'annuaire qui grandit à chaque
  opération, lu sur `devis_operation` de toutes les fiches).
- **« Demander » / « Relancer » / « Écrire »** ouvre l'e-mail flottant
  (`ouvrirRedaction`) depuis la boîte de la personne connectée, avec le modèle
  du poste rempli par la fiche (`demandeDevis`, `decrireImmeuble`,
  `lib/bo/demandes-devis.ts`, purs, testés) : composition lue à l'état locatif
  (typologies, commerces, caves, parkings, surfaces), année de construction,
  cadastre du mandat de référence, zone du PLU, propriétaire (« l'indivision
  X », sinon le mandant) ; DTA et amiante seulement avant 1997, charges
  spéciales seulement en immeuble mixte, pouvoirs des indivisaires au notaire.
  « France Immeuble coordonne, pour le compte de … » ; signature commune.
  **Rien ne part sans le clic** ; l'envoi date la demande
  (`marquerDemandeEnvoyee`). Ce qui était propre à Nanterre (années des
  travaux, chauffage, plans d'origine) n'est pas repris : à ajouter au texte
  avant l'envoi.
- **Le comparatif** (`comparatif`, `comparerPoste`, `conclusionProposee`,
  `lib/bo/devis-operation.ts`, pur, testé sur les chiffres de Nanterre :
  12 777,70 / 17 597,89 / 24 796 €) : devis chiffrés par poste, une société
  regroupée, la moins chère d'abord ; comparaison au budget des frais de
  l'**estimation de découpe** (`prevuDesFrais` : géomètre, notaire,
  diagnostics = DTG + DPE collectif + diagnostics par lot, commissaire,
  syndic ; fourchettes par défaut sans estimation enregistrée) — le moins cher,
  le médian (médiane basse) et le plus cher **volet par volet**, puis
  additionnés ; une conclusion par poste, saisie ou proposée (retenus, sinon
  à valider, sinon le mieux-disant, avec l'écart au budget).
- **PDF d'une page A4 couchée** (`/bien/<id>/comparatif-devis/imprimer`,
  `ComparatifDevisDoc`, `components/comparatif-devis-doc.tsx`,
  `app/comparatif-devis.css`, page nommée `comparatif` pour ne pas coucher
  les autres documents) ; « Fabriquer le PDF du comparatif » le range au
  coffre (`fabriquerDocumentOperation(…, "comparatif")`). Les Pièces du
  dossier suivent (« 11 demandes · 10 devis reçus · 2 postes attribués »,
  « Fait » une fois le PDF fabriqué).
- Les données vivent sur la fiche (`devis_operation` : `consultations`,
  `conclusions`) ; pas de table de prestataires à part.
- Pas encore : les réponses des intervenants ne se rattachent pas d'office à
  leur ligne (le devis se dépose à la main), pas de relance automatique, le
  géomètre et le diagnostiqueur retenus ne remplissent pas encore les
  intervenants du courrier aux locataires.
- Essayé de bout en bout sur un immeuble d'essai (supprimé ensuite, fichiers
  compris) : ajout d'un intervenant, dépôt d'un devis, e-mail ouvert et **non
  envoyé**, conclusion, PDF d'une page.

**Lot D, première tranche, livrée le 22/12 : la scission en ligne et les
lots au tableau de bord Détail** (MAV, 22/12 : « Go lot D »). La scission de
l'étape 2 (22/11, restée en preview) passe en ligne, revue :
- **Où scinder** : Découpe › **Lots en vente** (nouvelle sous-entrée du rail
  de l'opération) et, comme avant, l'état locatif › vue Copropriété d'un
  immeuble entier (`VenteParLot`, `components/scission.tsx`).
- **Le prix** : la **grille du mandat par lots** fait foi quand elle porte le
  numéro du lot principal (prix signé, annexes comprises), sinon les prix
  retenus de la vue Valeurs (`unitesDeVente(lots, grille)`,
  `grilleDesMandats`, `lib/bo/scission.ts`, purs, testés) ; le panneau dit
  d'où vient chaque prix. Ventilation au taux du mandat par lots, sinon du
  mandat en vigueur, 5 % à défaut.
- **Le mandat** : quand un mandat par lots non annulé existe, c'est **lui seul**
  qui couvre les fiches créées (`IMMEUBLEs`) — le mandat en bloc a un autre
  prix ; sinon le mandat en vigueur de l'immeuble. Le registre n'est pas
  touché.
- **La photo** : la fiche d'un lot ne recopie plus la photo principale de
  l'immeuble (MAV, 18/12 : « une carte par lot avec sa propre photo ») ; la
  première photo déposée sur la fiche devient la sienne. Tant qu'elle n'en a
  pas, sa carte montre celle de l'immeuble et « Manque × photos ».
- **Tableau de bord Détail** (`getTableauDetail`, `lotsDuTableauDetail`,
  `lib/bubble/server.ts` ; `colonneDuLot`, `manquesDuLot`, `dpeManquant`,
  `lib/bo/vente-detail.ts`, purs, testés) : une carte par fiche de lot (ou
  bien vendu au détail), sous son immeuble (`regrouperLots`), son libellé en
  or. Statut jusqu'à 5 → **Lots à préparer** (avec ce qui manque : prix,
  photos, dossier, DPE d'un logement) ; 6 → **Lots en ligne**, ou **Visites**
  avec une visite dans les 30 jours ; 7 → **Offres acceptées** ; 8 à 10 →
  **Compromis signés** ; 11, ou archivée « vendu » → **Vendus** ; archivée
  autrement, ou immeuble archivé : hors du tableau. Un agent voit les lots
  qu'il vend et ceux des opérations qu'il suit.
- **Le BO Bloc ne montre plus les fiches de lots** (`estDetail` : `lot_de` ou
  `vente_detail`) dans ses vues en cours et en attente ; la vue « parc » les
  garde (elle fournit les cartes des deux tableaux). L'immeuble, lui, reste
  dans les deux.
- **Qui reçoit un lot** : `ok_lots` de la recherche (« D'accord pour des lots
  de copropriété », décochée pour tous au départ), pour toute fiche de détail.
- **Le site France Immeuble** n'en prend aucune, sauf les murs occupés
  (`horsSite` dans `statutSite`, MAV, 18/12).
- **Une maison ou un appartement vendu seul** : case « Vente au détail » de la
  puce sous le prix (`vente_detail`), même traitement qu'une fiche de lot.
- Essayé de bout en bout sur un immeuble d'essai (supprimé ensuite, fiches de
  lots et copies comprises) : quatre fiches créées, cave partie avec son lot,
  prix ventilés, cartes rangées dans les six colonnes.
- **Tranches suivantes** : Plein Bail pour les lots loués seulement, portails
  lot par lot avec publication bloquée sans DPE, base des acquéreurs
  particuliers (séparée, gardée trois ans), propositions de plusieurs lots en
  un e-mail, offre sur plusieurs lots réunie en une fiche, bloc « sous offre »
  à la première offre acceptée sur un lot.

**Lot D, deuxième tranche, livrée le 22/12 : Plein Bail et les portails lot
par lot** (MAV, 22/12 : « Go portails et Plein Bail »).
- **Plein Bail ne prend que les lots loués** (décision du 18/12) :
  `horsPleinBail` (`lib/bo/vente-detail.ts`, pur, testé), lu en tête de
  `statutCible` (`lib/diffusion.ts`). Une fiche de détail sans lot principal
  loué n'y va pas ; un lot qui se libère en sort au rapprochement suivant
  (retrait par `synchroniserAnnonce`, comme un mandat échu).
- **Pas d'annonce de logement sans DPE** (décision du 18/12) : `dpeExige`
  (même fichier). Un logement de la vente au détail sans classe DPE à l'état
  locatif bloque toute publication en ligne (`blocages`, clé `dpe`) ; pour
  SeLoger et Leboncoin, il faut en plus la case « DPE de la case des
  annonces » remplie (lettre et consommation : les lots n'ont que la lettre) —
  sinon l'annonce est « incomplète » et ni la publication ni la mise à jour
  automatique ne partent. Un immeuble entier n'est pas concerné (règle du
  15/12 inchangée).
- **L'annonce d'un logement vide vendu seul** (`annoncePortail`,
  `lib/bo/portails.ts`, testé) : « Appartement libre à vendre à … : à habiter
  ou à louer. » et « Le dossier complet (plans, diagnostics, copropriété,
  charges, taxe foncière) » — plus de « murs à vendre » ni d'état locatif.
  Un logement loué garde le texte d'investissement.
- Le site France Immeuble ne prenait déjà aucun lot, sauf les murs occupés
  (1re tranche).

**Lot D, troisième tranche, livrée le 23/12 : la base des acquéreurs
particuliers** (MAV, 22/12 : « Go base des particuliers » ; décisions du 18/12 :
« faut vraiment que ce soit séparé », gardée trois ans après le dernier
échange ; critères de la maquette du 18/12).
- **Deux drapeaux** : `particulier: true` sur la recherche (`bo_recherche`) —
  elle ne reçoit que des fiches de la vente au détail — et sur le contact
  (`bo_contact`, `particulier_le`) — il ne reçoit **aucune communication
  France Immeuble** : ni campagne (`assemblerVivier`, `lib/mails/serveur.ts`),
  ni salve d'immeuble (sa recherche ne correspond à aucun immeuble entier), ni
  relance automatique des dossiers (`analyserRelances`, gardé « base des
  particuliers », il reste dans la fenêtre « Relancer » ; revérifié à l'envoi)
  ni relance des intéressés. Un contact passe dans la base à sa première
  recherche de particulier s'il n'a ni immeuble ni recherche d'immeuble
  (`classerParticulier`) ; un acheteur d'immeubles qui cherche aussi un
  appartement garde sa place. Bouton « PARTICULIER » sur la fiche contact
  (`basculerParticulier`).
- **D'où ils viennent** : un nouveau contact venu d'un portail (Leboncoin,
  SeLoger) sur une fiche de détail (`recevoirContact`, `lib/bo/leads-site.ts`) ;
  la case « Particulier — vente au détail » de la fenêtre Nouveau contact,
  cochée d'office en mode Détail ; la recherche de particulier.
- **La recherche** (`ModaleRechercheEdition` en mode `particulier`, la même
  fenêtre que les immeubles ; `enregistrerRechercheParticulier`,
  `lib/bo/actions.ts`) : projet (y habiter / louer), type (appartement,
  maison, local commercial), où, budget, surface, chambres au moins (studio à
  4 et +), étage (pas de RDC, ascenseur, dernier étage), extérieur (balcon,
  terrasse, jardin), cave, parking, sans travaux, accepte un logement loué,
  financement (accord de principe, comptant), notes. Ni rendement ni
  occupation. Barre du bas › Recherche en mode Détail l'ouvre d'office.
- **Le matching** (`convientAuParticulier`, `detailDesLots`,
  `lib/bo/particuliers.ts`, pur, testé ; branché en tête de `correspond`) : sur
  les lots de la fiche (`repartition.detail`, `repartitionDes`) — type (une
  maison se lit au type « Maison », un local à la destination), chambres (T3 →
  2, studio et T1 → 0), étage (« RDC », « 1er »…), loué, cave, parking,
  « + ext ». **Ce que la fiche ne dit pas n'écarte rien** (balcon, ascenseur :
  `aVerifier`). Un logement loué ne part qu'à qui achète pour louer ou
  l'accepte. Les acheteurs d'immeubles gardent leur règle (`ok_lots`).
- **Écran** : mode Détail › **Acquéreurs** (`/decoupe/acquereurs`,
  `components/acquereurs-detail.tsx`) — les recherches de particuliers en
  cours, en attente, archivées ; filtres type, projet, à proposer ; le
  compteur ouvre « Biens à proposer » (lots en vente qui conviennent). La
  liste Recherches du BO Bloc ne les montre plus (`listRecherchesBO(…,
  "immeubles")`), ni la liste Contacts en mode Bloc (`base` de `sbPage`) ; en
  mode Détail, Contacts montre tout le fichier (les propriétaires des immeubles
  découpés en font partie).
- **Gardés trois ans** (`passageConservation`, `lib/bo/particuliers-serveur.ts`,
  cron horaire `/api/site/tourner` à 4 h, `?faire=particuliers`) : dernier
  échange = création ou entrée dans la base, dernier dossier envoyé ou relancé,
  dernière réponse (tous canaux) — pas la date de modification, que les
  reprises de nuit touchent. Passé trois ans : nom, e-mail, téléphones,
  remarques et pièces d'identité ôtés (`patchEffacement`), fiche retirée,
  recherches archivées ; la ligne reste. Aucune fiche n'est concernée avant
  fin 2029.
- **Jamais dans le mauvais fichier (MAV, 31/12 : « plus jamais l'erreur de
  rentrer une recherche, un acquéreur ou autre dans le mauvais compte »)**.
  Alban DRIAN, acheteur d'immeubles créé en mode Détail, était parti chez les
  particuliers : introuvable en Bloc. Le mode ne décide plus rien :
  - « Nouveau contact » : un acquéreur ne se crée qu'une fois son fichier
    choisi à la main, « Immeubles — Bloc » ou « Particulier — Détail » (plus de
    case cochée d'office en mode Détail) ;
  - « Recherche » de la barre du bas demande d'abord le fichier
    (`NouvelleRecherche`, `components/quick-create.tsx`) ; depuis une fiche
    contact, la recherche suit le fichier du contact ;
  - le serveur refuse une recherche d'immeubles créée sur un contact de la
    base des particuliers (`enregistrerRecherche`) ;
  - en mode Bloc, une recherche tapée dans Contacts lit tout le fichier, et la
    carte d'un particulier porte « Particulier (Détail) ».
  Seul reste d'office : le contact d'un portail sur une fiche de détail.
- **Pas encore** : le texte de l'e-mail de commercialisation et de la
  proposition reste celui des investisseurs (« un logement », #690) ; une
  recherche déposée par SeLoger sur un lot reste une recherche d'immeuble ;
  propositions de plusieurs lots en un e-mail (tranche suivante).

**Lot D, quatrième tranche, livrée le 23/12 : plusieurs lots pour une même
personne, un seul e-mail** (MAV, 18/12 : « un e-mail, tous les lots », une
proposition par lot pour le suivi ; « Go propositions lots », 23/12).
- **Découpe › Lots en vente › « Proposer les lots aux acquéreurs »**
  (`ProposerLots`, `components/proposer-lots.tsx`) : pour chaque personne, les
  lots en vente (statut 5 ou 6, mandat vivant) qui conviennent à l'une de ses
  recherches — particuliers, et acheteurs d'immeubles d'accord pour des lots —
  moins ceux déjà proposés (proposition existante, bien vu ou masqué)
  (`lotsAProposer`, `lib/bubble/server.ts` ; `lotsParPersonne`,
  `lib/bo/propositions-lots.ts`, pur, testé). Ni recherche en attente, ni
  confrère, ni contact supprimé.
- L'agent coche les personnes et les lots, « Préparer » rédige un e-mail par
  personne, chacun se relit et se retouche, puis « Envoyer » (confirmé) :
  **depuis la boîte de la personne connectée**, une personne par e-mail (copie
  dans ses « Envoyés »), **une proposition par lot** (`creerEtEnvoyerProposition`).
  Les PDF des dossiers sont joints jusqu'à trois lots, les liens au-delà ; un
  lot sans lien ni PDF est signalé.
- **Le texte parle de lots** (`messageCommercialisationPlusieurs`,
  `objetCommercialisationPlusieurs`, `ligneLotMail`, `motPlusieurs`,
  `adresseCommune`, `lib/bo/mail-commercialisation.ts`, testés) : objet
  « 2 lots à vendre - Ivry-sur-Seine (94) », « Vous trouverez ci-dessous 2 lots
  à vendre au 12 rue …, à Ivry-sur-Seine (94200), qui correspondent à votre
  recherche », une ligne par lot (« · Lot 2 — T3, 2e étage, 61 m² : 320 000 €
  HAI, loué, rendement brut potentiel de 4,3 % » ; « libre » sinon) et son
  lien. Un lot seul se nomme « Appartement », « Maison » ou « Local
  commercial », et un lot libre « est libre de toute occupation » plutôt
  qu'un rendement. `BienMail.lot` est rempli par `biensPourProposition` pour
  toute fiche de détail : la fenêtre « Biens à proposer » d'un particulier et
  la proposition de la barre du bas en profitent. Avant, deux lots partaient
  en « 2 immeubles à vendre ».
- Essayé sur un immeuble d'essai à deux lots et un particulier fictif
  (supprimés ensuite) jusqu'à l'aperçu de l'e-mail ; **rien n'a été envoyé**.

**Lot D, cinquième et dernière tranche, livrée le 23/12 : l'offre sur
plusieurs lots et l'immeuble sous offre** (décisions du 20/11, validées le
04/12 ; « Go dernière tranche », 23/12).
- **Une offre sur plusieurs lots** : Découpe › Lots en vente › « Une offre sur
  plusieurs lots » (`ReunirLots`, `components/scission.tsx`) — on coche les
  fiches de lots visées, « Réunir » (confirmé) crée **une fiche réunie**
  (`reunirLots`, `lib/bo/scission-actions.ts` ; `docFicheReunie`,
  `refusReunion`, `lib/bo/scission.ts`, purs, testés) : adresse et agent du
  premier lot, prix additionnés (pas de somme si un prix manque), statut du
  lot le plus avancé, `lots_origine` réunis, `lots_reunis`, libellé « Lots
  réunis : Lot 1 — … + Lot 2 — … ». Les lignes d'état locatif, baux et
  locataires des lots y sont recopiés, liés à leur ligne de l'immeuble
  (`origine`). Chaque fiche réunie est **archivée** (« Réuni avec d'autres
  lots pour une offre », `reuni_dans`) : elle sort des propositions, des
  annonces et du tableau de bord. Le mandat qui couvrait les lots couvre la
  fiche réunie. L'offre se saisit ensuite sur cette fiche, comme d'habitude ;
  si l'offre est globale, on corrige le prix de la fiche. Refusé : moins de
  deux lots, un lot d'un autre immeuble, archivé ou déjà sous compromis.
- **L'immeuble suit ses lots** (`effetSurLImmeuble`, `lib/bo/vente-detail.ts`,
  pur, testé ; branché dans `setOffreStatut`) : la première offre **acceptée**
  (ou plus loin) sur une fiche de lot passe l'immeuble « 7 - Sous offre »
  s'il était en vente en bloc (statut 5 ou 6), avec `sous_offre_par_lot` ; le
  lot **vendu**, l'immeuble passe « 0 - RETIRé » avec `vendu_decoupe`
  (« vendu à la découpe »), et son annonce en bloc sort au rapprochement
  suivant. Rien ne recule : une offre refusée ensuite ne remet pas l'immeuble
  en vente, et un immeuble déjà plus loin en bloc ne bouge pas.
- Essayé de bout en bout sur un immeuble d'essai à trois lots (supprimé
  ensuite, offre et copies comprises) : deux lots réunis à 550 000 €, lignes
  recopiées, mandat étendu ; offre acceptée sur la fiche réunie → la fiche et
  l'immeuble « Sous offre ». Le passage « Vendu » n'a été vérifié que par les
  tests.

**Les honoraires au tableau de bord Détail, livrés le 23/12** (MAV, 18/12 :
« les honoraires de montage comptent dans le réalisé » ; « l'agent qui a
rentré le mandat a droit à 20 % des honoraires de montage ; l'agent vendeur
d'un lot n'a rien sur le montage » ; « Go tableau de bord Détail avec
honoraires de montage », 23/12).
- **La barre du bloc VENTES**, comme celle du BO Bloc : réalisé à gauche, à
  venir à droite, et dessous « dont montage : x k€ HT acquis, y k€ HT à
  venir » (`barreDetail`, `lib/bo/honoraires-detail.ts`, pur, testé ;
  `vbar-detail`, `components/dashboard-blocs.tsx`). Réalisé = honoraires des
  lots vendus + montage acquis ; à venir = lots sous offre ou en compromis +
  montage restant.
- **Le montage** vient de l'**estimation de découpe enregistrée**
  (`montageDeLaFiche` : formule forfaitaire, forfait par lot occupé ou libre),
  ramené au HT. Il suit le contrat de mission (art. 6) : **l'acompte est
  acquis dès que l'opération a passé « Mandat signé »**, le **solde au premier
  lot vendu** ; avant la signature, le montage est seulement espéré
  (`etatMontage`). Une opération sans estimation enregistrée ne compte pas.
  **L'étape « Mandat signé » vaut signature du contrat de mission** : ni date
  ni bouton à part (confirmé par MAV le 23/12 : « garder comme ça »).
- **La part de chacun** : vue de tous, l'affaire entière ; un agent
  commercial lit **20 % du montage** des opérations qu'il suit (agent de
  l'opération), rien sur celles des autres ; la direction lit la part de
  l'agence (80 %, ou 100 % sur ses propres opérations) — `partMontage`. Les
  ventes de lots suivent **la répartition du BO Bloc** (`repartir`, cumuls de
  l'année), sortie de la vue « parc » (`honosVente`, `agentsCo` de
  `getDashboardLive`, `parcComplet`) — `partVente`.
- **Les colonnes** portent leur montant (« 10 k€ HT ») : montage espéré ou
  signé des opérations de la colonne, honoraires des lots sous offre, en
  compromis ou vendus.
- Pas encore : l'année du réalisé (le solde et les ventes comptent depuis le
  début, pas seulement 2026), la date réelle de signature du contrat (seule
  l'étape la dit), la formule « au succès ».

**Le dossier du logement vide, livré le 23/12** (MAV, 18/12 : « comme celui
d'un lot de copropriété, mais pour un logement vide ni locataire ni état
financier […] la taxe foncière passe dans la partie copropriété » ; « Go
dossier logement », 23/12).
- **Quand** : `estLogementVide` (`lib/bo/dossier-logement.ts`, pur, testé) — un
  bien en copropriété ou une fiche de la vente au détail dont tous les lots
  principaux sont des logements, aucun loué. Un logement loué garde le dossier
  de l'investisseur (état locatif, rendement) ; un local commercial garde le
  sien.
- **Les pages** (`components/dossier-logement.tsx`) : couverture « Appartement »
  ou « Maison » (surface, « Appartement libre » et sa typologie, DPE, prix au
  m², prix, étage), photos, plans, emplacement (« À pied du logement »), puis
  **« Le logement »** à la place de l'état technique (type, pièces et chambres,
  étage, surfaces, extérieur, annexes, état, **DPE expliqué** — seuils de 2021,
  et ce que la loi dit d'un F ou d'un G —, « Libre à la vente », travaux ; puis
  l'immeuble : année, état général, composants), et **« Conditions financières
  et copropriété »** qui réunit tout : coût d'acquisition (frais d'acte
  estimés à 7,5 %), le bloc « La copropriété », les lots dans la copropriété,
  **charges et taxe foncière** (une ligne chacune, sans récupérable), travaux
  votés et à prévoir, profil et motif du vendeur, financement, notre avis, le
  prix. **Ni état locatif, ni état financier, ni rendement** : avant, un
  appartement vide sortait avec « 0,0 % » de rendement brut et « -0,9 % » net.
- Le descriptif automatique d'un logement seul dit « Un appartement en
  copropriété » (« Une maison ») : l'apostrophe de « d'habitation » échappait
  à la règle et laissait « Un immeuble de rapport d'habitation »
  (`enBienSeul`, `lib/bo/descriptif.ts`).
- La fabrication réclame toujours la taxe foncière, le DPE du logement et le
  vendeur ; rien sur les loyers.
- **Exposition, écoles et commerces (MAV, 23/12 : « Go exposition, écoles et
  commerces dans le logement »)**. Onglet **« Le logement »** de la fiche
  (`LeLogementSection`, `components/lot-copro.tsx`), à la place de « Bail et
  locataire » pour un logement vide : orientations cochées (huit directions),
  traversant, « donne sur » (cour, rue, jardin…), vue, et un mot libre sur le
  quotidien — gardés sur la fiche (`logement`, `updateLotCopro`). Le dossier
  imprime « Exposition : Sud et Ouest, traversant » (`expositionEnClair`) et un
  bloc **« Au quotidien »** calculé sur le relevé du quartier (OpenStreetMap,
  onglet Emplacement) : école maternelle et primaire, collège et lycée (la
  plus proche, nommée, et le nombre à 500 m), supermarché, pharmacie, et les
  comptes à 300 m des commerces de bouche, épiceries, restaurants et cafés,
  boutiques (`auQuotidien`, `lib/bo/dossier-logement.ts`, pur, testé ; 80 m
  par minute, à vol d'oiseau, écrit en pied). Sans relevé, l'onglet le dit et
  mène à l'Emplacement ; le dossier n'imprime pas le bloc. Les composants de
  l'immeuble ne s'impriment que s'il reste de la place sur la page.
- **Frais d'acte : 7,5 % comme le reste du BO** (MAV, 23/12 : « reste sur la
  même que le reste du BO »). Un calcul au barème réel (droits de mutation au
  taux du département d'après le tableau de la DGFiP au 1er juin 2026,
  émoluments par tranches, contribution de sécurité immobilière, forfait de
  formalités, sur le net vendeur quand l'acquéreur paie les honoraires) a été
  en ligne quelques minutes le 23/12 (commit 422273a) puis retiré : il est
  dans l'historique si le sujet revient.

**Une maison ou un appartement vendu seul sur les portails (MAV, 28/12/26 :
« la maison de Fontenay-sous-Bois […] que le type de bien soit celui de l'état
locatif, c'est-à-dire une maison, et qu'on puisse rentrer toutes les infos dont
SeLoger et Leboncoin ont besoin […] les balcons, exposition etc. »).**
- **Le type vient de l'état locatif** : Type « Maison » → `habitation_maison`
  → SeLoger `HOUSE / SINGLE_FAMILY_HOUSE`, Leboncoin « Maison » (1) ; un
  « T3 » → appartement. Jusque-là, tout le code des annonces ne distinguait
  que « immeuble entier » et « bien en copropriété » (`en_copropriete`) : une
  maison de la vente au détail, hors copropriété, partait en **Immeuble**
  (`APARTMENT_HOUSE`, « Immeuble » 21, « Immeuble de rapport », « immeuble
  entier, hors copropriété »). Désormais `venduSeul` (`en_copropriete` ou
  `estDetail`) décide « bien seul ou immeuble » (`venduSeul`,
  `lib/bo/portails.ts` ; options `venduSeul` de `annonceSeLoger`,
  `annonceLeboncoin`, `publicationReseau` ; `natureVente`, `lib/diffusion.ts`),
  et `enCopropriete` ne sert plus qu'à ce qui touche la copropriété (`isCondo`,
  `is_condominium`, lots et charges de copro). Une maison hors copropriété
  écrit « Hors copropriété : ni syndic, ni charges de copropriété ».
- **Les caractéristiques communes aux deux portails** (relevées dans leurs
  schémas, `seloger-caas-v4.schemas.json`, `leboncoin-annonces.schemas.json`) :
  pièces, chambres, salles de bains et d'eau, WC, niveaux ou étages, balcons,
  terrasses, jardin (privatif ou commun), surfaces (balcon, terrasse, jardin,
  terrain, cave), garages et places, ascenseur, cave, cheminée, piscine,
  climatisation, alarme, interphone, digicode, gardien, calme, meublé, année
  des derniers travaux ; plus l'exposition, l'état, la cuisine et le chauffage
  que SeLoger nomme en clair — **Leboncoin les code par des chiffres dont le
  sens n'est pas publié** : ils ne lui partent pas, le texte les donne
  (paragraphe « LA MAISON » / « L'APPARTEMENT »). `lib/bo/caracteristiques.ts`
  (pur, testé : `champsSeLoger`, `champsLeboncoin`, `lignesLogement`,
  `aCompleter`, `piecesEtChambres` — à défaut de saisie, le « T » de l'état
  locatif donne pièces et chambres). Une case vide ne part pas ; Leboncoin
  refuse 0 chambre ou 0 balcon, rien ne part plutôt qu'un 0. Validé contre les
  deux schémas (tests d'une maison complète et d'un appartement).
- **Où ça se saisit** : onglet **« Le logement »** de la fiche (bloc « Pour
  les annonces », au-dessus de l'exposition), gardé dans `logement`
  (`InfosLogement` = `Caracteristiques` + exposition), enregistré par la
  barre. L'onglet s'ouvre désormais pour **tout logement vendu seul, loué ou
  non** (`estLogementSeul`, `lib/bo/dossier-logement.ts`) — avant, le
  logement vide seulement. Diffusion › Portails › « Ce qui partira » dit « Le
  logement » (ce que l'annonce en dira) et « À compléter » (conseils, rien
  n'est bloquant).
- **Passer une maison dans le tableau de bord Détail** : puce sous le prix ›
  « Vente au détail » (elle quitte le tableau de bord des immeubles et ne part
  plus qu'aux recherches qui acceptent les lots et aux particuliers), puis
  état locatif › Type « Maison ».

**Toutes les options d'une maison ou d'un appartement, et 30 photos (MAV,
29/12 : « mets toutes les options pour les apparts, pour les maisons […]
celles de Leboncoin si c'est pas les mêmes » ; « 16 max pour le dossier mais
30 max pour les annonces en ligne »).**
- **Onglet « Le logement », selon maison ou appartement** (`Caracteristiques`,
  `lib/bo/caracteristiques.ts`) : surface du séjour ; maison : mitoyenneté
  (individuelle, d'un côté, des deux), combles (aménagés, partiellement,
  aménageables), plain-pied, sous-sol, véranda, court de tennis ;
  appartement : disposition (duplex, triplex, loft), dernier étage ; les deux :
  diffusion de la chaleur (radiateurs, plancher chauffant, poêle, air pulsé),
  buanderie, WC séparés, placards, parquet, lave-linge, lave-vaisselle, fibre,
  câble TV, accessible PMR, monument historique, bien de prestige.
- **SeLoger** : sous-type (`sousTypeSeLoger` : `SEMIDETACHED_HOUSE`,
  `TERRACE_HOUSE`, `MULTI_STOREY`, `LOFT`), `building.attic`,
  `locationInBuilding`, `barrierFree`, `features.residential` (véranda,
  buanderie, placards, tennis, câble), `floorCovering.parquet`,
  `wheelchairUse`, fibre, `ageState` NEW pour un logement neuf, `heatForm`,
  pompe à chaleur en `energyGeneration.heatpump` (elle partait en
  géothermie). **Leboncoin** : `has_basement`, `has_attic`, `is_duplex`,
  `is_triplex`, `is_loft`, `has_tennis_court`, `is_terraced_house`,
  `is_single_storey`, `has_separated_wc`, `has_closets`, `has_wood_flooring`,
  lave-linge, lave-vaisselle, `is_disabled_friendly`, `is_listed_building`,
  `is_prestigious`, `living_room_surface`. Ce qu'un portail ne prend pas part
  dans le texte. « Possibilité de mitoyenneté » et « Monuments historiques »
  de l'écran SeLoger ne sont pas dans leur format d'échange.
- **Dépenses annuelles d'énergie du DPE** (mention obligatoire d'une annonce
  de logement) : trois cases sous le DPE de l'annonce (minimum, maximum,
  année des prix ; `cout_min`, `cout_max`, `cout_annee` de `dpe_annonce`),
  envoyées en champs (`energyConsumptionCostMin/Max`,
  `yearOfConsumptionCostEstimation` ; `annual_energy_budget_min/max/year`) et
  écrites dans les mentions (`mentionDepensesEnergie`,
  `lib/bo/dpe-annonce.ts`). Un logement vendu seul sans elles est signalé,
  sans blocage.
- **30 photos pour SeLoger et Leboncoin** (`photosEnLigne`,
  `MAX_PHOTOS_EN_LIGNE`, `lib/diffusion.ts`) : toutes celles de la fiche, la
  principale, puis celles « au dossier » dans leur ordre, puis les autres.
  Avant, les annonces ne prenaient que les photos cochées « au dossier »,
  coupées à 15 (le forfait de Plein Bail). Le dossier garde 16, Plein Bail 15.
- **Une maison libre ne parle ni de « situation locative » ni de
  copropriété** (MAV, 28/12) : le paragraphe d'état locatif saute pour un
  logement vendu seul et libre, la ligne « hors copropriété » pour tout bien
  vendu seul.
- **Fontenay-sous-Bois** (29/12, à la demande de MAV) : statut 6, publiée sur
  SeLoger par Romain (partie en « immeuble »), puis fiche passée en vente au
  détail, lot « Maison » DPE D, « Le logement » rempli d'après le descriptif
  (6 pièces dont 5 chambres, 3 niveaux, terrain 542 m²), repères du texte
  retouché ôtés pour garder le texte de Romain.

### 7.12 Constructibilité lue par l'IA (21/11/26, en ligne le 03/12)

Demande de MAV (20/11) : « remplir la constructibilité par IA quand on fait les
dossiers immeubles […] avec un détail quelque part pour qu'on puisse vérifier
que le taff a été bien fait ». Onglet Emplacement › Parcelles et PLU, sous les
quatre cases (`components/plu-ia.tsx`).

- **Deux sources, jamais confondues à l'écran.** La **zone** et son **type**
  viennent du Géoportail de l'urbanisme (API ouverte de l'IGN,
  `apicarto.ign.fr/api/gpu`), au point de l'adresse : donnée officielle, sans
  IA, en trois secondes. L'**emprise** et la **hauteur** sont lues par l'IA dans
  le PDF du règlement, que le même Géoportail désigne.
- **Le détail qui permet de vérifier** : chaque chiffre arrive avec la règle en
  une phrase, l'**extrait du règlement** que l'IA cite (citations de l'API :
  le texte vient du PDF, pas du modèle) et un lien vers **la page** du PDF. Un
  contrôle sans IA dit si le chiffre retenu figure bien dans l'extrait
  (« chiffre cité », « extrait sans le chiffre : à relire », « aucun extrait »).
- **Rien n'est écrit d'office.** La lecture est gardée à part sur la fiche
  (`plu_ia`) ; « Reprendre ces valeurs » remplit les cases, que l'agent
  enregistre comme une saisie. Un type de zone déjà saisi (« Centre ancien »,
  « Zone d'activités »), plus fin que le code U / AU / A / N, n'est pas écrasé.
  Un bien en copropriété n'a pas de constructibilité : la route refuse.
- **Comment** (`lib/bo/plu.ts` pur et testé, `plu-serveur.ts`, route
  `/api/plu-ia`, cinq minutes au plus) : le règlement est téléchargé, son texte
  tiré page par page (`unpdf`) ; un règlement fait 300 à 600 pages, donc l'IA
  reçoit d'abord son **plan** (une ligne par page) et désigne les pages à lire,
  45 au plus ; ces pages lui sont envoyées **en PDF** (`pdf-lib`) — en PDF et
  pas en texte, parce qu'un système d'indices s'explique souvent par un schéma
  (Argenteuil : « UAi7c5 » = destination, forme urbaine, densité c → 70 %,
  hauteur 5 → 19 m). Une relance au plus si l'IA dit qu'il lui manque des pages.
- Sans zonage numérisé, sans PDF, ou devant un règlement scanné trop long, la
  lecture le dit et s'arrête à ce qu'elle sait.
- **En ligne depuis le 03/12** (MAV : « tu peux passer en ligne »). Coût
  d'une lecture affiché en euros avant de lancer (0,50 à 1,50 €) et exact
  après (`phraseConso`, `EUROS_PAR_DOLLAR` = 0,86, un ordre de grandeur : la
  facture en dollars fait foi). La première vraie lecture reste à faire.

### 7.13 Portails d'annonces — Leboncoin et SeLoger (30/11/26, en ligne le 01/12)

Demande de MAV le 30/11 : publier sur Leboncoin et sur SeLoger, au choix bien
par bien, avec un texte propre à ces portails et le rendement écrit sur la
première photo. **Revirement** : le 20/11 SeLoger était « écarté (trop cher) » ;
il revient dans le périmètre. État, noms de variables et points ouverts :
`docs/PORTAILS.md` ; lectures : `docs/PORTAILS-SELOGER.md`,
`docs/PORTAILS-LEBONCOIN.md`.

- **État au 01/12 : toute la chaîne est écrite, pour les deux portails.
  Leboncoin est éprouvé dans son environnement de test** (MAV, 01/12, immeuble
  de Corbeil-Essonnes : envoi accepté, statut « en ligne » relu avec son
  adresse, statistiques rendues) ; restent à y essayer la mise à jour et le
  retrait. **SeLoger n'est pas éprouvé** : identifiants pas encore reçus. Sans
  identifiants, le bouton fait une **simulation** : l'annonce est fabriquée et
  vérifiée contre le schéma du portail, rien ne part.
- **En ligne depuis le 01/12** (MAV : « tu peux go prod »), sans la scission
  des lots ni la constructibilité par l'IA, restées en preview. Leboncoin vise
  son environnement de **test** tant que MAV n'a pas posé `LBC_ENV=production`.
  Une annonce envoyée en test n'est pas une annonce de production (`publieIci`,
  `lib/bo/portails-etat.ts`) : à la bascule, elle n'est ni mise à jour, ni
  retirée, ni relevée chez le vrai portail, et l'écran dit qu'un essai a existé.
- **Leboncoin refuse toute action sur une annonce qu'il traite encore**
  (« Action on progressing ad refused », vu le 01/12 en retirant une annonce
  juste après l'avoir mise à jour ; leur statut dit « offline » pendant ce
  temps). Un retrait refusé pour cela est **noté** (`retraitEnAttente`) et
  refait tout seul : à chaque enregistrement de la fiche, à la relève de 8 h,
  ou au clic « Relire le statut et les chiffres ». L'annonce compte comme en
  ligne tant qu'il n'est pas passé. Réglages › Portails : « Retirer l'annonce
  d'essai » fait de même pour l'annonce fictive de l'essai.
- **La preview n'a pas `MAIL_CRYPTO_KEY`** : elle ne peut pas garder les
  identifiants que le BO demanderait à Leboncoin avec la seule clé d'API. Elle
  tourne donc avec `LBC_CLIENT_ID`, `LBC_CLIENT_SECRET`, `LBC_REFRESH_TOKEN`
  posés pour « Preview ». Ne jamais faire ressaisir `MAIL_CRYPTO_KEY` : une
  nouvelle valeur rend illisibles les boîtes e-mail et la connexion Google Ads.
- **Trois règles, tenues dans `lib/bo/portails-serveur.ts`** : rien ne part
  sans le clic d'une personne connectée, sur un bien au statut 6 ou 7 sous
  mandat qui autorise la publication en ligne, portail coché, annonce complète
  et conforme ; un bien qui perd ce droit est **retiré d'office** (une
  protection, pas un envoi) ; ~~une fiche qui change ne modifie pas l'annonce
  en ligne toute seule~~ — **revirement de MAV le 16/12** : « quand je modifie
  un prix, les annonces sur notre site, Plein Bail, SeLoger et Leboncoin sont
  modifiées en fonction, y compris le texte si quelque chose a bougé dans
  l'état locatif ». Le site et Plein Bail le faisaient déjà (`refresh`) ; pour
  SeLoger et Leboncoin, chaque enregistrement d'une fiche (le geste d'une
  personne connectée : prix, avenant signé, état locatif…) renvoie l'annonce en
  ligne dont l'empreinte a changé, sur le même identifiant
  (`mettreAJourSiChange`, `lib/bo/portails-serveur.ts`). Une annonce devenue
  incomplète ou non conforme n'est pas renvoyée. Un texte retouché garde le
  texte automatique de son moment (`texteAuto`) : si celui-ci a changé, la
  retouche est périmée et le texte automatique la remplace (`textePerime`,
  `lib/bo/portails-etat.ts`, journal « texte retouché remplacé »).
- **Aucun lien dans le texte SeLoger** (MAV, 16/12 : « SeLoger supprime tous
  les liens ») : ni le barème d'honoraires, ni la phrase Géorisques (MAV,
  16/12 au soir : « enlève aussi la phrase Géorisques chez SeLoger », malgré
  le décret 2022-1289 qui la demande dans toute annonce de vente — arbitrage
  de MAV) (`sansLien`, `mentionsAnnonce`). Leboncoin et les réseaux gardent
  la phrase et les liens.
- Écran Diffusion de la fiche, bloc « Portails d'annonces »
  (`components/portails.tsx`) : une case par portail, **décochée au départ** ;
  le texte (`lib/bo/portails.ts`, pur, testé) avec l'état locatif ligne à ligne
  **sans aucun nom**, le rendement, la taxe foncière, les mentions d'agence et
  l'appel à l'agent ; « Ce qui partira », la conformité, puis le suivi (statut,
  note de qualité, vues, contacts). Un texte retouché est gardé tel quel.
- **Honoraires chez SeLoger (Livry-Gargan, 15/12)** : SeLoger recalcule prix
  hors honoraires et honoraires à partir de `feePercentage` ; arrondi à deux
  décimales, il affichait 1 449 976 € et 50 024 € au lieu de 1 450 000 € et
  50 000 €. Le pourcentage part à six décimales ; pas de montant, `brokerageFee`
  refuse la clé `amount`. Une annonce déjà en ligne se corrige par « Mettre à
  jour ». Leboncoin reçoit les montants exacts (`negotiating_fees`,
  `price_except_fees`).
- **Lots du RDC vers le haut** dans le texte des annonces (MAV, 15/12).
- **La phrase de l'agence** (MAV, 15/12, pour le référencement sur Paris) :
  « France Immeuble est l'agence spécialiste de la vente d'immeubles à Paris,
  en Île-de-France et partout en France. » Le département prend son article
  (`dansLeDepartement` : « dans les Yvelines », « dans la Seine-Saint-Denis »).
- **Une ligne courte par lot** (MAV, 15/12 : « trop long, plus aéré ») :
  « • R+2 - T2 - 35m² - 890 € HC/mois (meublé) - DPE G », « • RDC - Studio -
  25m² - Vide (750 € HC potentiel) - DPE C » (`ligneLot`, `etageCourt`,
  `lib/bo/portails.ts`) ; « L'essentiel » prend les mêmes puces. Plus de
  « Lot n », ni d'année de bail. Un texte retouché à la main garde l'ancien
  format ; une annonce en ligne ne change qu'au clic « Mettre à jour ».
- **La première photo (MAV, 15/12, choix R2)** : logo France Immeuble en
  haut à gauche (fond blanc), gélule noire « Rendement 9 % » en haut à droite,
  du style de « 1 / 9 » — plus rien en bas à gauche (SeLoger y pose
  « Nouveau », « Consulté » et le DPE). Le mot « potentiel » n'est plus sur la
  photo (revirement du 04/12 pour la photo seulement) : le chiffre reste le
  rendement potentiel, que le texte nomme. Placés dans la partie que le
  portail garde : **SeLoger recadre au centre en 4:3 sur toute la hauteur**
  (mesuré le 15/12 sur une vignette Orpi), marges de 4,5 % du bord et 5,6 % du
  haut ; Leboncoin, non mesuré, est calé sur un carré. Une photo par portail
  (`plan` de chaque `PortailPret`, `cadre` de l'`Etiquette`) ; le nom du
  fichier change avec le dessin (« r2 ») : SeLoger retélécharge.
  `lib/bo/photo-portail.ts`, polices Inter et logo embarqués
  (`lib/bo/etiquette-medias.ts`). Le logo des autres agences est posé par
  SeLoger lui-même (absent de leurs photos) : si SeLoger affiche un jour le
  nôtre, retirer celui de la photo.
- **Mettre à jour en lot** : la fenêtre « Publier ou mettre à jour en lot… »
  (Réglages › Portails) liste aussi les annonces SeLoger en ligne, cochées ;
  les relancer refait l'envoi sur le même identifiant (pas de doublon).
- **Photos** : les portails les téléchargent par adresse. Des copies à
  1 600 px vont dans le seau **public** `annonces` au clic « Publier » et en
  sortent au retrait. Une **capture Street View est écartée** (§7.8). Ne
  jamais y déposer autre chose que les photos d'une annonce publiée.
- **Lieu** (MAV, 01/12 : « ok pour la rue ») : la rue part, **sans numéro ni
  point sur la carte** ; `SELOGER_LIEU=ville` / `LBC_LIEU=ville` reviennent à
  la commune seule. **Exception SeLoger (leur réponse du 04/12, relayée par
  MAV)** : avec la rue partent aussi le numéro, le code INSEE et le point GPS
  (longitude d'abord), que SeLoger n'affiche jamais en précision PARTIAL — il
  les demande pour une adresse complète. Leboncoin : pas de numéro (voir
  plus bas).
- **DPE des annonces (MAV, 09/12, revirement du 01/12)** : la case « DPE »
  de SeLoger ET de Leboncoin reste **vide par défaut** — SeLoger (08/12) veut
  « lettre + valeur, soit rien », et rien pour un immeuble à plusieurs DPE ;
  le texte détaille le DPE de chaque lot et garde la mention des logements F
  et G. L'agent peut la remplir bien par bien (bloc Portails, « DPE de la case
  des annonces », champ `dpe_annonce` : classe + kWh/m²/an, GES classe +
  kg CO2/m²/an) quand un DPE vaut pour tout le bien (DPE collectif, un seul
  logement). Une paire incomplète ne part pas (`lib/bo/dpe-annonce.ts`, pur,
  testé). **Rien n'est calculé d'office à partir des lots** : une moyenne de
  DPE n'est pas un DPE. **Un bien sans DPE sur ses lots n'est plus bloqué**
  (MAV, 15/12 : « fais en sorte que j'en mette pas comme nous avait dit
  SeLoger ») : la case reste vide, une remarque le dit, l'annonce part — pour
  SeLoger et Leboncoin (`seloger.ts`, `leboncoin.ts`, `mentionsAnnonce`).
  **DPE moyen des logements (MAV, 15/12)** : sous la case, le BO propose la
  moyenne — chaque lettre au milieu de sa classe (seuils du DPE 2021 ; G vaut
  470), pondérée par la surface (Carrez d'abord), la lettre relue sur la
  moyenne — avec le détail du calcul et « Reprendre ce calcul », qui remplit
  la case ; l'agent enregistre (`dpeMoyenDesLots`, `lib/bo/dpe-annonce.ts`).
  Le BO n'a pas la consommation de chaque logement : c'est une estimation,
  jamais écrite d'office.
- **SeLoger : production ouverte par SeLoger le 15/12** (annonces, contacts,
  statistiques), en attente de `SELOGER_ENV=production` posée par MAV dans
  Vercel puis d'un redéploiement. Leur consigne : « bien faire l'init pour
  les webhooks » — l'abonnement (`abonnerWebhook`) fait désormais `PUT
  /webhooks` **puis** `POST /webhooks/init` (schéma `WebhookInit`), à refaire
  une fois en production (Réglages › Portails, « Abonner le BO aux retours »).
  « Vérifier l'accès » (`verifierSeLoger` / `verifierAccesSeLoger`) éprouve le
  jeton par une lecture, sans rien publier, en production aussi. Prévenir leur
  contact au premier envoi (il vérifie les erreurs) ; leur service est fermé
  du 24/12 au 03/01.
  **Publier en lot (MAV, 15/12 : « mets sur SeLoger tous les immeubles
  potentiellement mettables »)** : Réglages › Portails › « Publier les biens
  prêts… » (`components/seloger-lot.tsx`, `biensPretsSeLoger`,
  `publierSeLogerEnLot`) — la liste des fiches au statut 6 ou 7 passées aux
  mêmes contrôles que le bouton de la fiche, ce qui manque aux autres ; un
  bien « sous offre » arrive décoché ; MAV coche et lance, les biens partent
  un par un par `publier` (la case SeLoger de la fiche est cochée au passage,
  journal « case cochée (publication en lot) »). Claude ne publie pas : la
  session n'a ni les identifiants ni la clé du BO en ligne, et rien ne part
  sans le clic d'une personne connectée. L'essai « bac à sable » disparaît de
  l'écran en production.
- **SeLoger** : bac à sable tant que `SELOGER_ENV` ne vaut pas `production` —
  c'est MAV qui bascule. Le jeton dure 24 h et doit être réutilisé : gardé
  chiffré dans `fi_portail_etat`. **Types confirmés par SeLoger le 04/12** :
  habitation `HOUSE / APARTMENT_HOUSE`, mixte `OFFICE /
  LIVING_AND_COMMERCIAL_BUILDING`, bureaux `OFFICE / OFFICE_BUILDING`. MAV,
  04/12 : un immeuble **surtout d'habitation** (la moitié de la surface au
  moins) avec un commerce reste `APARTMENT_HOUSE` — son acheteur accepte un
  local en rez-de-chaussée ; seul un immeuble surtout commercial part en
  `LIVING_AND_COMMERCIAL_BUILDING` ;
  « Bâtiment » = « Immeuble » chez eux. Les leads se relèvent par GET ; le
  POST ne sert qu'à s'abonner au webhook.
  **Revirement de MAV le 16/12** : « pour tous les immeubles de bureau ou
  commerce (Grigny, Argenteuil) la destination qu'on envoie à SeLoger, ce soit
  immeuble, de telle sorte qu'ils ressortent dans la recherche des
  acquéreurs ». Tout immeuble entier part en `HOUSE / APARTMENT_HOUSE`,
  quelle que soit sa destination (`typeSeLoger`) ; le libellé de l'écran dit
  « Immeuble (bureaux) », « Immeuble mixte »… Plus d'`OFFICE /
  OFFICE_BUILDING` ni d'`OFFICE / LIVING_AND_COMMERCIAL_BUILDING`. Leboncoin
  le faisait déjà : tout immeuble entier y est « Immeuble » (21), catégorie
  Ventes immobilières — « à voir à l'usage » si les bureaux et commerces
  gagneraient à passer en « Bureaux et commerces ».
- **Un local commercial n'est jamais un immeuble (MAV, 17/12)** : « pour les
  locaux commerciaux ça ne soit pas dans Immeuble mais dans local commercial,
  et le texte de l'annonce doit correspondre ». SeLoger (`TRADING / STORE`) et
  Leboncoin (14, Bureaux et commerces) le faisaient déjà pour un bien en
  copropriété vendu seul ; **Plein Bail et le site, non** : ils recevaient
  « immeuble », « Immeuble de rapport — 1 lots » et « hors copropriété ».
  Une seule règle désormais, `natureVente` (`lib/diffusion.ts`, pur, testé) :
  immeuble entier → `immeuble` ; bien en copropriété vendu seul → la nature de
  son premier lot d'usage (`commerce`, `bureau`, `appartement`, `maison`).
  Plein Bail reçoit `categorie` et `copropriete: true` (il en tire « murs
  occupés / libres ») ; le site reçoit `type` « Local commercial », un titre
  sans « 1 lot » et `monopropriete: false` (contrat §8 mis à jour). Texte des
  portails : « Murs commerciaux à vendre à … : investissement locatif pour
  investisseur, SCI ou foncière », « Le dossier complet (bail, locataire,
  copropriété, diagnostics, taxe foncière) », « réponse directe sur le
  local » ; réseaux : #localcommercial #murscommerciaux, plus #immeuble. La
  phrase de l'agence (« spécialiste de la vente d'immeubles ») reste.
- **Jamais l'enseigne ni le locataire dans une annonce (MAV, 17/12)** : « on
  peut cacher le nom de l'enseigne dans les annonces SeLoger, Leboncoin et
  Plein Bail, même sur notre site ». Le descriptif écrit à la main (« occupés
  par un restaurant (l'Osteria) ») le faisait passer malgré le §8.3.
  `masquerNoms` (`lib/masquer-noms.ts`, pur, testé) : un nom seul entre
  parenthèses ou guillemets disparaît avec eux, ailleurs il devient
  « l'enseigne en place » ; casse, accents, apostrophe et article ne comptent
  pas ; le reste du texte ne bouge pas. Les noms (`nomsACacher`,
  `lib/diffusion.ts`) : enseigne et société du local, locataires de l'état
  locatif, et ceux ajoutés dans Diffusion › « Noms cachés dans les annonces »
  (`noms_caches` sur la fiche). Appliqué au descriptif de Plein Bail et du
  site, au titre et au texte des portails (retouchés compris), aux réseaux.
  Le texte enregistré ne change pas ; le **dossier** n'est pas concerné (il a
  sa case « Nommer le locataire »). Aubry-le-Boucher : « Osteria » posé le
  17/12 à la demande de MAV.
- **« L'essentiel » des annonces, validé par MAV le 16/12** (texte mot pour
  mot, `annoncePortail`, `commentPotentiel`, `ligneTaxeFonciere`,
  `lib/bo/portails.ts`) : « Prix : 1 995 000 € HAI », « Loyers actuels : … € HC/an »,
  « Loyers si loué à 100 % : … € HC/an » (le loyer potentiel de la fiche, si
  différent), « Travaux à prévoir : … € » (s'il y en a), puis **« Rendement
  actuel »** et **« Rendement potentiel »** au même format — « 2,0 % brut ·
  1,8 % net · 1,7 % net acte en main » (une décimale toujours, `pourcent1`) —,
  le potentiel suivi de ce qu'il suppose : « (en relouant les 5 lots vides et
  le box, et en comptant 160 000 € de travaux dans le prix) ». Le loyer de
  marché des lots déjà loués n'est **pas** nommé (MAV : l'écart a souvent une
  autre raison). Taxe foncière : « (récupérable) » à 100 %, « (dont x €
  récupérables) » en partie, « (non récupérable) » sinon — une part non saisie
  compte comme non récupérable. Net = (loyers − taxe foncière non récupérable −
  autres charges non récupérables) ÷ base ; acte en main = 7,5 % de frais : les
  formules du dossier. Le paragraphe « TRAVAUX À PRÉVOIR » ne sort plus que
  pour des travaux décrits sans montant. **Revirement partiel du 04/12** : le
  rendement actuel revient dans L'essentiel, sur sa ligne ; titre, accroche
  et photo gardent le potentiel brut. Les réseaux sociaux gardent leur texte.
- **Toujours le rendement POTENTIEL sur une annonce** (MAV, 04/12 :
  « attention à toujours mettre le rendement potentiel sur les annonces, pas
  le rendement actuel ») : titre, accroche, liste des chiffres, étiquette de la
  première photo, réseaux sociaux, nommé « rendement potentiel ». Les loyers
  en place restent écrits (un fait) ; SeLoger ne reçoit plus `yieldFactor`
  (calculé sur les loyers en place). Revirement de la règle du 30/11.
- **Occupation dans les annonces (04/12)** : un lot au bail « n.c. » dont le
  loyer est saisi part **loué, avec son loyer** (`chargeUtile`, règle #634).
  Corbeil-Essonnes partait « libre de toute occupation ».
- **Contacts des portails** : une réponse à une annonce (message, ou appel au
  numéro de l'annonce chez SeLoger) devient une demande ouverte sur le bien, à
  traiter par l'agent, source « Portail - … ». Pas de recherche créée d'office.
  SeLoger annonce le contact, le BO va le lire (`app/api/seloger/leads`) ; la
  relève de 8 h (`releverPortails`, cron `/api/site/tourner`) relit statut,
  vues et contacts — lecture seule chez le portail.
- L'état technique des portails vit dans `fi_portail_etat` (serveur seul) :
  `fi_reglages` a une liste fermée de clés et refuse les autres.
- **Leboncoin** : aucun champ de loyer ni de rendement, le texte et la photo
  les portent. Un immeuble entier est de type **« Immeuble » (21)** —
  revirement du 04/12 (le 01/12 : « Autre », 22) : côté acquéreur, MAV ne
  peut filtrer que sur « Immeuble ». `LBC_TYPE_IMMEUBLE=22` revient à
  « Autre ». Le schéma de Leboncoin n'a **aucun réglage de précision** de la
  carte (latitude, longitude, numéro existent, rien pour les masquer) : le
  numéro et le point ne partent pas tant que Leboncoin n'a pas dit comment
  il les affiche.
  Environnement de **test** tant que `LBC_ENV` ne vaut pas `production`. Le
  **Retours sur une annonce (leur réponse du 23/12)** : `X-Auth-Hmac` =
  HMAC-SHA256 de la date UTC de `X-Auth-Date`, clé d'API de l'environnement
  comme secret, `X-Auth-Identity` en plus (`signatureRetourValide`,
  `lib/bo/leboncoin.ts`, testé ; refusé au-delà de quinze minutes). Le
  `user_id` de production est l'identifiant de compte qu'ils ont donné
  (`LBC_USER_ID`, distinct de l'e-mail). Mise en service proposée le
  mardi 05/01 à 16 h.
  nom de partenaire et la clé d'API suffisent : le BO demande lui-même le
  jeton de renouvellement à Leboncoin et le garde chiffré. Leur envoi est
  asynchrone — le sort d'une annonce arrive sur `/api/leboncoin/feedback`
  (signature HMAC), ou se relit. Les **biens vendus** sont calculés
  (`leboncoin-vendus.ts`) mais sans écran : leur liste n'a pas de type pour
  un immeuble.
- Un contact de portail ne crée pas de recherche, **sauf si le portail
  transmet la recherche elle-même** (SeLoger, « recherche déposée ») : elle
  est gardée et le contact entre en note D (MAV, 01/12).
- Réglages › Portails d'annonces (direction) : état du branchement, adresses
  à donner, essais dans les environnements de test, relève à la demande.
- Les identifiants des portails sont posés dans Vercel par MAV ; ne pas
  ouvrir un lien à usage unique qui porte une clé d'API.


### 7.14 Réseaux sociaux — Facebook, Instagram, LinkedIn (04/12/26)

Accord de MAV (01/12, redit le 04/12). Fiche › Diffusion, bloc « Réseaux
sociaux » sous les portails (`components/reseaux.tsx`) ; connexion dans
Réglages › Réseaux sociaux (`components/reglages-reseaux.tsx`), **MAV seul**.
- Mêmes règles que les portails : statut 6 ou 7, mandat qui autorise la
  publication en ligne, réseau coché (décoché au départ), publication
  complète, mentions obligatoires d'agence (`mentionsAnnonce`). **Pas de
  retrait d'office** : une publication est un message daté ; l'écran signale
  un bien qui n'est plus en vente et propose de la retirer.
- Texte pur et testé (`lib/bo/reseaux.ts`) : accroche, quatre chiffres,
  l'agent à appeler, lien vers la page du site (pas sur Instagram, où il ne
  serait pas cliquable), mentions, mots-dièse. Photos : celles des portails
  (seau `annonces`, première étiquetée), 10 au plus.
- **Meta** (`reseaux-meta.ts`) : application de type Business ; en mode
  Développement elle publie pour les personnes qui ont un rôle sur
  l'application, sans examen de Meta (doc lue le 04/12). On garde le jeton de
  **page**. Variables `META_APP_ID`, `META_APP_SECRET`, facultatives
  `META_PAGE_ID`, `META_GRAPH_VERSION` (v27.0). Instagram : JPEG public,
  carrousel ; **l'API ne supprime pas** une publication Instagram : le BO la
  note retirée, l'agent la supprime dans l'application.
- **LinkedIn** (`reseaux-linkedin.ts`) : produit « Community Management API »
  (accordé sur demande), `w_organization_social` ; palier Development (500
  appels par jour) suffisant ; jeton de **60 jours** sans renouvellement :
  reconnecter, l'écran prévient une semaine avant. Variables
  `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET`, `LINKEDIN_ORGANIZATION_ID`,
  facultative `LINKEDIN_VERSION` (202611).
- Jetons chiffrés (`MAIL_CRYPTO_KEY`) dans `fi_reseau` (serveur seul) ;
  routes `/api/reseaux/{meta,linkedin}/{connexion,retour}` ; publications
  notées sur la fiche (`reseaux`) et au journal de diffusion.

### 7.15 Pièces jointes dans les e-mails, offres et visites (08/12/26)

**Des pièces jointes dans tous les e-mails** (MAV, 08/12 : « tous types
d'e-mails »). Un seul bouton, `components/pieces-jointes.tsx`
(« + Joindre un fichier », 10 fichiers, 20 Mo chacun, 25 Mo en tout) ; le
fichier part au seau dès qu'on le choisit (`deposerPieceJointe`) : sous
`documents/<bien>/` quand l'e-mail parle d'un bien, sinon sous
`pj-mails/<agent>/`. À l'envoi, `lib/bo/pieces-jointes.ts`
(`lirePiecesJointes`) ne relit que ces deux formes de chemin, et une pièce
illisible retient l'envoi. Branché dans : la fenêtre d'écriture des Mails
(nouveau message et réponse), la fenêtre « Relancer » (propriétaires et
acquéreurs), la relance d'une personne, la relance groupée du bien, l'écran
Relances, l'e-mail « hors secteur » de l'archivage, le rapport de
commercialisation, l'assistant de commercialisation (« Autres pièces »).
Déjà là avant : estimation, proposition faite à la main, offre, suivi de la
vente. **Salves et campagnes aussi** (revirement de MAV le 08/12 : « dans les
salves il faut que je puisse mettre des PJ quand même, quitte à ce que tu me
dises attention pas plus de X envois par jour ») : `fi_salve.pieces`
(migration `salves_pieces_jointes`), lues une fois par salve ou par tour de
campagne. `lib/bo/pieces-masse.ts` (pur, testé) : **5 Mo au plus** (refusé
au-delà), 2 Mo conseillés, et **300 envois par jour conseillés** avec une pièce
jointe — l'écran le dit, sans bloquer ; une campagne propose « Étaler : 300 par
jour » (coché, `filtres.pj_par_jour`), la file s'arrête alors à 300 par jour
pour cette campagne.
Défaut corrigé en chemin : « Déposer un fichier » de l'assistant de
commercialisation ne téléversait rien ; le fichier ne partait pas.

**Le rendement potentiel se calcule à l'affichage** (#659) :
`rentaPotentielle` (lib/bubble/server.ts) = loyers potentiels ÷ (prix HAI +
travaux), la formule même qui écrit `fin_renta_bm` aux changements de prix ;
le champ enregistré ne sert plus qu'à défaut. Trois fiches avaient un
`fin_renta_bm` en retard (Paris 7 → 6,51) : reprises le 08/12
(`renta_bm_avant`, `renta_bm_reprise_le`).

**L'offre** (#658) : la fiche du bien ouvre la fenêtre « Offre » de la barre
du bas (acquéreurs du fichier, prix liés), le bien choisi. Nouvelle ligne
« Forme de l'offre » : orale, par e-mail, écrite (`forme` sur `bo_offre`) ;
le PDF va avec l'offre écrite.
**Pas d'offre sans acquéreur** (#697, MAV, 21/12) : « Créer l'offre » reste
fermé tant qu'aucune fiche n'est rattachée, et `addOffre` refuse une offre sans
`ACHETEURs`. L'offre du 16/11 (Paris 18e, 500 000 € HAI), saisie sans
acquéreur, a été rattachée à M. Maxence ELAN (`acheteur_rattache_apres_coup_le`).

**Les e-mails flottants survivent à la navigation** (MAV, 21/12 : « il faut
que le message reste en place même si je bouge sur le BO […] réduire comme sur
Gmail »). La fenêtre d'e-mail aux propriétaires après une offre, et celle du
bouton « E-mail » d'une carte contact, vivaient dans l'écran qui les ouvrait :
changer de page les fermait, texte perdu. Elles passent par `ouvrirRedaction`
(`components/mails/hote-redaction.tsx`), dont l'hôte `HoteRedactions` est monté
avec la barre du bas (mise en page commune) : seule la croix ou l'envoi les
ferme ; plusieurs se rangent côte à côte (`rang` de `FenetreRedaction`). Tout
nouvel e-mail flottant passe par là. L'écran Mails garde sa propre fenêtre.

**Activité d'un contact sur sa carte** (#698, MAV, 21/12) : la liste des
contacts dit, sous immeubles et recherches, ses propositions, la part qui a eu
un retour (« 54 % de retour »), ses visites (hors annulées) et ses offres ;
chaque compteur ouvre l'onglet de la fiche. Une lecture par page
(`fi_activite_contacts`, migration `activite_contacts`) ; un retour suit la
règle du rapport de commercialisation (réponse reçue, statut qui a bougé hors
fermeture administrative, retour SMS, bouton RCS).

**La visite crée ou fait avancer la proposition** (#657,
`lib/bo/visite-proposition.ts`, pur, testé) : à la programmation, la
proposition du couple acquéreur + bien (la plus récente) passe « Visite
programmée », ou est créée ainsi (`Source_proposition` « Visite ») ; une
visite effectuée la passe « Visite effectuée ». Le statut ne recule jamais
(offre, vente). Chaque étape ajoute une ligne au commentaire de la
proposition : « Visite effectuée le 12/12/26 à 10 h 00 — <retour> ». Hors
« Envoyée », la proposition n'est plus relancée.
**La visite à confirmer s'ouvre depuis la proposition** (#664, MAV, 09/12) :
sur la carte, la pastille « Visite prévue / à confirmer » et un clic sur la
ligne « Visite programmée » de la note ouvrent une petite fenêtre — elle a eu
lieu (retour interne) ou pas (motif) — qui passe par `setVisiteStatut`, comme
la fiche du bien (`visiteOuverte`, `lib/bo/proposition-suites.ts`).

**Le texte de l'analyse de l'estimation : des champs de fusion** (#666, MAV,
10/12). Les montants du texte rédigé (HAI, net vendeur, rendement potentiel,
€/m² après travaux, écart à la découpe, travaux) sont des champs : un texte
retouché à la main les garde tant que l'agent ne les retape pas, et ils
suivent le prix (`lib/bo/texte-fusion.ts`, `gabaritAnalyse` /
`valeursAnalyse`, purs, testés). Un montant retapé devient du texte et ne
bouge plus ; le cadre rouge du #283 ne vient plus que si le HAI a été retapé.
Tant que le texte est retouché, une ligne en bas le dit, avec « Reprendre le
texte rédigé automatiquement ». Une estimation reprise garde son texte tel
quel.

**Le suivi d'une carte ouvre tout l'historique** (#668, MAV, 10/12). Sur la
carte du tableau de bord, un clic sur la ligne du suivi (date, « Estimation »,
note, ou le motif d'une attente) ou sur le picto Historique déroule **tous**
les suivis du bien, notes entières, dans un cadre qui défile. La carte ne
porte que les six derniers, coupés ; le reste se lit au clic
(`historiqueDuBien`, `lib/bo/historique-actions.ts`).

**Quatre retours du 11/12 (#670 à #673), livrés le 14/12.**
- #670 : sur une carte du tableau de bord, un clic sur la ville ouvre
  **Street View** tourné vers la façade (`/api/vue-de-rue?bien=`, point de
  l'adresse, prise de vue la plus proche par l'appel « metadata » gratuit,
  cap calculé : `lib/bo/vue-de-rue.ts`, pur, testé) ; repli sur Google Maps.
- #671 : l'historique d'une carte s'ouvre **sous la ligne de suivi** qui
  l'ouvre, plus au pied de la carte ; flèches plus grandes, celle de la
  frise d'attente dans un rond.
- #672 : l'état locatif du dossier tient **sur une ligne** par lot
  (`nowrap`) ; « Bon » au lieu de « Bon état » (`etatCourt`,
  `lib/bo/etat-lot.ts`) ; « Avec lot 6 » au lieu de « Rattaché à un lot » ;
  la colonne « Si loué* » (loyer de marché d'un lot vide) ne sort que si elle
  diffère du loyer en place, et le total donne alors les deux loyers **par
  an** ; sinon une seule colonne HC/mois, total en €/an.
- #673 : une **visite ou une offre** fait remonter la proposition en tête,
  comme un retour écrit (`suiteLe`, `lib/bo/proposition-suites.ts`).
- #674 (15/12) : carte en attente — la flèche de l'historique n'est plus
  posée sur la frise : celle des cartes sans délai, centrée dessous
  (`kwait-fl`) ; dans l'historique déroulé, la date et le motif sur une ligne,
  le texte sur toute la largeur dessous.

**Le capital d'une société au mandat s'écrit avec ses milliers espacés**
(#669, MAV, 10/12) : « 66 425 », société mandante et société représentante
(`milliers`, `components/mandat-fiche.tsx`) ; la saisie ôte les espaces.

**« Biens à proposer » d'une recherche envoie vraiment (08/12, retours #660
à #662).** Jusqu'au 08/12, « Envoyer par e-mail » de cette fenêtre créait la
proposition « Envoyée » et rangeait le texte, **sans rien envoyer** : MAV et
ses clients l'ont découvert. Désormais c'est l'e-mail de la fenêtre
« Proposition » (`creerEtEnvoyerProposition`) : lien transfer.it, PDF joints,
« Autres pièces », depuis la boîte de la personne connectée, copie dans ses
« Envoyés ». À une seule personne, « Bonjour Monsieur NOM » (`politesseDe`,
`avecPolitesse`), dans les deux fenêtres. Ne sont proposables (pastille et
fenêtre, `lib/bo/a-proposer.ts`, pur, testé) que les biens au statut 5 ou 6,
pas en attente, sous mandat de vente ou délégation « En cours » non échu.
Les dossiers jamais partis ont été envoyés le 08/12 par
`/api/claude/propositions-restees` (marque `mail_a_renvoyer`, puis
`date_envoi_initiale`, `mail_envoye_le`).

**Dossier : deux photos suffisent (#663, MAV, 08/12).** Le dossier se génère
dès qu'il y a la photo de l'immeuble et une autre photo (`PHOTOS_MINIMUM`,
bloquant en dessous) ; sous huit, l'avertissement reste et dit que le dossier
peut quand même sortir. La ligne d'un dossier sur la fiche affiche le
rendement **potentiel** (`renta_max`), plus l'actuel. La reprise #659 avait
mis Paris 4 à 6,51 sur les loyers actuels : remise à 6,98 le 08/12.

**État locatif : colonne « Charges » (MAV, 04/12)** — charges mensuelles du
lot payées par le locataire (`charges` sur `bo_lot`), totalisées, dans les
vues État locatif et Baux. Ni dans le dossier ni dans les annonces pour
l'instant (MAV, 04/12 : « on verra à l'usage »).

**Bail ferme : sa durée (MAV, 04/12)** — « Ferme 12 ans ». Un lot au bail
« Ferme » porte `duree_ferme` (années, `bo_lot`) ; la case du type de bail
affiche « Ferme 12 ans » (« Ferme — durée ? » en orange tant qu'elle manque)
et s'ouvre sur une petite fenêtre pour la régler ou changer de type. Le
dossier et la page Copropriété impriment le même libellé (`libelleBail`,
`lib/referentiels.ts`). Changer de type de bail efface la durée.

### 7.16 Copropriété, plans et locaux commerciaux (cadrage du 11/12/26)

Cadrage : artifact « Locaux, copro et plans », réponses de MAV relues dans sa
base le 11/12. Décisions :
- **Copropriété** : un **bloc sur la page État financier** (pas une page à
  part) pour un lot comme pour un immeuble ; une case « immeuble en
  copropriété » sur la fiche des immeubles entiers ; lots et tantièmes, dernier
  appel de fonds, nombre de copropriétaires (saisi, PV d'AG), nombre de lots /
  syndic / immatriculation préremplis depuis le registre national des
  copropriétés, travaux votés. La page Copropriété détaillée ne sort que si
  des travaux votés ou un résumé d'AG sont saisis.
- **Plans** : onglet à part, PDF acceptés, un ou deux par page selon le format.
- **Bail** : premier bail puis chaque renouvellement (autant qu'il y en a) ;
  pas de mention plafonné / déplafonné. **Codé le 15/12** : page Bail et
  locataire › « Les baux successifs » — premier bail (entrée dans les lieux),
  chaque renouvellement passé par sa date d'effet (`bail_local.renouvellements`),
  bail en cours (date d'effet de l'état locatif) ; la frise du dossier les met
  bout à bout (`periodesBail`, `libellePeriode`, `lib/bo/lot-copro.ts`, purs,
  testés).
- **Locataire** : nom, activité (NAF), création, établissements, dernier CA
  publié et son année, effectif (tranche INSEE) depuis le registre ; la
  société se cherche par nom ou SIREN avec propositions, comme les sociétés
  de la fiche client. **Codé le 16/12** : page Bail et locataire › « Retrouver
  la société » — nom, enseigne ou SIREN, propositions au fil de la frappe
  (`chercherLocataire`, `lib/bo/actions.ts` : annuaire des entreprises, code
  postal du bien d'abord, puis partout si moins de quatre réponses) ; la
  lecture et le classement sont purs et testés (`lireLocataires`,
  `lib/bo/recherche-locataire.ts`) : l'établissement dans la rue du bien en
  tête (« dans la rue du bien »), les fermés derrière (« fermé »), l'enseigne
  de l'établissement affichée. Choisir une société préremplit depuis le
  registre (`societeDuSiren`) et reprend son enseigne si la case est vide ;
  rien n'est enregistré sans la barre. « Chercher « … » » relance la
  recherche avec le nom de l'état locatif. BFR : seulement s'il est obtenu (comptes publiés, INPI),
  rien sinon.
- **Local et rue** : linéaire de vitrine, surface par niveau (saisis) ;
  commerces à moins de 150 m, enseignes nationales, transports (automatiques).
  Hauteur, extraction, réserve : à voir. Qualité de l'emplacement (n° 1, 1 bis,
  2) : à voir — proposé à MAV, des indicateurs gratuits (densité de
  commerces, part d'enseignes nationales, fréquentation RATP, rue piétonne)
  qui suggèrent une classe que l'agent confirme, seuils calés sur des rues
  qu'il classe lui-même.
- **Prix du marché** : à voir. Aucune source à 20 €/mois ou moins ne donne
  loyers et prix commerciaux rue par rue avec un accès automatique (recherche
  du 11/12). Proposé : prix de vente au m² des locaux (DVF), tarif officiel
  de la révision des valeurs locatives (DGFiP, par catégorie et secteur), et
  une case « loyer constaté par l'agent » avec sa source.
- **Pour quels biens** : les pages Bail et Locataire d'un immeuble qui a un
  commerce se choisissent **à la fabrication du dossier**.

**Tranche 1, livrée le 11/12 : les plans.** Onglet « Plans » de la fiche
(`components/plans.tsx`) : images ou PDF ; un PDF est rendu **dans le
navigateur**, page par page, en JPEG de 3 000 px sur fond blanc
(`lib/pdf-en-images.ts`, bibliothèque `unpdf`, 40 pages au plus) ; un plan
du coffre dont le nom parle de plan s'ajoute d'un clic. Un plan est une ligne
de `bo_photo` de Type « Plan » (`legende`, `plan_genre` étage / lot / autre,
`plan_niveau`, `LOT`), gardé à 3 000 px (`versWeb` accepte `coteMax`) ;
`BienData.plans` les sépare de `photos` : ni galerie, ni pages Photos, ni
annonces. Le titre imprimé : celui saisi, sinon le niveau, sinon le lot de
l'état locatif (« Lot 3 — T2, 34,2 m² ») ; titres et ordre s'enregistrent par
la barre (brouillon gardé). Dossier : page « Plans » après les photos, un plan
debout par page, deux plans couchés qui se suivent par page
(`pagesDePlans`, `lib/bo/plans.ts`, pur, testé).
**Revu le 15/12 (MAV)** : chaque plan se **tourne** d'un quart de tour, sens
horaire ou anti-horaire (`tournerPlan`, `lib/bo/actions.ts` : l'image est
tournée par sharp et redéposée sous un nouveau nom — `/api/photo` garde une
image un jour en cache —, largeur et hauteur suivent, donc le format couché ou
debout du dossier aussi) ; l'**ordre** se change en glissant la ligne (poignée)
ou par de grosses flèches, avec le rang affiché ; les plans s'affichent en
**vignettes** de 150 × 110 (l'onglet n'avait aucun style : les plans
sortaient en pleine largeur) ; quand le titre vient du niveau ou du lot, pas
de champ libre — « Titre imprimé : Rez-de-chaussée » et « Changer le titre ».

**Tranche 2, livrée le 14/12 : le dossier d'un local commercial** (maquette
validée par MAV, artifact « Dossier local commercial Damrémont », couverture
C variante 2). Un bien en copropriété dont l'état locatif a un commerce
(`estLocalCommercial`) reçoit ses propres pages (`lib/bo/dossier-commerce.ts`
pur et testé, `components/dossier-commerce.tsx`) :
- **Couverture** : bandeau « LOCAL COMMERCIAL — adresse », photo, trois
  groupes (surfaces totale / pondérée ; loyer HT HC par an / au m² pondéré ;
  rendement brut / net acte en main), barre « Prix de vente » avec le prix au
  m² pondéré à droite, astérisque et mention des honoraires **hors cadre** —
  la charge suit le mandat en vigueur (`Charge_hono`), pas un texte fixe.
- **Pondération par niveau, pas par pièce** (MAV) : règles usuelles des baux
  commerciaux (`lib/bo/ponderation.ts`) — RDC 100 %, sous-sol réserve 20 %,
  sous-sol de vente relié 35 % (25 sinon), étage réserve 20 %, étage de vente
  relié 50 % (30 sinon)… L'agent peut retaper le coefficient d'un niveau.
  **Saisie à l'état locatif** (revirement de MAV le 14/12 : « peut-être dans
  l'état locatif quand je mets les différents étages »), puis **« Composition
  de ce lot »** (MAV, 14/12 au soir : « 1 lot c'est un bail et je rajoute de
  quoi il est composé ») : une ligne de l'état locatif = un bail ; ses parties
  s'affichent **en lignes du même tableau, décalées sous le lot** (MAV, 14/12 :
  « que ça reste quasiment pareil, qu'on voie juste que c'est un sous-lot »,
  `lignesParties`) — Étg = niveau, N° = **lots de copropriété de la partie**
  (`lots_copro` : « 12, 13 », vide pour un sous-sol qui n'est pas un lot à
  part), Type = désignation (l'usage réserve / vente s'en déduit, `usageDe`),
  Au sol = surface, case du bail = coefficient, Carrez = pondérée — **sans
  destination** (celle du lot suffit). Le picto à côté du type les plie et les
  déplie ; **cocher un seul lot** fait paraître « Composition du lot » /
  « Ajouter une partie » dans la barre ; « + » au bout de la dernière partie. La première partie reprend la surface
  déjà saisie à 100 % (`premierePartie`) ; un coefficient non tapé vaut celui
  de la Charte, 100 % sans niveau (`coefRetenu`). Dès qu'il y a une
  composition, la ligne prend **la somme des surfaces en « au sol »** (surface
  totale) et **la somme pondérée en « Carrez »** (`surfacesDuLot`), cases en
  lecture seule. Toute destination sauf cave et parking ; une cave ou un
  parking compris dans le bail est une partie, des places louées par un autre
  bail sont une autre ligne. Même champ `niveaux` sur `bo_lot`
  (`components/niveaux-lot.tsx`), enregistré avec la grille ; le bloc « Surfaces
  par niveau » sous le tableau a disparu. Pas encore sur l'écran de téléphone
  ni dans l'état locatif du dossier. La page Copropriété ne garde que
  numéros, désignations et tantièmes ; une pondération saisie sur ses lots
  avant le 14/12 reste lue à défaut (`niveauxDesLots`, `lib/bo/ponderation.ts`).
  Le descriptif automatique d'un local reprend la surface totale et la
  pondérée (« offre une surface totale d'environ 156 m², sur rez-de-chaussée
  et sous-sol, soit environ 105 m² pondérés »).
- **Pas de PLU pour un bien en copropriété, à l'écran non plus** (MAV,
  14/12) : l'onglet devient « Parcelles », les cases du PLU et la lecture par
  l'IA disparaissent ; les parcelles restent.
- **Le local** : photo, récap, jusqu'à six **atouts** cochés parmi dix-sept
  (`lib/bo/atouts-local.ts` ; Emplacement commercial), détail des lots, part
  RDC / sous-sol, copropriété (lots, tantièmes, appel de fonds). Pas de syndic.
- **État locatif et bail** : trois cases (loyer, prochaine échéance, fin du
  bail), frise « Les échéances du bail » avec aujourd'hui et la limite de
  congé, tableau **sur une ligne** (Surface, Bail, Signé le, DG, Paiement,
  Échéance, Loyer annuel, « HT HC » en petit), répartition des charges pleine
  largeur, clauses (dépôt de garantie « fixe » ou « révisable avec le loyer »,
  case du BO `dg_revisable`). Ni type, ni DPE, ni droit de préférence.
- **Revu le 16/12 (MAV, maquettes « Dossier local commercial, propositions »)** :
  le locataire n'a plus de page à lui — **« Le bail et le locataire »** (V1, en
  tuiles) le porte en bas, en une rangée de cases et **seulement ce que le
  registre donne** (enseigne ou société si nommé, activité et NAF, création,
  effectif, capital, CA publié, résultat, taux d'effort sur CA publié) : ni
  photo, ni « dans les murs depuis », ni CA déclaré. **La frise du bail** est
  refaite sur le modèle des mandats : une ligne par bail (pilule qui porte la
  durée, fin à droite), les échéances triennales du bail en cours, un trait
  fin pour aujourd'hui ; or et gris seulement (« vert et orange c'est bizarre
  dans le dossier »). Nouvelle page **« L'essentiel »** (L1), après
  l'emplacement : le même contenu **en listes** libellé | valeur, comme l'état
  financier (`PageEssentiel`, `components/dossier-commerce.tsx`).
- **Revu le 16/12 au soir (MAV, tours 4 et 5 des maquettes)** : la frise est
  la **« C1 »** — le bail en cours seul, en une jauge : le temps écoulé en or,
  le temps restant en gris, la durée écrite dans chaque couleur ; les
  triennales coupent la barre, la **limite du congé** (six mois avant
  l'échéance) est un tiret or ; sous la barre, chaque date avec ce qu'elle est
  (début du bail, triennale, prochaine échéance, fin du bail) ; le premier
  bail et les renouvellements dans la phrase dessous (`Frise.jauge`,
  `lib/bo/dossier-commerce.ts`). **« L'essentiel »** : rangées à la hauteur
  normale, **aucune ligne sur deux lignes** — libellés courts (« Loyer annuel |
  57 949 € · HT HC », « Révision | Annuelle ILC · 1er avril », « Dépôt de
  garantie | 12 300 € · révisable », « Charges de copro »), libellé gris et
  valeur blanche, une valeur trop longue passe en corps plus petit
  (`essentiel.bail`). Quand tout ne tient pas (plus de
  `RANGEES_ESSENTIEL` = 24 rangées), le **détail des surfaces part seul sur
  la page suivante** (`essentiel.surfacesAPart`, MAV : « on passe sur deux
  pages »). La surface s'écrit partout à une décimale (156,5 m²).
- **Le locataire** (avant le 16/12) : photo choisie (logo, devanture), exploitant (NAF,
  création, capital, effectif — préremplis du registre), chiffres, taux
  d'effort. Nommé seulement si la case de la fabrication est cochée.
- **État financier et conditions** : une ligne de prix quand les honoraires
  sont à la charge du vendeur, travaux seulement s'il y en a, « Revenus et
  charges » en un tableau, rendement en trois lignes, pas de permis. Récap
  sans « ,0 ».
- Passants par semaine : saisis à la main (Emplacement commercial), lien vers
  l'atlas de l'Apur. Photos debout sans bandes noires, **dans tous les
  dossiers**. Le descriptif automatique d'un bien en copropriété ne dit plus
  « immeuble ».
- **Lot 2, livré le 14/12 : le quartier.** Emplacement commercial › « Le
  quartier » : « Relever le quartier » interroge OpenStreetMap **depuis le
  navigateur** (`interrogerOverpass`, `lib/overpass.ts`, même recette que les
  vignettes de l'Emplacement) et garde le relevé sur la fiche
  (`emp_commerce.quartier`, enregistré par la barre) — le dossier ne dépend
  d'aucun appel au moment de sa fabrication. `lib/bo/quartier.ts` (pur,
  testé) : la requête, le classement des points, commerces et enseignes
  nationales (marque OpenStreetMap) à moins de 150 m, la projection Mercator.
  - **Carte de la page Emplacement** (local commercial au quartier relevé) :
    une seule carte pleine largeur, fond Google **épuré** (sans points
    d'intérêt ni stations, `epure=1` sur `/api/staticmap`, incrusté comme les
    autres cartes : `cartes.commerce`) et nos pictos posés dessus — métro rond
    blanc et M bleu, RER, tram, bus violet, parking fond bleu lettre blanche,
    supermarché vert, pharmacie, banque et poste en rose ; pas de Vélib.
    Sans fond, la page garde ses deux cartes ordinaires.
  - **« Le local dans sa rue »** : commerces et enseignes à 150 m, la station
    la plus proche et ses **entrées sur douze mois** (Île-de-France
    Mobilités, validations du réseau ferré, quatre trimestres sommés ;
    `lib/bo/stations-idf.ts`, 715 stations, **à refaire chaque année**), les
    passants de l'Apur s'ils sont saisis.
  - **Page « Le secteur »**, cochée à la main (jamais d'office) : restaurants
    orange, cafés bleus, bars violets, restauration rapide verte à 300 m, et
    leurs comptes ; « Compter dans Sirene » (`etablissementsAutour`, API
    Recherche d'entreprises `near_point`, même NAF que le locataire, 300 m) ;
    un **CA moyen du secteur** saisi avec sa source. Sans CA du locataire, le
    taux d'effort au CA du secteur s'imprime **en orange, « selon le CA moyen
    du secteur »**, aussi sur la page du locataire. Sources écrites en pied.
  - **Pas essayé depuis la session de Claude** (hôtes bloqués) : l'appel
    OpenStreetMap du bouton et le comptage Sirene. Le premier vrai clic le
    dira.

**Tranche 3, livrée le 14/12 : la copropriété, lot ou immeuble entier.**
- **Immeuble entier en copropriété** : case « L'immeuble est en copropriété »
  dans la puce sous le prix (`immeuble_copro` sur `bo_immeuble`,
  `immeubleEnCopro` / `aUneCopro`, `lib/bo/lot-copro.ts`). Elle ouvre la page
  Copropriété de la fiche ; le bien reste vendu en bloc, avec son terrain et
  son PLU, sans pages Bail et Locataire de lot.
- **Préremplir depuis le registre** (page Copropriété) : les copropriétés
  inscrites à moins de 80 m du point de l'adresse, la même adresse d'abord
  (`coproprietesAutour`, `lib/bo/actions.ts` ; lecture pure
  `lib/bo/registre-copro.ts`, testée). Source : registre national
  d'immatriculation des copropriétés (Anah), lu par l'API ouverte de Koumoul
  (`opendata.koumoul.com`, jeu `rnic`, sans clé). L'agent choisit la bonne
  (74 rue Damrémont en a deux) ; nombre de lots, lots principaux, syndic
  (« Syndic bénévole » / « Syndicat coopératif » quand le registre ne nomme
  personne), immatriculation et date du règlement remplissent la page, à
  relire avant d'enregistrer. Le **nombre de copropriétaires** se saisit (PV
  d'AG) : le registre ne le donne pas.
- **Dossier** : un bloc « La copropriété » sur la page **État financier**
  (`blocCopro`, `lib/bo/dossier-copro.ts`, pur, testé : lots, tantièmes,
  appel de fonds, copropriétaires, syndic, procédure en cours — cinq cases au
  plus), pour un lot comme pour un immeuble ; le bloc compte pour trois
  lignes dans la place du tableau des charges (`chargesDuDossier`, `place`).
  La **page Copropriété détaillée ne sort que si des travaux votés, un
  résumé d'AG ou des travaux à prévoir sont saisis** (`pageCopro`) — avant le
  14/12 elle sortait pour tout bien en copropriété. Un local commercial garde
  ses cases de copropriété sur sa page « Le local ».
- **Tantièmes au lot ou aux parties (MAV, 15/12, retour #675)** : le n° de
  lot de copropriété et les tantièmes se posent à l'état locatif, vue
  Copropriété (colonnes « N° copro » et « Tantièmes / sur »), **soit sur la
  ligne** (le bail porte tout : `lots_copro`, `tantiemes`, `tantiemes_sur` sur
  `bo_lot`), **soit sur ses parties** (mêmes clés dans `niveaux`). Une partie
  peut n'avoir aucun n° (un sous-sol qui n'est pas un lot à part) ; deux
  parties du même n° (une cuisine et une cave au sous-sol, pondérées
  différemment) n'ont **qu'un montant**, saisi sur la première — les autres
  l'affichent en gris. Chaque montant dit **« sur combien »** (à défaut, la
  base de la copropriété). `lotsCoproDuBien` / `tantiemesDuBien`
  (`lib/bo/lots-copro.ts`, pur, testé) font la liste : l'état locatif d'abord,
  complété par la page Copropriété, puis les lots que la page seule connaît.
  **La page Copropriété la montre d'office** (« Porté par Lot 1 — Restaurant ›
  Cuisine ; … »), désignation retouchable, tantièmes saisissables là quand
  l'état locatif n'en porte pas ; le dossier (bloc, page détaillée, page du
  local) la lit aussi. Des bases différentes ne s'additionnent pas en une.
  **#678 (15/12)** : une ligne dont les parties portent leurs tantièmes ne
  compte plus son propre montant (c'en est la somme), et une partie sans n°
  qui porte exactement les tantièmes d'un lot de la page Copropriété prend ce
  numéro (Damrémont : 579 → 193/1000).
- **Dossier d'un local, retours du 15/12** : #679, le rythme de paiement du
  loyer (page Bail et locataire, « Paiement du loyer ») est **bloquant** pour
  fabriquer le dossier d'un local commercial — l'échéance et son montant en
  sortent ; les lignes du tableau du bail tiennent sur une ligne. #677,
  l'assistant de commercialisation passe aux SMS dès le clic d'envoi des
  e-mails. #676, le bloc « Nouvelle version, nouveau lien » de la fenêtre
  Nouveau dossier ne déborde plus (`dos-lien` était aussi un lien doré en
  `nowrap` : renommé `dos-lien-bloc`).

**Saisies d'un local commercial ramenées à l'essentiel (MAV, 16/12, après le
point « ce qu'on saisit, ce qui s'imprime »).** Un local = un bien en
copropriété dont l'état locatif a un commerce.
- **Bail et locataire** : la destination du bail reste (elle est au bail).
  Disparaissent pour un local : gros travaux, autre garantie, cession, droit
  de préférence, dirigeant, établissements, CA déclaré et son année, photo du
  locataire. « Impayés, procédure » reste, avec une case « Imprimer dans le
  dossier » (`bail_local.impayes_imprimer`) : cochée, le dossier l'imprime
  (vide → « Aucun »), dans les clauses et « L'essentiel ».
- **Copropriété** : astérisque sur ce que le dossier du local exige — nombre de
  lots et appel de fonds par trimestre, **bloquants** à la fabrication
  (`copro_local`, `lib/bo/completude.ts`). « Procédure en cours » ne
  s'imprime plus que cochée (`copro.procedure_imprimer`, vide → « Aucune »),
  pour tout bien en copropriété — **revirement** : avant, elle s'imprimait dès
  qu'elle était saisie. Les tantièmes d'un local se saisissent à l'état
  locatif seulement (bouton « Saisir n° de lots et tantièmes dans l'état
  locatif »).
- **« Emplacement commercial » devient « Le local »** : l'onglet ne garde que
  les atouts. La qualité de l'emplacement, les passants (Apur) et le relevé du
  quartier passent à **Emplacement › Adresse** (`EmplacementDuLocal`,
  enregistrés par la barre de l'onglet). Chaque écran n'écrit que ses clés de
  `emp_commerce` (`emp_commerce_partiel` d'`updateLotCopro`). Les dix champs de
  texte (rue, vitrine, terrasse, livraisons, stationnement, transports,
  voisins, concurrents, locomotives, projets) ne se saisissent ni ne
  s'impriment plus, même gardés sur une ancienne fiche. La qualité s'imprime
  en tête de « Le local dans sa rue ».
- **Emplacement d'un local** : ni école, ni « autre » d'office (un point
  s'ajoute à la main), ni zone tendue, ni tension locative — à l'écran comme
  dans ce que la fabrication réclame.
- **État technique** : rien n'est réclamé pour un local (son dossier n'a pas
  la page technique). Pour un logement en copropriété, les manques restent
  signalés **sans bloquer** (MAV : « on peut sauter en copropriété »). Pour un
  immeuble entier, la règle des retours #204, #238, #313 tient.

**La page Emplacement du dossier refaite (MAV, 16/12, maquettes A1 pour le
local, I2 pour l'immeuble ; artifact « Emplacement et annonces »).**
- **Une seule carte**, cadrée sur 300 m de haut, fond Google épuré
  (`fondEmplacement`) où le dossier pose ses points ; le bien est centré sur la
  partie **visible**, au-dessus de la légende posée dans la carte
  (`cadreEmplacement`, `BANDEAU_LEGENDE`, `lib/bo/quartier.ts`). Calcul pur :
  `carteEmplacement` (`lib/bo/carte-emplacement.ts`, testé) ; dessin :
  `CarteEmplacementVue` (`components/dossier-commerce.tsx`).
- **En gros, toujours, quelle que soit la distance** : métros, gares, trams,
  arrêts de bus (un par nom), parkings, supermarchés et hypermarchés, et les
  supérettes d'**enseigne** (liste fixe dans le code, `enseigneSupermarche` :
  Carrefour, Franprix, Monoprix, G20, U…, ou la marque OpenStreetMap — pas
  d'IA). Les autres épiceries en petit point. Plus de plafond par nature.
- **Couleurs** : restaurants et cafés orange ; supermarchés **rose** avec le
  caddie, épiceries rose ; boulangeries, boucheries, primeurs violet ;
  boutiques et coiffeurs bleu ; **pharmacies vert** (croix blanche) ; banques
  turquoise ; poste jaune ; écoles en ronds par niveau (É primaire et
  maternelle, C collège et lycée, U supérieur). Métro rond blanc M bleu, bus
  dessiné sur rond anthracite, parking rond bleu P.
- **Local** : cercle pointillé de 150 m, légende **chiffrée à 150 m** (banques
  comprises). **Immeuble** : ni cercle, ni comptes, ni distances, ni banques ;
  les écoles ; en haut à gauche un **encart de la France** (zoom 5, centré sur
  la France, pion du bien, sans cadre — `encartFrance`). Les **deux cartes
  d'avant** (région + quartier) **disparaissent** (MAV : « on va pouvoir
  supprimer celle qui montre l'immeuble dans ses deux cartes »).
- Sous la carte : « **Adresse :** … » sans picto, puis « À pied du local /
  de l'immeuble » : les repères de l'onglet avec le picto de la carte (gare :
  métro, RER ou tram selon le nom, le relevé, sinon Paris = métro —
  `sorteDeGare`). **Plus d'axes routiers** (ni imprimés, ni demandés, ni dans
  l'onglet) ; « Autres » seulement s'il est saisi. Puis « Le local dans sa
  rue » (local) ou « La ville » : habitants, revenu médian, **zone tendue**,
  tension locative (le prix au m² du secteur n'y est plus).
- **Le relevé du quartier vaut aussi pour les immeubles** (onglet Emplacement ›
  Adresse, `BlocQuartier local={false}` : sans « Le secteur » ni comptes à
  150 m). Il est gardé au même endroit (`emp_commerce.quartier`) ; il relève
  désormais à 450 m les commerces et la restauration, à 500 m les écoles
  (`requeteQuartier`). Les petits points ne gardent pas leur nom. **Un relevé
  fait avant le 16/12 n'a ni boutiques, ni commerces de bouche, ni écoles :
  le refaire.** Sans relevé, la carte montre le fond et le bien seuls.
- La page « Le secteur » reprend le même fond (`cartes.quartier`), le local
  placé au même endroit (`secteur.bien`).
- **Pas essayé avec Google depuis la session de Claude** (pas de clé, Overpass
  bloqué) : vérifié avec un fond OpenStreetMap et un relevé reconstitué, posés
  par un correctif local jamais commité.

**Lot 3, l'onglet Emplacement › Adresse (MAV, 16/12).**
- **Parkings** : une case de plus (gare, bus, parking à gauche), et « Remplir
  automatiquement » les cherche (`lib/overpass.ts`, parkings ouverts au public
  à 800 m). Un parking ne s'imprime que s'il est rempli.
- **Les pictos de la carte dans le BO** : chaque case porte le picto en couleur
  du dossier (`components/pictos-carte.tsx`, partagé avec le dossier), la gare
  selon son nom (`sorteDeGare`), l'école selon son niveau (`sorteEcole`).
- **RER ou train** (MAV, 16/12 : « RER que quand c'est RER, train quand c'est
  autre chose ») : nouvelle sorte `rer` (étiquettes OpenStreetMap `network`,
  `route_ref`… qui disent RER, ou le nom) ; toute autre gare a le picto d'un
  train. Un relevé fait avant classait les gares RER en « train » : le refaire.
- **Ce qui va dans le dossier se choisit** : « Dans la liste du dossier » sur
  chaque case (`emp_hors_dossier`, une case retirée n'est plus réclamée à la
  fabrication) ; « Sur la carte » sur un point ajouté, avec son **picto au
  choix** (`picto`, `CHOIX_PICTO`) — position prise dans les propositions,
  trouvée d'après le nom parmi les lieux nommés de l'IGN à 3 km
  (`/api/adresse?index=poi`), ou collée depuis Google Maps. Les propositions
  s'ouvrent aussi par « n propositions », et « + » en ajoute une **en plus**
  (un deuxième métro). La liste « À pied » : `lignesAPied`
  (`lib/bo/carte-emplacement.ts`, pur, testé), **6 lignes au plus pour un
  immeuble, 5 pour un local** ; l'onglet compte et prévient au-delà.
- **Repères de la carte** : sous le relevé du quartier, chaque repère dessiné
  en gros (transports, parkings, supermarchés, écoles d'un immeuble) se
  décoche (`quartier.masques`, gardé d'un relevé à l'autre) ; un repère
  retiré reste compté dans la légende d'un local.
- **Retours du 17/12 (MAV).** « J'ai pas les infos OpenStreetMap » : deux
  miroirs Overpass sur trois avaient perdu leur base (« osm3s_osm_base : No
  such file »), le principal saturait. Le navigateur essaie toujours les
  miroirs, puis passe par **`/api/overpass`** (relais du serveur du BO,
  personnes connectées seulement, requêtes `[out:json]` de 4 000 caractères
  au plus, journal « [overpass] » qui dit ce que chaque miroir a répondu).
  **« La carte du dossier »** sous les points d'intérêt de l'onglet Adresse
  (`CarteDuDossier`, `components/quartier-commerce.tsx`) : le bouton du relevé,
  ce qui a été trouvé, **l'aperçu de la carte telle que le dossier
  l'imprimera** (`CarteEmplacementVue` sortie dans
  `components/carte-emplacement-vue.tsx`, styles dans
  `app/carte-emplacement.css`, partagés avec le dossier) et les repères à
  décocher. « Remplir automatiquement » relève aussi le quartier. Sans relevé,
  un bandeau orange le dit dans l'onglet, et la fabrication du dossier le
  signale sans bloquer (« Le quartier n'a pas été relevé », `completude.ts`).
  Le bloc du local garde ses chiffres à 150 m, la station et « Le secteur ».
- **Retours du 18/12 (#692 à #694).** #692 : bouton « copier » à côté du
  lien transfer.it d'un dossier (`components/lien-dossier.tsx`, `Copier`).
  #693 : « rendement » tout court quand l'actuel égale le potentiel au dixième
  près — e-mail de commercialisation (`motRendement`,
  `lib/bo/mail-commercialisation.ts`) et carte RCS (« Renta »). #694 : la carte
  RCS et son SMS de repli d'un bien en copropriété vendu seul disent « Local
  commercial », « Bureaux », « Logement », plus « Immeuble » — titre, intro
  (« un local commercial correspondant à votre recherche ») et repli
  (`natureCopro`, `lib/bo/rcs-texte.ts`, pur, testé).
- **Lot du 17/12 (retours #680 à #690 et demandes de MAV).** Couverture du
  dossier d'un local : l'adresse **sous la photo**, le bandeau ne dit plus que
  « Local commercial ». Recherche du locataire au dessin de la recherche de
  société de la fiche contact (#686), lien **Fiche Pappers** sur chaque
  résultat et sur le SIREN retenu. « Le local » : **atouts libres** en plus
  des dix-sept (#688, « + Ajouter un atout » : nom et précision ; le dossier
  en garde six au plus, ceux du catalogue d'abord — `atoutsDuDossier`). Ce
  qui est obligatoire au dossier porte une astérisque (#687 : « Paiement du
  loyer », bloquant). Fenêtre Nouveau dossier : « Télécharger le PDF » et le
  rappel de le déposer dans le Drive pour transfer.it (#682, #689). E-mail
  de commercialisation d'un local : « un local commercial », plus « immeuble
  de commerce » (#690, `designation`, `mail-commercialisation.ts`).
  Ailleurs : la date d'entrée de l'état locatif se tape, sans calendrier,
  en grand (#680, `ChampDate calendrier={false}`) ; une recherche au tableau
  de bord déplie les blocs et colonnes qui ont un résultat (#681) ; la flèche
  d'une carte en attente remonte contre la frise (#685) ; « Documents après un
  appel » : objet « RE : Demande de documents pour estimation de votre
  immeuble sis <adresse> », sans la phrase « en pièces jointes ou par un
  lien » (#683, #684).
- **Le locataire du dossier d'un local** (MAV, 17/12 : « trop de cases […]
  toutes en hauteur ») : six cases au plus — enseigne, activité, création,
  capital, chiffre d'affaires, résultat ; ni effectif ni taux d'effort —
  couchées, trois par rangée (`dc-g copro loc`). « L'essentiel » suit.
- **Le pion du bien** (MAV, 16/12 : « un picto classique genre Google Maps,
  juste avec la couleur France Immeuble ») : la goutte d'un repère Google
  Maps, or France Immeuble, point anthracite (`PionBien`,
  `components/pictos-carte.tsx`), sur la carte, l'encart de la France et la
  page « Le secteur ».

---

## 8. Garde-fous (invariants — ne jamais contourner)

### 8.1 Conformité Hoguet
- Le **registre des mandats** est séquentiel, immuable, sans trou. Si l'app génère un mandat, elle **doit** l'inscrire au registre. Numéro non éditable.
- Deux instruments distincts quand la doctrine l'exige (mission de structuration ≠ mandat de vente).
- Pas de perception d'honoraires avant l'acte (art. 6 loi Hoguet).

### 8.2 Doctrine préemption — honoraires charge vendeur
- Sur tout lot susceptible de préemption (locataire loi 75, commercial Pinel), honoraires **charge vendeur** et prix notifié au locataire = **prix net vendeur non majoré**. Jamais de charge acquéreur sur ces lots (jurisprudence constante). Le module grilles/mandats l'impose par défaut.
- **Exception décidée par MAV le 27/10 (#558)** : sur **sa** session
  (ma.voci@france-immeuble.fr) seulement, il peut passer outre la charge
  vendeur imposée (« comme je suis admin je décide »). Le mandat le garde
  (`Charge_forcee`), l'écran rappelle ce que la doctrine aurait imposé, et le
  serveur refuse ce choix à tout autre compte.

### 8.3 RGPD locataires (risque n°1)
- **Jamais** de nom de locataire exposé côté public/marketplace : personne morale/physique anonymisée dans `listing_lots` publiées.
- Caviardage obligatoire des baux avant tout partage. Accès dataroom loggé.
- Extranet locataire : accès strictement limité au lot de l'intéressé, messagerie encadrée, aucune donnée d'un autre locataire visible. Fonctionnalité la plus sensible → développée en dernier, revue dédiée.

### 8.4 Cloisonnement cockpit ↔ marketplace
- Les tables et champs internes (`operations`, `owners`, `fi_notes`, leads…) ne franchissent jamais l'API publique marketplace. RLS testée explicitement : un utilisateur public ne doit rien voir des opérations ni des listings non publiés.

### 8.5 France Immeuble reste agent, jamais propriétaire
- L'outil modélise une activité d'entremise. Aucune logique ne laisse entendre que FI porte les lots. Fiscalité vendeur (plus-values, requalification marchand de biens) = signalée aux propriétaires, jamais assumée par FI.

---

## 9. Milestones (validés un par un sur preview Vercel)

- **M1 — Fondations.** Récupérer le DDL réel de `listings`/`listing_lots`. Créer la couche `operations` + tables cockpit MVP, RLS cohérente avec l'existant, auth, rôles. Seed opération 55 rue Volant (rattachée à un `listing`).
- **M2 — Immeubles, lots, baux, coffre.** UI sur `listings`/`listing_lots`, multi-propriétaires, upload documents/plans/photos (extension `listing_documents`), compte à rebours fenêtre de congé.
- **M3 — Estimation & grilles.** Moteur bloc vs découpe (2 modes), grilles libre/occupé, rapprochement DVF (tables déjà chargées), honos charge vendeur imposé.
- **M4 — Prestataires & devis email.** Annuaire + historique prix, boîte `devis@` (Gmail API), modèles seedés, envoi 1-clic + réception threadée, comparateur.
- **M5 — Documents contractuels.** Générateur propal/contrat/mandat, bibliothèque de clauses, registre des mandats séquentiel.
- **M6 — Dashboard & séquencement.** Moteur de phases → tasks/calendrier unifié, rappels, dashboard multi-opérations.

**Puis V2** (nouvelle série) : préemptions → congés/négos → travaux → actes/facturation → Docusign → pont marketplace/Ubiflow → extranet vendeur → extranet locataire → analytics.

---

## 10. Décisions actées

- **Deux routes e-mail, jamais une seule** (§7.1) : le un-à-un part de la boîte dédiée `devis@` via Gmail API, jamais de la boîte FI premium ; la masse part de SendGrid sur un sous-domaine dédié, avec `Reply-To` sur l'agent et un plafond de 4 000 par jour.
- Supabase **« Plein Bail »** (`fkfwucqpdhbkgkouccyi`) mutualisé : bien = `listings`, lots+baux = `listing_lots`, pas de table `properties`. Le cockpit ajoute la couche `operations`.
- Benchmarks DVF/loyers déjà chargés → rapprochement DVF dès le MVP.
- MVP = couche opérations + estimation + grilles + annuaire/devis + documents contractuels ; tout le reste en V2.
- **Extranet vendeur ET extranet locataire** retenus (locataire en dernier, garde-fous §8.3).

## 10 bis. Espace client — fermé dans le BO le 22/10/26

> L'espace client du BO (`/espace`, `/proprietaire`) n'existe plus. Décision de
> MAV : un seul compte client, **sur le site France Immeuble**, pour les
> acquéreurs comme pour les propriétaires — moins de surfaces exposées, moins
> de risques de fuite. Contrat complet : `docs/CONTRAT-SITE.md` §9 (lot 4).

**Ce qui tient désormais.**
- **Le BO ne parle jamais directement au client.** Le site gère l'inscription,
  la connexion, les mots de passe et la vérification d'e-mail. Le BO reçoit des
  événements (`/api/site/lead`, types `compte`, `recherche_compte`, `reponse`,
  `prix_proprietaire`, `compte_supprime`) et **dépose** ce que le client doit
  voir dans les tables `compte_*` du site (`lib/bo/compte-site.ts`), sous une
  clé neutre `site_cle` — jamais un identifiant du BO (contrat §7).
- **Rattachement** : par le compte déjà connu, sinon par l'e-mail **vérifié**
  par le site. Rien ne s'auto-crée côté BO hormis la fiche contact du lead.
- **L'agent voit ce que voit le client** : panneau « Son compte sur le site »
  (`components/compte-site.tsx`) sur la fiche contact et sur l'onglet
  Propriétaire de la fiche bien. Il relit la base du site, pas le BO.
- Acquéreur : ne voit que ce qu'on lui a proposé (12 derniers mois ou bien
  encore en vente) et ses propres recherches — **jamais tous les mandats**.
- Propriétaire : une estimation n'apparaît qu'une fois **envoyée**
  (statut « 3 »). On l'incite à estimer lui-même sur le site (bouton
  « Inviter à créer son compte » de l'assistant d'estimation) : c'est une
  porte d'entrée vers le mandat.
- Les anciennes adresses mènent à « Votre espace a déménagé », avec un lien
  vers le compte du site. Les fonctions `ec_*` restent en base mais **plus
  aucun rôle exposé ne peut les exécuter** (migration
  `fermer_espace_client_bo`). Ne pas les rebrancher.

**Reste à faire.**
1. `/api/photo?s=<chemin>` sert toujours n'importe quel objet du seau à qui
   connaît le chemin. Le BO a désormais une connexion (§10 ter), mais ce
   relais reste ouvert parce que Plein Bail, le site et les dossiers envoyés
   s'en servent : à refermer par des liens signés.
2. Pièces du propriétaire (lot 5, contrat §10) : livré côté BO le 22/10. Le
   site pose la pièce dans son seau privé, le BO la range au coffre de
   l'immeuble puis l'efface du site — **le site n'en garde jamais de copie**.
   Le chemin ne peut viser que le dossier du compte, l'immeuble est vérifié
   par le BO sur ses propres fiches. En attente des tables et du seau du site.

## 10 ter. Connexion et rôles — depuis le 27/10/26

Chacun se connecte avec **son** mot de passe (Supabase Auth sur la base du BO,
cookie signé `fi_session`). Deux rôles, **direction** et **agent** ; la règle
complète, validée par MAV, est dans `docs/AUTORISATIONS.md` et fait foi.

- Un agent travaille sur **tous** les dossiers, voit le tableau de bord des
  collègues et la vue « tous ». Il ne transfère que **ses** dossiers, n'annule
  que **ses** mandats, n'exporte rien, et **demande** la publication d'un récit
  de vente (la direction reçoit un e-mail et relit).
- Toute règle se vérifie côté serveur. Les transferts sont gardés au point de
  passage unique des écritures (`gardeTransfert`, `lib/bo/actions.ts`) : ne
  pas écrire `AGENT` ou `SUIVI` par un autre chemin.
- L'« agent aux commandes » d'un poste, c'est la personne connectée
  (`components/session.tsx`), plus un choix.
- **Qui signe et qui envoie (MAV, 16/11, revirement compris)** : une
  **commercialisation** part toujours de l'agent qui suit le **mandat**
  (`AGENT` du mandat choisi, sinon de la fiche) — sa boîte, sa signature, son
  portable —, quel que soit celui qui la lance. Seule la **proposition faite à
  la main** (proposition rapide) part de la personne connectée. Sans agent
  désigné, `contexteRedaction` prend la personne connectée, jamais
  Marc-Antoine par défaut.
- **Créateur** : toute fiche créée dans le BO note la personne connectée
  (`Created By`, au point de passage `rpc`) ; un contact note aussi
  `AGENT - Créateur` (ce que sa fiche affiche) et, sans commercial choisi, est
  suivi par qui le crée. Une seule fenêtre « Nouveau contact »
  (`components/nouveau-contact.tsx`), quel que soit le bouton. La direction
  change le « suivi par » d'un contact depuis sa fiche.
- **La fiche d'un agent se modifie** dans Réglages › Équipe › « Fiche »
  (retour #702, direction) : prénom, nom, portable, poste ; l'e-mail reste
  celui du compte. Le portable s'écrit dans **ses deux champs** hérités de
  Bubble, `portable (TXT)` (« 06.19.90.25.71 », lu par les e-mails, dossiers,
  mandats) et `portable` (chiffres, lu par les annonces) — `champsPortable`,
  `lib/auth/actions.ts`. Un agent créé dans le BO n'avait que le premier :
  ses annonces partaient sans numéro (Romain Fesin, repris le 23/12).
  **Le 31/12, MAV a donné son bon numéro : 06 38 65 50 11** (les deux champs
  corrigés, `portable_avant` garde l'ancien). Le 06 19 90 25 71 était aussi
  le numéro d'une cliente du fichier ; il figurait dans `portable (TXT)`, lu
  par les signatures d'e-mail, les dossiers et les mandats, donc a pu sortir
  dans ses envois jusqu'au 31/12. Aucune annonce ne l'a affiché (son seul bien
  en vente, à Lille, n'était en ligne nulle part).
- Les comptes se gèrent dans Réglages › Équipe (direction). Revirement de MAV
  le 27/10 : la direction peut **définir** le premier mot de passe d'un agent
  (ou copier un lien, ou l'envoyer par e-mail) ; chacun le change ensuite dans
  « Mon mot de passe ». Un lien ne vaut qu'une fois et le dernier annule les
  précédents.
- L'outil de correction (`bo_feedback`, « Signaler un écart », `/revue`) n'est
  visible et utilisable que par ma.voci@france-immeuble.fr (`peutReviser`).
- **Boîtes e-mail et mots de passe des autres : MAV seul** (02/12). Un agent
  n'ouvre, ne règle et ne débranche que SA boîte (`peutOuvrirBoite`, dans
  chaque action de `lib/bo/boite-actions.ts`) ; le mot de passe d'un autre
  compte (le poser, le lien pour le choisir) passe par `estMav`, pas par le
  rôle direction. Détail : `docs/AUTORISATIONS.md` › Boîtes e-mail.
- La porte ne se ferme qu'avec `BO_AUTH=on` (Vercel) ; `off` ou absent = BO ouvert, en secours.

## 10 quater. Deux règles posées le 23/11/26

**Mandat sans publication en ligne.** Le document imprimé suit le réglage
« Publication en ligne » du mandat (`publication_web_yn`) : coché, il donne le
pouvoir d'« engager toute publicité sur tout support » ; décoché, cette ligne
devient « Commercialiser le bien sans publicité : sauf accord écrit du Mandant,
le Mandataire s'interdit toute annonce… ». Les deux phrases sortent de
`lib/bo/mandat-publicite.ts` (pur, testé). **Une phrase, pas un paragraphe** :
la page des obligations n'a que quatre lignes de marge avant son pied. Le banc
d'essai (`/mandat-essai/<cas>?sanspub=1`) rend chaque scénario sans
publication. Rédaction à faire valider par MAV avant tout changement.

**La recherche d'un bien par ville ou par rue (MAV, 23/12 : « il me montre
que les immeubles, le commerce Paris 18 n'apparaît pas »).** Elle ne lit que
`searchfield` (et `cherche`, sa copie sans accents), champ hérité de Bubble
qu'aucune fiche créée dans le BO ne recevait : 17 fiches introuvables, dont le
74 rue Damrémont. Un déclencheur de la base (`fi_immeuble_searchfield`,
migration `immeuble_searchfield_auto`) le remplit quand il est vide — numéro,
rue, code postal, ville, libellé du lot — et le tient à jour tant que c'est
lui qui l'a écrit (`searchfield_auto`) ; les 17 fiches ont été reprises.

**Supprimer un contact.** Les motifs sont ceux d'un contact
(`lib/bo/contact-suppression.ts`), pas ceux d'un immeuble. Un **faux contact
ou un essai auquel rien ne tient** (ni bien, ni recherche, ni proposition, ni
mandat, ni suivi) part à la **corbeille** (`bo_trash`, récupérable) ; tout
autre contact est **retiré de la liste et de la recherche** (`archived`) et
gardé avec son motif. Il se retrouve sous « Contacts supprimés » (colonne de
gauche des contacts) et se rétablit depuis sa fiche. Les recherches de doublon
par e-mail ou par téléphone voient toujours les fiches retirées : c'est voulu,
sinon un doublon se recréerait.

**Un contact supprimé ne reçoit plus rien** (MAV, 23/11 : « il ne faut pas
qu'elle continue à recevoir, surtout pas »). Deux verrous :
- à la suppression, ses recherches encore actives sont archivées (motif
  « Contact supprimé », marque `retiree_avec_contact`) et les relances de ses
  propositions « Envoyée » coupées (marque `relances_coupees_avec_contact`) —
  **avant** de marquer la fiche. « Rétablir » ne rend que ce qui porte la
  marque : ce qu'un agent avait archivé ou coupé lui-même le reste ;
- à la lecture, le matching (`matcher`, et la liste que `getAcheteurs` donne à
  l'écran), les relances dues, les propositions à relancer et la mise en file
  d'une salve de relances écartent tout contact `archived`. Les campagnes du
  module Mailing l'écartaient déjà (`desabonne`).
Tout nouveau chemin d'envoi doit vérifier `archived` sur le contact.

**Signatures du mandat.** La page « Mentions légales et signatures » n'a la
place que de deux lignes de cadres de 30 mm. `lib/bo/mandat-signatures.ts`
(pur, testé) : deux colonnes jusqu'à quatre signataires, trois à partir de
cinq, cadres réduits au-delà de six. **Limite connue, non traitée** : à partir
de cinq mandants, c'est la page 1 (les parties) qui déborde. Aucun mandat réel
n'a plus de trois mandants au 23/11. L'avenant garde ses deux colonnes.

**Pas de recherche sans contact (MAV, 16/12).** « Il faut pas que ce soit
possible. » La fenêtre « Nouvelle recherche » garde « Créer la recherche »
fermé tant qu'aucun contact n'est rattaché, et `enregistrerRecherche` refuse
une création sans `contactId`. Une ancienne recherche orpheline se modifie
encore (et se rattache par « Rattacher »). Celle du 16/12 a été rattachée à
son contact (`rattachee_apres_coup_le`).

**Baisser le prix sous mandat signé = un avenant (MAV, 16/12).** « On change
le prix, il nous génère l'avenant, il nous demande de le déposer signé ; si on
ne l'a pas, on est obligé d'annuler, mais l'avenant reste dans la partie
mandat, juste en dessous, en cascade, avec la possibilité de l'envoyer par
Docusign et de le déposer. » Fenêtre « Nouveau prix » de la fiche, sous un
mandat de vente signé (pas une délégation) : un prix différent du mandat
n'offre plus que **« Générer l'avenant »** (`avenantDepuisPrix`,
`lib/bo/actions.ts` : `creerAvenantPrix` puis `genererAvenant`, un avenant non
signé au même prix est repris). La fenêtre montre alors l'avenant
(`LigneAvenant`, `components/mandat-fiche.tsx`, partagée) : PDF, « Marquer
comme envoyé par Docusign », date et dépôt de l'exemplaire signé —
`marquerAvenantSigne` réécrit **alors seulement** le prix du mandat et de la
fiche ; sinon « Annuler — le prix ne change pas ». **Revirement du #612** :
plus de case « changer le prix sans avenant » sous un mandat (elle reste pour
une délégation, dont l'avenant se fait chez l'agence mandante). Onglet Mandats
de la fiche : bouton **« Avenant de baisse de prix »** sur un mandat signé en
cours (ouvre la page du mandat, onglet Prix, fenêtre ouverte : `?avenant=1`),
et les avenants **en cascade** sous leur mandat avec leurs gestes. « Aperçu
de l'avenant » (`/avenant/apercu/imprimer?hai=…`) compose l'avenant en
mémoire, rien n'est écrit. **Docusign n'est pas branché** : le PDF part de
Docusign à la main, le BO trace l'envoi.

**Avenant à une délégation reçue (MAV, 17/12).** « Il faut que je puisse
modifier le prix des délégations de mandat par avenant, même quand ce n'est
pas nous qui avons édité de base la délégation. » Revirement : jusque-là
l'avenant d'une délégation « se faisait chez l'agence mandante ».
- Onglet Mandats, ligne d'une délégation signée en cours : **« Avenant de
  prix »** (`AvenantDelegation`, `components/delegation.tsx`) — nouveau prix
  (les quatre cases liées), prise d'effet, motif, et **l'agence délégante**
  (raison sociale, SIREN, siège, carte, représentant, n° et date de son
  mandat), gardée sur la délégation (`agence`, aussi saisissable dans
  « Modifier »). `avenantDelegation` (`lib/bo/actions.ts`) l'enregistre puis
  passe par la même chaîne que les mandats (`avenantDepuisPrix`, PDF,
  `LigneAvenant` en cascade sous la délégation, dépôt signé →
  `marquerAvenantSigne` réécrit le prix de la délégation et de la fiche).
- Le document (`redigerAvenantDelegation`, `lib/bo/avenant-doc.ts`) se signe
  **entre l'agence délégante (le Délégant) et France Immeuble (le
  Délégataire)** ; le propriétaire n'y est pas partie — l'avenant dit que le
  Délégant déclare son accord et doit modifier son propre mandat dans les
  mêmes termes. Il rappelle le partage des honoraires (part du Délégataire au
  nouveau prix) et s'inscrit au registre en marge de la délégation
  (`n°-A1`). Ce que le BO ignore de l'agence s'imprime en pointillés.
  **Pas de signature du propriétaire** (MAV, 17/12) : seulement celle du
  Délégant, qui « atteste avoir recueilli l'accord du propriétaire sur le
  nouveau prix » (phrase des signatures) ; France Immeuble signe comme
  Délégataire.
- Fenêtre « Nouveau prix » sous une délégation : « Générer l'avenant », comme
  sous un mandat ; la case « l'agence a fait son avenant : changer le prix
  sans le nôtre » reste, avec une remarque obligatoire.

## 10 quinquies. Propositions : ce qu'elles deviennent (23/11/26)

- **L'offre et la visite se lisent sur la carte de la proposition** (retours
  #629 et #630) : « Visite effectuée le 17/11/26 », « Offre à 450 k€ le
  23/11/26 — acceptée », à côté de la date. Elles vivent dans `bo_offre` et
  `bo_visite`, rattachées au contact et à l'immeuble, pas à la proposition :
  `lib/bo/proposition-suites.ts` (pur, testé) les rapproche par le couple
  contact + immeuble, la plus récente gagne. Une visite annulée ne s'affiche
  pas ; une visite passée jamais marquée « effectuée » se dit « à confirmer ».
- **Un bien engagé ne se relance plus** (retour #624) : statuts 7 à 10 (sous
  offre acceptée, compromis, acte programmé). `motifSousOffre` /
  `motifHorsRelance` (`lib/bo/relances.ts`). Les propositions restent
  **ouvertes** — Bubble les refusait d'office à l'acceptation, le BO non : si
  l'offre tombe, elles sont toujours là et redeviennent relançables.
- **Celui qui a fait une offre sur un bien n'y est plus relancé** (MAV, 24/11 :
  « dès qu'il fait une offre il est décoché des relances automatiques »),
  quelle que soit l'issue de l'offre. La proposition reste ouverte ; elle sort
  de la relance du bien, de la relance groupée et de la liste du contact, et
  sa carte dit « Offre déposée — plus de relance » (`couplesAvecOffre`,
  `MOTIF_OFFRE_DEPOSEE`, `lib/bo/proposition-suites.ts`). Son offre sur un
  bien ne le sort pas des relances d'un autre.
- **Page d'un mandat** : une estimation restée ouverte sur la fiche ne s'y
  rouvre pas (#628) ; chaque onglet dit en tête ce qui lui manque (#627).
  Rappel : ouvrir l'onglet Objet d'un mandat sans descriptif **inscrit** le
  descriptif automatique (retour #231) — une capture sur un vrai mandat écrit
  donc dans la base.

- **Le bien en une ligne sur chaque proposition de la fiche contact** (MAV,
  22/12 : « le prix du bien, le nombre de lots habitation et commerce avec les
  pictos, et le rendement actuel et potentiel avec l'occupation […] pour
  savoir de quoi il s'agit quand on les a au téléphone »). `ficheProposition`
  (`lib/bo/fiche-proposition.ts`, pur, testé) : prix HAI, lots par
  destination (logements, commerces, bureaux, entrepôts ; ni caves, ni
  parkings, ni lots rattachés) avec les pictos pleins de l'état locatif,
  rendement actuel (loyers ÷ prix HAI) et potentiel (loyers potentiels ÷ prix
  HAI + travaux, le seul affiché s'il est égal au dixième), occupation des
  lots principaux renseignés (règle du #634). **Le picto PDF ouvre vraiment le
  dossier** : il passe par le relais `/api/photo` (`urlPdfDossier`,
  `lienPdfBo`) — l'adresse brute d'un ancien dossier menait à une page de
  connexion, celle d'un nouveau à un chemin « storage:… » illisible.
  **Les PDF d'avant la reprise (230 dossiers) sont perdus chez Bubble** : il
  ne les sert plus, même avec le jeton (vérifié le 22/12), et ils n'ont pas
  été recopiés au coffre. `pdfAOuvrir` (`lib/bo/lien-dossier.ts`, pur, testé)
  ouvre donc le dossier envoyé s'il est au coffre, sinon le dernier dossier
  du bien, sinon son lien transfer.it encore valable ; rien sinon. Le survol
  dit lequel.

## 10 sexies. Cartes Google du dossier (30/11/26)

Le dossier de Paris 4e est sorti avec deux images cassées : Google refusait
**toutes** les cartes (« You must enable Billing » — facturation du projet
Google Cloud désactivée), et rien ne le disait. Depuis (`lib/bo/cartes.ts`) :
- le **serveur** va chercher les deux cartes du dossier, réessaie une fois, et
  les incruste dans la page : le PDF ne dépend plus d'une requête d'image ;
- un refus de Google est écrit au journal (« [cartes] Google Maps a refusé »)
  et dit en clair (`raisonEnClair`) ;
- l'écran des dossiers prévient **avant** de fabriquer (« Le dossier sortira
  sans ses deux cartes : … ») ; il ne bloque pas ;
- la raison se lit dans l'aperçu à l'écran, **jamais dans le PDF** remis au
  client : la page Emplacement s'imprime alors sans le cadre des cartes ;
- `/api/claude/cartes` (lecture seule, jeton Claude) dit ce que Google répond,
  et `?projet=1` le numéro du projet Google Cloud de la clé.
Retour #233 inchangé : pas de carte de repli d'une autre source, et pas de
capture déposée à la main. Un dépôt de capture a existé quelques heures le
30/11 (demandé par MAV « dans l'attente ») ; il l'a fait retirer le soir même,
une fois les cartes revenues. Ne pas le remettre sans sa demande.

La cause du 30/11 : un compte Google Cloud d'essai gratuit arrivé à son terme
(projet n° 222290465902, distinct de celui de Google Ads). MAV est passé en
compte payant le jour même ; les cartes sont revenues.

## 10 septies. Captures d'écran et impressions (30/11/26)

MAV : « bloque les captures d'écran du back-office pour les agents autres que
moi ». **Un site ne peut pas interdire une capture** (outil du système, second
écran, téléphone) : ce qui est en place, ce sont des freins, pour tout compte
autre que le sien (`components/garde-captures.tsx`, monté par la mise en page
quand `peutReviser()` est faux).
- L'impression d'un écran sort une page vide avec une phrase ; les documents
  faits pour être imprimés (`/imprimer`, `/dossier/apercu`) restent imprimables.
- La touche « Impr. écran », Ctrl/Cmd + P et les raccourcis de capture que le
  navigateur voit passer masquent l'écran trois secondes, vident le
  presse-papiers et écrivent « [captures] » au journal du serveur (qui, quoi,
  quelle page).
- **Deux options codées mais éteintes, à la décision de MAV** : un filigrane
  au nom de la personne (`GARDE_FILIGRANE=on`) et le masquage de l'écran quand
  la fenêtre n'est plus au premier plan (`GARDE_HORS_FOCUS=on`). Ne pas les
  allumer sans lui : la première se voit de toute l'équipe, la seconde gêne le
  travail sur deux écrans.
- `GARDE_ESSAI=on` force les freins sur un poste sans connexion, pour les essayer.

## 10 octies. Matching : trois règles posées le 01/12/26

- **L'occupation se relit sur l'état locatif** (#634) : lots principaux
  seulement — ni caves, ni parkings, ni annexes, ni lots rattachés ; un lot au
  bail « n.c. » mais au loyer saisi est occupé. **Un lot sans bail ni loyer
  (« » ou « n.c. » à 0) n'est pas vide, il n'est pas renseigné : il ne compte
  pas** (sinon les vieilles fiches Bubble tombaient à 0 %). Même règle à trois
  endroits : `bo_recompute_immeuble` (base, migration
  `occupation_lots_principaux_connus`), `repartitionDes` (matching), l'annonce
  Plein Bail (`lib/diffusion.ts`). Reprise du 01/12 : 66 fiches corrigées
  (`occupation_reprise_le`), Corbeil-Essonnes 0 → 100 %. Dans « Trouver des
  acquéreurs », l'occupation vient toujours de l'état locatif, jamais d'une
  estimation ou d'un dossier figés (MAV : « le changement du prix ne devrait
  pas faire bouger l'occupation »).
- **Le rendement suit le prix** dans « Trouver des acquéreurs » (#633) : mêmes
  loyers potentiels ÷ prix tiré au curseur, sauf valeur tapée à la main. Sous
  le compteur, le nombre de recherches qui échouent sur le seul budget ou le
  seul rendement minimum.
- **Lots déclarés au formulaire du site** (MAV, 02/12) : une estimation du
  site crée une ligne d'état locatif provisoire par lot déclaré, avec
  l'occupation déclarée (entièrement loué → 100 %, libre → 0 %, partiellement
  → « n.c. », occupation inconnue). Le nombre de lots et l'occupation sont
  posés sur la fiche **sans** `bo_recompute_immeuble`, qui remettrait à zéro
  le loyer annuel déclaré. L'état locatif détaillé du vendeur les remplace,
  sauf retouche d'un agent (`lib/bo/lots-formulaire.ts`, `poserLotsProvisoires`).
- **Arrondissements** (#636) : une recherche peut viser « Paris 18e (75) »
  (aussi Lyon, Marseille). Les fiches disent « Paris » : le matching lit
  l'arrondissement dans le code postal (`memeVille`, `lib/bo/villes.ts`) ; sans
  code postal, il n'écarte pas. « Paris (75) » et l'ancien « Paris » valent
  pour tous les arrondissements.
- **Exclure un type de locataire (MAV, 18/12 : « je veux pouvoir exclure les
  crèches et les restaurants pour un client »)**. Fenêtre de la recherche ›
  Exclusions › « Locataires exclus » : Crèche, Restaurant, Café / bar,
  Alimentation, Coiffure / beauté, Pharmacie / santé, Banque / assurance,
  Association (`ACTIVITES_LOCATAIRE`, colonne `locataires` de
  `fi_recherche_exclusion`). **Revirement de MAV le 18/12 au soir** : « c'est
  pour les lots uniques, on ne les exclut pas des immeubles qui peuvent
  contenir un de ces locataires » — l'exclusion ne vaut que pour un bien vendu
  seul (`venduSeul` : `en_copropriete`, fiche de lot, ou un seul lot principal
  à l'état locatif, `repartition.principaux`). Le BO
  n'a pas de case « activité » : il lit le **type du lot** et son
  **commentaire** à l'état locatif (lots autres que logement, cave, parking,
  annexe ; une négation — « pas de restaurant », « ancien restaurant » — ne
  classe pas), et pour un bien en copropriété l'activité et le NAF du
  locataire (`activitesDuLot`, `activitesDuLocataire`,
  `lib/bo/activites-locataires.ts`, pur, testé ; `repartitionDes` porte
  `activites`). Un lot « Autre » sans commentaire n'écarte rien. Type de lot
  « Crèche » ajouté aux commerces.
- **Formation** (#639, #640) : le cours suit le mandat **imprimé**
  (`lib/bo/mandat-doc.ts`), qui a une clause pénale : refus sans motif
  légitime d'un acquéreur présenté aux conditions du mandat, vente sans nous
  pendant l'exclusivité, vente dans les douze mois à un acquéreur présenté →
  indemnité égale aux honoraires. Le semi-exclusif est une exclusivité à durée
  saisie (90 jours par défaut) qui devient un mandat simple. Piège vécu le
  01/12 : `lib/mandat-texte.ts` (sans clause pénale, « articles 6.2 et 7 »)
  n'est plus imprimé depuis octobre — ne jamais s'en servir comme référence.

## 10 nonies. La saisie non enregistrée reste en mémoire (02/12/26)

MAV : « les données rentrées dans le BO restent en mémoire même si on ne les
enregistre pas […] elles ne disparaissent pas quand on change de page ou
d'onglet ; si j'annule, c'est l'ancienne valeur qui se réaffiche et qui est
comptabilisée ; si j'enregistre, c'est la nouvelle […] pareil sur tout le site.
On ne peut pas faire d'édition de document si ce n'est pas enregistré. »

- **Une seule mécanique** : `useBrouillonEcran` (`components/brouillon.ts`),
  que `BarreEnregistrer` porte par sa prop `brouillon` (`fiche`, `ecran`,
  `etat`, `base`, `restaurer`). Les écrans à barre propre (grille des lots,
  fiche contact, fiche société) appellent le crochet eux-mêmes et `oublier()`
  après un enregistrement réussi et à l'annulation. **Tout nouveau formulaire
  passe par là.**
- La saisie vit dans le **navigateur de l'agent** (`localStorage`, clés
  `fi_brouillon:v1:<fiche>:<écran>`) : elle survit à un changement d'onglet,
  de page, à la fermeture de la fenêtre ; elle ne suit pas l'agent sur un autre
  poste et rien ne part au serveur avant « Enregistrer ».
- **Au retour**, la saisie est calée sur la fiche telle qu'elle est
  maintenant (`reprendre`, `lib/brouillons.ts`, pur, testé) : seul ce que
  l'agent a modifié est repris, ligne par ligne quand les lignes ont un
  identifiant ; si la fiche a changé ailleurs sur le même point, la saisie
  l'emporte et la barre le dit.
- Les chiffres enregistrés (fiche, matching, dossiers, annonces) ne lisent que
  ce qui est enregistré ; l'écran, lui, continue de recalculer en direct
  pendant la saisie.
- **Pas de document tant qu'une saisie attend** sur la fiche (ou le mandat) :
  `BarreImpression` masque le document à l'écran et à l'impression et dit
  quels écrans attendent (dossier, aperçu, mandat, avenant, estimation, état
  locatif) ; « + Nouveau dossier » est grisé. La fabrication des PDF côté
  serveur n'a pas de navigateur : elle n'est pas concernée.
- Mémoire plus ancienne, gardée : `lib/memoire.ts` (sessionStorage) pour
  l'estimation, la commercialisation, les parcelles et le mandat. Les deux
  cohabitent.
- **Les fenêtres** (MAV, 02/12) : fermer une fenêtre vaut toujours annuler.
  Les six fenêtres de la barre du bas (Contact, Immeuble, Recherche,
  Proposition, Visite, Offre) ont un bouton **Réduire**, comme un message dans
  Gmail : la fenêtre se range sur la barre du bas, sa saisie intacte, et suit
  la navigation (elles vivent dans la mise en page commune). Recliquer sur le
  bouton de la barre la rouvre. `Modale` (`reductible`, `FenetreReductible`,
  `agrandirFenetre`) ; une fenêtre ouverte depuis une page n'a pas ce bouton,
  elle disparaîtrait avec la page. Échap vise la dernière fenêtre visible.

## 11. À trancher plus tard (non bloquant pour M1)
- Nom + domaine du produit (conditionne le domaine de la boîte `devis@`).
- Société porteuse (Grey Stone Capital ou entité dédiée).
- Lien facturation ↔ module tréso de la plateforme CM IA.
- Politique de rétention / archivage des opérations closes.

---

## 12. Runbook déploiement Vercel — erreur `404: NOT_FOUND`

> Déjà rencontré plusieurs fois. À lire **avant** de paniquer sur un 404 Vercel.
> Le repo est déployé sur Vercel, **production sur la branche `main`**.

### 12.1 D'abord : distinguer les deux types de 404
- **404 « plateforme Vercel »** = page blanche avec `404: NOT_FOUND`, `Code: NOT_FOUND`
  et un `ID: cdg1::…`. → **Ce n'est PAS un bug du code.** C'est Vercel qui ne
  sert pas l'app (déploiement absent, mauvais domaine, ou mauvais framework).
- **404 Next.js** = la page « This page could not be found » stylée avec la mise
  en page de l'app. → là c'est une **route** manquante côté code.

### 12.2 Test qui tranche (toujours faire ça)
1. Vérifier en local que la route marche : `npm run build && npm run start` puis
   `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/` → doit être `200`.
   - Si `200` en local mais 404 en ligne → **problème Vercel, pas le code.**
2. Sur Vercel → **Deployments** → ouvrir le déploiement **Production** (Ready) →
   bouton **Visit** (URL propre au déploiement).
   - Page OK sur cette URL mais 404 sur le domaine → **problème de domaine**.
   - 404 **même** sur l'URL du déploiement → **build sert un mauvais output**
     (framework mal détecté / Root Directory).

### 12.3 Les 2 causes déjà vues, et leur fix
**Cause A — la branche de prod est vide.** `main` ne contenait qu'un commit
d'init ; tout le code était sur la branche de dev → prod 404.
- **Fix :** s'assurer que `main` contient l'app (merger la branche de dev dans
  `main`), OU régler Vercel *Settings → Git → Production Branch* sur la bonne branche.

**Cause B — Vercel ne détecte pas Next.js** (le plus fréquent ici). Le
déploiement passe **Ready** mais sert le dossier statique `public/` (sans
`index.html`) → `404: NOT_FOUND` sur **toutes** les routes.
- **Fix durable (déjà en place) :** `vercel.json` à la racine :
  ```json
  { "framework": "nextjs", "buildCommand": "next build", "installCommand": "npm install" }
  ```
  `vercel.json` **prime** sur les réglages du dashboard.
- **Condition :** le `vercel.json` n'est lu que depuis le **Root Directory**. Si
  *Settings → Build & Deployment → Root Directory* pointe sur un sous-dossier, le
  fichier est ignoré → mettre Root Directory **vide** (= racine) puis **Redeploy**.

### 12.4 Prévention (à respecter à chaque nouveau déploiement)
- Garder `vercel.json` (framework=nextjs) à la **racine** du repo.
- **Root Directory Vercel = vide** (racine). Ne jamais pointer un sous-dossier
  tant que l'app Next est à la racine.
- **Production Branch = `main`**, et `main` doit toujours contenir une app
  buildable (ne jamais laisser `main` vide).
- Après un push, attendre que le déploiement Production soit **Ready** avant de
  conclure à un bug ; le 1ᵉʳ 404 vient souvent d'un test **avant** la fin du build.
- Polices : rester sur des **polices système** (pas de `next/font/google`) pour un
  build hermétique, indépendant de l'accès réseau au build.

## 13. Objets partagés et leur jumeau côté client

Décidé le 25/09/26 (catalogue des objets). Certains éléments existent en
**deux versions volontairement séparées**, qui ne sont **jamais** fusionnées.
Les jumeaux « côté client » (carte de proposition de l'espace client, bloc de
prix de l'espace propriétaire) ont disparu avec l'espace client du BO le
22/10/26 (§10 bis) : leur équivalent vit désormais sur le site, et
`propositions.tsx` / `prix.tsx` n'ont plus de jumeau dans ce dépôt. Reste :

- la pièce jointe : celle du contact (`contact-fiche.tsx`) et celle de
  l'assistant de commercialisation (`commercialisation-assistant.tsx`) sont
  deux objets différents sous le même nom, pas deux copies.

**Règle de MAV :** quand une modification touche l'une des deux versions d'un
jumeau, **lui demander** s'il veut la même chose sur l'autre — dans le récap
du lot, jamais en décidant à sa place.

Les objets partagés (une seule source, modifiée partout) vivent dans
`components/` : `modale.tsx` (fenêtre + `useQuestion` à la place de `confirm`
/ `prompt`), `pastille.tsx` (statut et son ton), `puce-immeuble.tsx`,
`champ.tsx` (libellé + case), `avatar.tsx`, `vignette-contact.tsx`,
`copier.tsx`, `propositions.tsx` (`BoutonScinde`, `Pagination`,
`CarteProposition`). Toute nouvelle fenêtre, pastille ou puce passe par eux.
