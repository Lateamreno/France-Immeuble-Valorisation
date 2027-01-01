// La carte de la page Emplacement, partagée entre le dossier et l'onglet
// Emplacement › Adresse du BO (MAV, 17/12). Du JSX pur, sans état.
import "@/app/carte-emplacement.css";
import { RAYON_COMPTE, type CarteEmplacement } from "@/lib/bo/carte-emplacement";
import { PICTO_GROUPE, PICTO_POINT, PionBien } from "@/components/pictos-carte";

/** La carte de la page Emplacement (A1 / I2) : fond Google épuré, points, légende dans la carte, encart de la France pour un immeuble. */
export function CarteEmplacementVue({ fond, carte, local, france }: {
  fond: string; carte: CarteEmplacement; local: boolean; france?: { fond: string; x: number; y: number };
}) {
  return (
    <div className="dc-carte dc-emp">
      <img src={fond} alt="" />
      {carte.cercle && (
        <span className="dc-cercle" style={{ left: `${carte.bien.x}%`, top: `${carte.bien.y}%`, width: `${carte.cercle.rx * 2}%`, height: `${carte.cercle.ry * 2}%` }}>
          <i>{RAYON_COMPTE} m</i>
        </span>
      )}
      {carte.points.map((p, i) => (
        <span key={i} className={`dc-poi${p.t.startsWith("ecole") ? " ec" : !p.gros ? " pt" : ""}`} style={{ left: `${p.x}%`, top: `${p.y}%` }} title={p.nom}>
          {PICTO_POINT[p.t]}
        </span>
      ))}
      <span className="dc-local" style={{ left: `${carte.bien.x}%`, top: `${carte.bien.y}%` }}><PionBien /></span>
      {france && (
        <span className="dc-france">
          <img src={france.fond} alt="" />
          <span className="dc-local mini" style={{ left: `${france.x}%`, top: `${france.y}%` }}><PionBien /></span>
        </span>
      )}
      {carte.legende.length > 0 && (
        <div className="dc-leg-in">
          {carte.legende.map((l) => (
            <span key={l.cle}><i>{PICTO_GROUPE[l.cle]}</i>{l.n !== undefined && <b>{l.n}</b>}{l.libelle}</span>
          ))}
          {local && <span className="tot">à moins de 150 m</span>}
        </div>
      )}
    </div>
  );
}

