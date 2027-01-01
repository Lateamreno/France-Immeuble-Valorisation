// Envoi d'e-mails depuis l'app (estimation au propriétaire, avec le dossier
// PDF en pièce jointe).
//
// SMTP volontairement, pas d'API propriétaire : la même implémentation marche
// avec la boîte OVH de France Immeuble (ssl0.ovh.net) comme avec SendGrid
// (smtp.sendgrid.net, identifiant « apikey »). Changer de route se fait par
// variables d'environnement, sans retoucher le code.
//
// Délivrabilité — ce qui compte pour ne pas tomber en spam :
//   • on écrit TOUJOURS depuis une adresse du domaine, jamais depuis
//     l'adresse du destinataire ni celle d'un tiers ;
//   • l'estimation part de l'adresse de l'agent qui l'a faite — c'est une
//     adresse du domaine, donc la signature reste alignée, et le propriétaire
//     répond naturellement à son interlocuteur ;
//   • le domaine doit publier SPF (autorisant la route choisie), DKIM et
//     DMARC — voir README-mail.md.
import nodemailer from "nodemailer";

export type PieceJointe = { filename: string; content: Buffer; contentType?: string };

/** Filet de recette : si MAIL_REDIRECT est posée, TOUT part vers cette
 *  adresse au lieu du vrai destinataire. La preview travaille sur les vraies
 *  données — un essai ne doit pas atterrir chez un propriétaire. */
const REDIRECT = () => process.env.MAIL_REDIRECT?.trim();

const CONF = () => ({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT ?? 465),
  user: process.env.SMTP_USER,
  pass: process.env.SMTP_PASS,
  from: process.env.MAIL_FROM,
});

/** L'app sait-elle envoyer ? Sinon l'écran reste en préparation manuelle. */
export function mailConfigure() {
  const c = CONF();
  return !!(c.host && c.user && c.pass && c.from);
}

/* ============================ Envoi en masse ============================
 *
 * Une salve ne doit PAS sortir de la boîte personnelle d'un agent, et pas
 * seulement pour lui éviter trois cents lignes dans ses « Envoyés ».
 *
 *  · Les boîtes OVH et Exchange plafonnent le nombre de messages sortants par
 *    heure et par jour. Une salve de mille contacts est coupée en route, quand
 *    elle ne fait pas suspendre le compte.
 *  · Une plainte pour courrier non sollicité abîme la réputation de l'adresse
 *    qui a envoyé. Si c'est l'adresse personnelle de l'agent, ce sont ses
 *    échanges quotidiens qui partent ensuite en indésirables.
 *
 * D'où une seconde route, dédiée : un relais d'envoi — SendGrid en pratique
 * (`smtp.sendgrid.net`, identifiant littéral `apikey`, mot de passe = la clé),
 * mais le code ne présume de rien, c'est du SMTP — avec sa propre adresse
 * d'expédition. Règle ferme : la poser sur un SOUS-DOMAINE dédié
 * (agence.france-immeuble.fr), et pas sur le domaine courant. Une campagne qui
 * tourne mal n'entame alors rien de la messagerie de tous les jours.
 *
 * Ce que l'agent garde malgré tout : la réponse lui revient à LUI, par le
 * Reply-To. */

const MASSE = () => ({
  host: process.env.MASSE_SMTP_HOST,
  port: Number(process.env.MASSE_SMTP_PORT ?? 587),
  user: process.env.MASSE_SMTP_USER,
  pass: process.env.MASSE_SMTP_PASS,
  from: process.env.MASSE_FROM,
  /* Le sous-domaine d'envoi. Posé, chaque agent expédie sous SON adresse —
     r.voci@agence.france-immeuble.fr — au lieu d'une adresse de service
     partagée. Une salve garde ainsi un visage, ce qui compte plus qu'on ne
     croit à l'ouverture.

     Deux choses à ne pas se raconter :
       · ça ne cloisonne PAS la réputation entre agents. Les messageries la
         calculent au niveau du DOMAINE signataire, pas de l'adresse. Le
         cloisonnement qu'on obtient est celui du sous-domaine face au domaine
         de tous les jours — celui-là est réel, et il suffit.
       · l'adresse doit exister pour de bon, en renvoi vers la vraie boîte de
         l'agent. Un client de messagerie qui ignore le Reply-To — il y en a —
         répondrait dans le vide. */
  domaine: process.env.MASSE_DOMAINE?.trim().replace(/^@/, ""),
});

