/* Les étapes du tableau de bord « Vente au détail » (MAV, 18 et 19/12/26).
 *
 * Un immeuble mis « à prospecter en découpe » depuis le BO Bloc arrive chez
 * l'agent choisi ; il avance ensuite d'une colonne à l'autre jusqu'à la
 * commercialisation de ses lots. L'immeuble ne quitte jamais le BO Bloc : il
 * est dans les deux tableaux de bord, une seule fiche.
 *
 * Pur, testé : aucune lecture ni écriture ici. */

export type EtapeDetail =
  | "a_prospecter"
  | "estimation"
  | "mandat"
  | "prestataires"
  | "prestations"
  | "locataires"
  | "commercialisation";

export type BlocDetail = "prospection" | "montage" | "commercialisation";

export const ETAPES_DETAIL: { cle: EtapeDetail; titre: string; bloc: BlocDetail }[] = [
  { cle: "a_prospecter", titre: "À prospecter", bloc: "prospection" },
  { cle: "estimation", titre: "Estimations de découpe", bloc: "prospection" },
  { cle: "mandat", titre: "Mandats à signer", bloc: "prospection" },
  { cle: "prestataires", titre: "Recherche des prestataires", bloc: "montage" },
  { cle: "prestations", titre: "Prestations en cours", bloc: "montage" },
  { cle: "locataires", titre: "Offre aux locataires", bloc: "montage" },
  { cle: "commercialisation", titre: "Lots à préparer", bloc: "commercialisation" },
];

const ORDRE = ETAPES_DETAIL.map((e) => e.cle);

export const estEtapeDetail = (v: unknown): v is EtapeDetail =>
  typeof v === "string" && (ORDRE as string[]).includes(v);

/** L'étape d'après, ou rien au bout de la chaîne. */
export function etapeSuivante(e: EtapeDetail): EtapeDetail | null {
  const i = ORDRE.indexOf(e);
  return i >= 0 && i < ORDRE.length - 1 ? ORDRE[i + 1] : null;
}

/** L'étape d'avant (pour revenir en arrière par le menu d'une carte). */
export function etapePrecedente(e: EtapeDetail): EtapeDetail | null {
  const i = ORDRE.indexOf(e);
  return i > 0 ? ORDRE[i - 1] : null;
}

/** Le bouton d'une carte : ce que l'on fait pour passer à la colonne suivante. */
export function libelleBouton(e: EtapeDetail): string | null {
  switch (e) {
    case "a_prospecter": return "Estimation de découpe";
    case "estimation": return "Mandat";
    case "mandat": return "Mandat signé";
    case "prestataires": return "Prestataires choisis";
    case "prestations": return "Offre aux locataires";
    case "locataires": return "Commercialiser";
    default: return null;
  }
}

/** Le statut que garde l'opération (écran Opérations, fiche), d'après l'étape. */
export function statutOperation(e: EtapeDetail): string {
  switch (e) {
    case "a_prospecter":
    case "estimation": return "Prospection";
    case "mandat": return "Mandat";
    case "prestataires":
    case "prestations":
    case "locataires": return "Montage";
    case "commercialisation": return "Commercialisation";
  }
}

/**
 * L'étape d'une opération. Celles ouvertes avant le 19/12 n'en ont pas : on la
 * déduit de leur statut et de leur phase (7 phases du dossier type). Une
 * opération clôturée ne figure plus au tableau de bord.
 */
export function etapeDeLOperation(op: { etape?: unknown; statut?: unknown; phase?: unknown }): EtapeDetail | null {
  const statut = typeof op.statut === "string" ? op.statut : "";
  if (statut === "Clôturée") return null;
  if (estEtapeDetail(op.etape) && op.etape !== "a_prospecter") return op.etape;
  const phase = typeof op.phase === "number" ? op.phase : 1;
  switch (statut) {
    case "Mandat": return "mandat";
    case "Montage": return phase === 5 ? "locataires" : phase <= 1 ? "prestataires" : "prestations";
    case "Commercialisation": return "commercialisation";
    default: return "estimation";
  }
}

export type ProspectionDecoupe = { agent: string; le: string; par?: string };

/** La mise en prospection posée sur la fiche, si elle est valable. */
export function prospectionDe(im: Record<string, unknown> | null | undefined): ProspectionDecoupe | null {
  const p = im?.prospection_decoupe;
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const o = p as Record<string, unknown>;
  if (typeof o.agent !== "string" || !o.agent) return null;
  return {
    agent: o.agent,
    le: typeof o.le === "string" ? o.le : "",
    par: typeof o.par === "string" ? o.par : undefined,
  };
}

/**
 * Où ranger une fiche au tableau de bord Détail : l'opération d'abord ; à
 * défaut, la mise en prospection. Sinon la fiche n'y figure pas.
 */
export function etapeDeLaFiche(
  im: Record<string, unknown> | null | undefined,
  op: { etape?: unknown; statut?: unknown; phase?: unknown } | null | undefined,
): EtapeDetail | null {
  if (op) return etapeDeLOperation(op);
  return prospectionDe(im) ? "a_prospecter" : null;
}

/**
 * L'agent d'une carte : celui de l'opération (celui qui a rentré l'affaire),
 * sinon celui de la prospection, sinon celui de la fiche.
 */
export function agentDeLaCarte(
  im: Record<string, unknown> | null | undefined,
  op: { agent?: unknown } | null | undefined,
): string | null {
  if (op && typeof op.agent === "string" && op.agent) return op.agent;
  const p = prospectionDe(im);
  if (p) return p.agent;
  return typeof im?.AGENT === "string" && im.AGENT ? (im.AGENT as string) : null;
}
