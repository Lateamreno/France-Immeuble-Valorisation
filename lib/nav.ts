// Navigation — réplique de la sidebar du BO Bubble actuel
// (libellés, ordre et compteurs relevés sur les captures).
export type NavItem = {
  href: string;
  label: string;
  /** Badges retirés : MAV ne s'en servait pas (décision du 11/08). */
  count?: number;
  count2?: number;
  /** Rangée non cliquable (outil) : "toggle" affiche un interrupteur. */
  tool?: "toggle" | "switch-onoff";
};

/** Menu du mode « Vente en bloc » — l'application telle qu'elle existe. */
export const NAV: NavItem[] = [
  { href: "/", label: "Dashboard" },
  { href: "/mails", label: "Mails" },
  /* Estimations retiré du menu le 24/08 (retour #109) : MAV ne s'en sert
     jamais, les estimations se travaillent depuis la fiche du bien. L'écran
     et sa route restent en place — c'est le raccourci qui disparaît, pas la
     fonction, si l'usage revenait. */
  { href: "/immeubles", label: "Immeubles" },
  // La diffusion est un métier à part : ce qui est en ligne, et ce que ça
  // rapporte. Elle se pilote depuis les fiches, elle se surveille d'ici.
  { href: "/diffusion", label: "Diffusions" },
  /* Les ventes réalisées, telles que le site les raconte (lot 2 du contrat
     site) : l'autre bout de la diffusion, celui qui prouve le savoir-faire. */
  { href: "/ventes-site", label: "Biens vendus" },
  { href: "/recherches", label: "Recherches" },
  /* Contacts remonte au-dessus de Mandats (retour #114) : l'ordre du menu
     suit la fréquence d'usage, pas la logique du métier. */
  { href: "/contacts", label: "Contacts" },
  { href: "/mandats", label: "Mandats" },
  /* Retours #533 et #534 (26/10) : Propositions, Visites, Offres et Suivi /
     Rappels sortent du menu — « ça sert à rien », tout se fait depuis les
     fiches. Les écrans et leurs adresses restent, seul le raccourci part.
     Les relances raisonnent PAR CLIENT quand le reste du BO raisonne par
     immeuble : elles gardent leur entrée. */
  { href: "/relances", label: "Relances" },
  /* #579 : « Questions » devient « Formulaire site ». */
  { href: "/questions", label: "Formulaire site" },
  /* Prospection en dur : les immeubles détenus par une société et PAS en
     copropriété — la cible de la découpe. Elle vit à côté des Recherches,
     qui sont la demande, quand celle-ci est l'offre à aller chercher. */
  { href: "/prospection", label: "Prospection" },
  /* Acquisition (MAV, 10/11) : faire venir vendeurs et acquéreurs — Google
     Ads d'abord, puis tests, articles du site et réseaux. Direction seule. */
  { href: "/acquisition", label: "Acquisition" },
  { href: "/objectifs", label: "Objectifs" },
  { href: "/analytics", label: "Datas" },
  { href: "/mailing", label: "Mailing" },
  /* Formation (MAV, 19/11) : le parcours d'intégration des nouveaux
     arrivants. La page est un document autonome (public/formation-cours.html),
     affiché dans un cadre : on la met à jour sans toucher au reste du BO. */
  { href: "/formation", label: "Formation" },
  /* Réglages de l'agence (retour #191) : identité sur les documents, barème
     d'honoraires, remise locataire. En bas du menu parce qu'on n'y va pas
     tous les jours — mais dans le menu, parce que c'est de là que le reste du
     site tire ses valeurs. Réservé à l'admin le jour où la connexion
     existera ; il n'y a pas encore d'authentification. */
  { href: "/reglages", label: "Réglages" },
];

/* Retirés du menu le 21/08 sur demande de MAV : Notion, l'interrupteur
   ON/OFF, Dim_max et Debug. C'étaient des outils de développement du BO
   Bubble ; ils encombraient une colonne qui a mieux à faire. */

/** Barre de création du bas (ordre du BO). Plus de « Mandat » (MAV, 02/10 :
   « on n'ajoute pas un mandat sans passer par la fiche du bien »). */
export const QUICK_CREATE = [
  "Contact",
  "Immeuble",
  "Recherche",
  "Proposition",
  "Visite",
  "Offre",
  /* Retour #476 : « rajoute un bouton pour écrire un e-mail » — la fenêtre
     flottante de rédaction, depuis n'importe quelle page. */
  "E-mail",
] as const;

export const AGENTS = [
  "Marc-Antoine",
  "Guillaume",
  "Sophie",
  "François",
  "Romain",
] as const;

/**
 * Menu du mode « Découpe ».
 *
 * En bloc on vend un objet à un investisseur ; en découpe on pilote une
 * opération sur dix-huit mois. Les deux métiers ne partagent que l'annuaire
 * des contacts et la messagerie — d'où deux menus, et non un menu commun avec
 * des entrées grisées.
 */
export const NAV_DECOUPE: NavItem[] = [
  /* Vente au détail (MAV, 18/12/26) : le tableau de bord suit les lots, un
     immeuble découpé ou une maison vendue seule ; l'avancement des
     opérations de découpe (phases, bloc / découpe) est sous « Opérations ». */
  { href: "/decoupe", label: "Dashboard" },
  { href: "/prospection", label: "Prospection" },
  { href: "/decoupe/operations", label: "Opérations" },
  { href: "/decoupe/acquereurs", label: "Acquéreurs" },
  { href: "/decoupe/annonces", label: "Annonces" },
  { href: "/mails", label: "Mails" },
  { href: "/contacts", label: "Contacts" },
];