/** La route d'envoi en masse est-elle branchée ? */
export function masseConfiguree() {
  const c = MASSE();
  return !!(c.host && c.user && c.pass && (c.from || c.domaine));
}

/**
 * L'expéditeur affiché d'une salve.
 *
 * Avec `MASSE_DOMAINE`, l'adresse est celle de l'agent portée sur le
 * sous-domaine d'envoi : on reprend la partie locale de sa vraie adresse
 * (`r.voci`), pour que la convention maison n'ait pas deux orthographes.
 * Sans elle, on retombe sur l'adresse de service `MASSE_FROM`.
 *
 * Le nom affiché fait l'essentiel du travail : c'est lui que presque tous les
 * clients de messagerie montrent, l'adresse ne venant qu'après.
 */
export function expediteurDe(agent?: { nom?: string; email?: string }) {
  const c = MASSE();
  if (!c.domaine) return c.from ?? "";
  const local = (agent?.email ?? "").split("@")[0].trim().toLowerCase();
  if (!local) return c.from ?? "";
  const nom = (agent?.nom ?? "").trim();
  const adresse = `${local}@${c.domaine}`;
  /* MAV (25/09, premier envoi) : « d'habitude je suis identifié quand j'envoie
     un e-mail, et là il y a écrit MF en miniature ». La vignette, c'est la
     messagerie du destinataire qui la fabrique à partir du nom affiché — « M »
     de Marc-Antoine, « F » de France Immeuble. Le nom affiché est donc celui
     de l'agent, seul : la vignette porte ses initiales, et la messagerie qui
     le connaît déjà le reconnaît sur le nom. La marque reste dans l'adresse. */
  return nom ? `${nom} <${adresse}>` : adresse;
}

/**
 * Le transport de la salve, RÉUTILISÉ d'un message à l'autre.
 *
 * Il était fabriqué à chaque message : deux cents destinataires, c'était deux
 * cents connexions SMTP ouvertes et refermées, chacune avec sa poignée de main
 * TLS. Lent — de l'ordre d'une seconde par message avant même d'écrire quoi que
 * ce soit — et mal vu des relais, qui comptent les connexions autant que les
 * messages.
 *
 * `pool` garde la connexion ouverte ; `maxConnections: 1` et `rateDelta/
 * rateLimit` tiennent une cadence régulière plutôt qu'une rafale, ce que les
 * grandes messageries préfèrent nettement. `maxMessages` renouvelle la
 * connexion de temps en temps, parce que beaucoup de relais la coupent
 * d'eux-mêmes au bout d'un certain nombre d'envois.
 */
let poolMasse: nodemailer.Transporter | null = null;
let poolCle = "";

function transportMasse() {
  const c = MASSE();
  const cle = `${c.host}:${c.port}:${c.user}`;
  if (poolMasse && poolCle === cle) return poolMasse;
  poolMasse?.close();
  poolCle = cle;
  poolMasse = nodemailer.createTransport({
    host: c.host,
    port: c.port,
    secure: c.port === 465,
    requireTLS: c.port !== 465,
    auth: { user: c.user!, pass: c.pass! },
    /* Quatre connexions, pas une (MAV, 05/10 : 2,5 s par message avec une
       seule) : c'est la pièce jointe de plusieurs Mo qui prend le temps, et
       quatre messages peuvent la pousser en même temps. La cadence reste
       tenue à 4 par seconde, tous canaux confondus. */
    pool: true,
    maxConnections: 4,
    maxMessages: 50,
    rateDelta: 1000,
    rateLimit: 4,
  });
  return poolMasse;
}

