// La signature des e-mails aux clients — une seule, partout (MAV, 10/12) :
//
//   Cordialement
//
//   Prénom NOM
//   France Immeuble
//   06 30 76 83 81
//
// Module pur, sans import : il sert au serveur comme à l'écran, et aux tests.

/** « Marc-Antoine Voci » → « Marc-Antoine VOCI ». Le prénom garde sa casse, le
 *  nom passe en capitales ; « VOCI Marc-Antoine » est remis dans l'ordre. */
export function nomSignature(nom?: string): string {
  const mots = String(nom ?? "").trim().split(/\s+/).filter(Boolean);
  if (!mots.length) return "";
  if (mots.length === 1) return mots[0];
  const capitales = (m: string) => m.length > 1 && m === m.toUpperCase() && m !== m.toLowerCase();
  /* « NOM Prénom » : les mots en capitales d'abord, puis le prénom. */
  let i = 0;
  while (i < mots.length - 1 && capitales(mots[i])) i++;
  const [prenom, famille] = i > 0 && !capitales(mots[i])
    ? [mots.slice(i), mots.slice(0, i)]
    : [mots.slice(0, 1), mots.slice(1)];
  const propre = (m: string) => m.split(/([-'’])/).map((x) => (/^[-'’]$/.test(x) || !x ? x : x[0].toUpperCase() + x.slice(1).toLowerCase())).join("");
  return [...prenom.map((m) => (capitales(m) ? propre(m) : m)), ...famille.map((m) => m.toUpperCase())].join(" ");
}

/** « 06 30 76 83 81 », quel que soit l'écrit d'origine (points, +33, collé). */
export function telSignature(tel?: string): string {
  const brut = String(tel ?? "").trim();
  let d = brut.replace(/\D/g, "");
  if (d.startsWith("33") && d.length === 11) d = `0${d.slice(2)}`;
  if (d.startsWith("0033") && d.length === 13) d = `0${d.slice(4)}`;
  return d.length === 10 ? d.match(/../g)!.join(" ") : brut;
}

/** Les lignes de la signature, formule de politesse comprise. Le nom ou le
 *  téléphone qui manque ne laisse pas de ligne vide. */
export function signatureMail(s: { nom?: string; tel?: string }, opts?: { societe?: string }): string[] {
  const nom = nomSignature(s.nom);
  const tel = telSignature(s.tel);
  return ["Cordialement", "", ...(nom ? [nom] : []), opts?.societe ?? "France Immeuble", ...(tel ? [tel] : [])];
}
