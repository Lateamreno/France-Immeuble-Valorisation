"use client";

import { agrandirFenetre, FenetreReductible, Modale } from "@/components/modale";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { enregistrerAgents, useAgentCourant } from "@/lib/bo/agent-courant";
import { QUICK_CREATE } from "@/lib/nav";
import type { Agent } from "@/lib/bubble/server";
import { createImmeuble, prospecterEnDecoupe } from "@/lib/bo/actions";
import { FenetreNouveauContact } from "@/components/nouveau-contact";
import { AdresseInput, type AdresseChoisie } from "@/components/adresse-input";
import { ContactPicker } from "@/components/contact-picker";
import { FenetreAjout, ICA, Ligne, Resume } from "@/components/ajout-rapide";
import { ModaleOffre, ModaleProposition, ModaleVisite } from "@/components/actions-rapides";
import { ModaleRechercheEdition } from "@/components/recherche-modale";
import { HoteRedactions, ouvrirRedaction } from "@/components/mails/hote-redaction";
import { contexteRedaction } from "@/lib/bo/mails-actions";

// Icônes des 7 entités (entité + petit « + », comme le BO).
const IC: Record<string, React.ReactNode> = {
  Contact: <><circle cx="10" cy="8" r="3.2" /><path d="M4.5 19.5c.6-3.6 3-5.2 5.5-5.2s4.9 1.6 5.5 5.2" /><path d="M17.5 8.5h4M19.5 6.5v4" /></>,
  Immeuble: <><rect x="4" y="4" width="11" height="16" /><path d="M7.5 8h1.5M11 8h1.5M7.5 12h1.5M11 12h1.5M7.5 16h1.5" /><path d="M17.5 13.5h4M19.5 11.5v4" /></>,
  Recherche: <><circle cx="10" cy="10" r="5.5" /><path d="m18 18-4-4" /><path d="M17.5 8h4M19.5 6v4" /></>,
  Proposition: <><path d="M19 4 4 10l5.5 2.5 2.5 6z" /><path d="M17.5 15.5h4M19.5 13.5v4" /></>,
  Visite: <><path d="M4 14l1.7-4.5h9L16 14" /><rect x="3" y="13.6" width="14" height="3.6" rx="1.2" /><circle cx="6.6" cy="18.6" r="1.2" /><circle cx="13.6" cy="18.6" r="1.2" /><path d="M18.5 8.5h4M20.5 6.5v4" /></>,
  Offre: <><path d="M11 4 4 11l3 3 5.5-5.5M9.5 10.5l5.5 5.5M12.5 13.5l3.5 3.5" /><path d="M17.5 5.5h4M19.5 3.5v4" /></>,
  "E-mail": <><rect x="3" y="6" width="14" height="12" rx="1.5" /><path d="m3 7.5 7 5 7-5" /><path d="M18.5 4.5h4M20.5 2.5v4" /></>,
};

/* Le mandat ne se crée que depuis la fiche du bien : il se numérote au
   registre, se rattache à un bien précis et engage l'agence. Il n'est plus dans
   la barre (MAV, 02/10). Tous les autres ouvrent leur modale (#333 à #336). */

type Ouverte = "Contact" | "Immeuble" | "Recherche" | "Proposition" | "Visite" | "Offre";

// Barre de création rapide fixe en bas — 7 cellules égales (réplique).
export function QuickCreate({ agents = [] }: { agents?: Agent[] }) {
  /* Plusieurs fenêtres peuvent attendre, réduites en bas à droite (MAV, 02/12 :
     « un bouton réduire, comme sur Google Mail »). Recliquer sur une fenêtre
     déjà ouverte la rouvre au lieu d'en créer une seconde. */
  const [ouvertes, setOuvertes] = useState<Ouverte[]>([]);
  const ouvrir = (f: Ouverte) => {
    if (ouvertes.includes(f)) agrandirFenetre(f);
    else setOuvertes((o) => [...o, f]);
  };
  const fermerDe = (f: Ouverte) => () => setOuvertes((o) => o.filter((x) => x !== f));
  const fenetre = (f: Ouverte) => {
    const fermer = fermerDe(f);
    const corps = f === "Contact" ? <NewContactModal agents={agents} onClose={fermer} />
      : f === "Immeuble" ? <NewImmeubleModal agents={agents} onClose={fermer} />
      : f === "Recherche" ? <NouvelleRecherche onFermer={fermer} />
      : f === "Proposition" ? <ModaleProposition onFermer={fermer} />
      : f === "Visite" ? <ModaleVisite onFermer={fermer} />
      : <ModaleOffre onFermer={fermer} />;
    return <FenetreReductible.Provider key={f} value={f}>{corps}</FenetreReductible.Provider>;
  };
  /* Retour #476 : « E-mail » ouvre la fenêtre flottante de rédaction, avec
     l'agent aux commandes et ses messages types. */
  const { slug: agentSlug } = useAgentCourant(agents);
  /* MAV, 21/12 : la fenêtre vit dans l'hôte commun, elle reste ouverte d'une
     page à l'autre. */
  const [chargement, setChargement] = useState(false);
  const ecrire = () => {
    if (chargement) return;
    setChargement(true);
    contexteRedaction(agentSlug || undefined)
      .then((m) => ouvrirRedaction({ agent: m.agent, modeles: m.modeles, flottante: { titre: "Nouveau message" } }))
      .catch(() => undefined)
      .finally(() => setChargement(false));
  };
  /* La barre est sur toutes les pages : elle fait connaître les agents au
     poste, pour que les notes se signent des bonnes initiales. */
  useEffect(() => { enregistrerAgents(agents); }, [agents]);
  return (
    <>
      <div className="bottbar">
        {QUICK_CREATE.map((label) => (
          <button
            key={label}
            type="button"
            title={label === "E-mail" ? "Écrire un e-mail" : `Créer : ${label}`}
            onClick={() => (label === "E-mail" ? ecrire() : ouvrir(label as Ouverte))}
          >
            <svg viewBox="0 0 24 24">{IC[label]}</svg>
            {label}
          </button>
        ))}
      </div>
      {ouvertes.map(fenetre)}
      <HoteRedactions />
    </>
  );
}

