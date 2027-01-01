/** « Bon etat » → « Bon », « Renove » → « Rénové » : l'état tient dans sa case (retour #672). */
export function etatCourt(etat: string): string {
  const e = etat.trim();
  if (/^r[ée]nov[ée]$/i.test(e)) return "Rénové";
  if (/^[àa] r[ée]nover$/i.test(e)) return "À rénover";
  return e.replace(/\s+[ée]tat$/i, "");
}
