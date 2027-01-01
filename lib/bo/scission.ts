/**
 * Scinder un immeuble en lots à vendre (CLAUDE.md §7.11, étape 2 — MAV, 20/11 :
 * « un bouton sur chaque lot de l'état locatif pour me demander si je veux
 * déclencher le lot à part, et un bouton pour tout déclencher »).
 *
 * Le principe : **une fiche = une chose à vendre.** Un lot mis en vente devient
 * une fiche comme les autres (`bo_immeuble`), rattachée à son immeuble par
 * `lot_de`. Elle reçoit sa propre ligne d'état locatif (copie du lot, de son
 * bail, de son locataire) : propositions, visites, offres, dossier et suivi de
 * la vente marchent alors sans rien changer.
 *
 * Ce fichier est pur : quelles unités se vendent, comment on les nomme, ce que
 * porte la fiche créée. `scission-actions.ts` écrit.
 */

type Doc = Record<string, unknown>;

const S = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const N = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/** Les destinations qui ne se vendent pas seules d'ordinaire, mais le peuvent. */
const ANNEXES = new Set(["cave", "parking", "annexe"]);
export const estAnnexe = (lot: Doc) => ANNEXES.has(S(lot.Destination).toLowerCase());

/** Une chose à vendre : un lot, et les caves ou parkings qui se vendent avec lui. */
export type Unite = {
  /** L'identifiant du lot principal : c'est lui qui désigne l'unité. */
  id: string;
  principal: Doc;
  annexes: Doc[];
  /** Tous les lots de l'unité, le principal d'abord. */
  lotIds: string[];
  libelle: string;
  /** Le prix honoraires inclus : celui du mandat par lots signé quand la grille
   *  porte ce lot, sinon la somme des prix retenus si tous les lots en ont un… */
  prixHai?: number;
  /** D'où vient le prix : la grille du mandat par lots, ou les prix retenus. */
  source?: "mandat" | "retenus";
  /** La ligne du mandat par lots qui donne le prix : son numéro et ses annexes. */
  mandat?: { numero: string; annexes: string[] };
  /** Le mandat et l'état locatif ne comptent pas les mêmes annexes avec ce lot. */
  ecartAnnexes?: string;
  /** …sinon ceux qui manquent, pour le dire. */
  sansPrix: string[];
  surface?: number;
  /** Loyer mensuel de l'unité. */
  loyer?: number;
  loue: boolean;
};

const etage = (v: unknown): string => {
  const s = S(v);
  if (!s) return "";
  if (/^(0|rdc|rez)/i.test(s)) return "rez-de-chaussée";
  if (/^-?\d+$/.test(s)) {
    const n = Number(s);
    return n < 0 ? `sous-sol ${-n}` : n === 1 ? "1er étage" : `${n}e étage`;
  }
  return s;
};

const m2 = (n?: number) => (n ? `${String(Math.round(n * 10) / 10).replace(".", ",")} m²` : "");

/** « Lot 3 — T2, 2e étage, 34 m² » : de quoi reconnaître un lot parmi dix à la même adresse. */
export function libelleLot(lot: Doc): string {
  const tete = S(lot.numero) ? `Lot ${S(lot.numero)}` : "Lot";
  const nature = S(lot.Type_lot) || S(lot.Destination);
  const surface = N(lot.surface_carrez) || N(lot.surface_sol);
  const suite = [nature, etage(lot.etage), m2(surface)].filter(Boolean).join(", ");
  return suite ? `${tete} — ${suite}` : tete;
}

const nomAnnexe = (lot: Doc) => {
  const d = S(lot.Destination).toLowerCase();
  return `${d === "parking" ? "parking" : d === "cave" ? "cave" : "annexe"}${S(lot.numero) ? ` ${S(lot.numero)}` : ""}`;
};

/** Une ligne de la grille du mandat par lots, ce que la scission en lit. */
export type LigneGrilleLot = { numero: string; hai: number; annexes?: string[] };

/**
 * Les numéros sous lesquels un lot peut figurer à la grille du mandat par
 * lots : ses lots de copropriété (« N° copro » de l'état locatif, le numéro
 * de l'EDD) d'abord, puis son numéro à l'état locatif. Nanterre (MAV, 24/12) :
 * les commerces sont les lots 10 et 11 de l'état locatif, 101 et 102 au
 * mandat n° 2106.
 */
