"use client";

/**
 * Les surfaces par niveau d'un local commercial, saisies à l'état locatif
 * (MAV, 14/12 : « il faut que je mette quelque part la surface pondérée […]
 * peut-être dans l'état locatif quand je mets les différents étages »).
 *
 * Sous le tableau des lots, un bloc par ligne « Commerce » : un niveau par
 * ligne (niveau, ce qu'on y fait, vente ou réserve, relié au rez-de-chaussée,
 * surface), le coefficient proposé en gris (`coefPropose`), qu'on peut
 * retaper, et la surface pondérée qui se calcule. La saisie vit dans la ligne
 * du lot (`niveaux`, en JSON) et part avec le bouton Enregistrer du tableau.
 */
import {
  coefPropose, surfacePonderee, totauxPonderation, LIBELLE_NIVEAU, NIVEAUX, USAGES,
  type NiveauLot,
} from "@/lib/bo/ponderation";

const lire = (json: string): NiveauLot[] => {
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

/** La ligne d'un niveau ; la saisie garde le texte tapé tant qu'il n'est pas un nombre. */
function LigneNiveau({ n, onChange, onRetirer }: {
  n: NiveauLot; onChange: (p: Partial<NiveauLot>) => void; onRetirer: () => void;
}) {
  const prop = coefPropose(n);
  const pond = surfacePonderee(n);
  return (
    <tr>
      <td>
        <select className="min" aria-label="Niveau" value={n.niveau ?? ""} onChange={(e) => onChange({ niveau: e.target.value || undefined })}>
          <option value="" />{[...NIVEAUX].reverse().map((x) => <option key={x} value={x}>{x} · {LIBELLE_NIVEAU[x]}</option>)}
        </select>
      </td>
      <td><input className="min" aria-label="Utilisation" placeholder="Boutique, salle, réserve…" value={n.utilisation ?? ""}
        onChange={(e) => onChange({ utilisation: e.target.value || undefined })} /></td>
      <td>
        <select className="min" aria-label="Usage" value={n.usage ?? ""} onChange={(e) => onChange({ usage: e.target.value || undefined })}>
          <option value="" />{Object.entries(USAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </td>
      <td className="c"><input type="checkbox" aria-label="Relié au rez-de-chaussée" title="Relié au rez-de-chaussée par un escalier intérieur"
        checked={n.relie === true} onChange={(e) => onChange({ relie: e.target.checked || undefined })} /></td>
      <td><input className="min n" aria-label="Surface en m²" inputMode="decimal" defaultValue={n.surface !== undefined ? String(n.surface).replace(".", ",") : ""}
        onChange={(e) => onChange({ surface: nombre(e.target.value) })} /></td>
      <td title={prop?.raison}><input className="min n" aria-label="Pondération en %" inputMode="decimal"
        placeholder={prop ? `${prop.coef} %` : "%"} defaultValue={n.ponderation !== undefined ? String(n.ponderation) : ""}
        onChange={(e) => onChange({ ponderation: nombre(e.target.value) })} /></td>
      <td className="np-calc">{pond !== undefined ? `${m2(pond)} m²` : "—"}</td>
      <td><button type="button" className="lc-x" title="Retirer ce niveau" aria-label="Retirer ce niveau" onClick={onRetirer}>✕</button></td>
    </tr>
  );
}

export function SurfacesParNiveau({ lignes, onChange }: {
  /** Les lignes « Commerce » de l'état locatif : identifiant, libellé, niveaux en JSON. */
  lignes: { id: string; libelle: string; niveaux: string }[];
  onChange: (id: string, niveaux: string) => void;
}) {
  if (!lignes.length) return null;
  return (
    <div className="np">
      {lignes.map((l) => {
        const niveaux = lire(l.niveaux);
        const poser = (n: NiveauLot[]) => onChange(l.id, n.length ? JSON.stringify(n) : "");
        const tp = totauxPonderation(niveaux);
        return (
          <div key={l.id} className="np-bloc">
            <div className="np-tete">
              <b>Surfaces par niveau — {l.libelle}</b>
              <span>
                {tp ? <>Surface totale <b>{m2(tp.surface)} m²</b>
                  {tp.ponderee !== undefined ? <> · surface pondérée <b>{m2(tp.ponderee, 1)} m²</b> ({tp.coefMoyen} %)</> : <> · pondérée : il manque le niveau d&apos;une ligne</>}</>
                  : "Saisissez chaque niveau pour obtenir la surface pondérée du dossier."}
              </span>
            </div>
            {niveaux.length > 0 && (
              <div className="np-w">
                <table className="np-tab">
                  <thead><tr><th>Niveau</th><th>Utilisation</th><th>Usage</th><th className="c">Relié</th><th>Surface m²</th><th>Pondération</th><th>Pondérée</th><th /></tr></thead>
                  <tbody>
                    {niveaux.map((n, i) => (
                      <LigneNiveau key={`${l.id}-${i}-${niveaux.length}`} n={n}
                        onChange={(p) => poser(niveaux.map((x, j) => (j === i ? { ...x, ...p } : x)))}
                        onRetirer={() => poser(niveaux.filter((_, j) => j !== i))} />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <button type="button" className="fadd" onClick={() => poser([...niveaux, { niveau: niveaux.length ? undefined : "RDC", usage: niveaux.length ? undefined : "vente" }])}>
              + Ajouter un niveau
            </button>
            <p className="mhint">
              La pondération proposée (en gris) suit les usages des baux commerciaux : rez-de-chaussée 100 %, sous-sol de réserve 20 %,
              sous-sol de vente relié 35 %, étage de vente relié 50 %… Tapez un autre chiffre pour la remplacer. Le dossier imprime la surface
              totale et la pondérée, et le détail niveau par niveau. Pensez à enregistrer.
            </p>
          </div>
        );
      })}
    </div>
  );
}
