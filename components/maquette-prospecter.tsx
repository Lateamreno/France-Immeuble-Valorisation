"use client";

/* ESSAI — maquette de « Prospecter en découpe » depuis la liste des immeubles
   (mode Bloc, MAV 19/12/26). Données d'exemple. Ne pas livrer. */

import { Modale } from "@/components/modale";
import { Avatar } from "@/components/avatar";

const BIENS = [
  ["Colombes (92)", "11 lots · 642 m² · loué à 82 %"],
  ["Vincennes (94)", "8 lots · 410 m² · loué à 100 %"],
  ["Bagnolet (93)", "6 lots · 380 m² · loué à 67 %"],
  ["Courbevoie (92)", "10 lots · 590 m² · loué à 90 %"],
  ["Clichy (92)", "5 lots · 300 m² · loué à 60 %"],
];

export function MaquetteProspecter({ agents }: { agents: { id: string; nom: string; initiales: string; couleur?: string }[] }) {
  return (
    <Modale titre={<b>Prospecter en découpe — 5 immeubles</b>} onFermer={() => undefined} largeur={640}
      pied={<><button className="fadd" type="button">Annuler</button>
        <button className="savebar-go" type="button"><span className="ch">›</span> Mettre en prospection</button></>}>
      <div className="fsub">Les immeubles choisis dans la liste</div>
      {BIENS.map(([v, d]) => (
        <div key={v} className="chrow" style={{ background: "#fff" }}>
          <span className="t">{v}</span><span className="c">{d}</span>
          <span style={{ flex: 1 }} />
          <span className="c">reste aussi dans le tableau de bord Bloc</span>
        </div>
      ))}
      <div className="fsub" style={{ marginTop: 16 }}>À quel agent ?</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {agents.map((a, i) => (
          <label key={a.id} className="chrow" style={{ background: "#fff", cursor: "pointer", marginBottom: 0, borderColor: i === 0 ? "#b6a359" : undefined }}>
            <input type="radio" name="ag" defaultChecked={i === 0} />
            <Avatar initiales={a.initiales} couleur={a.couleur} petit />
            <span className="t">{a.nom}</span>
          </label>
        ))}
      </div>
      <div className="fsub" style={{ marginTop: 16 }}>Ce qui se passe</div>
      <div className="c" style={{ fontSize: 13, color: "var(--gray-txt)", lineHeight: 1.55 }}>
        Chaque immeuble arrive dans « À prospecter » du tableau de bord Détail de l&apos;agent choisi. La fiche reste la même :
        ce qui est saisi d&apos;un côté se voit de l&apos;autre.
      </div>
    </Modale>
  );
}
