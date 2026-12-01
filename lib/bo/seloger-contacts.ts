/**
 * Un contact reçu de SeLoger — API « Seeker Leads » 1.5.1 — ramené à ce que
 * le BO sait ranger : une personne, un moyen de la joindre, un message, et le
 * bien dont il s'agit.
 *
 * Pur, testé. SeLoger n'envoie pas le contact dans sa notification : il
 * l'annonce (`leadId`), et le BO va le lire. Quatre catégories :
 *  - CLASSIFIED : quelqu'un a écrit depuis une annonce ;
 *  - CALL_TRACKING : quelqu'un a appelé le numéro de l'annonce ;
 *  - AGENCY : quelqu'un a écrit à l'agence, hors de toute annonce ;
 *  - PROPERTY_SEARCH : quelqu'un a déposé une recherche auprès de l'agence.
 *
 * Lecture de leur documentation : docs/PORTAILS-SELOGER.md §6.
 */

const S = (v: unknown, max = 5000): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const N = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const O = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export type ContactSeLoger = {
  leadId: string;
  categorie: "CLASSIFIED" | "CALL_TRACKING" | "AGENCY" | "PROPERTY_SEARCH";
  /** Notre identifiant du bien (`FI:<fiche>`), quand le contact vient d'une annonce. */
  identifiantBien?: string;
  prenom?: string;
  nom?: string;
  email?: string;
  telephone?: string;
  message: string;
  /** « Acheter » ou « Vendre », quand la personne l'a dit : c'est ce qui range la fiche contact. */
  projet?: string;
};

export type LectureContact = { ok: true; contact: ContactSeLoger } | { ok: false; raison: string };

/** Le numéro à garder : un portable vérifié d'abord, puis un portable, puis le premier. */
function telephone(numeros: unknown): string | undefined {
  const l = (Array.isArray(numeros) ? numeros : []).map(O).filter((n) => S(n.number, 40));
  const choisi = l.find((n) => n.type === "MOBILE" && n.verified === true) ?? l.find((n) => n.type === "MOBILE") ?? l[0];
  return S(choisi?.number, 40);
}

const duree = (s: number) => (s < 60 ? `${Math.round(s)} s` : `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")}`);

const INTENTIONS: Record<string, { texte: string; projet?: string }> = {
  SELL: { texte: "souhaite vendre", projet: "Vendre" },
  BUY: { texte: "souhaite acheter", projet: "Acheter" },
  RENT: { texte: "souhaite louer" },
  MANAGE: { texte: "cherche une gestion locative" },
  ASK_A_QUESTION: { texte: "pose une question" },
};

const euros = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} €`;

/** Les critères d'une recherche déposée chez SeLoger, en une phrase. */
function criteres(lead: Record<string, unknown>): string | undefined {
  const p = O(lead.propertySearch ?? lead.search ?? lead.psearch);
  const m = O(lead.metadata);
  const src = Object.keys(p).length ? p : m;
  const geo = O(src.geo);
  const budget = O(src.budget);
  const espaces = O(src.spaces);
  const lieux = [S(geo.city, 80), ...(Array.isArray(geo.postalCodes) ? geo.postalCodes.map((x) => S(x, 10)) : []), ...(Array.isArray(geo.departments) ? geo.departments.map((x) => S(x, 10)) : [])].filter(Boolean);
  const morceaux = [
    Array.isArray(src.estateType) && src.estateType.length ? `type ${src.estateType.map(String).join(", ").toLowerCase()}` : undefined,
    lieux.length ? `secteur ${lieux.join(", ")}` : undefined,
    N(budget.amountMax) ? `budget jusqu'à ${euros(N(budget.amountMax)!)}` : N(budget.amountMin) ? `budget à partir de ${euros(N(budget.amountMin)!)}` : undefined,
    N(espaces.spaceMin) ? `${N(espaces.spaceMin)} m² au moins` : undefined,
  ].filter(Boolean);
  return morceaux.length ? morceaux.join(" ; ") : undefined;
}

