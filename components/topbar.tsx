"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { IC } from "@/components/rail";


// Barre haute — réplique : titre + recherche immeuble + filtres
// « En cours / En attente » + sélecteur orange « Immeubles suivis par X »
// (menu déroulant natif comme le BO).
export function TopBar({
  title = "Dashboard",
  enCours = 5,
  enAttente = 0,
  vue = "cours",
  agentSlug = "",
  agents = [],
  recherche = "",
  actions,
  base = "/",
  sansVues = false,
}: {
  /** L'adresse de l'écran (le tableau de bord Détail vit sous /decoupe). */
  base?: string;
  /** Sans « En cours / En attente » (tableau de bord Détail). */
  sansVues?: boolean;
  title?: string;
  enCours?: number;
  /** Biens mis en attente dont la date de relance n'est pas atteinte. */
  enAttente?: number;
  vue?: "cours" | "attente";
  agent?: string;
  agentSlug?: string;
  /** Agents réels du BO (table agentfi), avec leur couleur `color_main`. */
  /** `libelle` remplace « Immeubles suivis par … » (la vue de Victoire). */
  agents?: { slug: string; name: string; couleur?: string; initiales?: string; libelle?: string }[];
  /** Ce qui filtre déjà le dashboard, pour que la case le montre (#306). */
  recherche?: string;
  /** Un geste du tableau de bord, après les deux vues (la fenêtre « Relancer », 04/12). */
  actions?: React.ReactNode;
}) {
  const router = useRouter();
  const [q, setQ] = useState(recherche);
  /* La case suit l'adresse : vider le filtre depuis le bandeau doit vider la
     case, sinon elle affiche une recherche qui ne s'applique plus. */
  const [vu, setVu] = useState(recherche);
  if (vu !== recherche) { setVu(recherche); setQ(recherche); }

  const couleurAgent = agents.find((a) => a.slug === agentSlug)?.couleur;

  const queue = (v: string) =>
    `${base}?agent=${agentSlug}${v === "attente" ? "&vue=attente" : ""}`;
  const va = (v: "cours" | "attente") =>
    router.push(`${queue(v)}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`);

  /* Retour #306 — la recherche filtre le dashboard sur place. Elle passe donc
     par l'adresse de CET écran, pas par un écran de résultats : les colonnes
     restent, et avec elles l'étape où se trouve chaque dossier. */
  const chercher = () =>
    router.push(`${queue(vue)}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`);

  return (
    <div className="topbar">
      <div className="tt">
        {/* Retour #497 : le même tachymètre que l'entrée Dashboard du rail. */}
        <svg viewBox="0 0 24 24" className="plein">{IC["/"]}</svg>
        {title}
      </div>
      <form
        className="search"
        onSubmit={(e) => { e.preventDefault(); chercher(); }}
      >
        <label className="in">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m21 21-4-4" /></svg>
          <input
            name="q" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Ville, adresse ou nom du propriétaire…"
            aria-label="Filtrer les immeubles du tableau de bord"
          />
          {q && (
            <button type="button" className="raz" title="Effacer la recherche"
              onClick={() => { setQ(""); router.push(queue(vue)); }}>✕</button>
          )}
        </label>
        <button className="go" type="submit" aria-label="Rechercher">
          <svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" /></svg>
        </button>
      </form>
      {!sansVues && <div className="pills">
        <button className={`pill${vue === "attente" ? " off" : ""}`} type="button" onClick={() => va("cours")}>
          <span className="dotg" /> En cours <span className="cnt">{enCours}</span>
        </button>
        <button className={`pill${vue === "cours" ? " off" : ""}`} type="button" onClick={() => va("attente")}>
          <svg viewBox="0 0 24 24"><path d="M7 3h10M7 21h10M8 3c0 8 8 6 8 11M16 3c0 8-8 6-8 11M8 21c0-4 8-4 8 0" /></svg>
          En attente{enAttente > 0 && <span className="cnt">{enAttente}</span>}
        </button>
      </div>}
      {actions}
      {/* Retour #344 — « les couleurs du fond de bouton du "suivi par" ce sont
          les couleurs enregistrées dans la base en HEX ». Le sélecteur était
          d'un orange fixe : on ne voyait pas de qui on lisait le portefeuille.
          Il prend maintenant la couleur `color_main` de l'agent choisi, et ne
          retombe sur l'orange de la charte que pour « tous les agents », qui
          n'appartient à personne. */}
      <select
        className="agentbtn"
        value={agentSlug}
        /* Retour #532 : changer d'agent garde la recherche en cours (et la
           vue) — elle s'applique au portefeuille choisi, ou à tous. */
        onChange={(e) => router.push(
          `${base}?agent=${e.target.value}${vue === "attente" ? "&vue=attente" : ""}`
          + `${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`,
        )}
        aria-label="Filtrer par agent"
        style={{
          cursor: "pointer", appearance: "none",
          ...(couleurAgent ? { background: couleurAgent } : null),
        }}
      >
        {/* MAV, 23/12 : deux « Romain » ne se distinguaient pas. Les initiales
            et le nom complet, chaque ligne à la couleur de l'agent. */}
        {agents.map(({ slug, name, libelle, initiales, couleur }) => (
          <option key={slug} value={slug} style={couleur ? { background: couleur, color: "#fff" } : undefined}>
            {libelle ?? `${initiales ? `${initiales} · ` : ""}Immeubles suivis par ${name}`}
          </option>
        ))}
      </select>
      {/* Retour #560 : sur téléphone, le grand bouton n'avait pas la place et
          disparaissait — on ne pouvait plus changer de portefeuille. Une
          pastille aux initiales (ou « Tous ») porte le même menu déroulant,
          posé dessus, transparent. */}
      <label className="agentmini" style={couleurAgent ? { background: couleurAgent } : undefined}>
        <span>{agents.find((a) => a.slug === agentSlug)?.initiales ?? "?"}</span>
        <svg viewBox="0 0 24 24" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
        <select
          value={agentSlug}
          aria-label="Filtrer par agent"
          onChange={(e) => router.push(
            `${base}?agent=${e.target.value}${vue === "attente" ? "&vue=attente" : ""}`
            + `${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`,
          )}
        >
          {agents.map(({ slug, name, libelle, initiales, couleur }) => (
            <option key={slug} value={slug} style={couleur ? { background: couleur, color: "#fff" } : undefined}>
              {libelle ?? `${initiales ? `${initiales} · ` : ""}Immeubles suivis par ${name}`}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