export function numerosAuMandat(lot: Doc): string[] {
  const copro = S(lot.lots_copro).split(/[,;/\s]+/).map((x) => x.trim()).filter(Boolean);
  return [...new Set([...copro, S(lot.numero)].filter(Boolean))];
}

/** La ligne du mandat par lots qui porte ce lot, s'il y en a une avec un prix. */
export function ligneDuMandat<T extends { numero: string }>(lot: Doc, grille: T[]): T | undefined {
  for (const n of numerosAuMandat(lot)) {
    const g = grille.find((x) => S(x.numero) === n);
    if (g) return g;
  }
  return undefined;
}

/**
 * Les unités de vente d'un état locatif. Une cave ou un parking rattaché à un
 * lot (`vente_avec`) se vend avec lui ; non rattaché, il se vend seul (« seul
 * par défaut », MAV 15/11). Un rattachement vers un lot disparu est ignoré.
 *
 * Le prix : la grille du mandat par lots (lot C, 21/12) fait foi quand elle
 * porte le numéro du lot principal — c'est le prix signé, annexes comprises ;
 * à défaut, les prix retenus de la vue Valeurs.
 */
export function unitesDeVente(lots: Doc[], grille: LigneGrilleLot[] = []): Unite[] {
  const parId = new Map(lots.map((l) => [S(l._id), l]));
  /* « Vendu avec » (vue Copropriété), sinon, pour une cave ou un parking,
     « Rattaché à un lot » — la règle de l'estimation de découpe (24/12). */
  const cibleDe = (l: Doc) => S(l.vente_avec) || (estAnnexe(l) ? S(l.lot_rattache) : "");
  const rattache = (l: Doc) => {
    const cible = cibleDe(l);
    return cible && cible !== S(l._id) && parId.has(cible) && !cibleDe(parId.get(cible)!) ? cible : "";
  };
  return lots.filter((l) => !rattache(l)).map((principal) => {
    const id = S(principal._id);
    const annexes = lots.filter((l) => rattache(l) === id);
    const tous = [principal, ...annexes];
    const sansPrix = tous.filter((l) => !(N(l.prix_retenu) && N(l.prix_retenu)! > 0)).map((l) => (l === principal ? libelleLot(l) : nomAnnexe(l)));
    const loyer = tous.reduce((t, l) => t + (N(l.loyer) ?? 0), 0);
    const ligne = ligneDuMandat(principal, grille);
    const signe = ligne && ligne.hai > 0 ? ligne : undefined;
    if (signe) {
      const auMandat = signe.annexes ?? [];
      const ecart = signe.annexes && auMandat.length !== annexes.length
        ? `Au mandat, le lot ${signe.numero} se vend ${auMandat.length ? `avec ${auMandat.join(", ")}` : "sans annexe"} ; à l'état locatif, ${annexes.length ? `avec ${annexes.map(nomAnnexe).join(", ")}` : "aucune annexe ne lui est rattachée"}. Le prix signé les comprend : rattacher les mêmes annexes avant de scinder.`
        : undefined;
      return {
        mandat: { numero: signe.numero, annexes: auMandat },
        ...(ecart ? { ecartAnnexes: ecart } : {}),
        id, principal, annexes,
        lotIds: tous.map((l) => S(l._id)),
        libelle: annexes.length ? `${libelleLot(principal)} + ${annexes.map(nomAnnexe).join(", ")}` : libelleLot(principal),
        prixHai: signe.hai, source: "mandat" as const, sansPrix: [],
        surface: N(principal.surface_carrez) || N(principal.surface_sol),
        loyer: loyer > 0 ? loyer : undefined,
        loue: tous.some((l) => (N(l.loyer) ?? 0) > 0),
      };
    }
    return {
      id,
      principal,
      annexes,
      lotIds: tous.map((l) => S(l._id)),
      libelle: annexes.length ? `${libelleLot(principal)} + ${annexes.map(nomAnnexe).join(", ")}` : libelleLot(principal),
      prixHai: sansPrix.length ? undefined : tous.reduce((t, l) => t + (N(l.prix_retenu) ?? 0), 0),
      source: sansPrix.length ? undefined : "retenus" as const,
      sansPrix,
      surface: N(principal.surface_carrez) || N(principal.surface_sol),
      loyer: loyer > 0 ? loyer : undefined,
      loue: tous.some((l) => (N(l.loyer) ?? 0) > 0),
    };
  });
}

