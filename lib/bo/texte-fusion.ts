/**
 * Un texte à champs de fusion qui reste modifiable (MAV, 10/12/26, retour #666).
 *
 * « Que tous les prix soient des champs de fusion, de telle façon que dans le
 * texte qu'on rentre à la main, si on ne modifie pas les chiffres, les
 * chiffres bougent en même temps qu'on bouge le prix. »
 *
 * Le texte est une suite de morceaux : du texte, ou un champ (« hai »,
 * « nv »…) dont la valeur se lit au moment de l'afficher. Quand l'agent écrit
 * dans la case, on compare l'ancien texte affiché au nouveau : ce qui est
 * avant et après la retouche garde ses champs, ce que la retouche touche
 * devient du texte. Un montant retapé à la main ne bouge donc plus ; un
 * montant laissé tel quel suit le prix.
 *
 * Fichier pur, sans import : c'est ce qui le rend testable.
 */

export type Morceau = string | { champ: string };
export type Valeurs = Record<string, string>;

/** Le texte affiché. Un champ sans valeur s'efface. */
export function remplir(morceaux: Morceau[], valeurs: Valeurs): string {
  return morceaux.map((m) => (typeof m === "string" ? m : valeurs[m.champ] ?? "")).join("");
}

/** Le texte tel quel, sans champ : celui d'une estimation reprise. */
export const texteSeul = (t: string): Morceau[] => (t ? [t] : []);

export const aLeChamp = (morceaux: Morceau[], champ: string) =>
  morceaux.some((m) => typeof m !== "string" && m.champ === champ);

/** Recolle les textes voisins : la suite reste courte et comparable. */
function compacter(morceaux: Morceau[]): Morceau[] {
  const out: Morceau[] = [];
  for (const m of morceaux) {
    if (m === "") continue;
    const der = out[out.length - 1];
    if (typeof m === "string" && typeof der === "string") out[out.length - 1] = der + m;
    else out.push(m);
  }
  return out;
}

/**
 * Le texte après une retouche. La case envoie le texte entier : on retrouve
 * la partie changée par le début et la fin communs (une frappe, un collage,
 * un effacement ne changent qu'un endroit à la fois).
 */
export function retoucher(morceaux: Morceau[], valeurs: Valeurs, nouveau: string): Morceau[] {
  const ancien = remplir(morceaux, valeurs);
  if (ancien === nouveau) return morceaux;
  let debut = 0;
  const maxi = Math.min(ancien.length, nouveau.length);
  while (debut < maxi && ancien[debut] === nouveau[debut]) debut++;
  let fin = 0;
  while (fin < maxi - debut && ancien[ancien.length - 1 - fin] === nouveau[nouveau.length - 1 - fin]) fin++;
  const coupeFin = ancien.length - fin;

  const avant: Morceau[] = [];
  const apres: Morceau[] = [];
  let pos = 0;
  for (const m of morceaux) {
    const t = typeof m === "string" ? m : valeurs[m.champ] ?? "";
    const a = pos, b = pos + t.length;
    pos = b;
    // Entièrement avant la retouche, entièrement après, ou à cheval. Un champ
    // vide au milieu de la retouche disparaît avec elle.
    if (b <= debut) avant.push(m);
    else if (a >= coupeFin) apres.push(m);
    else {
      if (a < debut) avant.push(t.slice(0, debut - a));
      if (b > coupeFin) apres.push(t.slice(coupeFin - a));
    }
  }
  return compacter([...avant, nouveau.slice(debut, nouveau.length - fin), ...apres]);
}
