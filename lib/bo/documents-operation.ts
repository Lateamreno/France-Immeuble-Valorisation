/**
 * Le récapitulatif des documents d'une opération de découpe (lot C — MAV,
 * 19/12 : « un menu de recap comme ça c'est top »). Une ligne par pièce du
 * dossier, dans l'ordre où l'opération les produit : ce qui est fait (au
 * coffre), ce qui est à faire dans le BO, ce qui n'est pas encore dans le BO.
 *
 * Les pièces faites par le BO se reconnaissent à leur marque `decoupe` sur
 * `bo_app_document` ; celles des intervenants (règlement de copropriété, DTG,
 * diagnostics) à leur nom de fichier, comme le rappel du règlement de la
 * scission. Pur et testé.
 */

const S = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

export type PieceOperation = {
  cle: string;
  titre: string;
  /** « fait » : au moins un document ; « a_faire » : le BO sait le faire ; « a_venir » : pas encore dans le BO ; « attendu » : vient d'un intervenant. */
  etat: "fait" | "a_faire" | "a_venir" | "attendu";
  detail: string;
  docs: { id: string; nom: string; path: string; le: string }[];
  /** Où le faire dans la fiche, quand le BO sait le faire. */
  ecran?: "estimations" | "decoupe-documents" | "decoupe-locataires" | "decoupe-prestataires" | "mandats" | "mandat-lots";
  /** Le mandat par lots déjà créé : sa page s'ouvre d'un clic. */
  mandat?: { id: string; numero: string };
};

type Doc = Record<string, unknown>;

const versDoc = (d: Doc) => ({
  id: S(d._id), nom: S(d.file_name) || S(d.name) || "Document", path: S(d.path), le: S(d["Created Date"]),
});
const recents = (ds: Doc[]) => [...ds].sort((a, b) => S(b["Created Date"]).localeCompare(S(a["Created Date"])));

const parNom = (docs: Doc[], re: RegExp) =>
  recents(docs.filter((d) => !d.decoupe && re.test(`${S(d.name)} ${S(d.file_name)}`)));

export function piecesOperation(
  documents: Doc[],
  mandats: Doc[],
  occupes: number,
  /** Le résumé des offres aux locataires (`resumeOffres`), quand on l'a. */
  offres?: { aFaire: number; total: number; texte: string },
  /** Le résumé des consultations des intervenants (`resumeDevis`), quand on l'a. */
  devis?: { recus: number; texte: string },
): PieceOperation[] {
  const marques = (q: string) => recents(documents.filter((d) => d.decoupe === q));
  const fait = (ds: Doc[]) => (ds.length ? "fait" as const : undefined);
  const pieces: PieceOperation[] = [];

  const est = marques("estimation");
  pieces.push({ cle: "estimation", titre: "Estimation de découpe", etat: fait(est) ?? "a_faire", ecran: "estimations",
    detail: est.length ? `${est.length} version${est.length > 1 ? "s" : ""}` : "Bloc contre découpe, frais, formules, bilan", docs: est.map(versDoc) });
  const grille = marques("grille");
  pieces.push({ cle: "grille", titre: "Grille de prix", etat: fait(grille) ?? "a_faire", ecran: "estimations",
    detail: grille.length ? "Avec l'estimation de découpe" : "Fabriquée avec l'estimation de découpe", docs: grille.map(versDoc) });
  const contrat = marques("contrat");
  pieces.push({ cle: "contrat", titre: "Contrat de mission de structuration", etat: fait(contrat) ?? "a_faire", ecran: "decoupe-documents",
    detail: contrat.length ? "Projet à faire signer" : "Honoraires de montage, frais, échéancier", docs: contrat.map(versDoc) });

  /* Le mandat par lots : un mandat du registre qui porte `par_lots` (lot C).
     Fait une fois signé ; créé mais pas signé, il reste à faire. */
  const parLots = recents(mandats.filter((m) => m.par_lots === true && !/annul/i.test(S(m.Statut))));
  const ml = parLots[0];
  const signe = !!ml && (!!S(ml.date_signature) || /en cours|vendu/i.test(S(ml.Statut)));
  const pdfs = ml ? recents(documents.filter((d) => S(d.MANDAT) === S(ml._id))) : [];
  pieces.push({
    cle: "mandat", titre: "Mandat exclusif de vente par lots",
    etat: signe ? "fait" : "a_faire", ecran: "mandat-lots",
    mandat: ml ? { id: S(ml._id), numero: S(ml.numero) } : undefined,
    detail: !ml ? "Un seul mandat pour tous les lots, aux prix de la grille de l'opération"
      : signe ? `Mandat n° ${S(ml.numero) || "—"} signé`
      : `Mandat ${S(ml.numero) ? `n° ${S(ml.numero)}` : "sans numéro"} créé — ${S(ml.Statut) || "en rédaction"}, à faire signer`,
    docs: pdfs.map(versDoc),
  });

  const courriers = marques("courriers");
  pieces.push({ cle: "courriers", titre: "Courriers d'information aux locataires", etat: occupes === 0 ? "a_venir" : fait(courriers) ?? "a_faire", ecran: "decoupe-locataires",
    detail: occupes === 0 ? "Aucun lot occupé" : `${occupes} lot${occupes > 1 ? "s" : ""} occupé${occupes > 1 ? "s" : ""}`, docs: courriers.map(versDoc) });

  /* Le comparatif des devis : fait une fois fabriqué ; à faire dès qu'un devis est reçu. */
  const comparatif = marques("comparatif");
  pieces.push({
    cle: "devis", titre: "Comparatif des devis des intervenants", ecran: "decoupe-prestataires",
    etat: fait(comparatif) ?? "a_faire",
    detail: devis?.texte ?? "Géomètre, notaire, diagnostics, syndic, commissaire de justice",
    docs: comparatif.map(versDoc),
  });

  const ext = (cle: string, titre: string, re: RegExp, quoi: string) => {
    const ds = parNom(documents, re);
    pieces.push({ cle, titre, etat: ds.length ? "fait" : "attendu", detail: ds.length ? "Au coffre" : `À déposer au coffre (${quoi})`, docs: ds.map(versDoc) });
  };
  ext("dtg", "Diagnostic technique global (DTG)", /\bDTG\b|diagnostic technique global/i, "diagnostiqueur");
  ext("diagnostics", "Diagnostics des lots et DPE collectif", /diagnostic(?!.*technique global)|\bDPE\b|amiante|plomb|\bERP\b|\bDDT\b/i, "diagnostiqueur");
  ext("edd", "État descriptif de division et règlement de copropriété", /r[èe]glement.{0,6}copro|\bEDD\b|[ée]tat descriptif/i, "géomètre et notaire");

  const offresPdf = marques("offre");
  pieces.push(!offres || offres.total === 0
    ? { cle: "offre", titre: "Offres de vente aux locataires", etat: "a_venir", detail: "Aucun lot occupé ne donne de droit au locataire", docs: offresPdf.map(versDoc) }
    : { cle: "offre", titre: "Offres de vente aux locataires", etat: offres.aFaire === 0 ? "fait" : "a_faire", ecran: "decoupe-locataires",
        detail: offres.texte, docs: offresPdf.map(versDoc) });
  return pieces;
}