/**
 * La grille du mandat par lots de l'immeuble (lot C, 21/12), s'il y en a un :
 * le signé le plus récent d'abord, sinon le plus récent non annulé. Son taux
 * d'honoraires sert à ventiler les prix des fiches.
 */
export function grilleDesMandats(mandats: Doc[]): { lignes: LigneGrilleLot[]; taux?: number } | null {
  const parLots = mandats.filter((m) => m.par_lots === true && Array.isArray(m.grille_lots) && S(m.Statut) !== "Annulé");
  if (!parLots.length) return null;
  const signe = (m: Doc) => !!(m.date_signature || m.pdf_signed);
  const m = [...parLots].sort((a, b) => Number(signe(b)) - Number(signe(a))
    || S(b.date_effet ?? b["Created Date"]).localeCompare(S(a.date_effet ?? a["Created Date"])))[0];
  const lignes = (m.grille_lots as unknown[])
    .filter((x): x is Doc => !!x && typeof x === "object")
    .map((x) => ({ numero: S(x.numero), hai: N(x.hai) ?? 0, annexes: Array.isArray(x.annexes) ? (x.annexes as unknown[]).map(S).filter(Boolean) : [] }));
  const taux = Number(S(m.honos_taux).replace(",", "."));
  return { lignes, taux: taux > 0 ? taux : undefined };
}

/** Une fiche de lot déjà créée, telle que la fiche de l'immeuble la connaît. */
export type FicheLot = { id: string; libelle: string; statut: string; prixHai?: number; lotsOrigine: string[]; archivee?: boolean };

export function ficheLotDe(im: Doc): FicheLot {
  return {
    id: S(im._id),
    libelle: S(im.lot_libelle) || "Lot",
    statut: S(im.Statut),
    prixHai: N(im.prix_hai),
    lotsOrigine: Array.isArray(im.lots_origine) ? (im.lots_origine as unknown[]).map(S).filter(Boolean) : [],
    archivee: im.archived === true,
  };
}

/** La fiche qui vend déjà cette unité, s'il y en a une (par son lot principal). */
export function ficheDeLUnite(u: Unite, fiches: FicheLot[]): FicheLot | undefined {
  return fiches.find((f) => !f.archivee && f.lotsOrigine.includes(u.id));
}

