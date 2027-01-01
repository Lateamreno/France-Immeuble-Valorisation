/**
 * Les devis des intervenants d'une opération de découpe et leur comparatif
 * (lot C — MAV, 18/12 : « générer dans le BO […] le comparatif des devis »,
 * sur le modèle de Nanterre).
 *
 * Une consultation = un intervenant consulté pour un poste (géomètre,
 * notaire, diagnostics, syndic, commissaire de justice), sa demande, son
 * devis, sa note Google saisie à la main (pas d'API payante, MAV 04/12) et
 * son sort (retenu, à valider, écarté). Le tout vit sur la fiche
 * (`devis_operation`). Pur et testé.
 */

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const N = (v: unknown): number | undefined => {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  const s = S(v).replace(/\s/g, "").replace(",", ".");
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export type Poste = "geometre" | "notaire" | "diagnostiqueur" | "syndic" | "commissaire" | "mairie";

export const POSTES: { cle: Poste; titre: string; court: string; recherche: string; devis: boolean }[] = [
  { cle: "geometre", titre: "Géomètre — état descriptif de division", court: "Géomètre", recherche: "géomètre-expert", devis: true },
  { cle: "notaire", titre: "Notaire — règlement de copropriété et publication", court: "Notaire", recherche: "notaire", devis: true },
  { cle: "diagnostiqueur", titre: "Diagnostics techniques", court: "Diagnostics", recherche: "diagnostiqueur immobilier", devis: true },
  { cle: "syndic", titre: "Syndic provisoire", court: "Syndic", recherche: "syndic de copropriété", devis: true },
  { cle: "commissaire", titre: "Commissaire de justice — congés et notifications", court: "Commissaire de justice", recherche: "commissaire de justice", devis: true },
  { cle: "mairie", titre: "Mairie — renseignements d'urbanisme", court: "Mairie", recherche: "mairie service urbanisme", devis: false },
];
export const posteDe = (p: Poste) => POSTES.find((x) => x.cle === p)!;

export type StatutConsultation = "a_consulter" | "demande" | "recu" | "a_valider" | "retenu" | "ecarte";
export const STATUTS: { cle: StatutConsultation; libelle: string }[] = [
  { cle: "a_consulter", libelle: "À consulter" },
  { cle: "demande", libelle: "Devis demandé" },
  { cle: "recu", libelle: "Devis reçu" },
  { cle: "a_valider", libelle: "À valider" },
  { cle: "retenu", libelle: "Retenu" },
  { cle: "ecarte", libelle: "Écarté" },
];

export type Consultation = {
  id: string;
  poste: Poste;
  societe: string;
  email?: string;
  tel?: string;
  /** Note Google sur 5 et nombre d'avis, recopiés à la main. */
  note?: number;
  avis?: number;
  /** Une marque courte imprimée à côté du nom : « OGE », « Certifié »… */
  marque?: string;
  /** Une partie de la prestation, quand le devis est en plusieurs morceaux : « Copropriété », « Appartements ». */
  volet?: string;
  prestations?: string;
  montantTtc?: number;
  demandeLe?: string;
  recuLe?: string;
  statut: StatutConsultation;
  /** Le devis déposé au coffre. */
  fichier?: { path: string; nom: string };
  notes?: string;
};

export type DevisOperation = {
  consultations: Consultation[];
  /** La conclusion imprimée sous le comparatif, poste par poste. */
  conclusions: Partial<Record<Poste, { titre?: string; texte?: string }>>;
};

const estPoste = (v: unknown): v is Poste => POSTES.some((p) => p.cle === v);
const estStatut = (v: unknown): v is StatutConsultation => STATUTS.some((s) => s.cle === v);
const date = (v: unknown) => (ISO.test(S(v)) ? S(v) : undefined);

export function lireConsultation(v: unknown): Consultation | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!S(o.id) || !estPoste(o.poste)) return null;
  const f = o.fichier && typeof o.fichier === "object" ? (o.fichier as Record<string, unknown>) : null;
  const note = N(o.note);
  const montant = N(o.montantTtc);
  const avis = N(o.avis);
  return {
    id: S(o.id), poste: o.poste, societe: S(o.societe),
    email: S(o.email) || undefined, tel: S(o.tel) || undefined,
    note: note !== undefined && note >= 0 && note <= 5 ? note : undefined,
    avis: avis !== undefined && avis >= 0 ? Math.round(avis) : undefined,
    marque: S(o.marque) || undefined, volet: S(o.volet) || undefined,
    prestations: S(o.prestations) || undefined,
    montantTtc: montant !== undefined && montant > 0 ? Math.round(montant * 100) / 100 : undefined,
    demandeLe: date(o.demandeLe), recuLe: date(o.recuLe),
    statut: estStatut(o.statut) ? o.statut : montant ? "recu" : S(o.demandeLe) ? "demande" : "a_consulter",
    fichier: f && S(f.path) ? { path: S(f.path), nom: S(f.nom) || "Devis.pdf" } : undefined,
    notes: S(o.notes) || undefined,
  };
}

