// Les pièces jointes ajoutées à la main dans un e-mail (MAV, 08/12 : « la
// possibilité de mettre des PJ dans les emails […] tous types d'e-mails »).
//
// Le fichier est déposé au moment du choix (`deposerPieceJointe`, actions) :
// sous `documents/<immeuble>/` quand l'e-mail parle d'un bien — il reste au
// coffre de ce bien —, sinon sous `pj-mails/<agent>/`. À l'envoi, le serveur ne
// relit que des chemins de ces deux formes, dix pièces et 25 Mo en tout au
// plus : un chemin venu de l'écran ne peut pas aller chercher un autre fichier
// du seau.
//
// Module serveur seulement.
import "server-only";

export type PieceJointe = { nom: string; path: string };
export type Attachement = { filename: string; content: Buffer; contentType: string };

export const PIECES_MAX = 10;
export const PIECES_OCTETS_MAX = 25 * 1024 * 1024;

export const typeDe = (nom: string) => {
  const e = nom.toLowerCase().split(".").pop() ?? "";
  return ({
    pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
    heic: "image/heic", doc: "application/msword",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    csv: "text/csv", txt: "text/plain", zip: "application/zip",
  } as Record<string, string>)[e] ?? "application/octet-stream";
};

/** Un chemin que l'écran a le droit de faire joindre. */
export function cheminPermis(path: string, immeubles: string[] = []): boolean {
  if (!path || path.includes("..") || path.startsWith("/")) return false;
  if (/^pj-mails\/[A-Za-z0-9_-]+\/pj-[^/]+$/.test(path)) return true;
  return immeubles.some((id) => id && path.startsWith(`documents/${id}/`));
}

/**
 * Les pièces lues, prêtes à partir. Rend la raison d'un refus : un chemin
 * étranger, une pièce illisible ou un total trop lourd arrêtent l'envoi — un
 * e-mail qui partirait sans la pièce annoncée est pire qu'un e-mail retenu.
 */
export async function lirePiecesJointes(
  pieces: PieceJointe[] | undefined,
  immeubles: string[] = [],
  /** Un envoi de masse a son propre plafond (lib/bo/pieces-masse.ts). */
  maxOctets = PIECES_OCTETS_MAX,
): Promise<{ ok: true; attachments: Attachement[] } | { ok: false; message: string }> {
  if (!pieces?.length) return { ok: true, attachments: [] };
  if (pieces.length > PIECES_MAX) return { ok: false, message: `${PIECES_MAX} pièces jointes au plus.` };
  const { lirePiece } = await import("./piece-dossier");
  const attachments: Attachement[] = [];
  let total = 0;
  for (const p of pieces) {
    if (!cheminPermis(p.path, immeubles)) return { ok: false, message: `Pièce refusée : ${p.nom}.` };
    const r = await lirePiece({ nom: p.nom, path: p.path });
    if (!r.ok) return { ok: false, message: r.message };
    total += r.piece.contenu.length;
    if (total > maxOctets) return { ok: false, message: `Les pièces jointes dépassent ${Math.round(maxOctets / 1_048_576)} Mo à elles toutes.` };
    attachments.push({ filename: p.nom, content: r.piece.contenu, contentType: typeDe(p.nom) });
  }
  return { ok: true, attachments };
}