/** Rang d'un statut : « 6 - Commercialisé (all) » → 6. */
export const rangStatut = (statut: unknown): number => {
  const n = Number(/^\s*(\d+)/.exec(S(statut))?.[1]);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Le statut d'une fiche de lot à sa création : celui de l'immeuble tant qu'il
 * n'est pas en vente, « 4 - OK pour vendre » au-delà. Un lot n'est jamais
 * commercialisé d'office — c'est l'agent qui le lance, lot par lot.
 */
export function statutInitial(statutImmeuble: unknown): string {
  const r = rangStatut(statutImmeuble);
  return r >= 1 && r < 4 ? S(statutImmeuble) : "4 - OK pour vendre";
}

/** Net vendeur et honoraires d'un prix honoraires inclus, au taux du mandat de l'immeuble. */
export function ventiler(hai: number, tauxHonos: number): { nv: number; honos: number } {
  const nv = Math.round(hai / (1 + tauxHonos / 100));
  return { nv, honos: hai - nv };
}

/**
 * Ce que la fiche du lot reprend de l'immeuble : où il est, à qui il est, qui
 * le suit. Pas la photo principale : le lot a ses propres photos (MAV, 18/12 :
 * « une carte par lot avec sa propre photo ») ; la première déposée sur la
 * fiche devient la sienne.
 */
const REPRIS = /^(adresse$|adresse_|emp_|PROPRIETAIRE$|source$|year_constru$|Etat$|AGENT$|photo_maps$)/;

/**
 * Le document de la fiche créée pour une unité. Le terrain et le PLU ne sont
 * pas repris (un bien en copropriété n'en renseigne pas), ni le descriptif ni
 * les prix de l'immeuble : ils parlent du bloc.
 */
export function docFicheLot(immeuble: Doc, u: Unite, tauxHonos: number, maintenant: string): Doc {
  const doc: Doc = {};
  for (const [k, v] of Object.entries(immeuble)) {
    if (REPRIS.test(k) && v !== null && v !== undefined && v !== "") doc[k] = v;
  }
  Object.assign(doc, {
    Statut: statutInitial(immeuble.Statut),
    archived: false,
    standby_Statut: "Traité",
    en_copropriete: true,
    lot_de: S(immeuble._id),
    lots_origine: u.lotIds,
    lot_libelle: u.libelle,
    "Created Date": maintenant,
    "Modified Date": maintenant,
  });
  if (u.prixHai) {
    const { nv, honos } = ventiler(u.prixHai, tauxHonos);
    Object.assign(doc, { prix_hai: u.prixHai, prix_nv: nv, prix_honos_ttc: honos });
  }
  return doc;
}

/** Les champs d'une copie qui ne se recopient pas tels quels. */
const HORS_COPIE = new Set(["_id", "Created Date", "Modified Date", "app_created", "app_modified", "Created By", "Modified By"]);

/**
 * Copie d'un document lié (lot, bail, locataire) pour la fiche du lot : même
 * contenu, rattaché à la nouvelle fiche, et les renvois vers d'autres lots ou
 * locataires traduits dans leurs copies. `origine` garde le lien vers la ligne
 * de l'immeuble.
 */
export function copiePour(
  doc: Doc, ficheId: string, maintenant: string,
  /** Anciens identifiants → nouveaux, pour les lots et les locataires copiés. */
  correspondance: Map<string, string>,
): Doc {
  const traduire = (v: unknown) => (Array.isArray(v)
    ? (v as unknown[]).map(S).map((id) => correspondance.get(id)).filter((id): id is string => !!id)
    : undefined);
  const copie: Doc = {};
  /* `site_*` : ce que le site France Immeuble sait de la ligne d'origine — la
     copie n'y a jamais été déposée. */
  for (const [k, v] of Object.entries(doc)) if (!HORS_COPIE.has(k) && !k.startsWith("site_")) copie[k] = v;
  copie.IMMEUBLE = ficheId;
  copie.origine = S(doc._id);
  copie["Created Date"] = maintenant;
  copie["Modified Date"] = maintenant;
  for (const k of ["LOTs", "LOCATAIREs", "BAUXs", "BAILs"]) {
    if (Array.isArray(doc[k])) copie[k] = traduire(doc[k]);
  }
  for (const k of ["vente_avec", "lot_rattache"]) {
    if (k in copie) copie[k] = correspondance.get(S(doc[k])) ?? null;
  }
  return copie;
}

/** Les baux et locataires d'un immeuble qui concernent ces lots. */
export const concerne = (doc: Doc, lotIds: string[]) =>
  Array.isArray(doc.LOTs) && (doc.LOTs as unknown[]).some((id) => lotIds.includes(S(id)));

/** Le règlement de copropriété est-il au coffre ? (rappel avant de scinder) */
export function reglementAuCoffre(documents: Doc[]): boolean {
  return documents.some((d) => /r[èe]glement\s+de\s+copro|état\s+descriptif\s+de\s+division|\bEDD\b/i
    .test([d.name, d.file_name].map(S).join(" ")));
}

/**
 * Ce qu'il faut savoir avant de scinder une unité. Rien ne bloque — « l'agent
 * scinde quand il veut » (MAV, 20/11) — hormis un lot qui a déjà sa fiche.
 */
export function aSavoirAvant(u: Unite): string[] {
  return u.sansPrix.length ? [`Sans prix retenu : ${u.sansPrix.join(", ")} — la fiche sera créée sans prix.`] : [];
}

/**
 * Tableau de bord : dans une colonne, les lots d'un même immeuble se suivent,
 * juste sous leur immeuble quand il est dans la colonne, sinon à la place du
 * premier d'entre eux (MAV, 20/11 : « plusieurs lots sur la même adresse »).
 * L'ordre des autres cartes ne bouge pas.
 */
export function regrouperLots<T extends { id: string; lotDe?: string; lot?: string }>(cartes: T[]): T[] {
  if (!cartes.some((c) => c.lotDe)) return cartes;
  const presents = new Set(cartes.map((c) => c.id));
  const lotsDe = new Map<string, T[]>();
  for (const c of cartes) if (c.lotDe) lotsDe.set(c.lotDe, [...(lotsDe.get(c.lotDe) ?? []), c]);
  /* Entre eux, dans l'ordre des numéros : « Lot 2 » avant « Lot 10 ». */
  for (const groupe of lotsDe.values()) {
    groupe.sort((a, b) => (a.lot ?? "").localeCompare(b.lot ?? "", "fr", { numeric: true }));
  }
  const out: T[] = [];
  const poses = new Set<string>();
  for (const c of cartes) {
    if (c.lotDe) {
      /* Un lot dont l'immeuble est dans la colonne sera posé sous lui. */
      if (presents.has(c.lotDe) || poses.has(c.lotDe)) continue;
      poses.add(c.lotDe);
      out.push(...(lotsDe.get(c.lotDe) ?? []));
    } else {
      out.push(c, ...(lotsDe.get(c.id) ?? []));
    }
  }
  return out;
}

/**
 * Une offre sur plusieurs lots (MAV, 20/11 : « on choisit les lots depuis la
 * fiche de l'immeuble, ils se réunissent en une seule fiche pour le suivi de
 * la vente »). La fiche réunie reprend l'adresse et l'agent du premier lot,
 * additionne les prix et garde la liste des lots d'origine ; son statut est le
 * plus avancé des lots réunis.
 */
export function docFicheReunie(fiches: Doc[], maintenant: string): Doc {
  const [premiere] = fiches;
  const doc: Doc = {};
  for (const [k, v] of Object.entries(premiere ?? {})) {
    if (REPRIS.test(k) && v !== null && v !== undefined && v !== "") doc[k] = v;
  }
  const somme = (k: string) => {
    const vals = fiches.map((f) => N(f[k]));
    return vals.every((v) => v !== undefined) ? vals.reduce((t, v) => t + (v ?? 0), 0) : undefined;
  };
  const rang = (s: unknown) => parseInt(S(s), 10) || 0;
  const plusAvance = [...fiches].sort((a, b) => rang(b.Statut) - rang(a.Statut))[0];
  const libelles = fiches.map((f) => S(f.lot_libelle) || "Lot");
  Object.assign(doc, {
    Statut: S(plusAvance?.Statut) || "4 - OK pour vendre",
    archived: false,
    standby_Statut: "Traité",
    en_copropriete: true,
    lot_de: S(premiere?.lot_de),
    ...(premiere?.vente_detail === true ? { vente_detail: true } : {}),
    lots_origine: [...new Set(fiches.flatMap((f) => (Array.isArray(f.lots_origine) ? (f.lots_origine as unknown[]).map(S) : [])).filter(Boolean))],
    lots_reunis: fiches.map((f) => S(f._id)),
    lot_libelle: `Lots réunis : ${libelles.join(" + ")}`,
    "Created Date": maintenant,
    "Modified Date": maintenant,
  });
  for (const k of ["prix_hai", "prix_nv", "prix_honos_ttc"]) {
    const v = somme(k);
    if (v !== undefined) doc[k] = v;
  }
  return doc;
}

/** Ce qui empêche de réunir ces fiches : rien (undefined), ou la raison. */
export function refusReunion(fiches: Doc[], immeubleId: string): string | undefined {
  if (fiches.length < 2) return "Choisissez au moins deux lots.";
  if (fiches.some((f) => S(f.lot_de) !== immeubleId)) return "Ces lots ne sont pas tous de cet immeuble.";
  if (fiches.some((f) => f.archived === true)) return "Un de ces lots est archivé ou déjà réuni.";
  if (fiches.some((f) => (parseInt(S(f.Statut), 10) || 0) >= 8)) return "Un de ces lots est déjà sous compromis ou vendu.";
  return undefined;
}
