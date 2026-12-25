"use client";

/* Acquéreurs du mode Détail — la base des particuliers (MAV, 18/12/26 :
 * « faut vraiment que ce soit séparé »). Les recherches d'appartement, de
 * maison ou de local d'un particulier, venues des portails ou saisies par un
 * agent ; elles ne reçoivent que des fiches de la vente au détail et aucune
 * communication France Immeuble. Dessin de la maquette du 18/12. */

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { RechercheCard } from "@/lib/bubble/server";
import { Puce } from "@/components/carte-recherche";
import { Avatar } from "@/components/avatar";
import { VignetteContact } from "@/components/vignette-contact";
import { ModaleRechercheEdition } from "@/components/recherche-modale";
import { PanneauAProposer } from "@/components/a-proposer";
import { PROJETS, TYPES_BIEN } from "@/lib/bo/particuliers";

type Vue = "en_cours" | "en_attente" | "archivees";
const VUES: { cle: Vue; label: string }[] = [
  { cle: "en_cours", label: "En cours" }, { cle: "en_attente", label: "En attente" }, { cle: "archivees", label: "Archivées" },
];

function Carte({ r, onModifier, onAProposer }: { r: RechercheCard; onModifier: () => void; onAProposer: () => void }) {
  const p = r.particulier;
  return (
    <div className="rc" role="button" tabIndex={0} onClick={onModifier}
      onKeyDown={(e) => { if (e.key === "Enter") onModifier(); }}>
      <div className="rc-gauche">
        <button type="button" className={`rc-cpt${r.aProposer > 0 ? " chaud" : ""}`}
          title="Lots en vente qui lui correspondent et qu'on ne lui a pas envoyés"
          onClick={(e) => { e.stopPropagation(); onAProposer(); }}>{r.aProposer}</button>
        <Avatar initiales={r.agent} couleur={r.agentCouleur} />
      </div>
      <div className="rc-corps">
        <div className="rc-ligne1">
          <span className="rc-lieux">{r.lieux.join(", ")}</span>
          <span style={{ flex: 1 }} />
          {r.contact && (
            <span onClick={(e) => e.stopPropagation()}>
              <VignetteContact v={{ id: r.contact.id, nom: r.contact.nom, qualite: "Particulier",
                immeubles: r.contact.immeubles, recherches: r.contact.recherches }} />
            </span>
          )}
        </div>
        <div className="rc-ligne2">
          {TYPES_BIEN.map((t) => (
            <span key={t.cle} className={`rc-puce${p?.types.includes(t.label) ? " on" : ""}`}>{t.label}</span>
          ))}
          {p?.source && <span className="rc-mention">● {p.source === "Saisie" ? "Saisie par un agent" : `Venu par ${p.source.replace(/^Portail - /, "")}`}</span>}
        </div>
        <div className="rc-ligne3">
          {p?.projet && (
            <span className="rc-cible">
              <svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /></svg>
              {p.projet}
            </span>
          )}
          <span style={{ flex: 1 }} />
          {p?.puces.map((c) => <span key={c} className="rc-puce on">{c}</span>)}
          <Puce label="Chambres" valeur={p?.chambres} />
          <Puce label="Surface" valeur={r.surface} />
          <Puce label="Budget" valeur={r.prix} euro />
        </div>
        {r.commentaire && <div className="rc-com">{r.commentaire}</div>}
      </div>
    </div>
  );
}

export function AcquereursDetail({ rows }: { rows: RechercheCard[] }) {
  const router = useRouter();
  const [vue, setVue] = useState<Vue>("en_cours");
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [projet, setProjet] = useState("");
  const [seulAProposer, setSeulAProposer] = useState(false);
  const [edition, setEdition] = useState<{ r?: RechercheCard } | null>(null);
  const [aProposer, setAProposer] = useState<string | null>(null);

  const compte = (v: Vue) => rows.filter((r) => r.group === v).length;
  const visibles = useMemo(() => {
    const bas = q.trim().toLowerCase();
    return rows.filter((r) => r.group === vue)
      .filter((r) => !type || r.particulier?.types.includes(type))
      .filter((r) => !projet || r.particulier?.projet === projet)
      .filter((r) => !seulAProposer || r.aProposer > 0)
      .filter((r) => !bas || [r.contact?.nom, r.contact?.email, r.contact?.tel, ...r.lieux, r.commentaire]
        .some((x) => x?.toLowerCase().includes(bas)));
  }, [rows, vue, q, type, projet, seulAProposer]);

  return (
    <div className="lstx">
      <div className="lstx-top">
        <h1 className="lstx-titre">Acquéreurs particuliers</h1>
        <button type="button" className="lstx-add" onClick={() => setEdition({})}>+ Créer une recherche</button>
        <div className="lst-search">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.5-4.5" /></svg>
          <input placeholder="Un nom, une ville, un e-mail, un téléphone…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="lstx-sw" role="group" aria-label="Vue">
          {VUES.map((v) => (
            <button key={v.cle} type="button" className={vue === v.cle ? "on" : ""} onClick={() => setVue(v.cle)}>
              {v.label}<span className="n">{compte(v.cle)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="lst-avec-filtres">
        <aside className="fltr">
          <label className="fltr-l"><span>Type de bien</span>
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Tous</option>
              {TYPES_BIEN.map((t) => <option key={t.cle} value={t.label}>{t.label}</option>)}
            </select></label>
          <label className="fltr-l"><span>Projet</span>
            <select value={projet} onChange={(e) => setProjet(e.target.value)}>
              <option value="">Tous</option>
              {PROJETS.map((p) => <option key={p.cle} value={p.label}>{p.label}</option>)}
            </select></label>
          <label className="fltr-l"><span>À proposer seulement</span>
            <select value={seulAProposer ? "oui" : "non"} onChange={(e) => setSeulAProposer(e.target.value === "oui")}>
              <option value="non">Non</option><option value="oui">Oui</option>
            </select></label>
          <p className="fltr-aide">
            Une base à part : ces acquéreurs ne reçoivent que les lots de la vente au détail, jamais
            une campagne, une salve d&apos;immeuble ni une relance automatique. Gardés trois ans après
            le dernier échange.
          </p>
        </aside>
        <div className="lst-col">
          {visibles.map((r) => (
            <Carte key={r.id} r={r} onModifier={() => setEdition({ r })} onAProposer={() => setAProposer(r.id)} />
          ))}
          {visibles.length === 0 && (
            <div className="lst-vide">
              {rows.length === 0
                ? "Aucun acquéreur particulier pour l'instant : ils arrivent par les annonces des lots (Leboncoin, SeLoger) ou par « + Créer une recherche »."
                : "Aucune recherche ne répond à ces filtres."}
            </div>
          )}
          <div className="lst-pager"><span className="lst-res">{visibles.length} résultat{visibles.length > 1 ? "s" : ""}</span></div>
        </div>
      </div>

      {edition && (
        <ModaleRechercheEdition
          particulier
          depart={edition.r}
          onFermer={() => setEdition(null)}
          onEnregistre={({ id }) => { setEdition(null); router.refresh(); setAProposer(id); }}
        />
      )}
      {aProposer && <PanneauAProposer rechercheId={aProposer} onFermer={() => { setAProposer(null); router.refresh(); }} />}
    </div>
  );
}
