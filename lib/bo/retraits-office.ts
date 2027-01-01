// Les retraits d'office de Plein Bail et des portails (Leboncoin, SeLoger),
// passés chaque heure par le cron du site (app/api/site/tourner).
//
// Chaque écriture du BO resynchronise déjà la fiche (`refresh`, lib/bo/actions)
// — mais deux cas n'écrivent rien sur la fiche : un mandat qui arrive à sa date
// de fin, et une fiche archivée avant que l'archivage ne soit lu par la
// diffusion (Montereau et Melun, 11/12/26). Ce passage les rattrape. Il ne
// publie jamais rien : il ne regarde que les biens en ligne, et ne touche que
// ceux qui ne doivent plus l'être.
//
// Pas de « use server » : rien ici ne doit devenir une action appelable depuis
// une page.
import { getBien } from "@/lib/bubble/server";
import { ficheArchivee, mandatEnVigueur, mandatPermetLigne, statutCible } from "@/lib/diffusion";
import { droitPortail } from "@/lib/bo/portails";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/** Les statuts Plein Bail sous lesquels l'annonce se voit encore. */
const VISIBLE_PB = ["online", "sous_offre"];

async function enLigneQuelquePart(): Promise<{ id: string; pb: string; portails: boolean }[]> {
  if (!SB_KEY) return [];
  const filtre = encodeURIComponent(
    "(data->>pb_statut.in.(online,sous_offre),data->portails->lbc->publie->>id.not.is.null,data->portails->seloger->publie->>id.not.is.null)",
  );
  const res = await fetch(
    `${SB_URL}/rest/v1/bo_immeuble?select=id,pb:data->>pb_statut,portails:data->portails&or=${filtre}&limit=500`,
    { headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}` }, cache: "no-store" },
  );
  if (!res.ok) throw new Error(`Lecture des biens en ligne impossible (${res.status}).`);
  const lignes = (await res.json()) as { id: string; pb: string | null; portails: unknown }[];
  return lignes.map((l) => ({ id: l.id, pb: l.pb ?? "", portails: !!l.portails }));
}

export async function retraitsPleinBailEtPortails() {
  const biens = await enLigneQuelquePart();
  const pb: string[] = [];
  const portails: string[] = [];
  for (const x of biens) {
    let b;
    try {
      b = await getBien(x.id);
    } catch {
      continue; // base indisponible : on ne retire rien sur une fiche illisible
    }
    if (!b) continue;
    const mandat = mandatEnVigueur(b.mandats);
    if (VISIBLE_PB.includes(x.pb)) {
      const cible = statutCible(b, mandat);
      if (!cible.statut || !VISIBLE_PB.includes(cible.statut)) {
        const { synchroniserAnnonce } = await import("./diffusion");
        const r = await synchroniserAnnonce(x.id).catch(() => null);
        if (r?.ok) pb.push(x.id);
      }
    }
    if (x.portails && !droitPortail(b.im.Statut, mandatPermetLigne(mandat), ficheArchivee(b.im)).ok) {
      const { synchroniserPortails } = await import("./portails-serveur");
      await synchroniserPortails(x.id).catch(() => undefined);
      portails.push(x.id);
    }
  }
  if (pb.length || portails.length) console.log("[retraits] d'office", { pleinBail: pb, portails });
  return { ok: true as const, regardes: biens.length, pleinBail: pb.length, portails: portails.length };
}