function NewContactModal({ agents, onClose }: { agents: Agent[]; onClose: () => void }) {
  const router = useRouter();
  return (
    <FenetreNouveauContact agents={agents} onFermer={onClose}
      onCree={(c) => { onClose(); router.push(`/contact/${c.id}`); }} />
  );
}

/* Sources possibles d'un immeuble, relevées sur le menu déroulant du BO. */
const SOURCES_IMMEUBLE = [
  "Appel à l'agence", "E-mail à contact@", "Interragence", "Parrainage",
  "SeLoger", "LeBonCoin", "LaBonnePierre", "Autre portail immobilier",
  "Linkedin", "Facebook", "Prospection", "Relationnel", "Acheteur", "Notaire",
  "Autre", "Immeuble acheté avec France Immeuble", "Site web",
];

function NewImmeubleModal({ agents, onClose }: { agents: Agent[]; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [adresse, setAdresse] = useState<AdresseChoisie | null>(null);
  const [source, setSource] = useState("");
  /* Par défaut l'agent aux commandes, pas le premier de la liste (#67). */
  const { slug: agent, choisir: setAgent } = useAgentCourant(agents);
  const [proprio, setProprio] = useState<{ id: string; nom: string } | null>(null);
  const [picker, setPicker] = useState(false);
  /* Ce qu'on vend (MAV, 20/11) : un immeuble entier par défaut — rien ne
     change pour qui ne touche pas à la ligne — ou un bien en copropriété, qui
     ouvre les pages « Bail et locataire » et « Copropriété » de la fiche. Le
     type du bien (commerce, logement, cave…) ne se demande pas : il se lit
     dans l'état locatif. */
  const [copro, setCopro] = useState(false);
  /* MAV, 19/12 : un immeuble trouvé par l'agent lui-même peut partir tout de
     suite « à prospecter en découpe ». Cochée d'office en mode Détail. */
  const [prospecter, setProspecter] = useState(
    () => typeof document !== "undefined" && /(?:^|;\s*)fi_mode=decoupe/.test(document.cookie),
  );

  const pret = !!adresse?.ville && !!source;

  const nomAgent = agents.find((a) => a.slug === agent)?.name;
  return (
    <FenetreAjout
      icone={ICA.immeuble} titre="Créer un nouveau bien" onFermer={onClose}
      pied={
        <>
          <span style={{ flex: 1 }} />
          <button className="fadd" type="button" onClick={onClose}>Annuler</button>
          <button
            className="kgo" type="button" disabled={pending || !pret}
            style={pending || !pret ? { opacity: 0.5 } : undefined}
            onClick={() =>
              start(async () => {
                if (!adresse) return;
                const id = await createImmeuble({
                  agentId: agents.find((a) => a.slug === agent)?.id ?? "",
                  ville: adresse.ville ?? "", zipcode: adresse.cp,
                  rue: adresse.rue, numero_rue: adresse.numero,
                  proprietaireId: proprio?.id,
                  source,
                  enCopropriete: copro,
                  geo: adresse.lat !== undefined && adresse.lon !== undefined
                    ? { lat: adresse.lat, lon: adresse.lon, label: adresse.label }
                    : undefined,
                });
                if (prospecter && !copro) {
                  const agentId = agents.find((a) => a.slug === agent)?.id ?? "";
                  await prospecterEnDecoupe([id], agentId).catch(() => undefined);
                }
                onClose();
                router.push(`/bien/${id}`);
              })
            }
          ><span className="ch">›</span> {copro ? "Créer le bien" : "Créer l'immeuble"}</button>
        </>
      }
    >
      <Ligne icone={ICA.immeuble} titre="Que vend-on ?"
        resume={<Resume>{copro ? "Un bien en copropriété" : "Un immeuble entier"}</Resume>}>
        <div className="seg">
          <button type="button" className={!copro ? "on" : undefined} onClick={() => setCopro(false)}>Un immeuble entier</button>
          <button type="button" className={copro ? "on" : undefined} onClick={() => setCopro(true)}>Un bien en copropriété</button>
        </div>
      </Ligne>
      {!copro && (
        <Ligne icone={ICA.immeuble} titre="Vente au détail"
          resume={<Resume vide={!prospecter}>{prospecter ? "À prospecter en découpe" : "Non"}</Resume>}>
          <label className="rl-case" style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={prospecter} onChange={(e) => setProspecter(e.target.checked)} />
            À prospecter en découpe (il arrive dans « À prospecter » du tableau de bord Détail)
          </label>
        </Ligne>
      )}
      <Ligne icone={ICA.repere} titre="Adresse" manque={!adresse?.ville && "Indiquez l'adresse de l'immeuble"}>
        <AdresseInput autoFocus onChoisir={setAdresse} />
        {adresse && (
          <div style={{ fontSize: 12, color: "var(--green)", marginTop: 4 }}>✓ {adresse.label}</div>
        )}
      </Ligne>
      <Ligne icone={ICA.etiquette} titre="Source" manque={!source && "Choisissez la source"}
        resume={source ? <Resume>{source}</Resume> : undefined}>
        <select className={`min${source ? "" : " vide"}`} value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="" />
          {SOURCES_IMMEUBLE.map((s2) => <option key={s2}>{s2}</option>)}
        </select>
      </Ligne>
      <Ligne icone={ICA.personne} titre="Propriétaire"
        resume={proprio ? <Resume>{proprio.nom}</Resume> : <Resume vide>Aucun</Resume>}>
        <div className="mrow" style={{ alignItems: "center" }}>
          {proprio ? (
            <>
              <button type="button" className="fadd" onClick={() => setPicker(true)}>Changer</button>
              <button type="button" className="fadd" onClick={() => setProprio(null)}>Retirer</button>
            </>
          ) : (
            <button type="button" className="fadd" onClick={() => setPicker(true)}>
              + Sélectionner ou créer un propriétaire
            </button>
          )}
        </div>
      </Ligne>
      <Ligne icone={ICA.agent} titre="Suivi par" repliable ouverte={false}
        resume={nomAgent ? <Resume>{nomAgent}</Resume> : undefined}>
        <select className="min" value={agent} onChange={(e) => setAgent(e.target.value)}>
          {agents.map((a) => <option key={a.slug} value={a.slug}>{a.name}</option>)}
        </select>
      </Ligne>
      <div className="aj-lc" style={{ paddingTop: 12, paddingLeft: 18, fontSize: 12, color: "var(--gray-txt)" }}>
        L&apos;immeuble est créé dans « Immeubles à estimer » ; lots et suivi se
        complètent ensuite sur la fiche.
      </div>
      {picker && (
        <ContactPicker
          titre="Sélectionner le propriétaire"
          libelleValider="Choisir ce contact"
          onAnnuler={() => setPicker(false)}
          onValider={(c) => { setProprio({ id: c.id, nom: c.nom }); setPicker(false); }}
        />
      )}
    </FenetreAjout>
  );
}

/**
 * « Recherche » de la barre du bas : on choisit d'abord le fichier (MAV,
 * 31/12 : « plus jamais l'erreur de rentrer une recherche dans le mauvais
 * compte »). Le mode Bloc / Détail ne décide plus à la place de l'agent.
 */
function NouvelleRecherche({ onFermer }: { onFermer: () => void }) {
  const [fichier, setFichier] = useState<"bloc" | "detail" | null>(null);
  if (fichier) {
    return <ModaleRechercheEdition onFermer={onFermer} onEnregistre={onFermer} particulier={fichier === "detail"} />;
  }
  return (
    <Modale titre="Nouvelle recherche — quel fichier ?" onFermer={onFermer} largeur={520}>
      <p style={{ margin: "0 0 12px", fontSize: 13.5 }}>
        Une recherche va dans un seul fichier, et ne reçoit que ses biens.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <button type="button" className="mopt" style={{ textAlign: "left", padding: "10px 12px" }} onClick={() => setFichier("bloc")}>
          <b>Immeubles — Bloc</b><br />
          <span style={{ fontSize: 12.5, fontWeight: 400, color: "var(--slate-2)" }}>Un investisseur qui achète des immeubles entiers ou des murs.</span>
        </button>
        <button type="button" className="mopt" style={{ textAlign: "left", padding: "10px 12px" }} onClick={() => setFichier("detail")}>
          <b>Particulier — Détail</b><br />
          <span style={{ fontSize: 12.5, fontWeight: 400, color: "var(--slate-2)" }}>Un appartement, une maison ou un local, à part : jamais de campagne ni de salve d&apos;immeuble.</span>
        </button>
      </div>
    </Modale>
  );
}
