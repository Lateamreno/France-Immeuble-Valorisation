"use client";

/* Écran Recherches — reprise du BO (retours #116 et #117).
 *
 * Une carte doit répondre à quatre questions d'un coup d'œil : à qui la
 * recherche appartient, où elle porte, ce qu'elle cherche, et combien
 * d'immeubles on pourrait lui envoyer sans se répéter. Ce dernier chiffre est
 * le seul en rouge : c'est le travail qui reste à faire. */

import { useEffect, useMemo, useState } from "react";
import { useDepartUrl, useMemoireUrl } from "@/lib/etat-url";
import type { RechercheCard } from "@/lib/bubble/server";
import { chargerToutesRecherches } from "@/lib/bo/recherches-actions";
import { CarteRecherche, DESTINATIONS, ModaleRecherche } from "@/components/carte-recherche";
import { ModaleRechercheEdition } from "@/components/recherche-modale";
import { PanneauAProposer } from "@/components/a-proposer";
import { DEPARTEMENTS, libelleDepartement } from "@/lib/geo-fr";

const TAILLES = [10, 25, 50, 100];

type Vue = "en_cours" | "en_attente" | "archivees";
const VUES: readonly Vue[] = ["en_cours", "en_attente", "archivees"];

export function EcranRecherches({
  premieres, total, agents, titre = "Recherches",
}: {
  titre?: string;
  /** Les premières cartes, servies avec la page : de quoi lire tout de suite. */
  premieres: RechercheCard[];
  /** Combien il y en a en tout, pour dire ce qui arrive encore. */
  total: number;
  agents: { id: string; name: string; initials: string }[];
}) {
  /* Perf n° 3 (24/09) : deux mille cartes dans la page, c'était 2,5 Mo à
     télécharger avant de voir quoi que ce soit. La page arrive avec les
     premières ; le reste se charge derrière, et les filtres portent sur tout
     dès qu'il est là. Une modification (la page se rafraîchit) recharge tout. */
  const [tout, setTout] = useState<RechercheCard[] | null>(null);
  useEffect(() => {
    let vivant = true;
    setTout(null);
    if (premieres.length >= total) return;
    chargerToutesRecherches().then((l) => { if (vivant) setTout(l); }).catch(() => undefined);
    return () => { vivant = false; };
  }, [premieres]);
  const rows = tout ?? premieres;
  const complet = tout !== null || premieres.length >= total;
  /* L'onglet vit dans l'adresse : le retour arrière le restitue (MAV, 29/09). */
  const departVue = useDepartUrl<Vue>("vue", "en_cours", VUES);
  const [vue, setVue] = useState<Vue>(departVue);
  useMemoireUrl("vue", vue, "en_cours", { empiler: true, valides: VUES, sur: setVue });
  const [q, setQ] = useState("");
  const [agent, setAgent] = useState("");
  const [cible, setCible] = useState("");
  const [destination, setDestination] = useState("");
  const [note, setNote] = useState("");
  const [nonSuivies, setNonSuivies] = useState(false);
  const [avecContact, setAvecContact] = useState(false);
  const [aProposerSeul, setAProposerSeul] = useState(false);
  /* #546 : « savoir d'un coup d'œil si un client recherche spécifiquement
     dans une zone », et pouvoir écarter ceux qui cherchent toute la France. */
  const [lieu, setLieu] = useState("");
  const [sansFrance, setSansFrance] = useState(false);
  /* Et, dans le même esprit, qui peut acheter un bien à ce prix-là. */
  const [budget, setBudget] = useState("");
  const [tri, setTri] = useState("modif");
  const [page, setPage] = useState(1);
  const [taille, setTaille] = useState(10);
  const [detail, setDetail] = useState<RechercheCard | null>(null);
  const [choisies, setChoisies] = useState<Set<string>>(new Set());
  /* Retours #330 et #332 : la même modale modifie une recherche existante et
     en crée une nouvelle. `edition` vaut `null` quand rien n'est ouvert,
     `{ r: undefined }` en création. */
  const [edition, setEdition] = useState<{ r?: RechercheCard } | null>(null);
  /* Retour #331 : les biens à proposer à une recherche donnée. */
  const [aProposer, setAProposer] = useState<string | null>(null);

  const compte = (v: Vue) => rows.filter((r) => r.group === v).length;

  /* À qui attribuer une recherche créée ici ? Le BO n'a pas encore
     d'authentification : faute d'agent connecté, on prend celui que le filtre
     du bandeau désigne. Sans filtre, la recherche reste non suivie et la carte
     l'annonce « FI » — ce qui est vrai, et se corrige d'un clic. */
  const agentId = agents.find((a) => a.initials === agent)?.id;

  const filtrees = useMemo(() => {
    const qq = q.trim().toLowerCase();
    const gardees = rows.filter((r) => {
      if (r.group !== vue) return false;
      /* La recherche porte sur tout ce qui identifie : le lieu, le type, le
         commentaire, et surtout le nom, l'e-mail ou le téléphone de
         l'acquéreur — c'est comme ça qu'on retrouve quelqu'un qui vient
         d'appeler. */
      if (qq) {
        const foin = [
          r.lieux.join(" "), r.cible, r.commentaire,
          r.contact?.nom, r.contact?.email, r.contact?.tel,
          r.orphelin?.email, r.orphelin?.tel,
        ].filter(Boolean).join(" ").toLowerCase();
        if (!foin.includes(qq)) return false;
      }
      if (agent && r.agent !== agent) return false;
      if (cible && r.cible !== cible) return false;
      if (destination && !r.destinations.includes(destination)) return false;
      if (note && r.contact?.note !== note) return false;
      if (nonSuivies && r.agent !== "FI") return false;
      if (avecContact && !r.contact) return false;
      if (aProposerSeul && r.aProposer === 0) return false;
      const france = r.lieux.length === 1 && r.lieux[0] === "France entière";
      if (sansFrance && france) return false;
      /* Une zone choisie garde ceux qui la visent ; « France entière » la
         couvre aussi, sauf si on vient de l'écarter. */
      if (lieu && !france && !r.lieux.some((x) => x.toLowerCase() === lieu.toLowerCase())) return false;
      if (lieu && france && sansFrance) return false;
      const px = Number(budget.replace(/[^\d]/g, ""));
      if (px > 0) {
        if (r.brut.prixMin !== undefined && px < r.brut.prixMin * 0.9) return false;
        if (r.brut.prixMax !== undefined && px > r.brut.prixMax * 1.1) return false;
      }
      return true;
    });
    const d = (r: RechercheCard) => String(r.date ?? "");
    switch (tri) {
      case "modif_ancien": return [...gardees].sort((a, b) => d(a).localeCompare(d(b)));
      case "aproposer": return [...gardees].sort((a, b) => b.aProposer - a.aProposer);
      case "note": return [...gardees].sort((a, b) => (a.contact?.note ?? "Z").localeCompare(b.contact?.note ?? "Z"));
      default: return [...gardees].sort((a, b) => d(b).localeCompare(d(a)));
    }
  }, [rows, vue, q, agent, cible, destination, note, nonSuivies, avecContact, aProposerSeul, lieu, sansFrance, budget, tri]);

  const pages = Math.max(1, Math.ceil(filtrees.length / taille));
  const cur = Math.min(page, pages);
  const tranche = filtrees.slice((cur - 1) * taille, cur * taille);

  const cibles = [...new Set(rows.map((r) => r.cible).filter(Boolean) as string[])].sort();
  /* Les zones réellement visées par au moins une recherche : départements
     d'abord (dans l'ordre des codes), puis villes. */
  const zones = useMemo(() => {
    const tous = new Set(rows.flatMap((r) => r.lieux).filter((x) => x !== "France entière"));
    const codes = new Set(DEPARTEMENTS.map((d) => d.code));
    const dpts = [...tous].filter((x) => codes.has(x.toUpperCase())).sort((a, b) => a.localeCompare(b, "fr", { numeric: true }));
    const villes = [...tous].filter((x) => !codes.has(x.toUpperCase())).sort((a, b) => a.localeCompare(b, "fr"));
    return { dpts, villes };
  }, [rows]);
  const raz = () => {
    setAgent(""); setCible(""); setDestination(""); setNote("");
    setNonSuivies(false); setAvecContact(false); setAProposerSeul(false);
    setLieu(""); setSansFrance(false); setBudget("");
    setTri("modif"); setPage(1);
  };
  const filtreActif = !!(agent || cible || destination || note || nonSuivies || avecContact || aProposerSeul
    || lieu || sansFrance || budget || tri !== "modif");

  const cocher = (id: string) =>
    setChoisies((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  return (
    <div className="lstx">
      <div className="lstx-top">
        <h1 className="lstx-titre">{titre}</h1>
        {/* Retour #332 — « quand on clique sur créer une recherche il faut la
            modale de recherche qui va créer la recherche pour le client. » */}
        <button type="button" className="lstx-add" onClick={() => setEdition({})}>
          + Créer une recherche
        </button>
        <div className="lst-search">
          <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.5-4.5" /></svg>
          <input
            placeholder="Un mot-clé, une ville, un nom, un e-mail, un téléphone…"
            value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }}
          />
          {/* Retour #597 : une croix pour vider la recherche d'un clic (comme #529). */}
          {q && (
            <button type="button" className="lst-raz" title="Effacer la recherche" aria-label="Effacer la recherche"
              onClick={() => { setQ(""); setPage(1); }}>✕</button>
          )}
        </div>
        <div className="lstx-sw" role="group" aria-label="Vue">
          {([["en_cours", "En cours"], ["en_attente", "En attente"], ["archivees", "Archivées"]] as const).map(([k, l]) => (
            <button key={k} type="button" className={vue === k ? "on" : undefined}
              onClick={() => { setVue(k); setPage(1); }}>
              {l}{compte(k) > 0 && <span className="n">{compte(k)}</span>}
            </button>
          ))}
        </div>
        <select className="lstx-agent" value={agent} onChange={(e) => { setAgent(e.target.value); setPage(1); }}>
          <option value="">Toutes les recherches</option>
          {agents.map((a) => (
            <option key={a.id} value={a.initials}>Suivies par {a.name}</option>
          ))}
        </select>
      </div>

      <div className="lst-avec-filtres">
        <aside className="fltr">
          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><path d="m12 3 2.6 5.6 6.1.8-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.4l6.1-.8z" /></svg> Type d&apos;opération</span>
            <select value={cible} onChange={(e) => { setCible(e.target.value); setPage(1); }}>
              <option value="">Tous</option>
              {cibles.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>

          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></svg> Localisation</span>
            <select value={lieu} onChange={(e) => { setLieu(e.target.value); setPage(1); }}>
              <option value="">Toutes les zones</option>
              {zones.dpts.length > 0 && (
                <optgroup label="Départements">
                  {zones.dpts.map((d) => <option key={d} value={d}>{libelleDepartement(d)}</option>)}
                </optgroup>
              )}
              {zones.villes.length > 0 && (
                <optgroup label="Villes">
                  {zones.villes.map((v) => <option key={v} value={v}>{v}</option>)}
                </optgroup>
              )}
            </select>
          </label>

          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z" /></svg> Exclure « France entière »</span>
            <select value={sansFrance ? "oui" : "non"} onChange={(e) => { setSansFrance(e.target.value === "oui"); setPage(1); }}>
              <option value="non">Non</option><option value="oui">Oui</option>
            </select>
          </label>

          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><path d="M17 6.5A7 7 0 1 0 17 17.5M4 10h9M4 14h9" /></svg> Budget compatible avec</span>
            <input className="fltr-in" value={budget} inputMode="numeric" placeholder="Prix du bien, en €"
              onChange={(e) => { setBudget(e.target.value.replace(/[^\d\s]/g, "")); setPage(1); }} />
          </label>

          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7" /><path d="M6 10v10h12V10" /></svg> Destination</span>
            <select value={destination} onChange={(e) => { setDestination(e.target.value); setPage(1); }}>
              <option value="">Toutes</option>
              {DESTINATIONS.map((d) => <option key={d.cle}>{d.cle}</option>)}
            </select>
          </label>

          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M9 14.5s1 1.5 3 1.5 3-1.5 3-1.5M9.2 9.8h.01M14.8 9.8h.01" /></svg> Note</span>
            <select value={note} onChange={(e) => { setNote(e.target.value); setPage(1); }}>
              <option value="">Toutes</option>
              {["A", "B", "C", "D"].map((g) => <option key={g}>{g}</option>)}
            </select>
          </label>

          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="m8 16 8-8" /></svg> Non suivies uniquement</span>
            <select value={nonSuivies ? "oui" : "non"} onChange={(e) => { setNonSuivies(e.target.value === "oui"); setPage(1); }}>
              <option value="non">Non</option><option value="oui">Oui</option>
            </select>
          </label>

          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><circle cx="12" cy="8.5" r="3.4" /><path d="M5.5 20c.7-4 3.6-5.6 6.5-5.6s5.8 1.6 6.5 5.6" /></svg> Avec contact uniquement</span>
            <select value={avecContact ? "oui" : "non"} onChange={(e) => { setAvecContact(e.target.value === "oui"); setPage(1); }}>
              <option value="non">Non</option><option value="oui">Oui</option>
            </select>
          </label>

          {/* Absent du BO, mais c'est la question que MAV pose à cet écran :
              « qu'est-ce que j'ai à envoyer aujourd'hui ? ». */}
          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><path d="M21.6 3.2 2.9 10.4l4.7 1.7 11-7.3-8.6 8.4v4.8l2.3-3 4.4 3.2z" /></svg> À proposer seulement</span>
            <select value={aProposerSeul ? "oui" : "non"} onChange={(e) => { setAProposerSeul(e.target.value === "oui"); setPage(1); }}>
              <option value="non">Non</option><option value="oui">Oui</option>
            </select>
          </label>

          <label className="fltr-l">
            <span><svg viewBox="0 0 24 24"><path d="M4 7h13M4 12h9M4 17h5M17 11v8M14 16l3 3 3-3" /></svg> Tri</span>
            <select value={tri} onChange={(e) => setTri(e.target.value)}>
              <option value="modif">Date de modification (plus récents en premiers)</option>
              <option value="modif_ancien">Date de modification (plus anciens en premiers)</option>
              <option value="aproposer">Immeubles à proposer (plus nombreux en premiers)</option>
              <option value="note">Note acquéreur (A en premier)</option>
            </select>
          </label>

          <button type="button" className="fltr-raz" disabled={!filtreActif} onClick={raz}>⟲ Réinitialiser</button>
        </aside>

        <div className="lst-col">
          {choisies.size > 0 && (
            <div className="rc-selbar">
              <b>{choisies.size} recherche{choisies.size > 1 ? "s" : ""} sélectionnée{choisies.size > 1 ? "s" : ""}</b>
              <span style={{ flex: 1 }} />
              <button type="button" className="dif-x" onClick={() => setChoisies(new Set())}>Tout décocher</button>
              <button type="button" className="savebar-go" onClick={() => setDetail(null)}>
                <span className="ch">›</span> Écrire à la sélection
              </button>
            </div>
          )}

          {tranche.map((r) => (
            <CarteRecherche
              key={r.id} r={r} choisi={choisies.has(r.id)} onCocher={cocher}
              onDetail={setDetail}
              onAProposer={(x) => setAProposer(x.id)}
              onModifier={(x) => setEdition({ r: x })}
            />
          ))}

          {tranche.length === 0 && <div className="fempty">Aucune recherche.</div>}

          <div className="lst-pager">
            <span className="lst-res">
              {filtrees.length} résultat{filtrees.length > 1 ? "s" : ""}
              {!complet && <i style={{ marginLeft: 8, opacity: .7 }}>· le reste des {total} arrive…</i>}
            </span>
            <span className="sp" style={{ flex: 1 }} />
            <button className="pgb" type="button" disabled={cur <= 1} onClick={() => setPage(1)}>«</button>
            <button className="pgb" type="button" disabled={cur <= 1} onClick={() => setPage(cur - 1)}>‹</button>
            <span className="pgn">Page {cur} / {pages}</span>
            <button className="pgb" type="button" disabled={cur >= pages} onClick={() => setPage(cur + 1)}>›</button>
            <button className="pgb" type="button" disabled={cur >= pages} onClick={() => setPage(pages)}>»</button>
            <span className="sp" style={{ flex: 1 }} />
            <select className="pgs" value={taille} onChange={(e) => { setTaille(Number(e.target.value)); setPage(1); }}>
              {TAILLES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <span className="pgl">éléments par page</span>
          </div>
        </div>
      </div>

      {detail && (
        <ModaleRecherche
          detail={detail} onClose={() => setDetail(null)}
          onAProposer={(x) => { setDetail(null); setAProposer(x.id); }}
          onModifier={(x) => { setDetail(null); setEdition({ r: x }); }}
        />
      )}

      {edition && (
        <ModaleRechercheEdition
          depart={edition.r} agentId={agentId}
          onFermer={() => setEdition(null)}
          /* Retour #332 : « à la fin du processus de création on va dire s'il y
             a des biens qui correspondent ». On enchaîne donc sur le panneau
             des biens à proposer, plutôt que de renvoyer l'agent le chercher. */
          onEnregistre={({ id }) => { setEdition(null); setAProposer(id); }}
        />
      )}

      {aProposer && (
        <PanneauAProposer
          rechercheId={aProposer} agentId={agentId}
          onFermer={() => setAProposer(null)}
        />
      )}
    </div>
  );
}
