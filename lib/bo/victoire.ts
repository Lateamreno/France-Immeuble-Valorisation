// Victoire Vauclair, l'assistante des relances aux vendeurs — les règles, sans
// réseau (CLAUDE.md §7.7).
//
// MAV, 04/12 : « les estimations qu'on ne veut pas relancer ou qui ne sont pas
// urgentes, on les met en 100 % relances automatiques, et elles repassent chez
// l'agent avec une alerte si le gars répond » ; « Victoire l'assistante […]
// assistante pour chaque agent à qui la fiche appartient » ; puis : « ça part
// avec un bouton transférer à un collègue (passer en relance automatique avec
// Victoire Vauclair) qui rebascule automatiquement aux retours des vendeurs,
// acquéreurs et autres ». Et : vendeurs avec Victoire, acquéreurs en
// automatique direct (les relances des dossiers envoyés).
//
// La fiche reste à l'agent (`AGENT` ne bouge pas : c'est lui qui signe le
// mandat, lui que Victoire présente). Elle porte `victoire` :
//   en_cours → Victoire relance le propriétaire, J+2, J+7, J+15 ;
//   rendue   → quelqu'un a répondu : la fiche revient à l'agent, alerte ;
//   terminee → trois relances sans réponse : Victoire s'arrête, la fiche
//              reste à l'agent, rien n'est classé (MAV : « on ne classe
//              jamais sans un non ferme »).
//
// Les e-mails partent de SA boîte (v.vauclair@…, branchée dans Mails comme
// celle d'un agent, sous l'identifiant VICTOIRE.id).

import { nomSignature, telSignature } from "../signature";
/** L'identifiant sous lequel la boîte de Victoire est rangée (fi_boite_agent). */
export const VICTOIRE = { id: "fi_victoire", prenom: "Victoire", nom: "Vauclair", nomComplet: "Victoire Vauclair" } as const;

/** Les relances, en jours (calendaires) depuis le départ ; envoyées un jour ouvré. */
export const DELAIS_VICTOIRE = [2, 7, 15] as const;

export type Victoire = {
  etat: "en_cours" | "rendue" | "terminee";
  /** Le transfert : quand, par qui. */
  depuis: string;
  par?: string;
  /** L'agent à qui la fiche appartient (celui que Victoire présente). */
  agent?: string;
  /** Le point de départ des relances : l'envoi de l'estimation, ou le transfert s'il est plus récent. */
  depart: string;
  /** La date d'envoi de l'estimation, pour le texte. */
  estimationLe?: string;
  relances: { le: string; n: number; objet: string; a: string }[];
  rendueLe?: string;
  motif?: string;
  /** L'agent a vu l'alerte. */
  vu?: boolean;
};

const date = (s?: string) => { const t = s ? Date.parse(s) : NaN; return Number.isFinite(t) ? t : undefined; };

/** Le départ : l'envoi de l'estimation, ou le transfert s'il vient après. */
export function departVictoire(estimationLe: string | undefined, transfert: string): string {
  const e = date(estimationLe);
  const t = date(transfert) ?? Date.now();
  return new Date(e !== undefined && e > t ? e : t).toISOString();
}

/** La relance due (1, 2 ou 3), ou rien. Une seule par jour de Paris. */
export function relanceVictoireDue(v: Victoire, maintenant: Date, jourParis: (d: Date) => string): number | undefined {
  if (v.etat !== "en_cours") return undefined;
  const n = v.relances.length;
  if (n >= DELAIS_VICTOIRE.length) return undefined;
  const d = date(v.depart);
  if (d === undefined) return undefined;
  const derniere = v.relances[n - 1];
  if (derniere && jourParis(new Date(derniere.le)) === jourParis(maintenant)) return undefined;
  const jours = (maintenant.getTime() - d) / 86_400_000;
  return jours >= DELAIS_VICTOIRE[n] ? n + 1 : undefined;
}

export type ContexteVictoire = {
  civilite?: string;
  nom?: string;
  ville?: string;
  agentPrenom?: string;
  agentNom?: string;
  agentTel?: string;
  estimationLe?: string;
};

const jjmmaaaa = (s?: string) => {
  const t = date(s);
  return t === undefined ? undefined : new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" }).replace(/^1 /, "1er ");
};

/** « Bonjour Monsieur Dupont, » — sans civilité ni nom, « Bonjour, ». */
export function salutation(c: ContexteVictoire): string {
  const civ = /^(monsieur|madame)$/i.test(c.civilite ?? "") ? c.civilite! : undefined;
  const nom = (c.nom ?? "").trim();
  if (civ && nom) return `Bonjour ${civ} ${nom.charAt(0).toUpperCase()}${nom.slice(1).toLowerCase()},`;
  return "Bonjour,";
}

