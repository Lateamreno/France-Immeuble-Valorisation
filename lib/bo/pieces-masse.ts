// Une pièce jointe dans un envoi de masse (salve des Mails, campagne du module
// Mailing). MAV, 08/12 : « dans les salves il faut que je puisse mettre des PJ
// quand même, quitte à ce que tu me dises attention pas plus de X envois par
// jour ».
//
// Pourquoi une limite : les messageries jugent une pièce jointe envoyée à
// beaucoup de destinataires qui ne l'attendent pas comme un signal de spam, et
// c'est le sous-domaine d'envoi (`agence.`) qui en paie le prix — celui de
// toutes les relances groupées. Rien ici ne bloque l'envoi, hors le poids
// (au-delà, le message serait refusé ou tronqué chez beaucoup de destinataires) :
// l'écran prévient, MAV décide. Pur, sans réseau.

/** Envois conseillés par jour quand le message porte une pièce jointe. */
export const PJ_MASSE_JOUR_CONSEILLE = 300;
/** Poids conseillé des pièces d'un envoi de masse (un PDF de dossier tient dedans). */
export const PJ_MASSE_OCTETS_CONSEILLE = 2 * 1024 * 1024;
/** Poids au-delà duquel un envoi de masse est refusé. */
export const PJ_MASSE_OCTETS_MAX = 5 * 1024 * 1024;

const mo = (o: number) => `${(o / 1_048_576).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;

/**
 * Ce que l'écran dit avant l'envoi. `destinataires` : ceux de cet envoi ;
 * `dejaAujourdhui` : les messages de masse déjà partis aujourd'hui.
 */
export function avertissementPjMasse(a: { destinataires: number; octets: number; dejaAujourdhui?: number }): {
  bloque?: string; attention: string[];
} {
  const attention: string[] = [];
  if (a.octets > PJ_MASSE_OCTETS_MAX) {
    return { bloque: `Pièces jointes trop lourdes pour un envoi de masse : ${mo(a.octets)} (${mo(PJ_MASSE_OCTETS_MAX)} au plus). Mettez plutôt un lien de téléchargement.`, attention };
  }
  if (a.octets > PJ_MASSE_OCTETS_CONSEILLE) {
    attention.push(`${mo(a.octets)} de pièces jointes : au-delà de ${mo(PJ_MASSE_OCTETS_CONSEILLE)}, une partie des messageries rangent le message en indésirables.`);
  }
  const total = a.destinataires + (a.dejaAujourdhui ?? 0);
  if (a.destinataires > PJ_MASSE_JOUR_CONSEILLE) {
    attention.push(`Attention : avec une pièce jointe, pas plus de ${PJ_MASSE_JOUR_CONSEILLE} envois par jour. Celui-ci en compte ${a.destinataires} : étalez-le sur ${Math.ceil(a.destinataires / PJ_MASSE_JOUR_CONSEILLE)} jours, ou mettez un lien à la place.`);
  } else if (total > PJ_MASSE_JOUR_CONSEILLE && (a.dejaAujourdhui ?? 0) > 0) {
    attention.push(`Attention : ${a.dejaAujourdhui} messages de masse sont déjà partis aujourd'hui ; avec celui-ci, ${total}. Avec une pièce jointe, mieux vaut rester sous ${PJ_MASSE_JOUR_CONSEILLE} par jour.`);
  }
  return { attention };
}
