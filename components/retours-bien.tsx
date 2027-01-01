"use client";

/* L'onglet « Retours » de la fiche (MAV, 30–31/12/26) : pourquoi les
 * acquéreurs déclinent, raison par raison, et les prix indicatifs qu'ils
 * donnent. Un clic sur une barre filtre la liste ; une raison se corrige d'un
 * clic. Le même décompte nourrira l'annexe du rapport au propriétaire. */

import { useCallback, useEffect, useMemo, useState } from "react";
import { FenetreRefus } from "@/components/refus-raisons";
import { RAISONS, decompter, raison, type CleRaison } from "@/lib/bo/raisons-refus";
import { chargerRetoursDuBien, type LigneRetour } from "@/lib/bo/refus-actions";

const dmy = (s?: string) => (s ? new Date(s).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "");
const euros = (n: number) => `${n.toLocaleString("fr-FR")} €`;

export function EcranRetours({ immeubleId }: { immeubleId: string }) {
  const [lignes, setLignes] = useState<LigneRetour[] | null>(null);
  const [filtre, setFiltre] = useState<CleRaison | null>(null);
  const [edite, setEdite] = useState<LigneRetour | null>(null);
  const charger = useCallback(() => {
    chargerRetoursDuBien(immeubleId).then(setLignes).catch(() => setLignes([]));
  }, [immeubleId]);
  useEffect(() => { charger(); }, [charger]);

  const refus = useMemo(() => (lignes ?? []).filter((l) => l.raisons.length), [lignes]);
  const d = useMemo(() => decompter(refus), [refus]);
  const prix = useMemo(() => (lignes ?? []).filter((l) => l.prixIndicatif), [lignes]);
  const vues = filtre ? refus.filter((l) => l.raisons.some((r) => r.cle === filtre)) : refus;
  const max = Math.max(1, ...Object.values(d.parCle).map((n) => n ?? 0));

  if (lignes === null) return <div className="fempty">Lecture des retours…</div>;
  if (!refus.length && !prix.length) return <div className="fempty">Aucun refus motivé ni prix indicatif sur ce bien pour l&apos;instant.</div>;

  const barre = (cle: CleRaison) => {
    const n = d.parCle[cle] ?? 0;
    if (!n) return null;
    const r = raison(cle)!;
    return (
      <button key={cle} type="button" className={`ret-bar${filtre === cle ? " on" : ""}`} onClick={() => setFiltre(filtre === cle ? null : cle)}
        title={filtre === cle ? "Montrer tous les refus" : `Ne montrer que « ${r.libelle} »`}>
        <span className="ret-bl">{r.libelle}</span>
        <span className={`ret-bv ${r.famille}`} style={{ width: `${(n / max) * 100}%` }} />
        <span className="ret-bn">{n}</span>
      </button>
    );
  };

  return (
    <div className="ret">
      <div className="ret-t">{d.total} refus motivé{d.total > 1 ? "s" : ""}, dont {d.bien} sur le bien{prix.length ? ` · ${prix.length} prix indicatif${prix.length > 1 ? "s" : ""}` : ""}</div>
      <div className="ret-haut">
        <div>
          <div className="ret-fam">Ce qui tient au bien</div>
          {RAISONS.filter((r) => r.famille === "bien").map((r) => barre(r.cle))}
          <div className="ret-fam">Ce qui tient à l&apos;acquéreur</div>
          {RAISONS.filter((r) => r.famille !== "bien").map((r) => barre(r.cle))}
        </div>
        <div>
          <div className="ret-fam">Prix indicatifs</div>
          {prix.length ? (
            <table className="ret-tab"><tbody>
              {prix.map((l) => <tr key={l.propositionId}><td>{dmy(l.le)}</td><td>{l.nom}</td><td className="n">{euros(l.prixIndicatif!)}</td></tr>)}
            </tbody></table>
          ) : <p className="ret-aide">Aucun pour l&apos;instant. Un refus « Prix / rendement » demande à l&apos;acquéreur à combien il se positionnerait ; le montant de sa réponse se confirme dans la cloche.</p>}
        </div>
      </div>
      <table className="ret-tab ret-liste">
        <thead><tr><th>Date</th><th>Acquéreur</th><th>Raisons</th><th>Précision</th><th /></tr></thead>
        <tbody>
          {vues.map((l) => (
            <tr key={l.propositionId}>
              <td>{dmy(l.le)}</td>
              <td>{l.nom}</td>
              <td>
                {l.raisons.map((r) => <span key={r.cle} className={`ret-ch ${raison(r.cle)?.famille ?? ""}`}>{raison(r.cle)?.libelle ?? r.cle}</span>)}
                {l.auto && <span className="ret-auto" title="Classé d'office d'après le motif écrit : à confirmer">classé d&apos;office</span>}
              </td>
              <td>
                {l.raisons.map((r) => r.texte).filter(Boolean).join(" · ")}
                {l.prixIndicatif ? <span className="prix-ind" style={{ marginLeft: 6 }}>se positionnerait à {euros(l.prixIndicatif)}</span> : null}
              </td>
              <td><button type="button" className="fadd" onClick={() => setEdite(l)}>Corriger</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      {edite && (
        <FenetreRefus propositionId={edite.propositionId} immeubleId={immeubleId} nom={edite.nom}
          corriger={edite.raisons.map((r) => ({ cle: r.cle, ...(r.texte ? { texte: r.texte } : {}) }))}
          onFermer={() => setEdite(null)} onFini={() => { setEdite(null); charger(); }} />
      )}
    </div>
  );
}
