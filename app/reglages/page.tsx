// Réglages de l'agence — l'écran d'administration du BO (retour #191).
import { lireReglages } from "@/lib/bo/reglages";
import { ReglagesAgence } from "@/components/reglages-agence";
import { ReglagesEnvois, type EtatEnvois } from "@/components/reglages-envois";
import { ReglagesPortails, type EtatPortails } from "@/components/reglages-portails";
import { ReglagesReseaux } from "@/components/reglages-reseaux";
import { ReglagesRelancesAuto } from "@/components/reglages-relances-auto";
import { photoUrl } from "@/lib/bo/dossier";
import { Equipe, type LigneEquipe } from "@/components/equipe";
import { compteCourant, estMav, exigerDirection, peutReviser, tousLesComptes } from "@/lib/auth/comptes";
import { fetchAll, getAgents } from "@/lib/bubble/server";

export const dynamic = "force-dynamic";

/**
 * L'état des routes d'envoi, calculé ici pour que rien de secret ne descende :
 * le navigateur ne reçoit que « présent / absent » et les adresses affichées.
 */
async function etatEnvois(): Promise<EtatEnvois> {
  const [{ masseConfiguree, expediteurDe, receptionSousDomaine, alerteReception }, { etatSms, PLAFOND_SMS, NUMERO_STOP }] = await Promise.all([
    import("@/lib/bo/mail"),
    import("@/lib/bo/sms"),
  ]);
  const domaine = process.env.MASSE_DOMAINE?.trim().replace(/^@/, "");
  /* Le sous-domaine sait-il recevoir une réponse ? (MAV, 11/10 : « mail erroné ») */
  const reception = masseConfiguree() && domaine ? await receptionSousDomaine() : null;
  return {
    masse: {
      configure: masseConfiguree(),
      expediteur: domaine ? `<agent>@${domaine}` : expediteurDe() || "non défini",
      plafondJour: Math.max(1, Number(process.env.PLAFOND_JOUR ?? 4000)),
      reception: reception
        ? { domaine: reception.domaine, recoit: reception.recoit, alerte: reception.recoit === false ? alerteReception(reception.domaine) : undefined }
        : null,
    },
    sms: {
      ...etatSms(),
      plafond: PLAFOND_SMS,
      numeroStop: NUMERO_STOP,
      secretWebhook: !!process.env.MAILINGVOX_WEBHOOK_SECRET?.trim(),
    },
    siteUrl: process.env.SITE_URL?.trim() || null,
    /* L'essai RCS (02/11) : au compte de MAV seulement, comme l'outil de revue. */
    essaiRcs: await peutReviser(),
  };
}

/** Où en est le branchement des portails d'annonces : « présent / absent », jamais une valeur. */
async function etatPortails(): Promise<EtatPortails> {
  const [{ configSeLoger }, { configLeboncoin }, { annoncesEnLigne }, { chiffrementDisponible }] = await Promise.all([
    import("@/lib/bo/seloger-serveur"),
    import("@/lib/bo/leboncoin-serveur"),
    import("@/lib/bo/portails-serveur"),
    import("@/lib/mails/coffre"),
  ]);
  const sl = configSeLoger();
  const [lbc, enLigne, enLigneLbc] = await Promise.all([configLeboncoin(), annoncesEnLigne("seloger"), annoncesEnLigne("lbc")]);
  const hote = `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || "france-immeuble-valorisation.vercel.app"}`;
  const secret = (nom: string) => (process.env[nom]?.trim().length ?? 0) >= 16;
  return {
    seloger: {
      branche: sl.branche, env: sl.env, manque: sl.manque,
      retours: secret("SELOGER_WEBHOOK_SECRET"), contacts: secret("SELOGER_LEADS_KEY"),
      chiffrement: chiffrementDisponible(), enLigne,
    },
    leboncoin: {
      branche: lbc.branche, env: lbc.env, identifiants: lbc.identifiants, manque: lbc.manque, blocage: lbc.blocage, compte: !!lbc.reglages.userId,
      enLigne: enLigneLbc, adresseRetours: `${hote}/api/leboncoin/feedback`,
      contrat: lbc.contrat ? { actif: lbc.contrat.actif, annonces: lbc.contrat.annonces, fin: lbc.contrat.fin } : null,
      secretContrat: !!(process.env.LBC_WEBHOOK_SECRET?.trim() || process.env.LBC_API_KEY?.trim()), jetonContacts: !!process.env.LBC_LEADS_TOKEN?.trim(),
      adresseContrat: `${hote}/api/leboncoin/contrat`, adresseContacts: `${hote}/api/leboncoin/leads`,
    },
  };
}

/** L'équipe : chaque agent, son accès au BO et son rôle (MAV, 27/10). */
async function equipe(): Promise<LigneEquipe[]> {
  const [agents, comptes, moi, fiches] = await Promise.all([getAgents(), tousLesComptes(), compteCourant(),
    fetchAll("agentfi", undefined, 50).catch(() => [] as Record<string, unknown>[])]);
  const t = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  return agents.map((a) => {
    const c = comptes.find((x) => x.agent_id === a.id);
    const f = fiches.find((x) => String(x._id) === a.id) ?? {};
    return {
      agentId: a.id, nom: a.name, actifBo: a.actif, couleur: a.color, initiales: a.initials,
      fiche: { prenom: t(f["prénom"]), nom: t(f.nom), portable: t(f["portable (TXT)"]) || t(f.portable), poste: t(f.Poste), email: t(f.email) },
      photo: a.photo ? photoUrl(a.photo) : undefined,
      compte: c ? {
        id: c.id, email: c.email, role: c.role, actif: c.actif,
        invite: !!c.user_id, active: !!c.derniere_connexion, derniere: c.derniere_connexion, moi: c.id === moi?.id,
      } : null,
    };
  }).sort((x, y) => Number(!!y.compte) - Number(!!x.compte) || Number(y.actifBo) - Number(x.actifBo) || x.nom.localeCompare(y.nom));
}

export default async function PageReglages() {
  /* Réservé à la direction (MAV, 27/10). */
  await exigerDirection();
  const [initial, envois, portails, lignes] = await Promise.all([lireReglages(), etatEnvois(), etatPortails(), equipe()]);
  return (
    <ReglagesAgence
      initial={initial}
      envois={<><ReglagesEnvois etat={envois} /><ReglagesRelancesAuto /><ReglagesPortails etat={portails} /><ReglagesReseaux /></>}
      equipe={<Equipe lignes={lignes} gereMdp={await estMav()} />}
    />
  );
}