/** L'adresse d'expédition des salves, pour l'afficher avant d'envoyer. */
export function expediteurMasse(agent?: { nom?: string; email?: string }) {
  return expediteurDe(agent);
}

/* ---------------- Le sous-domaine reçoit-il le courrier ? ----------------
 *
 * MAV (11/10) : « j'ai un client qui m'a dit que ça faisait mail erroné ».
 * Trouvé : `agence.france-immeuble.fr` portait bien les clés SendGrid (DKIM)
 * mais AUCUN serveur de réception — ni MX, ni A. Le `Reply-To` est juste (la
 * vraie boîte de l'agent), et la plupart des réponses reviennent bien. Mais
 * dès qu'un client fait « Répondre à tous » (Gmail y ajoute l'expéditeur
 * affiché), que sa messagerie ignore le `Reply-To`, ou qu'il recopie l'adresse
 * qu'il voit, le message part vers `ma.voci@agence.france-immeuble.fr` et
 * revient en « adresse erronée ».
 *
 * Le code ne peut pas poser un MX : c'est une ligne chez OVH, et des renvois
 * vers les vraies boîtes (§7.1 le disait déjà). Ce qu'il peut faire, c'est
 * regarder avant chaque salve et le dire, pour qu'on ne découvre plus ça par
 * un client. Verdict gardé dix minutes.
 *
 * La question est posée en DNS-sur-HTTPS (résolveur public de Google) plutôt
 * qu'au résolveur du système : la fonction tourne sur Vercel comme sur un poste
 * de recette, et doit répondre pareil partout. Si personne ne répond, on ne
 * tranche pas (`null`) : pas d'alerte sur un doute. */
let verdictReception: { domaine: string; recoit: boolean | null; a: number } | null = null;

/** Vrai si le domaine a au moins un serveur de courrier entrant (MX, sinon A). */
async function domaineRecoit(domaine: string): Promise<boolean | null> {
  const demander = async (type: "MX" | "A") => {
    const r = await fetch(
      `https://dns.google/resolve?name=${encodeURIComponent(domaine)}&type=${type}`,
      { headers: { Accept: "application/dns-json" }, cache: "no-store", signal: AbortSignal.timeout(4000) },
    );
    if (!r.ok) throw new Error(`DNS ${r.status}`);
    const j = (await r.json()) as { Status?: number; Answer?: { type: number; data: string }[] };
    if (j.Status !== 0 && j.Status !== 3) throw new Error(`DNS statut ${j.Status}`);
    const code = type === "MX" ? 15 : 1;
    return (j.Answer ?? []).some((a) => a.type === code && a.data);
  };
  try {
    if (await demander("MX")) return true;
    /* Sans MX, le courrier va à l'adresse A du domaine : ça compte aussi. */
    return await demander("A");
  } catch {
    return null;
  }
}

/**
 * Le sous-domaine d'envoi des salves, et s'il sait recevoir une réponse.
 * `domaine` vide quand les salves partent d'une adresse de service (`MASSE_FROM`).
 */
export async function receptionSousDomaine(): Promise<{ domaine: string; recoit: boolean | null }> {
  const domaine = MASSE().domaine ?? "";
  if (!domaine) return { domaine: "", recoit: null };
  if (verdictReception && verdictReception.domaine === domaine && Date.now() - verdictReception.a < 10 * 60_000) {
    return { domaine, recoit: verdictReception.recoit };
  }
  const recoit = await domaineRecoit(domaine);
  verdictReception = { domaine, recoit, a: Date.now() };
  return { domaine, recoit };
}

