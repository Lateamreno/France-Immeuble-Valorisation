"use client";

/* « Prospecter en découpe » (MAV, 19/12/26) : depuis la liste des immeubles du
   BO Bloc, on coche des fiches et on les attribue à un agent. Elles arrivent
   dans « À prospecter » de son tableau de bord Détail et restent ici. */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modale } from "@/components/modale";
import { Avatar } from "@/components/avatar";
import { prospecterEnDecoupe, retirerProspectionDecoupe } from "@/lib/bo/actions";

export type AgentChoix = { id: string; nom: string; initiales: string; couleur?: string };

export function FenetreProspecter({
  ids, titres, agents, moi, direction, dejaMarques, onFermer, onFait,
}: {
  ids: string[];
  /** Le libellé de chaque fiche cochée (ville, adresse), pour relire avant d'attribuer. */
  titres: Record<string, string>;
  agents: AgentChoix[];
  /** L'agent connecté : un agent n'attribue qu'à lui-même. */
  moi: string | null;
  direction: boolean;
  /** Les fiches déjà en prospection, et à qui. */
  dejaMarques: Record<string, string>;
  onFermer: () => void;
  onFait: () => void;
}) {
  const router = useRouter();
  const choix = direction ? agents : agents.filter((a) => a.id === moi);
  const [agent, setAgent] = useState(choix.find((a) => a.id === moi)?.id ?? choix[0]?.id ?? "");
  const [erreur, setErreur] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const marquees = ids.filter((id) => dejaMarques[id]);

  const faire = (f: () => Promise<{ ok: boolean; erreur?: string }>) =>
    start(async () => {
      setErreur(null);
      const r = await f().catch((e: unknown) => ({ ok: false, erreur: e instanceof Error ? e.message : "Erreur" }));
      if (!r.ok) { setErreur(r.erreur ?? "Erreur"); return; }
      onFait();
      router.refresh();
    });

  return (
    <Modale
      titre={<b>Prospecter en découpe — {ids.length} immeuble{ids.length > 1 ? "s" : ""}</b>}
      onFermer={onFermer} largeur={640}
      pied={<>
        <button className="fadd" type="button" onClick={onFermer}>Annuler</button>
        {marquees.length > 0 && (
          <button className="fadd" type="button" disabled={pending}
            onClick={() => faire(() => retirerProspectionDecoupe(marquees))}>
            Retirer de la prospection ({marquees.length})
          </button>
        )}
        <button className="savebar-go" type="button" disabled={pending || !agent}
          onClick={() => faire(() => prospecterEnDecoupe(ids, agent))}>
          <span className="ch">›</span> {pending ? "Enregistrement…" : "Mettre en prospection"}
        </button>
      </>}
    >
      <div className="fsub">Les immeubles cochés</div>
      <div className="pdx-liste">
        {ids.map((id) => (
          <div key={id} className="chrow pdx-l">
            <span className="t">{titres[id] ?? id}</span>
            <span style={{ flex: 1 }} />
            {dejaMarques[id] && <span className="c">déjà chez {dejaMarques[id]}</span>}
          </div>
        ))}
      </div>
      <div className="fsub" style={{ marginTop: 16 }}>À quel agent ?</div>
      <div className="pdx-agents">
        {choix.map((a) => (
          <label key={a.id} className={`chrow pdx-a${agent === a.id ? " on" : ""}`}>
            <input type="radio" name="pdx-agent" checked={agent === a.id} onChange={() => setAgent(a.id)} />
            <Avatar initiales={a.initiales} couleur={a.couleur} petit />
            <span className="t">{a.nom}</span>
          </label>
        ))}
      </div>
      <p className="pdx-aide">
        Chaque immeuble arrive dans « À prospecter » du tableau de bord Détail de l&apos;agent choisi. Il reste
        aussi dans le BO Bloc : c&apos;est la même fiche, ce qui est saisi d&apos;un côté se voit de l&apos;autre.
      </p>
      {erreur && <p className="pdx-err">{erreur}</p>}
    </Modale>
  );
}