export function lireDevisOperation(v: unknown): DevisOperation {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const consultations = Array.isArray(o.consultations)
    ? o.consultations.map(lireConsultation).filter((c): c is Consultation => !!c)
    : [];
  const conclusions: DevisOperation["conclusions"] = {};
  const c = o.conclusions && typeof o.conclusions === "object" ? (o.conclusions as Record<string, unknown>) : {};
  for (const [k, x] of Object.entries(c)) {
    if (!estPoste(k) || !x || typeof x !== "object") continue;
    const t = x as Record<string, unknown>;
    if (S(t.titre) || S(t.texte)) conclusions[k] = { titre: S(t.titre) || undefined, texte: S(t.texte) || undefined };
  }
  return { consultations, conclusions };
}

/** Jours calendaires entre la demande et la réception du devis. */
export function delaiReponse(c: Pick<Consultation, "demandeLe" | "recuLe">): number | undefined {
  if (!c.demandeLe || !c.recuLe) return undefined;
  const j = Math.round((Date.parse(`${c.recuLe}T00:00:00Z`) - Date.parse(`${c.demandeLe}T00:00:00Z`)) / 86_400_000);
  return j >= 0 ? j : undefined;
}

/** Un devis chiffré : il entre dans le comparatif. */
export const chiffre = (c: Consultation) => (c.montantTtc ?? 0) > 0;

/* ------------------------------------------------------------------ */
/* Le comparatif                                                        */
/* ------------------------------------------------------------------ */

/** Ce que l'estimation de découpe prévoyait, poste par poste (ses lignes de frais). */
export function prevuDesFrais(frais: { cle: string; montant: number }[]): Partial<Record<Poste, number>> {
  const m = (...cles: string[]) => frais.filter((f) => cles.includes(f.cle)).reduce((t, f) => t + (f.montant || 0), 0);
  const r: Partial<Record<Poste, number>> = {
    geometre: m("geometre"), notaire: m("notaire"),
    diagnostiqueur: m("dtg", "dpeImmeuble", "diagnosticLot"),
    syndic: m("syndic"), commissaire: m("huissierActe"),
  };
  for (const k of Object.keys(r) as Poste[]) if (!r[k]) delete r[k];
  return r;
}

const arr2 = (n: number) => Math.round(n * 100) / 100;
/** La médiane basse : la valeur du milieu, la plus basse des deux quand le nombre est pair (Nanterre). */
const medianeBasse = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)];
const cleVolet = (c: Consultation) => S(c.volet).toLowerCase();

export type LigneComparaison = {
  poste: Poste;
  prevu?: number;
  min: number;
  mediane: number;
  max: number;
  /** Nombre de devis chiffrés. */
  n: number;
};

/**
 * Le devis le moins cher, le médian et le plus cher d'un poste. Un devis en
 * plusieurs volets (diagnostics : copropriété, appartements) se compare volet
 * par volet, puis les volets s'additionnent : le moins cher est la somme des
 * moins chers de chaque volet (Nanterre : 3 640,01 + 3 443,09 = 7 083,10).
 */
export function comparerPoste(cs: Consultation[], poste: Poste, prevu?: number): LigneComparaison | null {
  const d = cs.filter((c) => c.poste === poste && chiffre(c));
  if (!d.length) return null;
  const volets = new Map<string, number[]>();
  for (const c of d) volets.set(cleVolet(c), [...(volets.get(cleVolet(c)) ?? []), c.montantTtc!]);
  let min = 0, mediane = 0, max = 0;
  for (const xs of volets.values()) {
    min += Math.min(...xs); mediane += medianeBasse(xs); max += Math.max(...xs);
  }
  return { poste, prevu, min: arr2(min), mediane: arr2(mediane), max: arr2(max), n: d.length };
}