/**
 * Lit un contact tel que `GET /leads/{leadId}` le rend. Un contact qu'on ne
 * peut pas rappeler (ni e-mail ni téléphone : appel masqué, ou personne ayant
 * fait effacer ses données) n'est pas rangé — et on dit pourquoi.
 */
export function lireContactSeLoger(brut: unknown): LectureContact {
  const lead = O(brut);
  const meta = O(lead.metadata);
  const leadId = S(meta.leadId, 120);
  if (!leadId) return { ok: false, raison: "Contact sans identifiant." };
  const demande = O(lead.contactRequest);
  const bien = S(O(lead.property).offererEstateId, 200);
  const base = {
    leadId,
    identifiantBien: bien,
    prenom: S(demande.firstName, 80),
    nom: S(demande.lastName, 80),
    email: S(demande.email, 200)?.toLowerCase(),
    telephone: telephone(demande.phoneNumbers),
  };
  /* La catégorie est dans `metadata` ; à défaut, la forme du contact la dit. */
  const categorie = S(meta.leadCategory, 40) ?? (lead.callDetails ? "CALL_TRACKING" : bien ? "CLASSIFIED" : undefined);

  if (categorie === "CALL_TRACKING") {
    const appel = O(lead.callDetails);
    const numero = S(appel.seekerPhoneNumber, 40);
    if (!numero) return { ok: false, raison: "Appel sans numéro : personne à rappeler." };
    const d = N(appel.duration);
    const message = appel.status === "ANSWERED"
      ? `Appel reçu sur le numéro de l'annonce SeLoger${d ? `, ${duree(d)}` : ""}.`
      : `Appel manqué sur le numéro de l'annonce SeLoger${appel.isVoiceMail === true ? " (messagerie)" : ""} : à rappeler.`;
    return { ok: true, contact: { ...base, categorie, telephone: numero, message } };
  }

  if (!base.email && !base.telephone) return { ok: false, raison: "Ni e-mail ni téléphone (données effacées à la demande de la personne, ou jamais données)." };
  const texte = S(demande.message);

  if (categorie === "CLASSIFIED") {
    return { ok: true, contact: { ...base, categorie, message: texte ?? "Demande de renseignements depuis l'annonce SeLoger." } };
  }
  if (categorie === "AGENCY") {
    const i = INTENTIONS[S(meta.seekerIntention, 40) ?? ""];
    return {
      ok: true,
      contact: { ...base, identifiantBien: undefined, categorie, projet: i?.projet, message: [i ? `Contact SeLoger adressé à l'agence : ${i.texte}.` : "Contact SeLoger adressé à l'agence.", texte].filter(Boolean).join("\n\n") },
    };
  }
  if (categorie === "PROPERTY_SEARCH") {
    const c = criteres(lead);
    const types = Array.isArray(lead.distributionType) ? lead.distributionType.map(String) : Array.isArray(meta.distributionType) ? meta.distributionType.map(String) : [];
    return {
      ok: true,
      contact: {
        ...base, identifiantBien: undefined, categorie, projet: types.includes("BUY") ? "Acheter" : undefined,
        message: [`Recherche déposée sur SeLoger${c ? ` : ${c}` : ""}.`, texte].filter(Boolean).join("\n\n"),
      },
    };
  }
  return { ok: false, raison: `Catégorie de contact inconnue : ${categorie ?? "absente"}.` };
}

/** « FI:app_123 » → « app_123 » : la fiche du bien, d'après l'identifiant que nous avons donné à SeLoger. */
export function ficheDeIdentifiant(identifiant: string | undefined): string | undefined {
  const id = identifiant?.startsWith("FI:") ? identifiant.slice(3) : undefined;
  return id && /^[A-Za-z0-9_-]{6,120}$/.test(id) ? id : undefined;
}
