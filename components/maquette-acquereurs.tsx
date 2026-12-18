"use client";

/* ESSAI — maquette de la base des particuliers (vente au détail, MAV 18/12/26).
   Données d'exemple. Ne pas livrer : dessiné pour être vu, rien n'enregistre. */

import { Puce } from "@/components/carte-recherche";
import { Avatar } from "@/components/avatar";
import { VignetteContact } from "@/components/vignette-contact";
import { Modale } from "@/components/modale";

export type Particulier = {
  id: string; nom: string; agent: string; couleur?: string;
  projet: "Habiter" | "Investir";
  types: string[]; lieux: string[];
  budget: string; surface?: string; chambres?: string;
  criteres: string[]; source: string; aProposer: number;
};

const TYPES = ["Appartement", "Maison", "Local commercial"];

function Carte({ p }: { p: Particulier }) {
  return (
    <div className="rc">
      <label className="rc-cocher"><input type="checkbox" /></label>
      <div className="rc-gauche">
        <button type="button" className={`rc-cpt${p.aProposer > 0 ? " chaud" : ""}`}>{p.aProposer}</button>
        <Avatar initiales={p.agent} couleur={p.couleur} />
      </div>
      <div className="rc-corps">
        <div className="rc-ligne1">
          <span className="rc-lieux">{p.lieux.join(", ")}</span>
          <span style={{ flex: 1 }} />
          <VignetteContact v={{ id: p.id, nom: p.nom, qualite: "Particulier", immeubles: 0, recherches: 1 }} />
        </div>
        <div className="rc-ligne2">
          {TYPES.map((t) => <span key={t} className={`rc-puce${p.types.includes(t) ? " on" : ""}`}>{t}</span>)}
          <span className="rc-mention">● Venu par {p.source}</span>
        </div>
        <div className="rc-ligne3">
          <span className="rc-cible">
            <svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /></svg>
            {p.projet === "Habiter" ? "Pour y habiter" : "Pour louer"}
          </span>
          <span style={{ flex: 1 }} />
          {p.criteres.map((c) => <span key={c} className="rc-puce on">{c}</span>)}
          <Puce label="Chambres" valeur={p.chambres} />
          <Puce label="Surface" valeur={p.surface} />
          <Puce label="Budget" valeur={p.budget} euro />
        </div>
      </div>
    </div>
  );
}

const LIGNE = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 18px" } as const;

const Case = ({ l, on }: { l: string; on?: boolean }) => (
  <label className="rl-case" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><input type="checkbox" defaultChecked={on} /> {l}</label>
);