export type Comparatif = {
  /** Les postes qui ont au moins un devis, dans l'ordre de l'opération, et leurs lignes triées. */
  groupes: { poste: Poste; lignes: (Consultation & { delai?: number })[] }[];
  comparaison: LigneComparaison[];
  total: { prevu?: number; min: number; mediane: number; max: number };
  conclusions: { poste: Poste; titre: string; texte: string }[];
};

/**
 * Le comparatif imprimé : les devis chiffrés poste par poste (une même
 * société regroupée, la moins chère d'abord), la comparaison au budget de
 * l'estimation de découpe, et la conclusion — saisie, sinon proposée d'après
 * les devis retenus.
 */
export function comparatif(d: DevisOperation, prevu: Partial<Record<Poste, number>>): Comparatif {
  const groupes: Comparatif["groupes"] = [];
  const comparaison: LigneComparaison[] = [];
  for (const p of POSTES.filter((x) => x.devis)) {
    const cs = d.consultations.filter((c) => c.poste === p.cle && chiffre(c));
    if (!cs.length) continue;
    const totalSociete = new Map<string, number>();
    for (const c of cs) totalSociete.set(c.societe.toLowerCase(), (totalSociete.get(c.societe.toLowerCase()) ?? 0) + c.montantTtc!);
    /* Une même société d'un bloc, la moins chère d'abord ; ses volets dans l'ordre où ils ont été saisis. */
    const rang = new Map(cs.map((c, i) => [c.id, i]));
    const lignes = [...cs].sort((a, b) =>
      totalSociete.get(a.societe.toLowerCase())! - totalSociete.get(b.societe.toLowerCase())!
      || a.societe.localeCompare(b.societe, "fr") || rang.get(a.id)! - rang.get(b.id)!)
      .map((c) => ({ ...c, delai: delaiReponse(c) }));
    groupes.push({ poste: p.cle, lignes });
    comparaison.push(comparerPoste(cs, p.cle, prevu[p.cle])!);
  }
  const somme = (k: "min" | "mediane" | "max") => arr2(comparaison.reduce((t, l) => t + l[k], 0));
  const prevus = comparaison.filter((l) => l.prevu !== undefined);
  const total = {
    prevu: prevus.length ? prevus.reduce((t, l) => t + l.prevu!, 0) : undefined,
    min: somme("min"), mediane: somme("mediane"), max: somme("max"),
  };
  const conclusions = groupes.map(({ poste }) => {
    const saisie = d.conclusions[poste];
    const prop = conclusionProposee(d.consultations, poste, prevu[poste]);
    return { poste, titre: saisie?.titre || prop.titre, texte: saisie?.texte || prop.texte };
  });
  return { groupes, comparaison, total, conclusions };
}

const eur = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).replace(/\u202f/g, " ")} €`;
const joindre = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} ou ${xs[xs.length - 1]}`);

/** La conclusion proposée pour un poste : les devis retenus (ou à valider), sinon le mieux-disant. */
export function conclusionProposee(cs: Consultation[], poste: Poste, prevu?: number): { titre: string; texte: string } {
  const d = cs.filter((c) => c.poste === poste && chiffre(c));
  if (!d.length) return { titre: "", texte: "" };
  const parSociete = new Map<string, { nom: string; total: number; statuts: Set<StatutConsultation> }>();
  for (const c of d) {
    const k = c.societe.toLowerCase();
    const x = parSociete.get(k) ?? { nom: c.societe, total: 0, statuts: new Set<StatutConsultation>() };
    x.total += c.montantTtc!; x.statuts.add(c.statut);
    parSociete.set(k, x);
  }
  const societes = [...parSociete.values()].sort((a, b) => a.total - b.total);
  const choisies = societes.filter((s) => s.statuts.has("retenu"));
  const aValider = societes.filter((s) => s.statuts.has("a_valider"));
  const cible = choisies.length ? choisies : aValider.length ? aValider : [societes[0]];
  const titre = joindre(cible.map((s) => s.nom));
  const ecart = prevu ? cible[0].total - prevu : undefined;
  const budget = ecart === undefined ? "" : ecart < 0
    ? `, ${eur(arr2(-ecart))} sous le budget prévu`
    : ecart > 0 ? `, ${eur(arr2(ecart))} au-dessus du budget prévu` : ", au budget prévu";
  const texte = choisies.length
    ? `${choisies.length > 1 ? "Retenus" : "Retenu"} : ${eur(arr2(cible[0].total))} TTC${choisies.length > 1 ? " pour le moins cher" : ""}${budget}.`
    : aValider.length
      ? `À valider avant de confirmer : ${eur(arr2(cible[0].total))} TTC${budget}.`
      : societes.length === 1
        ? `Un seul devis : ${eur(arr2(cible[0].total))} TTC${budget}.`
        : `Le mieux-disant sur ${societes.length} offres : ${eur(arr2(cible[0].total))} TTC${budget}.`;
  return { titre, texte };
}

