import { TopBar } from "@/components/topbar";
import { getAgents } from "@/lib/bubble/server";

export const dynamic = "force-dynamic";

/* ESSAI — maquette de l'onglet « Documents » d'une opération de découpe
   (MAV, 18/12/26), sur Nanterre. Ne pas livrer : rien n'est branché. */

const ETAPES = ["Prospection", "Estimation de découpe", "Mission et mandat", "Prestataires", "Prestations", "Offre aux locataires", "Commercialisation", "Actes"];
const ICI = 4;

type Doc = { t: string; c: string; etat: string; ton?: "ok" | "or" | "gris"; gestes: string[] };
const GROUPES: [string, Doc[]][] = [
  ["Proposer la découpe", [
    { t: "Proposition commerciale — vente à la découpe", c: "Bloc 1,9 M€ contre découpe 2,84 M€ (+49 %), frais d'opération, deux formules, déroulé et bilan net vendeur", etat: "Version 2", ton: "ok", gestes: ["Aperçu", "Nouvelle version"] },
    { t: "Contrat de mission de structuration", c: "Formule forfaitaire : 2 000 € par lot occupé, 1 500 € par lot vide — 21 500 € TTC (acompte 5 000 €)", etat: "Signé le 18/08/26", ton: "ok", gestes: ["PDF signé"] },
    { t: "Mandat exclusif par lots n° 2106", c: "15 lots, prix lot par lot, 5 % TTC du net vendeur, 4 % si le locataire achète — inscrit au registre", etat: "Signé le 24/08/26", ton: "ok", gestes: ["PDF signé", "Avenant de prix"] },
  ]],
  ["Choisir les prestataires", [
    { t: "Messages aux intervenants", c: "Mairie, géomètre, diagnostiqueur, notaire, syndic, commissaire de justice — 7 modèles, envoyés de ta boîte", etat: "7 modèles", ton: "or", gestes: ["Écrire"] },
    { t: "Comparatif des devis", c: "Géomètre 3 devis, notaire 3, diagnostics 3 — 12 778 € à 24 796 € face à un budget de 17 475 €", etat: "Retenus : notaire, diagnostics", ton: "or", gestes: ["Aperçu", "Ajouter un devis"] },
  ]],
  ["Prestations en cours", [
    { t: "Courrier d'information aux locataires", c: "Un par lot : accès pour le géomètre et le diagnostiqueur, droit de préférence, prix, simulation de prêt", etat: "Lot 1 : 20/08/26", ton: "ok", gestes: ["Aperçu", "Refaire"] },
    { t: "Fiche d'accès pour les artisans", c: "Lot, étage, porte et coordonnées des locataires — à ne pas diffuser", etat: "À jour du 18/08/26", ton: "ok", gestes: ["Télécharger"] },
    { t: "Grille de prix prévisionnelle", c: "Deux avis d'agences par lot, prix moyen 2 825 255 € HAI — le mandat retient le plus haut", etat: "Faite", ton: "ok", gestes: ["Aperçu", "Saisir un avis"] },
    { t: "État descriptif de division et règlement", c: "Chez le notaire, d'après le plan du géomètre", etat: "À déposer", ton: "gris", gestes: ["Déposer"] },
  ]],
  ["À venir", [
    { t: "Offres de vente aux locataires (loi de 1975)", c: "Une par lot occupé, au net vendeur ; recommandé puis commissaire de justice ; le délai de deux mois part de la réception", etat: "Pas encore", ton: "gris", gestes: ["Préparer"] },
    { t: "Dossier de chaque lot", c: "Photos, plan, copropriété et charges, taxe foncière — pour les annonces Leboncoin et SeLoger", etat: "Pas encore", ton: "gris", gestes: ["Préparer"] },
  ]],
];

const TON = { ok: { background: "#e8f6e4", color: "#2f8a1e" }, or: { background: "#f6f0db", color: "#8c7a33" }, gris: { background: "#eee", color: "#6c7781" } };

export default async function MaquetteDocuments() {
  const agents = (await getAgents().catch(() => [])).filter((a) => a.actif);
  return (
    <>
      <TopBar title="Nanterre (92) — 55 rue Volant" enCours={23} enAttente={3} vue="cours" agent="tous les agents" agentSlug="tous"
        agents={[...agents.map((a) => ({ slug: a.slug, name: a.name.split(" ")[0], couleur: a.color, initiales: a.initials })), { slug: "tous", name: "tous les agents", initiales: "Tous" }]} />
      <div style={{ padding: "14px 26px 60px", maxWidth: 1180 }}>
        <div className="ftabs" style={{ justifyContent: "flex-start" }}>
          {["Opération", "Lots (11)", "Documents", "Prestataires", "Locataires", "Suivi"].map((t) => (
            <button key={t} type="button" className={`ftab${t === "Documents" ? " on" : ""}`}>{t}</button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 4, margin: "6px 0 18px" }}>
          {ETAPES.map((e, i) => (
            <div key={e} style={{ flex: 1, textAlign: "center" }}>
              <div style={{ height: 6, borderRadius: 3, background: i < ICI ? "#b6a359" : i === ICI ? "#d9cc94" : "#e3e3e3" }} />
              <div style={{ fontSize: 11.5, marginTop: 5, color: i === ICI ? "var(--slate)" : "var(--gray-txt)", fontWeight: i === ICI ? 700 : 400 }}>{e}</div>
            </div>
          ))}
        </div>
        {GROUPES.map(([g, docs]) => (
          <div key={g}>
            <div className="fh2">{g}</div>
            {docs.map((d) => (
              <div key={d.t} className="chrow" style={{ background: "#fff", padding: "11px 14px" }}>
                <svg viewBox="0 0 24 24" width="22" height="22" style={{ flex: "none", stroke: "var(--slate-2)", fill: "none", strokeWidth: 1.7 }}>
                  <path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 16h6" /></svg>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="t">{d.t}</div>
                  <div className="c">{d.c}</div>
                </div>
                <span style={{ ...TON[d.ton ?? "gris"], fontSize: 12, fontWeight: 700, borderRadius: 12, padding: "3px 10px", whiteSpace: "nowrap" }}>{d.etat}</span>
                {d.gestes.map((x, i) => (
                  <button key={x} type="button" className={i === 0 && d.ton === "gris" ? "savebar-go" : "fadd"}>{x}</button>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