function Fenetre() {
  return (
    <Modale titre={<b>Nouvelle recherche — particulier</b>} onFermer={() => undefined} largeur={760}
      pied={<><button className="fadd" type="button">Annuler</button>
        <button className="savebar-go" type="button"><span className="ch">›</span> Créer la recherche</button></>}>
      <div className="rmod-cli">
        <span className="rmod-av">CM</span>
        <div className="rmod-cli-c"><b className="rmod-cli-n">Claire MOREAU</b>
          <div className="rmod-cli-co">Particulier · venue par Leboncoin (T3 Ivry-sur-Seine, lot 2)</div></div>
      </div>
      <div className="rl"><div className="rl-k">Projet</div><div className="rl-v rl-large" style={LIGNE}>
        <Case l="Pour y habiter" on /><Case l="Pour louer" /></div></div>
      <div className="rl"><div className="rl-k">Type de bien</div><div className="rl-v rl-large" style={LIGNE}>
        <Case l="Appartement" on /><Case l="Maison" /><Case l="Local commercial" /></div></div>
      <div className="rl"><div className="rl-k">Où</div><div className="rl-v rl-large" style={LIGNE}>
        <div className="rmx-tags"><span className="rm-mot">Ivry-sur-Seine (94)</span><span className="rm-mot">Vitry-sur-Seine (94)</span></div></div></div>
      <div className="rl"><div className="rl-k">Budget</div><div className="rl-v" style={LIGNE}>
        <input className="min" style={{ width: 150 }} defaultValue="250 000" /><span className="rl-a">à</span><input className="min" style={{ width: 150 }} defaultValue="340 000" /></div></div>
      <div className="rl"><div className="rl-k">Surface</div><div className="rl-v" style={LIGNE}>
        <input className="min" style={{ width: 150 }} defaultValue="45" /><span className="rl-a">à</span><input className="min" style={{ width: 150 }} defaultValue="65" /></div></div>
      <div className="rl"><div className="rl-k">Chambres</div><div className="rl-v rl-large" style={LIGNE}>
        <span className="rl-a">au moins</span>
        {["Studio", "1", "2", "3", "4 et +"].map((c) => <Case key={c} l={c} on={c === "2"} />)}</div></div>
      <div className="rl"><div className="rl-k">Étage</div><div className="rl-v rl-large" style={LIGNE}>
        <Case l="Pas de rez-de-chaussée" on /><Case l="Ascenseur au-delà du 2e" on /><Case l="Dernier étage" /></div></div>
      <div className="rl"><div className="rl-k">Extérieur</div><div className="rl-v rl-large" style={LIGNE}>
        <Case l="Balcon" on /><Case l="Terrasse" /><Case l="Jardin" /></div></div>
      <div className="rl"><div className="rl-k">En plus</div><div className="rl-v rl-large" style={LIGNE}>
        <Case l="Parking" /><Case l="Cave" on /><Case l="Sans travaux" /></div></div>
      <div className="rl"><div className="rl-k">Occupé</div><div className="rl-v rl-large" style={LIGNE}>
        <Case l="Accepte un logement loué" /></div></div>
      <div className="rl"><div className="rl-k">Financement</div><div className="rl-v rl-large" style={LIGNE}>
        <Case l="Accord de principe de la banque" on /><Case l="Achat comptant" /></div></div>
    </Modale>
  );
}

export function MaquetteAcquereurs({ rows, fenetre }: { rows: Particulier[]; fenetre?: boolean }) {
  return (
    <div className="lstx">
      <div className="lstx-top">
        <h1 className="lstx-titre">Acquéreurs</h1>
        <button type="button" className="lstx-add">+ Créer une recherche</button>
        <div className="lst-search">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.5-4.5" /></svg>
          <input placeholder="Un nom, une ville, un e-mail, un téléphone…" />
        </div>
        <div className="lstx-sw" role="group" aria-label="Vue">
          <button type="button" className="on">En cours<span className="n">{rows.length}</span></button>
          <button type="button">En attente</button>
          <button type="button">Archivées</button>
        </div>
      </div>
      <div className="lst-avec-filtres">
        <aside className="fltr">
          {[["Type de bien", ["Tous", "Appartement", "Maison", "Local commercial"]],
            ["Projet", ["Tous", "Pour y habiter", "Pour louer"]],
            ["Localisation", ["Toutes les zones"]],
            ["Chambres", ["Toutes", "1 et +", "2 et +", "3 et +"]],
            ["Venus par", ["Tous", "Leboncoin", "SeLoger", "Plein Bail", "Site France Immeuble"]],
            ["À proposer seulement", ["Non", "Oui"]]].map(([l, o]) => (
            <label key={l as string} className="fltr-l"><span>{l}</span>
              <select>{(o as string[]).map((x) => <option key={x}>{x}</option>)}</select></label>
          ))}
          <label className="fltr-l"><span>Budget compatible avec</span>
            <input className="fltr-in" placeholder="Prix du lot, en €" /></label>
        </aside>
        <div className="lst-col">
          {rows.map((p) => <Carte key={p.id} p={p} />)}
          <div className="lst-pager"><span className="lst-res">{rows.length} résultats</span></div>
        </div>
      </div>
      {fenetre && <Fenetre />}
    </div>
  );
}
