// Retour #657 (MAV, 07/12) : « quand je crée une visite sur un immeuble, si la
// proposition n'est pas déjà créée pour cet acquéreur, ça crée la proposition
// et ça met le commentaire de la visite sur le commentaire de la proposition
// en indiquant qu'elle a visité tel jour. Toutes les visites effectuées par
// les clients apparaîtraient sur les propositions en tant que suivi. »
//
// Les règles, sans réseau. La proposition prend le statut de la visite
// (« Visite programmée », puis « Visite effectuée ») sans jamais reculer :
// une offre, une vente ou un refus d'offre ne redeviennent pas une visite.
// Sortie de « Envoyée », elle n'est plus relancée comme un dossier sans réponse.

export type EvenementVisite = { type: "programmee" | "effectuee" | "annulee"; date: string; texte?: string };

const AVANT_VISITE = new Set(["", "Envoyée", "Intéressé", "Refusée (sans offre)"]);

/** « le 09/12/26 à 15 h 00 » — la façon dont la visite s'écrit partout. */
export const quand = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const j = d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "Europe/Paris" });
  const h = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
  return h === "00:00" ? `le ${j}` : `le ${j} à ${h.replace(":", " h ")}`;
};

/** La ligne ajoutée au commentaire de la proposition. */
export function ligneVisite(e: EvenementVisite): string {
  const t = e.texte?.trim().replace(/\s+/g, " ");
  const tete = e.type === "programmee" ? "Visite programmée" : e.type === "effectuee" ? "Visite effectuée" : "Visite annulée";
  return `${tete} ${quand(e.date)}${t ? ` — ${t}` : ""}`.replace(/\s+—/, " —").trim();
}

/** Le statut que prend la proposition, ou rien s'il ne doit pas bouger. */
export function statutApres(actuel: string | undefined, e: EvenementVisite): string | undefined {
  const s = (actuel ?? "").trim();
  if (e.type === "programmee") return AVANT_VISITE.has(s) ? "Visite programmée" : undefined;
  if (e.type === "effectuee") return AVANT_VISITE.has(s) || s === "Visite programmée" ? "Visite effectuée" : undefined;
  return undefined;
}

/** Le commentaire, la ligne ajoutée en dessous (sans doublon exact). */
export function commentaireApres(actuel: string | undefined, e: EvenementVisite): string {
  const l = ligneVisite(e);
  const avant = (actuel ?? "").trim();
  if (avant.split("\n").some((x) => x.trim() === l)) return avant;
  return avant ? `${avant}\n${l}` : l;
}

/** La proposition à suivre parmi celles du couple acquéreur + bien : la plus récente. */
export function propositionASuivre<T extends Record<string, unknown>>(props: T[]): T | undefined {
  const cle = (p: T) => String(p["Created Date"] ?? p.date_envoi ?? "");
  return [...props].sort((a, b) => cle(b).localeCompare(cle(a)))[0];
}