/* ------------------------------------------------------------------ */
/* L'avancement des consultations                                       */
/* ------------------------------------------------------------------ */

export type ResumeDevis = { recus: number; demandes: number; retenus: Poste[]; postesAvecDevis: number; texte: string };

export function resumeDevis(d: DevisOperation): ResumeDevis {
  const cs = d.consultations.filter((c) => posteDe(c.poste).devis);
  const recus = cs.filter(chiffre).length;
  const demandes = cs.filter((c) => c.statut !== "a_consulter").length;
  const retenus = [...new Set(cs.filter((c) => c.statut === "retenu").map((c) => c.poste))];
  const postesAvecDevis = new Set(cs.filter(chiffre).map((c) => c.poste)).size;
  const texte = !cs.length ? "Aucun intervenant consulté"
    : `${demandes} demande${demandes > 1 ? "s" : ""} · ${recus} devis reçu${recus > 1 ? "s" : ""}${retenus.length ? ` · ${retenus.length} poste${retenus.length > 1 ? "s" : ""} attribué${retenus.length > 1 ? "s" : ""}` : ""}`;
  return { recus, demandes, retenus, postesAvecDevis, texte };
}

/**
 * Les intervenants déjà consultés sur les autres opérations (l'annuaire qui
 * grandit à chaque opération) : un par société et par poste, avec son dernier
 * devis et la ville de l'opération. `operations` : la ville et les
 * consultations de chaque fiche.
 */
export type IntervenantConnu = {
  poste: Poste; societe: string; email?: string; tel?: string; note?: number; avis?: number; marque?: string;
  devis: { ville: string; montantTtc: number; le?: string; retenu: boolean; prestations?: string }[];
};

export function annuaire(operations: { ville: string; consultations: Consultation[] }[]): IntervenantConnu[] {
  const m = new Map<string, IntervenantConnu>();
  for (const op of operations) {
    for (const c of op.consultations) {
      if (!c.societe) continue;
      const k = `${c.poste}|${c.societe.toLowerCase()}`;
      const x = m.get(k) ?? { poste: c.poste, societe: c.societe, devis: [] };
      x.email = x.email ?? c.email; x.tel = x.tel ?? c.tel;
      x.note = c.note ?? x.note; x.avis = c.avis ?? x.avis; x.marque = x.marque ?? c.marque;
      if (chiffre(c)) x.devis.push({ ville: op.ville, montantTtc: c.montantTtc!, le: c.recuLe, retenu: c.statut === "retenu", prestations: c.prestations });
      m.set(k, x);
    }
  }
  return [...m.values()]
    .map((x) => ({ ...x, devis: x.devis.sort((a, b) => S(b.le).localeCompare(S(a.le))) }))
    .sort((a, b) => a.societe.localeCompare(b.societe, "fr"));
}

/** Les recherches gratuites pour trouver un intervenant près de l'immeuble (MAV, 04/12 : pas d'API payante). */
export function liensRecherche(poste: Poste, ville: string, cp?: string): { libelle: string; url: string }[] {
  const q = `${posteDe(poste).recherche} ${[ville, cp].filter(Boolean).join(" ")}`.trim();
  return [
    { libelle: "Google Maps", url: `https://www.google.com/maps/search/${encodeURIComponent(q)}` },
    { libelle: "Google", url: `https://www.google.com/search?q=${encodeURIComponent(q)}` },
  ];
}
