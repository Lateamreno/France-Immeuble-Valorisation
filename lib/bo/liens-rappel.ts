// Prévenir l'agent quand le lien transfer.it d'un dossier arrive à expiration
// (MAV, 18/12/26 : « envoie un email à chaque commercial quand ses liens
// arrivent à expiration pour qu'il les modifie »). Pur, testé.
//
// Pourquoi c'est important : sans lien valable, la relance automatique d'un
// dossier ne part pas (§7.7), et une proposition envoie un lien mort.
//
// Deux alertes par date de lien, pas plus :
//  - « j7 » : le lien expire dans 7 jours ou moins (il est encore valable deux
//    jours avant d'entrer dans la réserve de 5 jours où le BO cesse de
//    l'envoyer : l'agent a le temps de le changer sans trou) ;
//  - « fin » : le lien est périmé.
// Chacune ne part qu'une fois pour une même date de lien (`lien_alertes` sur
// le dossier) : un nouveau lien, une nouvelle date, et le compteur repart.
import { dateLien, etatLien } from "./lien-dossier";

export const ALERTE_JOURS = 7;

export type Palier = "j7" | "fin";

export type BienLien = {
  immeubleId: string;
  libelle: string;
  agentId?: string;
  /** Le dernier dossier du bien (sa version la plus haute). */
  dossierId?: string;
  lien?: string;
  expireLe?: string;
  /** Les alertes déjà parties, « 2026-12-26:j7 ». */
  alertes?: string[];
};

export type AlerteLien = {
  immeubleId: string;
  libelle: string;
  dossierId: string;
  expireLe: string;
  joursRestants: number;
  palier: Palier;
  /** La marque à poser sur le dossier une fois l'e-mail parti. */
  marque: string;
};

/** Le palier atteint par un lien aujourd'hui, ou rien. */
export function palierDu(b: BienLien, maintenant: Date): { palier: Palier; joursRestants: number; expireLe: string } | null {
  const e = etatLien(b.lien, b.expireLe, maintenant);
  if (!e || !e.expireLe || e.joursRestants === undefined) return null;
  if (e.perime) return { palier: "fin", joursRestants: e.joursRestants, expireLe: e.expireLe };
  if (e.joursRestants <= ALERTE_JOURS) return { palier: "j7", joursRestants: e.joursRestants, expireLe: e.expireLe };
  return null;
}

/** Les alertes à envoyer aujourd'hui : un palier atteint et jamais signalé pour cette date. */
export function alertesDues(biens: BienLien[], maintenant: Date): AlerteLien[] {
  const out: AlerteLien[] = [];
  for (const b of biens) {
    if (!b.dossierId) continue;
    const p = palierDu(b, maintenant);
    if (!p) continue;
    const marque = `${p.expireLe}:${p.palier}`;
    const deja = new Set(b.alertes ?? []);
    /* Un lien déjà signalé « périmé » n'est plus signalé ; un lien découvert
       périmé sans alerte j7 ne reçoit que la « fin ». */
    if (deja.has(marque)) continue;
    out.push({ immeubleId: b.immeubleId, libelle: b.libelle, dossierId: b.dossierId, expireLe: p.expireLe, joursRestants: p.joursRestants, palier: p.palier, marque });
  }
  return out;
}

/** Les biens en vente sans aucun lien : rappelés dans l'e-mail, jamais seuls. */
export const sansLien = (biens: BienLien[]) => biens.filter((b) => !(b.lien ?? "").trim());

const quand = (a: AlerteLien) =>
  a.palier === "fin"
    ? `périmé depuis le ${dateLien(a.expireLe)}`
    : a.joursRestants === 0 ? `expire aujourd'hui (${dateLien(a.expireLe)})`
    : `expire le ${dateLien(a.expireLe)}, dans ${a.joursRestants} jour${a.joursRestants > 1 ? "s" : ""}`;

export function objetAlerte(alertes: AlerteLien[]): string {
  if (alertes.length === 1) {
    const a = alertes[0];
    return `${a.palier === "fin" ? "Lien transfer.it périmé" : "Lien transfer.it à changer"} : ${a.libelle}`;
  }
  return `${alertes.length} liens transfer.it à changer`;
}

/** Le texte de l'e-mail à l'agent. `base` : l'adresse du BO, pour les liens vers les fiches. */
export function texteAlerte(
  alertes: AlerteLien[],
  ctx: { prenom?: string; base: string; sansLien?: { immeubleId: string; libelle: string }[] },
): string {
  const lignes = [
    `Bonjour${ctx.prenom ? ` ${ctx.prenom}` : ""},`,
    "",
    alertes.length === 1
      ? "Le lien transfer.it de ce dossier arrive à expiration :"
      : "Les liens transfer.it de ces dossiers arrivent à expiration :",
    "",
    ...alertes.flatMap((a) => [`• ${a.libelle} — ${quand(a)}`, `  ${ctx.base}/bien/${a.immeubleId}?ecran=dossiers`]),
    "",
    "Déposez le dossier à nouveau sur transfer.it et collez le nouveau lien sur la fiche (onglet Dossiers, sous la dernière version), avec sa date de fin. "
      + "Sans lien valable, les relances automatiques de ce bien ne partent plus et les propositions n'ont pas de lien.",
  ];
  const sans = ctx.sansLien ?? [];
  if (sans.length) {
    lignes.push(
      "",
      `Vos autres biens en vente sans aucun lien transfer.it (${sans.length}) :`,
      ...sans.map((s) => `• ${s.libelle} — ${ctx.base}/bien/${s.immeubleId}?ecran=dossiers`),
    );
  }
  lignes.push("", "— Le back-office France Immeuble");
  return lignes.join("\n");
}
