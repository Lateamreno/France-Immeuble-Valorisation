// Remercier un acquéreur qui a répondu (retour #691, MAV, 17/12) : « dans les
// réponses à traiter, répondre directement depuis le BO au client pour le
// remercier, avec un bouton qui génère le mail automatique. Genre bonjour,
// merci beaucoup pour votre retour, c'est bien noté. » Pur, testé.
import { signatureMail } from "../signature";

/** « RE : <objet reçu> », sans doubler le « RE » ; à défaut, le bien. */
export function objetRemerciement(objetRecu?: string, bien?: string): string {
  const o = (objetRecu ?? "").trim();
  /* Tous les « Re : », « RE: », « TR : » de tête ôtés, puis un seul « RE : ». */
  if (o) return `RE : ${o.replace(/^((re|tr|fw|fwd)\s*:\s*)+/i, "")}`;
  return bien ? `Votre retour — ${bien}` : "Votre retour";
}

export function messageRemerciement(politesse: string | undefined, agent?: { nom?: string; tel?: string }): string {
  return [
    `${(politesse ?? "").trim() || "Bonjour"},`,
    "",
    "Merci beaucoup pour votre retour, c'est bien noté.",
    "",
    ...signatureMail({ nom: agent?.nom, tel: agent?.tel }),
  ].join("\n");
}
