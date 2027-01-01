// Proposer les lots d'un immeuble découpé (MAV, 18/12/26 : « plusieurs lots
// d'un immeuble pour une même personne : un e-mail, tous les lots », une
// proposition par lot pour le suivi). Pur, testé.
//
// Pour chaque lot en vente, les recherches qui lui conviennent (particuliers,
// et acheteurs d'immeubles qui ont dit « d'accord pour des lots ») ; puis les
// lots réunis par personne. Un lot déjà proposé à quelqu'un ne lui revient pas.

import { correspond, type CriteresBien, type ExclusionsRecherche } from "./matching";

export type LotAProposer = { id: string; criteres: CriteresBien };

export type PersonneLots = {
  contactId: string;
  nom: string;
  email?: string;
  particulier: boolean;
  /** La recherche qui porte le plus de ces lots : la proposition s'y rattache. */
  rechercheId: string;
  lots: string[];
};

const S = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const vrai = (v: unknown) => v === true || v === "true";

export function nomContact(c: Record<string, unknown>): string {
  const nom = [S(c["prénom"]), S(c.nom)?.toUpperCase()].filter(Boolean).join(" ");
  return nom || S(c.entreprise_nom) || S(c.email) || "Contact";
}

export function lotsParPersonne(
  lots: LotAProposer[],
  recherches: Record<string, unknown>[],
  contacts: Map<string, Record<string, unknown>>,
  /** « contact:lot » déjà proposés (propositions existantes, biens vus ou masqués). */
  dejaVus: Set<string>,
  exclusions: Map<string, ExclusionsRecherche> = new Map(),
): PersonneLots[] {
  const parContact = new Map<string, { lots: Set<string>; parRecherche: Map<string, number> }>();
  for (const r of recherches) {
    if (vrai(r.archived) || vrai(r.standby) || vrai(r.agent)) continue;
    const cid = S(r.ACHETEUR);
    if (!cid) continue;
    const c = contacts.get(cid);
    if (!c || vrai(c.archived) || vrai(c.agent)) continue;
    const rid = String(r._id ?? "");
    for (const l of lots) {
      if (dejaVus.has(`${cid}:${l.id}`)) continue;
      if (!correspond(r, l.criteres, exclusions.get(rid))) continue;
      const e = parContact.get(cid) ?? { lots: new Set<string>(), parRecherche: new Map<string, number>() };
      e.lots.add(l.id);
      e.parRecherche.set(rid, (e.parRecherche.get(rid) ?? 0) + 1);
      parContact.set(cid, e);
    }
  }
  const ordre = new Map(lots.map((l, i) => [l.id, i]));
  return [...parContact.entries()].map(([cid, e]) => {
    const c = contacts.get(cid)!;
    const rechercheId = [...e.parRecherche.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return {
      contactId: cid,
      nom: nomContact(c),
      email: S(c.email)?.toLowerCase(),
      particulier: vrai(c.particulier),
      rechercheId,
      lots: [...e.lots].sort((a, b) => (ordre.get(a) ?? 0) - (ordre.get(b) ?? 0)),
    };
  }).sort((a, b) => b.lots.length - a.lots.length || a.nom.localeCompare(b.nom, "fr"));
}
