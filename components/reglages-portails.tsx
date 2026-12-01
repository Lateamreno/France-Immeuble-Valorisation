"use client";

// Réglages › Portails d'annonces : où en est le branchement de SeLoger et de
// Leboncoin, ce qu'il reste à poser, les adresses à leur donner, et les trois
// gestes de mise en service. L'état est lu côté serveur : le navigateur ne
// reçoit que « présent / absent », jamais une valeur.
import { useState, useTransition } from "react";
import { Copier } from "@/components/copier";
import { abonnerSeLoger, essayerSeLoger, releverPortailsMaintenant } from "@/lib/bo/portails-actions";

export type EtatPortails = {
  seloger: {
    branche: boolean; env: "sandbox" | "production"; manque: string[];
    retours: boolean; contacts: boolean; chiffrement: boolean; enLigne: number;
  };
  leboncoin: {
    identifiants: boolean; manque: string[]; blocage?: string; compte: boolean;
    contrat: { actif: boolean; annonces?: number; fin?: string } | null;
    secretContrat: boolean; jetonContacts: boolean; adresseContrat: string; adresseContacts: string;
  };
};

function Ligne({ ok, libelle, detail }: { ok: boolean | "info"; libelle: string; detail?: React.ReactNode }) {
  return (
    <li className={`rgl-env-l ${ok === "info" ? "info" : ok ? "ok" : "ko"}`}>
      <span className="rgl-env-p" aria-hidden>{ok === "info" ? "·" : ok ? "✓" : "!"}</span>
      <span><b>{libelle}</b>{detail && <> — {detail}</>}</span>
    </li>
  );
}

const jour = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "");

export function ReglagesPortails({ etat }: { etat: EtatPortails }) {
  const [pending, start] = useTransition();
  const [retour, setRetour] = useState<{ ok: boolean; message: string; details?: string[] } | null>(null);
  const sl = etat.seloger;
  const lbc = etat.leboncoin;
  const lancer = (geste: () => Promise<{ ok: boolean; message: string; details?: string[] }>) =>
    start(async () => { setRetour(null); setRetour(await geste()); });

  return (
    <>
      <h2 className="fsub">Portails d&apos;annonces : SeLoger et Leboncoin</h2>
      <p className="rgl-aide">
        Une annonce ne part que sur un clic, depuis l&apos;écran Diffusion d&apos;un bien. Tant qu&apos;un portail
        n&apos;est pas branché, ce clic fait une simulation : l&apos;annonce est vérifiée, rien n&apos;est envoyé.
      </p>

      <h3 className="rgl-ptl-t">SeLoger</h3>
      <ul className="rgl-env">
        <Ligne
          ok={sl.branche}
          libelle="Identifiants"
          detail={sl.branche ? "en place" : `à poser dans Vercel : ${sl.manque.join(", ")}`}
        />
        <Ligne
          ok="info"
          libelle={sl.env === "production" ? "Production" : "Bac à sable"}
          detail={sl.env === "production"
            ? "les annonces envoyées sont publiques"
            : "rien de ce qui est envoyé n'est visible du public ; la production s'ouvre en posant SELOGER_ENV=production, après l'accord de SeLoger"}
        />
        <Ligne
          ok={sl.retours}
          libelle="Retours sur les annonces (statut, adresse publique, note de qualité)"
          detail={sl.retours ? "le secret est en place : abonner une fois, ci-dessous" : "SELOGER_WEBHOOK_SECRET absente (un secret que nous choisissons, 16 caractères au moins)"}
        />
        <Ligne
          ok={sl.contacts}
          libelle="Contacts (messages et appels sur une annonce)"
          detail={sl.contacts ? "la clé est en place : abonner une fois, ci-dessous" : "SELOGER_LEADS_KEY absente (une clé que nous choisissons, 16 caractères au moins)"}
        />
        {sl.branche && !sl.chiffrement && (
          <Ligne ok={false} libelle="Jeton d'accès" detail="la clé de chiffrement du BO est absente : le jeton de SeLoger ne peut pas être gardé 24 h comme ils l'exigent" />
        )}
        <Ligne ok="info" libelle="Annonces en ligne" detail={`${sl.enLigne}`} />
      </ul>
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || !sl.branche || sl.env === "production"} onClick={() => lancer(essayerSeLoger)}>
          {pending ? "En cours…" : "Essayer le branchement (bac à sable)"}
        </button>
        <span className="rgl-aide">Crée une annonce fictive dans le bac à sable de SeLoger, la relit, lit ses statistiques et la supprime. Ne touche à aucun bien.</span>
      </div>
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || !sl.branche || (!sl.retours && !sl.contacts)} onClick={() => lancer(abonnerSeLoger)}>
          {pending ? "En cours…" : "Abonner le BO aux retours de SeLoger"}
        </button>
        <span className="rgl-aide">Dit à SeLoger où pousser les statuts, les adresses des annonces, la note de qualité et les contacts. À faire une fois, depuis la version en ligne.</span>
      </div>
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || !sl.branche} onClick={() => lancer(releverPortailsMaintenant)}>
          {pending ? "En cours…" : "Relever maintenant"}
        </button>
        <span className="rgl-aide">Relit le statut, les vues et les contacts de chaque annonce en ligne. Fait d&apos;office chaque matin à 8 h.</span>
      </div>

      <h3 className="rgl-ptl-t">Leboncoin</h3>
      <ul className="rgl-env">
        <Ligne
          ok={lbc.identifiants && !lbc.blocage}
          libelle="Envoi des annonces"
          detail={lbc.blocage ?? "prêt"}
        />
        <Ligne
          ok={lbc.compte}
          libelle="Compte Leboncoin de l'agence"
          detail={lbc.compte
            ? lbc.contrat?.actif ? "donné par Leboncoin à l'activation du contrat" : "posé à la main (LBC_USER_ID)"
            : "inconnu : il arrive avec l'activation du contrat, ou se pose dans Vercel (LBC_USER_ID)"}
        />
        <Ligne
          ok={lbc.contrat ? lbc.contrat.actif : "info"}
          libelle="Contrat de diffusion"
          detail={lbc.contrat
            ? lbc.contrat.actif
              ? `actif${lbc.contrat.annonces !== undefined ? `, ${lbc.contrat.annonces} annonces` : ""}${lbc.contrat.fin ? `, jusqu'au ${jour(lbc.contrat.fin)}` : ""}`
              : "résilié : Leboncoin nous l'a notifié"
            : "aucune notification reçue de Leboncoin pour l'instant"}
        />
        <Ligne
          ok={lbc.secretContrat}
          libelle="Notification du contrat"
          detail={<>
            {lbc.secretContrat ? "la clé de signature est en place. " : "LBC_WEBHOOK_SECRET absente (la clé que Leboncoin partage). "}
            Adresse à donner au chargé de projet : <code>{lbc.adresseContrat}</code> <Copier valeur={lbc.adresseContrat} petit />
          </>}
        />
        <Ligne
          ok={lbc.jetonContacts ? true : "info"}
          libelle="Contacts (annoncés par Leboncoin pour début 2027)"
          detail={<>
            {lbc.jetonContacts ? "le jeton est en place. " : "LBC_LEADS_TOKEN absente (un jeton que nous choisissons). "}
            Adresse à donner : <code>{lbc.adresseContacts}</code> <Copier valeur={lbc.adresseContacts} petit />
          </>}
        />
      </ul>

      {retour && (
        <div className={retour.ok ? "rgl-ok" : "rgl-err"}>
          {retour.message}
          {retour.details && retour.details.length > 0 && <ul className="rgl-ptl-d">{retour.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}
    </>
  );
}
