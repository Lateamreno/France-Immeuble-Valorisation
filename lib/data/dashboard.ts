// Données du dashboard — réplique des cartes visibles sur les captures du BO
// (dossier Drive « Dashboard »). Couche mock typée : sera branchée sur la
// Data API Bubble puis Supabase sans toucher aux composants.

export type KCard = {
  id: string;
  ville: string;
  contact: string;
  adresse: string;
  /** Photo disponible (placeholder si pas d'URL). */
  photo?: boolean;
  /** URL réelle de la photo (photo_main_compressed Bubble). */
  photoUrl?: string;
  /** La photo principale est une capture Street View, pas une vraie photo :
   *  la vignette affiche « à remplacer ». */
  facadeRue?: boolean;
  rv?: boolean;
  /** Texte du badge (initiales de l'agent, ex. « RV », « MAV »). */
  rvText?: string;
  /* Retour #344 — « les pastilles qui indiquent les INITIALES, il faut que ce
     soit aux couleurs de l'agent ». La couleur `color_main` de la base, pas
     l'orange de la charte : c'est elle qui permet de balayer un tableau et de
     voir à qui appartient chaque ligne sans lire les initiales. */
  rvCouleur?: string;
  /** Ligne statut mandat (rouge) : « Mandat à signer », « Mandat expiré »… */
  statusMandat?: string;
  /** Chip date + note grise (MAJUSCULES conservées telles quelles). */
  date?: string;
  note?: string;
  /** Tag « Estimation » avec icône après la date. */
  estimation?: boolean;
  /** Note repliable (chevron ˅). */
  chevron?: boolean;
  /** Texte complet du dernier suivi, affiché quand la note est dépliée (#27). */
  noteComplete?: string;
  /** Carte « en attente » : bordure rouge + frise date → motif → date. */
  /** late=false ⇒ frise dorée avec barre d'avancement (échéance à venir),
   *  true ⇒ frise rouge (échéance dépassée, le bien est réactivé d'office).
   *  pct = part du délai déjà écoulée, pour la barre d'avancement du BO. */
  wait?: { from: string; to: string; motif: string; late?: boolean; pct?: number };
  prix?: string;
  fee?: string;
  /**
   * L'adresse complète, pour le lien Google Maps de la carte.
   *
   * MAV : « à la place du début de l'adresse tu vas me mettre juste une icône
   * Google Maps qui m'emmène sur l'adresse, ce sera plus simple ». Le texte de
   * l'adresse était de toute façon tronqué au tiers sur une carte de colonne —
   * il servait moins à lire qu'à situer, et un plan situe mieux.
   *
   * `adresse` reste dans le modèle : la recherche du tableau de bord et les
   * modales s'en servent, elles ne l'affichent simplement plus ici.
   */
  adresseComplete?: string;
  /**
   * Les deux chiffres qui disent si l'affaire vaut le détour.
   *
   * `renta` est le rendement brut ACTUEL du bien.
   *
   * `ecartEstim` est l'écart entre le prix AFFICHÉ et le prix ESTIMÉ — c'est
   * la référence choisie par MAV : « oui c'est bien l'écart au prix estimé que
   * je veux ». Négatif quand le bien s'affiche sous notre estimation (décote,
   * vert), positif au-dessus (surcote, rouge), nul quand le prix est
   * exactement celui qu'on a estimé — ce qui est le cas le plus fréquent.
   *
   * `estim` porte le prix estimé et `estimLe` sa date : sur 119 écarts non
   * nuls, 114 reposent sur une estimation de plus de dix-huit mois. La date
   * n'est pas un détail, elle dit ce que l'écart vaut.
   *
   * Tout est facultatif et le reste : sur 426 immeubles actifs, 321 ont un
   * prix affiché ET une estimation. Une carte qui n'a rien n'affiche rien —
   * pas de tiret, pas de case vide.
   */
  perf?: {
    /** Rendement brut actuel (loyers en place). */
    renta?: number;
    /**
     * Rendement brut potentiel (loyers de marché sur tous les lots). MAV
     * (12/10) : c'est LUI que la carte affiche, l'actuel reste au survol.
     */
    rentaPot?: number;
    /** Lots loués, en % du nombre de lots (12/10). Zéro = immeuble vide. */
    occupation?: number;
    /**
     * Rendement du secteur (`ref_renta_all` de la dernière estimation) et
     * écart du bien à ce rendement, en points, arrondi au dixième.
     *
     * MAV : « la renta tu la mets en vert ou en rouge si c'est plus ou moins
     * la renta du secteur ». Attention au sens : ici le VERT est au-DESSUS du
     * secteur — l'inverse de la pastille de prix juste à droite, où le vert
     * est en dessous. Les deux sont pourtant cohérentes : vert = bonne
     * nouvelle pour qui achète.
     *
     * Sur 567 biens comparables, 230 sont au-dessus, 316 en dessous et 21 pile
     * dessus. La couleur manque quand le bien n'a pas de rendement (1 237 cas)
     * ou quand la référence est aberrante (19 cas hors 2–20 %).
     */
    rentaRef?: number;
    rentaEcart?: number;
    /**
     * Prix au m² du bien AUJOURD'HUI, sa référence de secteur et l'écart.
     *
     * MAV : « c'est l'écart du dernier prix (donc en gros si c'est
     * l'estimation, ou le prix voulu par le client ou le prix du dossier ou le
     * prix après baisse de prix) vs secteur ». Le numérateur suit donc le prix
     * affiché sur la carte, la référence est le dernier relevé de secteur —
     * celui d'un mouvement de prix ou celui d'une estimation, le plus récent
     * des deux.
     *
     * Négatif = décote (vert), positif = surcote (rouge). Sur 644 biens
     * comparables : 442 décotes, 190 surcotes, 12 pile au prix du secteur.
     * `prixM2RefLe` porte la date du relevé, qui dit ce que l'écart vaut.
     */
    prixM2?: number;
    prixM2Ref?: number;
    prixM2RefLe?: string;
    ecartM2?: number;
  };
  /** Tableau de bord Détail (19/12/26) : le bouton fait passer la fiche à
   *  cette étape (`passerEtapeDetail`), jamais le statut de vente du Bloc. */
  detail?: { vers: string };
  /** Bouton principal. `next` = statut pipeline cible (écriture Supabase). */
  action?: { label: string; kind?: "green"; next?: number };
  /** Compteurs à droite de la rangée d'actions : propositions / visites / offres. */
  counts?: { prop: number; vis: number; off: number };
  /** Icônes d'alerte rouges (mandat / PDF / contacts) + cadenas gris. */
  redIcons?: boolean;
  /** Derniers suivis (repliés sous la carte, retour MAV #4). */
  historique?: { date: string; motif: string; note: string }[];
  /** Statut pipeline courant (pour « renvoyer à l'étape précédente »). */
  statutNum?: number;
  /** Contact lié (personne contactée par défaut dans la modale Suivi). */
  contactId?: string;
  /** Coordonnées affichées dans la fiche de survol du contact (retour #26). */
  contactInfo?: {
    nom: string; type?: string; tel?: string; email?: string;
    nbImmeubles?: number; nbRecherches?: number;
    /** Classe A–D, silhouette d'agent immobilier, agent qui suit (24/09). */
    note?: string; estAgent?: boolean; initiales?: string; initialesCouleur?: string;
  };
  /** Objet de l'échange affiché dans la modale Suivi. */
  objet?: string;
  /** Victoire Vauclair (MAV, 04/12) : la fiche lui est confiée, ou elle vient de la rendre. */
  victoire?: { texte: string; ton: "victoire" | "alerte" | "fin"; enCours: boolean };
  /** Bouton historique visible. */
  history?: boolean;
  /* ---- La carte de la capture de MAV (26/10) ----------------------------
     Ville, puis le département dans sa propre pastille qui ne se coupe
     jamais ; la pastille de statut à droite ; le téléphone du propriétaire à
     la place du prix tant qu'il n'y a pas de prix (formulaires, à estimer). */
  villeNom?: string;
  /** Fiche d'un lot vendu à part : son libellé (« Lot 2 — T2, 2e étage ») et
   *  l'immeuble dont il vient, pour ranger la carte sous lui (§7.11). */
  lot?: string;
  lotDe?: string;
  dpt?: string;
  pastille?: { texte: string; ton?: "rouge" | "vert" | "or" };
  tel?: string;
  /** Formulaires : « Reçu il y a 2 h », rouge au-delà de 48 h. */
  recu?: { texte: string; retard: boolean };
  /** Formulaires : le texte que le propriétaire a écrit sur le site. */
  descriptif?: string;
  /** Immeubles à estimer : loyer annuel et surface connus. */
  loyerAn?: string;
  surface?: string;
  /** Immeubles à estimer : ce qui manque pour estimer (état locatif, charges). */
  manque?: string[];
};

