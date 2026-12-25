"use client";

// Joindre des fichiers à un e-mail — le même bouton dans toutes les fenêtres
// d'écriture du BO (MAV, 08/12 : « tous types d'e-mails »). Le fichier part au
// seau dès qu'on le choisit (`deposerPieceJointe`) : sous le coffre du bien
// quand l'e-mail en parle, sinon sous le dossier de la personne connectée. Le
// serveur relit ces chemins à l'envoi (lib/bo/pieces-jointes.ts).
import { useRef, useState } from "react";
import { deposerPieceJointe } from "@/lib/bo/actions";

export type PieceDeposee = { nom: string; path: string; octets?: number };

export function PiecesJointes({ immeubleId, valeur, onChange, titre = "Pièces jointes", aide, desactive, limites }: {
  /** Le rappel des limites ; par défaut celles d'un e-mail ordinaire. */
  limites?: string;
  /** Le bien dont parle l'e-mail : ses pièces restent à son coffre. */
  immeubleId?: string | null;
  valeur: PieceDeposee[];
  onChange: (l: PieceDeposee[]) => void;
  titre?: string;
  /** Une phrase sous le bouton (ce qui part déjà joint d'office, par exemple). */
  aide?: React.ReactNode;
  desactive?: boolean;
}) {
  const fichier = useRef<HTMLInputElement>(null);
  const [depot, setDepot] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const deposer = async (fs: FileList | null) => {
    if (!fs?.length) return;
    setDepot(true); setErreur(null);
    const ajout: PieceDeposee[] = [];
    try {
      for (const f of Array.from(fs)) {
        if (valeur.length + ajout.length >= 10) throw new Error("Dix pièces jointes au plus.");
        const fd = new FormData();
        fd.set("file", f);
        ajout.push({ ...(await deposerPieceJointe(immeubleId ?? null, fd)), octets: f.size });
      }
    } catch (e) {
      setErreur(e instanceof Error ? e.message : "Dépôt impossible.");
    } finally {
      if (ajout.length) onChange([...valeur, ...ajout]);
      setDepot(false);
    }
  };
  return (
    <div className="pjx">
      <span className="pjx-lbl">{titre}</span>
      {valeur.map((p) => (
        <span key={p.path} className="fchip pjx-c">
          📎 <a href={`/api/photo?s=${encodeURIComponent(p.path)}`} target="_blank" rel="noreferrer">{p.nom}</a>
          <button type="button" className="pjx-x" aria-label={`Retirer ${p.nom}`} disabled={desactive}
            onClick={() => onChange(valeur.filter((x) => x !== p))}>✕</button>
        </span>
      ))}
      <input ref={fichier} type="file" multiple hidden onChange={(e) => { void deposer(e.target.files); e.target.value = ""; }} />
      <button type="button" className="fadd" disabled={depot || desactive} onClick={() => fichier.current?.click()}>
        {depot ? "Dépôt…" : "+ Joindre un fichier"}
      </button>
      <span className="mhint pjx-aide">
        {aide ? <>{aide} </> : null}{limites ?? `20 Mo par fichier, 25 Mo en tout${immeubleId ? ", gardés au coffre du bien" : ""}.`}
      </span>
      {erreur && <span className="pjx-err">{erreur}</span>}
    </div>
  );
}
