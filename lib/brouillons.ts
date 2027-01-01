/**
 * La saisie non enregistrée (MAV, 02/12) : « les données rentrées dans le BO
 * restent en mémoire même si on ne les enregistre pas […] tant qu'on n'appuie
 * pas sur Annuler ». Ce fichier est la partie pure, testée
 * (brouillons.test.mts) ; la mémoire elle-même vit dans le navigateur
 * (components/brouillon.ts).
 *
 * Un brouillon garde deux choses : ce que l'agent a saisi (`etat`) et ce qui
 * était enregistré quand il a commencé (`base`). Au retour sur l'écran, la
 * fiche a pu changer entre-temps (un collègue, un formulaire du site) : on ne
 * reprend alors de la saisie QUE ce que l'agent a réellement modifié, le reste
 * suit la fiche telle qu'elle est maintenant. Sinon un brouillon resté ouvert
 * effacerait, à l'enregistrement, le travail fait ailleurs.
 */

export type Brouillon<T = unknown> = {
  etat: T;
  base: T;
  /** Date de la saisie, ISO. */
  le: string;
};

export const PREFIXE = "fi_brouillon:v1:";

/** La clé d'un brouillon : la fiche d'abord, pour retrouver tous ceux d'une fiche. */
export const cleBrouillon = (fiche: string, ecran: string) => `${PREFIXE}${fiche}:${ecran}`;

/** La fiche d'une clé de brouillon, ou rien. */
export function ficheDeCle(cle: string): string | null {
  if (!cle.startsWith(PREFIXE)) return null;
  const reste = cle.slice(PREFIXE.length);
  const i = reste.indexOf(":");
  return i > 0 ? reste.slice(0, i) : null;
}

const pareil = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const objet = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const identifiant = (v: unknown): string | null => {
  if (!objet(v)) return null;
  const id = v.id ?? v._id;
  return typeof id === "string" || typeof id === "number" ? String(id) : null;
};

/**
 * Des lignes (lots, charges…) : chaque ligne que l'agent a modifiée garde sa
 * saisie ; une ligne qu'il n'a pas touchée suit la fiche ; une ligne qu'il a
 * ajoutée reste ; une ligne qu'il a retirée reste retirée. Sans identifiant
 * sur les lignes, on ne peut pas les rapprocher : la saisie l'emporte, et on
 * le signale.
 */
function fusionnerLignes(maintenant: unknown[], b: Brouillon<unknown[]>): { etat: unknown[]; conflit: boolean } {
  const ids = (l: unknown[]) => l.map(identifiant);
  if ([...ids(maintenant), ...ids(b.etat), ...ids(b.base)].some((x) => x === null)) {
    return { etat: b.etat, conflit: !pareil(maintenant, b.base) };
  }
  const avant = new Map(b.base.map((l) => [identifiant(l)!, l]));
  const ici = new Map(maintenant.map((l) => [identifiant(l)!, l]));
  const saisis = new Set(b.etat.map((l) => identifiant(l)!));
  let conflit = false;
  const etat: unknown[] = [];
  for (const l of b.etat) {
    const id = identifiant(l)!;
    const depart = avant.get(id);
    const actuelle = ici.get(id);
    if (depart === undefined) { etat.push(l); continue; } // ajoutée par l'agent
    if (actuelle === undefined) {
      // Supprimée ailleurs : on la garde seulement si l'agent l'avait modifiée.
      if (!pareil(l, depart)) { etat.push(l); conflit = true; }
      continue;
    }
    if (pareil(l, depart)) { etat.push(actuelle); continue; } // pas touchée : la fiche fait foi
    if (!pareil(actuelle, depart)) conflit = true; // modifiée des deux côtés : la saisie l'emporte
    etat.push(l);
  }
  // Les lignes apparues ailleurs depuis, que l'agent n'a donc pas pu retirer.
  for (const l of maintenant) {
    const id = identifiant(l)!;
    if (!avant.has(id) && !saisis.has(id)) etat.push(l);
  }
  return { etat, conflit };
}

/**
 * La saisie à remettre à l'écran, calée sur la fiche telle qu'elle est
 * maintenant. `conflit` : la fiche a aussi changé sur un point que l'agent a
 * modifié — sa saisie l'emporte, mais l'écran le dit.
 */
export function reprendre<T>(maintenant: T, b: Brouillon<T>): { etat: T; conflit: boolean } {
  if (pareil(maintenant, b.base)) return { etat: b.etat, conflit: false };
  if (Array.isArray(maintenant) && Array.isArray(b.etat) && Array.isArray(b.base)) {
    const r = fusionnerLignes(maintenant, b as unknown as Brouillon<unknown[]>);
    return { etat: r.etat as T, conflit: r.conflit };
  }
  if (objet(maintenant) && objet(b.etat) && objet(b.base)) {
    let conflit = false;
    const etat: Record<string, unknown> = { ...maintenant };
    for (const k of Object.keys(b.etat)) {
      if (pareil(b.etat[k], b.base[k])) continue; // pas touché : la fiche fait foi
      if (k in maintenant && !pareil(maintenant[k], b.base[k])) {
        // Modifié des deux côtés : on fusionne plus finement si on peut.
        const r = reprendre(maintenant[k], { etat: b.etat[k], base: b.base[k], le: b.le });
        etat[k] = r.etat;
        conflit ||= r.conflit;
      } else {
        etat[k] = b.etat[k];
      }
    }
    return { etat: etat as T, conflit };
  }
  return { etat: b.etat, conflit: true };
}

/** Vrai quand la saisie ne change rien à la fiche : le brouillon n'a plus lieu d'être. */
export const sansEffet = <T>(maintenant: T, etat: T) => pareil(maintenant, etat);
