// Réglage des boîtes e-mail — une par agent.
import { getAgents } from "@/lib/bubble/server";
import { toutesLesBoites } from "@/lib/mails/boites";
import { chiffrementDisponible } from "@/lib/mails/coffre";
import { EcranReglages, type BoiteAffichee } from "@/components/mails/reglages";
import { compteCourant, estMav } from "@/lib/auth/comptes";
import { VICTOIRE } from "@/lib/bo/victoire";

export const dynamic = "force-dynamic";

export default async function ReglagesMails() {
  /* Un agent ne voit que SA boîte ; Marc-Antoine toutes (MAV, 02/12). Et seul
     Marc-Antoine la règle (MAV, 03/12) : l'agent la vérifie, sans plus. */
  const [moi, mav] = await Promise.all([compteCourant(), estMav()]);
  const agents = (await getAgents().catch(() => []))
    .filter((a) => a.actif && (mav || a.id === moi?.agent_id));
  const boites = await toutesLesBoites(agents).catch(() => []);

  /* Un agent sans boîte doit apparaître quand même : c'est là qu'il la branche. */
  const lignes: BoiteAffichee[] = agents.map((a) => {
    const b = boites.find((x) => x.agentId === a.id);
    return {
      agentId: a.id,
      agentNom: a.name,
      adresse: b?.adresse,
      nomAffiche: b?.nomAffiche,
      imapHost: b?.imap.host,
      imapPort: b?.imap.port,
      smtpHost: b?.smtp.host,
      smtpPort: b?.smtp.port,
      origine: b?.origine,
    };
  });

  /* La boîte de Victoire Vauclair (relances aux vendeurs, MAV 04/12) : à
     Marc-Antoine seul, rangée comme celle d'un agent sous VICTOIRE.id. */
  if (mav) {
    const b = boites.find((x) => x.agentId === VICTOIRE.id);
    lignes.push({
      /* Le nom affiché est l'expéditeur que voit le vendeur : pas de « relances automatiques » dedans. */
      agentId: VICTOIRE.id, agentNom: VICTOIRE.nomComplet,
      adresse: b?.adresse, nomAffiche: b?.nomAffiche ?? `${VICTOIRE.nomComplet} — France Immeuble`, imapHost: b?.imap.host, imapPort: b?.imap.port,
      smtpHost: b?.smtp.host, smtpPort: b?.smtp.port, origine: b?.origine,
    });
  }

  return <EcranReglages boites={lignes} chiffrementOk={chiffrementDisponible()} reglable={mav} />;
}
