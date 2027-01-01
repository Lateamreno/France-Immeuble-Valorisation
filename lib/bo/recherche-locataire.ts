/**
 * Retrouver la société locataire d'un local par son nom, son enseigne ou son
 * SIREN (MAV, 11/12 : « la société se cherche par nom ou SIREN avec
 * propositions, comme les sociétés de la fiche client »). Pur et testé : la
 * lecture de la réponse de l'annuaire des entreprises (API Recherche
 * d'entreprises, ouverte) et le classement — l'établissement à l'adresse du
 * bien d'abord, les établissements ouverts avant les fermés.
 */

export type LocataireTrouve = {
  siren: string;
  /** Raison sociale. */
  nom: string;
  /** Enseigne de l'établissement retenu, s'il en a une. */
  enseigne?: string;
  /** Code NAF de la société (« 56.10A »). */
  naf?: string;
  /** Adresse de l'établissement retenu : celui du bien s'il existe, sinon le siège. */
  adresse?: string;
  /** L'établissement retenu est à l'adresse (la rue) du bien. */
  aLAdresse: boolean;
  /** La société et l'établissement sont en activité. */
  ouvert: boolean;
};

type Etab = { adresse?: string; code_postal?: string; liste_enseignes?: string[] | null; nom_commercial?: string | null; etat_administratif?: string };
type Resultat = {
  siren?: string; nom_complet?: string; nom_raison_sociale?: string; activite_principale?: string;
  etat_administratif?: string; siege?: Etab; matching_etablissements?: Etab[];
};

const simple = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const TYPES_VOIE = /^(rue|avenue|av|boulevard|bd|place|pl|quai|allee|impasse|imp|chemin|che|cours|route|rte|passage|square|villa|cite|faubourg|fbg)\s+/;

/** Le nom de la rue sans son type (« Rue Damrémont » → « damremont »), pour la reconnaître dans une adresse. */
export function cleRue(rue: string): string {
  return simple(rue).replace(TYPES_VOIE, "").replace(/^(de la|de l|du|des|de|d)\s+/, "");
}

const surLaRue = (adresse: string | undefined, rue: string) => !!rue && !!adresse && simple(adresse).includes(rue);

/** Les sociétés trouvées, chacune avec l'établissement qui compte pour ce bien. */
export function lireLocataires(results: unknown, bien: { rue?: string }): LocataireTrouve[] {
  if (!Array.isArray(results)) return [];
  const rue = bien.rue ? cleRue(bien.rue) : "";
  const vus = new Set<string>();
  const sortie: LocataireTrouve[] = [];
  for (const brut of results as Resultat[]) {
    const siren = String(brut?.siren ?? "");
    if (!/^\d{9}$/.test(siren) || vus.has(siren)) continue;
    vus.add(siren);
    const etabs = [...(brut.matching_etablissements ?? [])];
    /* L'établissement du bien s'il y en a un, ouvert de préférence ; sinon un
       établissement de la recherche (ouvert d'abord) ; sinon le siège. */
    const ici = etabs.filter((e) => surLaRue(e.adresse, rue));
    const e = ici.find((x) => x.etat_administratif === "A") ?? ici[0]
      ?? etabs.find((x) => x.etat_administratif === "A") ?? etabs[0] ?? brut.siege;
    const nom = (brut.nom_raison_sociale || brut.nom_complet || "").trim();
    if (!nom) continue;
    const enseigne = (e?.liste_enseignes?.find(Boolean) ?? e?.nom_commercial ?? "")?.trim() || undefined;
    sortie.push({
      siren, nom, enseigne: enseigne && simple(enseigne) !== simple(nom) ? enseigne : undefined,
      naf: brut.activite_principale || undefined,
      adresse: e?.adresse || undefined,
      aLAdresse: surLaRue(e?.adresse, rue),
      ouvert: brut.etat_administratif === "A" && (e?.etat_administratif ?? "A") === "A",
    });
  }
  /* Tri stable : l'ordre de pertinence de l'annuaire reste dans chaque groupe. */
  const rang = (x: LocataireTrouve) => (x.aLAdresse ? 0 : 2) + (x.ouvert ? 0 : 1);
  return sortie.map((x, i) => ({ x, i })).sort((a, b) => rang(a.x) - rang(b.x) || a.i - b.i).map(({ x }) => x);
}
