"use client";

// Réglages › Portails d'annonces : où en est le branchement de SeLoger et de
// Leboncoin, ce qu'il reste à poser, les adresses à leur donner, et les trois
// gestes de mise en service. L'état est lu côté serveur : le navigateur ne
// reçoit que « présent / absent », jamais une valeur.
import { useState, useTransition } from "react";
import { Copier } from "@/components/copier";
import { PublierSeLogerEnLot } from "@/components/seloger-lot";
import { abonnerSeLoger, essayerLeboncoin, essayerSeLoger, releverPortailsMaintenant, retirerEssaiLbc, verifierBranchementLeboncoin, verifierSeLoger } from "@/lib/bo/portails-actions";

export type EtatPortails = {
  seloger: {
    branche: boolean; env: "sandbox" | "production"; manque: string[];
    retours: boolean; contacts: boolean; chiffrement: boolean; enLigne: number;
  };
  leboncoin: {
    branche: boolean; env: "test" | "production"; identifiants: "vercel" | "cle_api" | "aucun"; manque: string[]; blocage?: string; compte: boolean;
    enLigne: number; adresseRetours: string;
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
      {/* En production, l'essai (une annonce fictive créée puis supprimée)
          serait public quelques secondes : il disparaît (MAV, 15/12). */}
      {sl.env !== "production" && (
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || !sl.branche} onClick={() => lancer(essayerSeLoger)}>
          {pending ? "En cours…" : "Essayer le branchement (bac à sable)"}
        </button>
        <span className="rgl-aide">Crée une annonce fictive dans le bac à sable de SeLoger, la relit, lit ses statistiques et la supprime. Ne touche à aucun bien.</span>
      </div>
      )}
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || !sl.branche} onClick={() => lancer(verifierSeLoger)}>
          {pending ? "En cours…" : "Vérifier l'accès"}
        </button>
        <span className="rgl-aide">Demande un jeton et lit nos annonces chez SeLoger, sans rien publier ni modifier. Marche aussi en production.</span>
      </div>
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || !sl.branche || (!sl.retours && !sl.contacts)} onClick={() => lancer(abonnerSeLoger)}>
          {pending ? "En cours…" : "Abonner le BO aux retours de SeLoger"}
        </button>
        <span className="rgl-aide">Dit à SeLoger où pousser les statuts, les adresses des annonces, la note de qualité et les contacts, puis fait l&apos;init des webhooks qu&apos;ils demandent. À refaire une fois en production.</span>
      </div>
      <div className="rgl-env-act">
        <PublierSeLogerEnLot env={sl.env} desactive={pending || !sl.branche} />
        <span className="rgl-aide">Liste les biens qu&apos;on peut publier (statut 6 ou 7, mandat qui autorise la publication en ligne, annonce complète et conforme), avec ce qui manque aux autres ; vous cochez, puis lancez.</span>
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
          ok={lbc.branche}
          libelle="Envoi des annonces"
          detail={lbc.blocage
            ?? (lbc.identifiants === "vercel"
              ? "identifiants en place"
              : "nom de partenaire et clé d'API en place : le BO demande lui-même à Leboncoin le jeton de renouvellement, et le garde chiffré")}
        />
        <Ligne
          ok="info"
          libelle={lbc.env === "production" ? "Production" : "Environnement de test"}
          detail={lbc.env === "production"
            ? "les annonces envoyées sont publiques"
            : "rien de ce qui est envoyé n'est visible du public ; la production s'ouvre en posant LBC_ENV=production, avec les identifiants de production"}
        />
        <Ligne
          ok={lbc.compte}
          libelle="Compte Leboncoin de l'agence"
          detail={lbc.compte
            ? lbc.contrat?.actif ? "donné par Leboncoin à l'activation du contrat" : "posé à la main (LBC_USER_ID)"
            : "inconnu : il arrive avec l'activation du contrat, ou se pose dans Vercel (LBC_USER_ID)"}
        />
        <Ligne
          ok="info"
          libelle="Retours sur les annonces (en ligne, refusée, retirée par la modération)"
          detail={<>
            adresse à donner au chef de projet, en lui demandant la signature « HMAC » : <code>{lbc.adresseRetours}</code> <Copier valeur={lbc.adresseRetours} petit />
          </>}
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
          ok={lbc.secretContrat ? true : "info"}
          libelle="Notification du contrat (activation, résiliation)"
          detail={<>
            {lbc.secretContrat ? "la clé de signature est en place. " : "facultatif — LBC_WEBHOOK_SECRET : la clé que Leboncoin partage pour cette notification. "}
            Adresse : <code>{lbc.adresseContrat}</code> <Copier valeur={lbc.adresseContrat} petit />
          </>}
        />
        <Ligne
          ok={lbc.jetonContacts ? true : "info"}
          libelle="Contacts (annoncés par Leboncoin pour début 2027)"
          detail={<>
            {lbc.jetonContacts ? "le jeton est en place. " : "LBC_LEADS_TOKEN absente (un jeton que nous choisissons). "}
            Adresse : <code>{lbc.adresseContacts}</code> <Copier valeur={lbc.adresseContacts} petit />
          </>}
        />
        <Ligne ok="info" libelle="Annonces en ligne" detail={`${lbc.enLigne}`} />
      </ul>
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || lbc.identifiants === "aucun"} onClick={() => lancer(verifierBranchementLeboncoin)}>
          {pending ? "En cours…" : "Vérifier le branchement Leboncoin"}
        </button>
        <span className="rgl-aide">Demande un jeton d&apos;accès, la liste des comptes que Leboncoin nous rattache et l&apos;ouverture des statistiques. Ne publie rien.</span>
      </div>
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || !lbc.branche || lbc.env === "production"} onClick={() => lancer(essayerLeboncoin)}>
          {pending ? "En cours…" : "Essayer l'envoi (environnement de test)"}
        </button>
        <span className="rgl-aide">Envoie une annonce fictive dans l&apos;environnement de test de Leboncoin, la met à jour, puis la supprime. Ne touche à aucun bien.</span>
      </div>
      <div className="rgl-env-act">
        <button type="button" className="fchip" disabled={pending || !lbc.branche || lbc.env === "production"} onClick={() => lancer(retirerEssaiLbc)}>
          {pending ? "En cours…" : "Retirer l'annonce d'essai"}
        </button>
        <span className="rgl-aide">Leboncoin refuse un retrait tant qu&apos;il traite l&apos;annonce : si l&apos;essai n&apos;a pas pu la supprimer, ce bouton le refait quelques minutes plus tard.</span>
      </div>

      {retour && (
        <div className={retour.ok ? "rgl-ok" : "rgl-err"}>
          {retour.message}
          {retour.details && retour.details.length > 0 && <ul className="rgl-ptl-d">{retour.details.map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}
    </>
  );
}
