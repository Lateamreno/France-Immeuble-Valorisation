"use client";

// Réglages › Réseaux sociaux : connecter la page Facebook (et l'Instagram qui
// lui est relié) et la page LinkedIn de France Immeuble. Connecter ou
// débrancher : MAV seul ; les autres voient l'état.
import { useEffect, useState, useTransition } from "react";
import { debrancherReseau, etatReseaux } from "@/lib/bo/reseaux-actions";
import type { Branchement } from "@/lib/bo/reseaux-serveur";
import type { Reseau } from "@/lib/bo/reseaux";

const MOTIFS: Record<string, string> = {
  connecte: "Connexion enregistrée.",
  refuse: "Connexion refusée : rien n'a changé.",
  etat: "La demande de connexion a expiré ou ne vient pas de ce BO : recommencez.",
  client_absent: "Les identifiants de l'application ne sont pas posés dans Vercel.",
  erreur: "La connexion a échoué.",
};

export function ReglagesReseaux() {
  const [etat, setEtat] = useState<Record<Reseau, Branchement> | null>(null);
  const [mav, setMav] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texte: string } | null>(null);
  const [bientot, setBientot] = useState(false);
  const [pending, start] = useTransition();

  const relire = () => etatReseaux().then((r) => {
    if (!r.ok) return;
    setEtat(r.etat); setMav(r.mav);
    const fin = r.etat.linkedin.expireLe ? new Date(r.etat.linkedin.expireLe).getTime() : null;
    setBientot(fin !== null && fin - Date.now() < 7 * 86_400_000);
  }).catch(() => undefined);
  useEffect(() => {
    /* Le retour de Meta ou de LinkedIn se lit dans l'adresse, après le premier rendu. */
    void relire().then(() => {
      const u = new URL(window.location.href);
      const r = u.searchParams.get("reseaux");
      if (!r) return;
      const [p, ...m] = r.split("_");
      const motif = m.join("_");
      const detail = u.searchParams.get("detail");
      setMsg({ ok: motif === "connecte", texte: `${p === "meta" ? "Facebook et Instagram" : "LinkedIn"} : ${MOTIFS[motif] ?? motif}${detail ? ` (${detail})` : ""}` });
    });
  }, []);

  const debrancher = (p: "meta" | "linkedin") => start(async () => {
    const r = await debrancherReseau(p);
    setMsg({ ok: r.ok, texte: r.message });
    await relire();
  });

  const ligne = (nom: string, b: Branchement | undefined, detail?: string) => (
    <div className="dif-dest-c">
      <div className="h"><span className="t">{nom}<small>{b?.pret ? detail : b?.manque ?? "…"}</small></span>
        <span className={`dif-pastille ${b?.pret ? "online" : "hors"}`}>{b?.pret ? "Connecté" : "Non connecté"}</span></div>
    </div>
  );
  const meta = etat?.facebook.compte;
  const li = etat?.linkedin;
  const fin = li?.expireLe ? new Date(li.expireLe) : null;

  return (
    <section id="reseaux">
      <h2 className="fsub">Réseaux sociaux : Facebook, Instagram et LinkedIn</h2>
      <p className="rgl-aide">
        Pour publier un bien depuis sa fiche (Diffusion), sur la page Facebook, l&apos;Instagram relié et la page LinkedIn de
        France Immeuble. Rien ne part sans le clic d&apos;un agent sur la fiche.
      </p>
      <div className="dif-dest">
        {ligne("Facebook", etat?.facebook, meta?.pageNom ? `Page « ${meta.pageNom} »` : undefined)}
        {ligne("Instagram", etat?.instagram, meta?.instagramNom ? `@${meta.instagramNom}` : undefined)}
        {ligne("LinkedIn", li, fin ? `Page n° ${li?.compte?.organisation ?? "?"} — connexion valable jusqu'au ${fin.toLocaleDateString("fr-FR")}` : undefined)}
      </div>
      {bientot && <div className="dif-bloc att"><b>LinkedIn</b>La connexion expire bientôt (LinkedIn la limite à 60 jours) : reconnectez le BO.</div>}
      {mav ? (
        <div className="ptl-gestes">
          <a className="savebar-go" href="/api/reseaux/meta/connexion">{etat?.facebook.pret ? "Reconnecter Facebook et Instagram" : "Connecter Facebook et Instagram"}</a>
          <a className="savebar-go" href="/api/reseaux/linkedin/connexion">{li?.pret ? "Reconnecter LinkedIn" : "Connecter LinkedIn"}</a>
          {etat?.facebook.pret && <button type="button" className="fadd" disabled={pending} onClick={() => debrancher("meta")}>Débrancher Meta</button>}
          {li?.pret && <button type="button" className="fadd" disabled={pending} onClick={() => debrancher("linkedin")}>Débrancher LinkedIn</button>}
        </div>
      ) : <p className="mhint">Seul Marc-Antoine connecte ou débranche les réseaux sociaux.</p>}
      {mav && meta?.autresPages && meta.autresPages.length > 0 && (
        <p className="mhint">
          Autres pages Facebook que vous administrez :{" "}
          {meta.autresPages.map((p, i) => (
            <span key={p.id}>{i > 0 && " · "}<a href={`/api/reseaux/meta/connexion?page=${encodeURIComponent(p.id)}`}>prendre « {p.nom} »</a></span>
          ))}
        </p>
      )}
      {msg && <div className={`dif-bloc ${msg.ok ? "ok" : "att"}`}>{msg.texte}</div>}
    </section>
  );
}
