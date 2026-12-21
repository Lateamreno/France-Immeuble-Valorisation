"use client";

/**
 * L'onglet Prix d'un mandat par lots (lot C) : la grille figée sur le mandat,
 * lot par lot, et ses totaux. Elle se reprend de l'opération (estimation de
 * découpe, sinon prix retenus) tant que le mandat n'est pas signé ; la charge
 * des honoraires est imposée au vendeur (§8.2).
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { reprendreGrilleMandat } from "@/lib/bo/actions";
import { libelleLigne, lireGrilleMandat } from "@/lib/bo/mandat-lots";
import { dmy, group } from "@/lib/format";

const eur = (n: number) => (n ? `${group(Math.round(n))} €` : "à fixer");

export function OngletPrixLots({ m, mandatId, immeubleId, locked }: {
  m: Record<string, unknown>; mandatId: string; immeubleId: string; locked: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const g = lireGrilleMandat(m);
  if (!g) return null;
  const reprendre = () => start(async () => {
    setErreur(null);
    const r = await reprendreGrilleMandat(mandatId, immeubleId);
    if (!r.ok) setErreur(r.message);
    else router.refresh();
  });
  const le = typeof m.grille_lots_le === "string" ? m.grille_lots_le : "";
  return (
    <>
      <div className="mdt-sub">Mandat de vente par lots — la grille des prix</div>
      <p className="mdt-bareme">
        Un prix par lot, honoraires de <b>{String(g.taux).replace(".", ",")} % TTC du net vendeur</b>, <b>à la charge du vendeur</b> :
        sur un lot occupé, le prix notifié au locataire est le net vendeur, jamais majoré. La grille est imprimée en annexe
        du mandat, qui en fait partie intégrante.
      </p>
      <table className="mlt">
        <thead>
          <tr><th>Lot</th><th>Occupation</th><th className="n">Net vendeur</th><th className="n">Honoraires</th><th className="n">Prix HAI</th></tr>
        </thead>
        <tbody>
          {g.lignes.map((l, i) => (
            <tr key={i} className={l.hai ? undefined : "vide"}>
              <td>{libelleLigne(l)}</td>
              <td>{l.occupe ? "Occupé" : "Libre"}</td>
              <td className="n">{eur(l.nv)}</td>
              <td className="n">{l.hai ? eur(l.honos) : ""}</td>
              <td className="n">{eur(l.hai)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td>Total</td><td /><td className="n">{eur(g.totaux.nv)}</td><td className="n">{eur(g.totaux.honos)}</td><td className="n">{eur(g.totaux.hai)}</td></tr>
        </tfoot>
      </table>
      {g.sansPrix.length > 0 && (
        <p className="mdt-alerte">
          Sans prix : {g.sansPrix.length > 1 ? "lots" : "lot"} {g.sansPrix.join(", ")}. Le mandat ne peut pas partir à la signature
          tant qu'un lot n'a pas son prix.
        </p>
      )}
      <div className="mlt-act">
        {!locked && (
          <button type="button" className="fbtn" disabled={pending} onClick={reprendre}>
            {pending ? "Reprise…" : "Reprendre la grille de l'opération"}
          </button>
        )}
        <Link className="fbtn ghost" href={`/bien/${immeubleId}?ecran=estimations`}>Modifier les prix (estimation de découpe)</Link>
        {le && <span className="mlt-le">Grille reprise le {dmy(le)}</span>}
      </div>
      {erreur && <p className="mdt-alerte">{erreur}</p>}
      <p className="mdt-bareme">
        Les prix se changent dans l'estimation de découpe (ou la vue Valeurs de l'état locatif), puis « Reprendre la grille ».
        {locked ? " Le mandat est signé : un prix de lot ne change plus que par avenant." : ""}
      </p>
    </>
  );
}