/**
 * Les trois messages — texte à faire valider par MAV avant l'allumage. Le
 * cadrage du 04/12 : « bonne réception, votre avis, un échange pour faire le
 * point », la même à J+7 puis J+15 sans réponse ; jamais un message qui ferme
 * la porte.
 */
/** « BRUNET » → « Brunet », « FIESCHI-PAUWELS » → « Fieschi-Pauwels ». */
export const nomPropre = (t: string) => t.trim().toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

/** « de Romain », « d'Antoine », « d'Hélène ». */
export const de = (t: string) => (/^[aeiouyhàâéèêëîïôöùûü]/i.test(t.trim()) ? `d'${t.trim()}` : `de ${t.trim()}`);

export function messageVictoire(n: number, c: ContexteVictoire): { objet: string; corps: string } {
  const ville = c.ville?.trim();
  const sujet = `Estimation de votre immeuble${ville ? ` de ${ville}` : ""}`;
  const agent = [c.agentPrenom, c.agentNom].filter(Boolean).map((x) => nomPropre(String(x))).join(" ").trim() || "votre conseiller";
  const prenom = c.agentPrenom?.trim() ? nomPropre(c.agentPrenom) : agent;
  const quand = jjmmaaaa(c.estimationLe);
  const lignes: string[] = [salutation(c), ""];
  if (n === 1) {
    lignes.push(
      `Je suis Victoire Vauclair, assistante ${de(agent)} chez France Immeuble. ${prenom} vous a adressé${quand ? ` le ${quand}` : ""} l'estimation de votre immeuble${ville ? ` de ${ville}` : ""}, et je souhaitais m'assurer que vous l'aviez bien reçue.`,
      "",
      `Votre avis nous intéresse : ${prenom} se tient à votre disposition pour en échanger et faire le point avec vous. Un simple retour à ce message suffit pour convenir d'un moment.`,
    );
  } else if (n === 2) {
    lignes.push(
      `Je me permets de revenir vers vous au sujet de l'estimation de votre immeuble${ville ? ` de ${ville}` : ""}. Avez-vous pu en prendre connaissance ?`,
      "",
      `${prenom} serait heureux d'avoir votre avis et d'en discuter avec vous, au moment qui vous convient.`,
    );
  } else {
    lignes.push(
      `Je reviens vers vous une dernière fois au sujet de l'estimation de votre immeuble${ville ? ` de ${ville}` : ""}.`,
      "",
      `Si votre projet a évolué ou s'il n'est plus d'actualité, n'hésitez pas à nous le dire. ${prenom} reste à votre disposition pour en parler, aujourd'hui comme plus tard.`,
    );
  }
  /* La signature commune (MAV, 10/12), avec la ligne d'assistante. */
  lignes.push("", "Cordialement", "", nomSignature("Victoire Vauclair"), `Assistante ${de(c.agentPrenom || c.agentNom ? nomSignature(agent) : agent)}`, "France Immeuble",
    ...(c.agentTel ? [`Ligne directe ${de(prenom)} : ${telSignature(c.agentTel)}`] : []));
  return { objet: n === 1 ? sujet : `Re : ${sujet}`, corps: lignes.join("\n") };
}

/** Le premier signe de vie depuis le départ, ou rien. */
export function signeDeVie(
  depart: string,
  signes: { le: string; quoi: string }[],
): { le: string; quoi: string } | undefined {
  const d = date(depart) ?? 0;
  return signes
    .filter((s) => (date(s.le) ?? 0) >= d)
    .sort((a, b) => (date(a.le) ?? 0) - (date(b.le) ?? 0))[0];
}

/**
 * Ce que montre l'onglet « Victoire » du tableau de bord (MAV, 10/12 : « voir
 * ce qu'elle gère en ce moment ») : ses relances en cours, et ce qu'elle a
 * rendu ou terminé tant que l'agent n'a pas cliqué « C'est noté ».
 */
export const dansLaVueVictoire = (v?: Victoire | null): boolean => !!v && (v.etat === "en_cours" || !v.vu);

/** La pastille de la carte : « Victoire · 1/3 », « Victoire vous rend la fiche ». */
export function pastilleVictoire(v?: Victoire | null): { texte: string; ton: "victoire" | "alerte" | "fin" } | undefined {
  if (!v) return undefined;
  if (v.etat === "en_cours") return { texte: `Victoire · ${v.relances.length}/${DELAIS_VICTOIRE.length}`, ton: "victoire" };
  if (v.etat === "rendue" && !v.vu) return { texte: `Rendu par Victoire${v.motif ? ` : ${v.motif}` : ""}`, ton: "alerte" };
  if (v.etat === "terminee" && !v.vu) return { texte: "Victoire : 3 relances sans réponse", ton: "fin" };
  return undefined;
}
