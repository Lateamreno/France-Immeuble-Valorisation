/**
 * Quels biens peut-on proposer à une recherche (retour #660, MAV, 08/12) :
 * « Là je vois qu'il y a Corbeil-Essonnes mais c'est un dossier sous
 * promesse, il ne devrait pas apparaître dans les dossiers à proposer. Pareil
 * pour ceux dont le mandat est éteint comme par exemple Verneuil ou Breuil, ou
 * ceux en attente comme celui de Drancy. »
 *
 * Un bien se propose s'il est commercialisé (statut 5 ou 6), qu'il n'est pas
 * en attente, et qu'un mandat de vente (ou une délégation) est en cours et
 * non échu. La même règle décide de la pastille rouge d'une recherche et de
 * la liste de la fenêtre « Biens à proposer » : l'une ne doit pas annoncer ce
 * que l'autre ne montre pas.
 *
 * Pur, sans accès réseau (testé dans a-proposer.test.mts).
 */

type Doc = Record<string, unknown>;

const rang = (statut: unknown) => {
  const n = parseInt(String(statut ?? ""), 10);
  return Number.isFinite(n) ? n : 0;
};

/** Le bien est-il en attente ? Tout `standby_Statut` autre que « Traité ». */
export function enAttente(im: Doc): boolean {
  const s = typeof im.standby_Statut === "string" ? im.standby_Statut.trim() : "";
  return !!s && s !== "Traité";
}

/** Un mandat de vente, ou une délégation reçue (MAV, 10/11), en cours et pas échu. */
export function mandatVivant(m: Doc, maintenant: Date): boolean {
  if (!["Vente", "Délégation"].includes(String(m.Type ?? "Vente"))) return false;
  if (String(m.Statut ?? "") !== "En cours") return false;
  const fin = typeof m.date_fin === "string" ? m.date_fin.slice(0, 10) : "";
  return !fin || fin >= maintenant.toISOString().slice(0, 10);
}

/** Les mandats rangés par immeuble (un mandat peut couvrir plusieurs fiches). */
export function mandatsParImmeuble(mandats: Doc[]): Map<string, Doc[]> {
  const parIm = new Map<string, Doc[]>();
  for (const m of mandats) {
    const ids = Array.isArray(m.IMMEUBLEs) && m.IMMEUBLEs.length
      ? (m.IMMEUBLEs as unknown[]).map(String)
      : m.IMMEUBLE ? [String(m.IMMEUBLE)] : [];
    for (const id of ids) parIm.set(id, [...(parIm.get(id) ?? []), m]);
  }
  return parIm;
}

/** Pourquoi un bien ne se propose pas ; `null` s'il se propose. */
export function pourquoiPasProposable(im: Doc, mandats: Doc[], maintenant: Date): string | null {
  const r = rang(im.Statut);
  if (r < 5) return "pas encore commercialisé";
  if (r > 6) return "sous offre ou plus loin";
  if (enAttente(im)) return "en attente";
  if (!mandats.some((m) => mandatVivant(m, maintenant))) return "pas de mandat en cours";
  return null;
}

export function proposable(im: Doc, mandats: Doc[], maintenant: Date): boolean {
  return pourquoiPasProposable(im, mandats, maintenant) === null;
}

/** Les champs de mandat qu'il faut lire pour décider. */
export const CHAMPS_MANDAT_PROPOSABLE = ["Type", "Statut", "date_fin", "IMMEUBLEs", "IMMEUBLE"];
