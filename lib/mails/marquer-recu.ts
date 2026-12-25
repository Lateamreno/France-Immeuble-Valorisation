import "server-only";

/* Marquer « lu » et « répondu » l'e-mail reçu auquel on vient de répondre
 * depuis le BO (MAV, 18/12 : « que l'e-mail que j'ai reçu passe en lu, qu'il
 * ne reste pas en non lu alors que j'ai répondu »).
 *
 * Le message est retrouvé là où la relève l'a lu : `fi_mail_entrant.boite`
 * (« adresse/dossier ») et son UID. Les drapeaux sont posés sur le serveur,
 * donc visibles dans le webmail et sur le téléphone. Un message déplacé ou
 * supprimé entre-temps n'a plus cet UID : rien n'est fait, sans erreur.
 */

import { toutesLesBoites } from "@/lib/mails/boites";
import { marquerLus, marquerRepondu } from "@/lib/mails/client";
import { adresseSeule } from "@/lib/bo/rattachement";

export async function marquerRecuLu(m: { boite?: string | null; uid?: number | null } | undefined): Promise<boolean> {
  const uid = Number(m?.uid);
  const adresse = (m?.boite ?? "").split("/")[0];
  if (!adresse || !Number.isFinite(uid) || uid <= 0) return false;
  const b = (await toutesLesBoites().catch(() => [])).find((x) => adresseSeule(x.adresse) === adresseSeule(adresse));
  if (!b) return false;
  try {
    await marquerLus(b, "reception", [uid], true);
    await marquerRepondu(b, "reception", uid);
    return true;
  } catch (e) {
    console.error("[mails] message reçu non marqué lu", adresse, uid, e instanceof Error ? e.message : e);
    return false;
  }
}
