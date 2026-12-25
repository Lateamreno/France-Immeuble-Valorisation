// La base des particuliers : gardée trois ans après le dernier échange
// (MAV, 18/12/26). Chaque nuit, une fiche de particulier sans échange depuis
// trois ans est effacée : nom, e-mail, téléphones et notes ôtés, fiche
// retirée des listes, recherches archivées. La ligne reste (les propositions
// et les ventes passées y renvoient), elle n'identifie plus personne.
//
// Le dernier échange : la création de la fiche (ou son entrée dans la base),
// le dernier dossier envoyé ou relancé, la dernière réponse reçue (e-mail,
// SMS, carte RCS, compte du site). Pas la date de modification de la fiche :
// les reprises de nuit la touchent sans que personne n'ait échangé. Une fiche d'acheteur d'immeubles n'est
// jamais concernée.

import "server-only";
import { aEffacer, dernierEchange, patchEffacement } from "./particuliers";
import { reponsesDes } from "./relances-auto-serveur";
import { invaliderTable } from "./cache-tables";

const SB_URL = process.env.SUPABASE_URL ?? "https://sojtmhdrzmdbtqborxsi.supabase.co";
const SB_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const H = () => ({ apikey: SB_KEY!, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" });

async function lire<T>(chemin: string): Promise<T[]> {
  if (!SB_KEY) return [];
  const r = await fetch(`${SB_URL}/rest/v1/${chemin}`, { headers: H(), cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json().catch(() => [])) as T[]) : [];
}

async function patch(table: string, id: string, p: Record<string, unknown>) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/bo_patch_doc`, {
    method: "POST", headers: H(), cache: "no-store",
    body: JSON.stringify({ p_table: table, p_id: id, p_patch: p }),
  });
  if (!r.ok) throw new Error(`${table} ${id} : ${r.status}`);
  invaliderTable(table);
}

type Ligne = { id: string; data: Record<string, unknown> };

/** Les particuliers encore dans la base, et la date de leur dernier échange. */
export async function conservationDesParticuliers(): Promise<{ id: string; dernier?: string; email?: string }[]> {
  const contacts = await lire<Ligne>(
    `bo_contact?select=id,data&data->>particulier=eq.true&or=(data->>archived.is.null,data->>archived.eq.false)&limit=5000`);
  if (!contacts.length) return [];
  const ids = contacts.map((c) => c.id);
  const enListe = (l: string[]) => encodeURIComponent(`(${l.map((x) => `"${x.replace(/"/g, "")}"`).join(",")})`);
  const props: Ligne[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    props.push(...await lire<Ligne>(`bo_proposition?select=id,data&data->>ACHETEUR=in.${enListe(ids.slice(i, i + 150))}&limit=20000`));
  }
  const parContact = new Map<string, unknown[]>();
  for (const p of props) {
    const c = String(p.data.ACHETEUR ?? "");
    parContact.set(c, [...(parContact.get(c) ?? []), p.data.date_envoi, p.data.date_last_relance, p.data["Created Date"]]);
  }
  const borne = new Date(Date.now() - 4 * 365 * 86_400_000).toISOString();
  const reponses = await reponsesDes(contacts.map((c) => ({ contactId: c.id, email: typeof c.data.email === "string" ? c.data.email : undefined })), borne)
    .catch(() => new Map<string, { le: string }[]>());
  return contacts.map((c) => ({
    id: c.id,
    email: typeof c.data.email === "string" ? c.data.email : undefined,
    dernier: dernierEchange([
      c.data["Created Date"], c.data.particulier_le,
      ...(parContact.get(c.id) ?? []),
      ...(reponses.get(c.id) ?? []).map((r) => r.le),
    ]),
  }));
}

/** Le passage de nuit : efface ce qui a dépassé trois ans sans échange. */
export async function passageConservation(maintenant = new Date()): Promise<{ vus: number; effaces: number }> {
  const liste = await conservationDesParticuliers();
  let effaces = 0;
  for (const p of liste) {
    if (!aEffacer(p.dernier, maintenant)) continue;
    const rechs = await lire<Ligne>(`bo_recherche?select=id,data&data->>ACHETEUR=eq.${encodeURIComponent(p.id)}&limit=50`);
    for (const r of rechs) {
      if (r.data.archived === true) continue;
      await patch("bo_recherche", r.id, { archived: true, motif_archivage: "Contact effacé (trois ans sans échange)", email: null, phone: null });
    }
    await patch("bo_contact", p.id, { ...patchEffacement(maintenant), dernier_echange: p.dernier });
    console.info("[particuliers] fiche effacée après trois ans sans échange", { contact: p.id, dernier: p.dernier });
    effaces++;
  }
  return { vus: liste.length, effaces };
}