/** La phrase d'alerte, la même partout où une salve s'annonce. */
export function alerteReception(domaine: string, agent?: { email?: string }): string {
  const local = (agent?.email ?? "").split("@")[0].trim().toLowerCase() || "<agent>";
  return `Le sous-domaine ${domaine} ne reçoit pas le courrier (pas de serveur MX) : une réponse adressée à `
    + `${local}@${domaine} — « Répondre à tous », ou une messagerie qui ignore le « Répondre à » — revient en `
    + "« adresse erronée ». À poser chez OVH : un MX sur ce sous-domaine et un renvoi de chaque adresse d'agent vers sa vraie boîte.";
}

/**
 * Un message de salve, par le relais dédié.
 *
 * `List-Unsubscribe` : sans lui, au-delà de 5 000 messages par jour, les
 * grandes messageries considèrent un envoi groupé comme suspect, et le bouton
 * « désabonnement » de leur interface devient « signaler comme spam ». En
 * dessous de ce volume il est facultatif, et il a un prix : Gmail annonce
 * alors « e-mail lié à une liste de distribution ». Voir plus bas.
 */
export async function envoyerEnMasse(m: {
  to: string;
  subject: string;
  text: string;
  /** L'agent : c'est à lui que la réponse doit revenir. */
  replyTo?: string;
  /** Et c'est sous son nom que le message part, si le sous-domaine est posé. */
  agent?: { nom?: string; email?: string };
  /** Le dossier, l'état locatif… (retour #359). */
  pieces?: { nom: string; contenu: Buffer; type?: string }[];
  /**
   * Envoi DIFFÉRÉ, en secondes Unix (retour #360).
   *
   * SendGrid sait retenir un message : l'en-tête `X-SMTPAPI` porte un
   * `send_at`, et le relais le garde jusqu'à l'heure dite. Pas de file
   * d'attente à tenir de notre côté, donc pas de tâche planifiée qui pourrait
   * ne jamais se réveiller.
   *
   * DEUX LIMITES À CONNAÎTRE : SendGrid refuse au-delà de 72 heures, et un
   * message déjà confié ne s'annule plus depuis ici. C'est pour ça que la
   * confirmation à l'écran le dit avant le clic.
   */
  differeA?: number;
  /** Identifiant imposé : il porte le jeton d'une campagne (lib/bo/campagnes.ts),
   *  qu'une réponse citera dans In-Reply-To. */
  messageId?: string;
  /** La page de désinscription du destinataire (campagnes). */
  desabonnementUrl?: string;
}) {
  const c = MASSE();
  if (!masseConfiguree()) {
    throw new Error(
      "Route d'envoi en masse non configurée (MASSE_SMTP_HOST / MASSE_SMTP_USER / MASSE_SMTP_PASS, "
      + "puis MASSE_DOMAINE ou MASSE_FROM).",
    );
  }
  const expediteur = expediteurDe(m.agent) || c.from;
  const t = transportMasse();

  const vers = REDIRECT();
  const desabo = m.replyTo ?? expediteur;
  const entetes: Record<string, string> = {};
  /* MAV (25/09, premier envoi) : « sur les e-mails reçus il y avait écrit
     "e-mail lié à une liste de distribution", ça ne le faisait pas avant ».
     C'est `List-Unsubscribe` qui le fait dire à Gmail : dès qu'un message
     porte cet en-tête, la messagerie l'annonce comme un envoi de liste et
     propose « Se désabonner ». Le BO Bubble ne le posait pas. Google ne
     l'exige qu'au-delà de 5 000 messages par jour ; en dessous, c'est un
     arbitrage entre l'image d'une conversation et le bouton de désabonnement.
     MAV tranche pour la conversation : l'en-tête ne part plus, sauf à poser
     MASSE_DESABONNEMENT=1 sur Vercel le jour où le volume l'imposera. */
  if (desabo && process.env.MASSE_DESABONNEMENT === "1") {
    entetes["List-Unsubscribe"] = (m.desabonnementUrl ? `<${m.desabonnementUrl}>, ` : "")
      + `<mailto:${String(desabo).replace(/.*<|>.*/g, "")}?subject=Desabonnement>`;
    /* Dit aux messageries que le désabonnement est traité sans que le
       destinataire ait à écrire quoi que ce soit d'autre. */
    entetes["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  /* MAV (25/09, premier envoi) : « le lien qui était censé être un transfer.it,
     c'est un lien de ouf à rallonge ». SendGrid réécrit chaque lien pour
     compter les clics (url9542.agence.france-immeuble.fr/ls/click?upn=…) et
     glisse un pixel d'ouverture. On ne veut ni l'un ni l'autre : le lien reste
     celui qu'on a écrit. Le même en-tête porte l'envoi différé. */
  const smtpapi: Record<string, unknown> = {
    filters: {
      clicktrack: { settings: { enable: 0 } },
      opentrack: { settings: { enable: 0 } },
    },
  };
  if (m.differeA && m.differeA > Math.floor(Date.now() / 1000)) smtpapi.send_at = Math.floor(m.differeA);
  entetes["X-SMTPAPI"] = JSON.stringify(smtpapi);

  /* MAV (29/09) : « quand il y a des erreurs je veux savoir si c'est MailingVox
     ou SendGrid ». Chaque erreur de cette route dit d'où elle vient. */
  try {
    const info = await t.sendMail({
      from: expediteur,
      to: vers || m.to,
      replyTo: m.replyTo || undefined,
      subject: vers ? `[ESSAI → ${m.to}] ${m.subject}` : m.subject,
      text: vers ? `— Envoi de recette. Destinataire réel : ${m.to} —\n\n${m.text}` : m.text,
      attachments: m.pieces?.map((p) => ({
        filename: p.nom,
        content: p.contenu,
        contentType: p.type,
      })),
      headers: Object.keys(entetes).length ? entetes : undefined,
      messageId: m.messageId,
    });
    return String(info.messageId ?? "");
  } catch (e) {
    throw new Error(`SendGrid (${c.host ?? "relais de masse"}) : ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Domaine de l'expéditeur d'une salve (sous-domaine d'envoi), pour poser
 *  l'identifiant de message qui porte le jeton de rattachement. */
export function domaineMasse(agent?: { nom?: string; email?: string }) {
  const m = expediteurDe(agent).match(/@([^>\s]+)/);
  return m?.[1] ?? domaineEnvoi();
}

/** Domaine d'envoi, pour fabriquer les identifiants de message. */
export function domaineEnvoi() {
  const from = CONF().from ?? "";
  return from.split("@")[1]?.replace(/[>\s]/g, "") || "france-immeuble.fr";
}

export async function envoyerMail(m: {
  to: string;
  subject: string;
  text: string;
  /** Expéditeur affiché. Doit rester sur le domaine authentifié, sinon la
   *  signature ne s'aligne plus et le message part en spam. */
  from?: string;
  replyTo?: string;
  cc?: string;
  bcc?: string;
  /** Copie cachée demandée par l'agent, en plus de la sienne. */
  bccSup?: string;
  /** Identifiant de message imposé — il porte le jeton de rattachement, que
   *  toute réponse renverra dans `In-Reply-To`. Voir lib/bo/rattachement.ts. */
  messageId?: string;
  attachments?: PieceJointe[];
  /** La version mise en forme, en plus du texte (rappel du lundi). */
  html?: string;
}) {
  const c = CONF();
  if (!mailConfigure()) throw new Error("Envoi non configuré (SMTP_HOST / SMTP_USER / SMTP_PASS / MAIL_FROM)");

  const t = nodemailer.createTransport({
    host: c.host,
    port: c.port,
    // 465 = TLS implicite, 587 = STARTTLS : les deux routes possibles.
    secure: c.port === 465,
    /* En 587, exiger STARTTLS : sans ça, un serveur qui ne l'annonce pas
       laisserait partir identifiants et message en clair. */
    requireTLS: c.port !== 465,
    auth: { user: c.user!, pass: c.pass! },
  });

  const vers = REDIRECT();
  const info = await t.sendMail({
    from: m.from || c.from,
    to: vers || m.to,
    cc: vers ? undefined : m.cc || undefined,
    // En redirection, pas de copie cachée : tout arrive déjà au même endroit.
    bcc: vers ? undefined : [m.bcc, m.bccSup].filter(Boolean).join(", ") || undefined,
    replyTo: m.replyTo || undefined,
    messageId: m.messageId,
    subject: vers ? `[ESSAI → ${m.to}] ${m.subject}` : m.subject,
    text: vers
      ? `— Envoi de recette. Destinataire réel : ${m.to}${m.cc ? ` · copie : ${m.cc}` : ""}${m.bcc ? ` · copie cachée : ${m.bcc}` : ""} —\n\n${m.text}`
      : m.text,
    html: m.html,
    attachments: m.attachments,
  });
  return String(info.messageId ?? "");
}

/* ================= Envoi depuis la boîte de l'agent =================
 *
 * Doctrine de MAV : chaque agent a sa propre boîte, branchée dans le BO. Un
 * message envoyé par l'application doit donc partir de SA boîte — l'adresse
 * que le destinataire connaît, et où il retrouvera sa copie dans « Envoyés ».
 *
 * La route SMTP commune ci-dessus reste en secours : elle sert tant qu'aucune
 * boîte n'est branchée. Concrètement, il n'y a rien de plus à poser en
 * variables d'environnement — l'agent renseigne sa boîte dans l'écran, et
 * l'envoi suit. */

/** La boîte d'un agent, ou `null` s'il n'en a pas branché. */
async function boiteAgent(agentId?: string) {
  if (!agentId) return null;
  const [{ getAgents }, { boiteDe }] = await Promise.all([
    import("@/lib/bubble/server"),
    import("@/lib/mails/boites"),
  ]);
  const agents = await getAgents().catch(() => []);
  return await boiteDe(agentId, agents).catch(() => null);
}

/**
 * L'adresse en copie cachée des e-mails « de service » (retour #443) : MAV
 * veut « être en copie cachée pour savoir si c'est bien parti et voir si les
 * liens fonctionnent toujours ». `MAIL_COPIE` sur Vercel, sinon la boîte de
 * l'agent qui envoie.
 */
export async function adresseCopieCachee(agentId?: string): Promise<string | undefined> {
  const fixe = process.env.MAIL_COPIE?.trim();
  if (fixe) return fixe;
  const b = await boiteAgent(agentId);
  return b?.adresse || undefined;
}

/** Y a-t-il une façon d'envoyer : une boîte d'agent, ou la route commune ? */
export async function envoiPossible(agentId?: string): Promise<boolean> {
  if (mailConfigure()) return true;
  if (agentId) return !!(await boiteAgent(agentId));
  const [{ getAgents }, { toutesLesBoites }] = await Promise.all([
    import("@/lib/bubble/server"),
    import("@/lib/mails/boites"),
  ]);
  const agents = await getAgents().catch(() => []);
  return (await toutesLesBoites(agents).catch(() => [])).length > 0;
}

/**
 * Envoie pour le compte d'un agent : sa boîte d'abord, la route commune sinon.
 *
 * `messageIdPour` reçoit le domaine réellement utilisé — c'est lui qui porte le
 * jeton de rattachement, et il doit correspondre à l'expéditeur, sinon
 * certaines messageries réécrivent l'identifiant et la réponse ne se rattache
 * plus à rien.
 */
export async function envoyerPourAgent(
  agentId: string | undefined,
  m: {
    to: string;
    subject: string;
    text: string;
    /** La version mise en forme, quand le message en a une (le rapport de
     *  commercialisation). `text` reste le repli des messageries sans mise en
     *  forme. Portée par la boîte de l'agent seulement. */
    html?: string;
    cc?: string;
    bcc?: string;
    replyTo?: string;
    attachments?: PieceJointe[];
    messageIdPour?: (domaine: string) => string;
    /** Expéditeur affiché — n'a de sens que sur la route commune. */
    from?: string;
    /** Copie cachée à n'ajouter QUE sur la route commune : quand le message
     *  part de la boîte de l'agent, il l'a déjà dans ses « Envoyés ». */
    bccSiCommun?: string;
    /** Retour #479 : `false` pour ce qui n'est pas de la correspondance —
     *  commercialisation, relances, salves — qui ne doit pas encombrer les
     *  « Envoyés » de l'agent. Par défaut, un message part avec sa copie. */
    copieEnvoyes?: boolean;
    /** MAV, 19/11/26 : un message INDIVIDUEL part de la boîte de l'agent, ou ne
     *  part pas. Sans boîte branchée, on refuse au lieu de passer par une
     *  adresse de service que le destinataire ne connaît pas. */
    boiteObligatoire?: boolean;
    /** Répondre dans le fil d'un message reçu (retour #691) : sa boîte seulement. */
    inReplyTo?: string;
    references?: string[];
    /** En-têtes en plus, portés par la boîte de l'agent seulement. */
    entetes?: Record<string, string>;
  },
): Promise<{
  messageId: string;
  expediteur: string;
  via: "boite" | "smtp";
  /** Faux quand le message est parti mais n'a pas pu être copié dans
   *  « Envoyés » : c'est exactement le cas où l'agent ne le retrouve nulle
   *  part et croit que l'envoi a échoué. */
  copieDansEnvoyes?: boolean;
  /** Pourquoi la copie a échoué, en clair (#475). */
  copieErreur?: string;
}> {
  const b = await boiteAgent(agentId);
  if (b) {
    const { envoyerDepuis } = await import("@/lib/mails/client");
    const domaine = b.adresse.split("@")[1] ?? domaineEnvoi();
    /* Une erreur dit quelle boîte, chez qui : « Boîte x@y (ex5.mail.ovh.net) »
       n'est pas « SendGrid », et ce n'est pas la même personne à appeler. */
    let r;
    try {
      r = await envoyerDepuis(b, {
        to: m.to,
        cc: m.cc,
        cci: m.bcc,
        objet: m.subject,
        texte: m.text,
        html: m.html,
        messageId: m.messageIdPour?.(domaine),
        inReplyTo: m.inReplyTo,
        references: m.references,
        pieces: m.attachments,
        sansCopie: m.copieEnvoyes === false,
        entetes: m.entetes,
      });
    } catch (e) {
      throw new Error(`Boîte ${b.adresse} (${b.smtp.host}) : ${e instanceof Error ? e.message : String(e)}`);
    }
    return {
      messageId: r.messageId, expediteur: b.adresse, via: "boite",
      copieDansEnvoyes: r.copieDansEnvoyes,
      copieErreur: r.copieErreur,
    };
  }

  if (m.boiteObligatoire) {
    throw new Error(
      "Message non envoyé : la boîte e-mail de l'agent n'est pas branchée. Un message individuel part de sa propre "
      + "adresse, pas d'une adresse de service. Branchez-la dans Mails › Ma boîte e-mail.",
    );
  }
  if (!mailConfigure()) {
    throw new Error(
      "Aucune boîte e-mail branchée pour cet agent, et pas de route d'envoi commune. "
      + "Branchez la boîte dans Mails → Ma boîte e-mail.",
    );
  }
  let messageId: string;
  try {
    messageId = await envoyerMail({
      to: m.to,
      subject: m.subject,
      text: m.text,
      cc: m.cc,
      bcc: [m.bcc, m.bccSiCommun].filter(Boolean).join(", ") || undefined,
      from: m.from,
      replyTo: m.replyTo,
      attachments: m.attachments,
      messageId: m.messageIdPour?.(domaineEnvoi()),
    });
  } catch (e) {
    throw new Error(`Route SMTP commune (${CONF().host ?? "?"}) : ${e instanceof Error ? e.message : String(e)}`);
  }
  return { messageId, expediteur: CONF().from ?? "", via: "smtp" };
}
