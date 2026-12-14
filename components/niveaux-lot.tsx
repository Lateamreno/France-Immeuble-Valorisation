"use client";

/**
 * La composition d'un lot, en cascade sous sa ligne de l'état locatif (MAV,
 * 14/12/26 : « 1 lot c'est un bail et je rajoute de quoi il est composé »).
 *
 * Une ligne de l'état locatif = un bail. Sa composition dit ce qu'il loue :
 * la salle, le sous-sol, une cave ou un parking compris dans le même bail —
 * sans destination (celle du lot suffit). Chaque partie a sa surface et son
 * coefficient, proposé en gris (`coefPropose`, usages des baux commerciaux,
 * 100 % sans niveau) et que l'agent retape. Le lot prend la somme des
 * surfaces (au sol : la surface totale) et la somme pondérée (la case Carrez
 * devient la pondérée). La saisie vit dans la ligne (`niveaux`, en JSON) et
 * part avec le bouton Enregistrer du tableau.
 */
import {
  coefPropose, surfacePonderee, surfacesDuLot, LIBELLE_NIVEAU, NIVEAUX, USAGES,
  type NiveauLot,
} from "@/lib/bo/ponderation";

export const lireComposition = (json: string): NiveauLot[] => {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const nombre = (s: string) => {
  const v = Number(s.replace(/\s/g, "").replace(",", "."));
  return s.trim() && Number.isFinite(v) ? v : undefined;
};
const m2 = (v: number, d = 2) => v.toLocaleString("fr-FR", { maximumFractionDigits: d });

/** Une partie du lot ; la saisie garde le texte tapé tant qu'il n'est pas un nombre. */
function Partie({ n, onChange, onRetirer }: {
  n: NiveauLot; onChange: (p: Partial<NiveauLot>) => void; onRetirer: () => void;
}) {
  const prop = coefPropose(n);
  const pond = surfacePonderee(n);
  return (
    <tr>
      <td><input className="min" aria-label="Désignation" placeholder="Salle, sous-sol, cave n° 12, parking…" value={n.utilisation ?? ""}
        onChange={(e) => onChange({ utilisation: e.target.value || undefined })} /></td>
      <td>
        <select className="min" aria-label="Niveau" value={n.niveau ?? ""} onChange={(e) => onChange({ niveau: e.target.value || undefined })}>
          <option value="" />{[...NIVEAUX].reverse().map((x) => <option key={x} value={x}>{x} · {LIBELLE_NIVEAU[x]}</option>)}
        </select>
      </td>
      <td>
        <select className="min" aria-label="Usage" value={n.usage ?? ""} onChange={(e) => onChange({ usage: e.target.value || undefined })}>
          <option value="" />{Object.entries(USAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </td>
      <td className="c"><input type="checkbox" aria-label="Relié au rez-de-chaussée" title="Relié au rez-de-chaussée par un escalier intérieur"
        checked={n.relie === true} onChange={(e) => onChange({ relie: e.target.checked || undefined })} /></td>
      <td><input className="min n" aria-label="Surface en m²" inputMode="decimal" defaultValue={n.surface !== undefined ? String(n.surface).replace(".", ",") : ""}
        onChange={(e) => onChange({ surface: nombre(e.target.value) })} /></td>
      <td title={prop?.raison ?? "Sans niveau : 100 %"}><input className="min n" aria-label="Coefficient en %" inputMode="decimal"
        placeholder={`${prop?.coef ?? 100} %`} defaultValue={n.ponderation !== undefined ? String(n.ponderation) : ""}
        onChange={(e) => onChange({ ponderation: nombre(e.target.value) })} /></td>
      <td className="np-calc">{pond !== undefined ? `${m2(pond)} m²` : "—"}</td>
      <td><button type="button" className="lc-x" title="Retirer cette partie" aria-label="Retirer cette partie" onClick={onRetirer}>✕</button></td>
    </tr>
  );
}

export function CompositionLot({ niveaux, onChange, onFermer }: {
  /** La composition en JSON, telle que la ligne la porte. */
  niveaux: string;
  onChange: (niveaux: string) => void;
  /** Replie la cascade (rien n'est effacé). */
  onFermer: () => void;
}) {
  const parties = lireComposition(niveaux);
  const poser = (n: NiveauLot[]) => onChange(n.length ? JSON.stringify(n) : "");
  const s = surfacesDuLot(parties);
  return (
    <div className="lcompo">
      <div className="lcompo-t">
        <b>Composition de ce lot</b>
        <span>
          {s ? <>Surface totale <b>{m2(s.totale)} m²</b> (au sol) · pondérée <b>{m2(s.ponderee)} m²</b> (Carrez)</>
            : "Une ligne par partie louée avec ce bail : salle, sous-sol, cave ou parking compris."}
        </span>
        <button type="button" className="lcompo-f" onClick={onFermer}>Replier</button>
      </div>
      {parties.length > 0 && (
        <div className="np-w">
          <table className="np-tab">
            <thead><tr><th>Désignation</th><th>Niveau</th><th>Usage</th><th className="c">Relié</th><th>Surface m²</th><th>Coef.</th><th>Pondérée</th><th /></tr></thead>
            <tbody>
              {parties.map((n, i) => (
                <Partie key={`${i}-${parties.length}`} n={n}
                  onChange={(p) => poser(parties.map((x, j) => (j === i ? { ...x, ...p } : x)))}
                  onRetirer={() => poser(parties.filter((_, j) => j !== i))} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="lcompo-b">
        <button type="button" className="fadd" onClick={() => poser([...parties, {}])}>+ Ajouter une partie</button>
        <span className="mhint">
          Coefficient proposé en gris (rez-de-chaussée 100 %, sous-sol de réserve 20 %, sous-sol de vente relié 35 %, étage de vente relié 50 %…, 100 % sans niveau) :
          tapez-en un autre pour le remplacer. Un parking loué par un autre bail est une autre ligne de l&apos;état locatif. Pensez à enregistrer.
        </span>
      </div>
    </div>
  );
}

/** Ce que la composition impose au lot, ou `null` s'il n'en a pas. */
export const surfacesComposees = (niveaux: string) => surfacesDuLot(lireComposition(niveaux));