export type KCol = {
  key: string;
  titre: string;
  icon: "form" | "building" | "flame" | "pdf" | "spread" | "globe" | "tool" | "bank" | "flag";
  count: number;
  fee?: string;
  cards: KCard[];
};

export type KBloc = {
  key: string;
  titre: string;
  icon: "in" | "megaphone" | "flag" | "tool";
  nred: number;
  nsq: number;
  /** Bandeau VENTES : « 0 k€ HT → 45 k€ HT » + barre de progression. */
  ventes?: { left: string; right: string; pctGreen: number; detail?: string };
  openDefault: boolean;
  cols: [KCol, KCol, KCol];
};

export const DASHBOARD: KBloc[] = [
  {
    key: "prospects",
    titre: "PROSPECTS",
    icon: "in",
    nred: 3,
    nsq: 36,
    openDefault: true,
    cols: [
      {
        key: "formulaires",
        titre: "Formulaires a traiter",
        icon: "form",
        count: 5,
        cards: [
          { id: "f1", ville: "Faches-Thumesnil (59)", contact: "R. BOUGAILLOU", rv: true, date: "23/04/26", note: "Mess voc laisser le 23/04/26", adresse: "81 Rue Jean Jaurès", action: { label: "Contacté" }, history: true },
          { id: "f2", ville: "Lisle-sur-Tarn (81)", contact: "K. AYACHE", rv: true, date: "08/04/26", note: "MESS VOC LE 08/04/26", adresse: "29 Place Paul Saissac", action: { label: "Contacté" }, history: true },
          { id: "f3", ville: "Marseille (13)", contact: "Y. MALO", rv: true, date: "23/06/26", note: "Formulaire", chevron: true, adresse: "131 Boulevard Baille", action: { label: "Contacté" } },
          { id: "f4", ville: "Épinay-sur-Seine (93)", contact: "I. JACQUEMIN", rv: true, date: "02/07/26", note: "Formulaire", chevron: true, adresse: "106 Avenue Jean Jaurès", action: { label: "Contacté" } },
        ],
      },
      {
        key: "a-estimer",
        titre: "Immeubles a estimer",
        icon: "building",
        count: 15,
        cards: [
          { id: "e1", ville: "Chelles (77)", contact: "B. DA COSTA", photo: true, rv: true, date: "23/04/26", note: "encore mess vocal le 23/04/26", adresse: "52 Avenue du Maréchal Foch", action: { label: "Estimer" }, history: true },
          { id: "e2", ville: "Collonges-sous-Salève (74)", contact: "J. ORY", rv: true, date: "12/05/26", note: "Mess voc + SMS LE 12/05/26", adresse: "31 Route d'Annemasse", action: { label: "Estimer" }, history: true },
          { id: "e3", ville: "Perpignan (66)", contact: "D. SOLER", rv: true, date: "12/05/26", note: "Mess voc le 12/05/26", adresse: "14 Plaça del Puig", action: { label: "Estimer" }, history: true },
          { id: "e4", ville: "Amiens (80)", contact: "J. DERVIN", rv: true, date: "14/05/26", note: "MESS VOC LE 14/05/2026", adresse: "3 Rue Vivien", action: { label: "Estimer" }, history: true },
        ],
      },
      {
        key: "a-transformer",
        titre: "A transformer",
        icon: "flame",
        count: 16,
        cards: [
          { id: "t1", ville: "Vaires-sur-Marne (77)", contact: "N. DANIEL", photo: true, rv: true, wait: { from: "18/02/26", to: "18/02/26", motif: "Point avec co-décisionnaires" }, adresse: "100 Rue de la Liberté", prix: "680 000 €", action: { label: "Réactiver", kind: "green" }, history: true },
          { id: "t2", ville: "Le Raincy (93)", contact: "L. DROBAC", photo: true, rv: true, wait: { from: "25/03/26", to: "25/04/26", motif: "Temps de réflexion" }, adresse: "9 Allée Clémencet", prix: "1 600 000 €", action: { label: "Réactiver", kind: "green" }, history: true },
          { id: "t3", ville: "Brie-Comte-Robert (77)", contact: "N. DANIEL", photo: true, rv: true, wait: { from: "25/03/26", to: "26/04/26", motif: "Vacances" }, adresse: "1 Rue Gambetta", prix: "780 000 €", action: { label: "Réactiver", kind: "green" }, history: true },
          { id: "t4", ville: "Trappes (78)", contact: "M. MAQUIN", photo: true, rv: true, date: "30/04/26", note: "A toujours un voisin intéréssé mais...", chevron: true, adresse: "37 Rue Jean Jaurès", action: { label: "OK pour vendre" }, history: true },
        ],
      },
    ],
  },
  {
    key: "commercialisations",
    titre: "COMMERCIALISATIONS",
    icon: "megaphone",
    nred: 2,
    nsq: 20,
    openDefault: false,
    cols: [
      {
        key: "preparation",
        titre: "Preparation mandat et dossier",
        icon: "pdf",
        count: 7,
        cards: [
          { id: "p1", ville: "Montmorency (95)", contact: "M. HAYON", photo: true, rv: true, wait: { from: "26/03/26", to: "30/04/26", motif: "Attente infos" }, adresse: "15 Rue de Pontoise", prix: "840 000 €", action: { label: "Réactiver", kind: "green" }, history: true },
          { id: "p2", ville: "Ivry-sur-Seine (94)", contact: "G. JOURNET", photo: true, rv: true, wait: { from: "26/03/26", to: "16/05/26", motif: "Autre" }, adresse: "5 Boulevard de Brandebourg", prix: "1 890 000 €", action: { label: "Réactiver", kind: "green" }, history: true },
          { id: "p3", ville: "Saint-Germain-des-Prés (45)", contact: "J. FRUGIER", photo: true, rv: true, date: "03/04/26", note: "MESS VOC LAISSE LE 03/04/26", adresse: "20 Avenue de Pourprix", prix: "360 000 €", redIcons: true, history: true },
          { id: "p4", ville: "Rueil-Malmaison (92)", contact: "A. DEVELAY", photo: true, rv: true, date: "26/03/26", note: "MESSAGE VOC LE 26/03/26", adresse: "53 Rue Gallieni", prix: "2 340 000 €", history: true },
        ],
      },
      {
        key: "clients-ab",
        titre: "Commercialises aux clients A et B",
        icon: "spread",
        count: 0,
        cards: [],
      },
      {
        key: "tous-clients",
        titre: "Commercialises a tous les clients",
        icon: "globe",
        count: 13,
        cards: [
          { id: "c1", ville: "Saint-Maur-des-Fossés (94)", contact: "P. VOCI", photo: true, rv: true, statusMandat: "Mandat à signer", date: "24/11/20", estimation: true, adresse: "106 Boulevard de la Marne", prix: "3 120 000 €", counts: { prop: 1, vis: 0, off: 0 } },
          { id: "c2", ville: "Verneuil d'Avre et d'Iton (27)", contact: "M. RICHARD", photo: true, rv: true, statusMandat: "Mandat expiré", date: "23/03/26", note: "Nous n'avions pas de contacts intér...", chevron: true, adresse: "13 Place de Verdun", prix: "661 500 €", counts: { prop: 10, vis: 1, off: 0 }, history: true },
          { id: "c3", ville: "Isbergues (62)", contact: "A. MAESTRACCI", photo: true, rv: true, date: "05/05/26", estimation: true, adresse: "101 Rue de Guarbecque", prix: "2 320 000 €", counts: { prop: 13, vis: 0, off: 1 }, history: true },
          { id: "c4", ville: "Angerville (91)", contact: "N. MAYANT", photo: true, rv: true, statusMandat: "Mandat expiré", adresse: "", counts: { prop: 0, vis: 0, off: 0 } },
        ],
      },
    ],
  },
  {
    key: "ventes",
    titre: "VENTES",
    icon: "flag",
    nred: 0,
    nsq: 3,
    ventes: { left: "0 k€ HT", right: "45 k€ HT", pctGreen: 1.5 },
    openDefault: false,
    cols: [
      {
        key: "offres-acceptees",
        titre: "Offres acceptees",
        icon: "tool",
        count: 3,
        fee: "45 k€ HT",
        cards: [
          { id: "v1", ville: "Corbeil-Essonnes (91)", contact: "M. LONCHAMPT", photo: true, rv: true, date: "15/03/21", estimation: true, adresse: "53 Rue des Caillettes", fee: "18 k€", prix: "450 000 €", action: { label: "Programmer le compromis" } },
          { id: "v2", ville: "Montereau-Fault-Yonne (77)", contact: "N. AHMED", photo: true, rv: true, date: "08/09/25", note: "Il est parti à l'étranger et est se...", chevron: true, adresse: "6 Place Pierre Semard", fee: "17 k€", prix: "475 000 €", action: { label: "Programmer le compromis" }, history: true },
          { id: "v3", ville: "Montereau-Fault-Yonne (77)", contact: "M. AHMED", photo: true, rv: true, adresse: "34 Bis Avenue de Surville", fee: "10 k€", prix: "256 000 €", action: { label: "Programmer le compromis" } },
        ],
      },
      { key: "compromis", titre: "Compromis signes", icon: "bank", count: 0, cards: [] },
      { key: "vendus", titre: "Vendus en 2026", icon: "flag", count: 0, cards: [] },
    ],
  },
];
