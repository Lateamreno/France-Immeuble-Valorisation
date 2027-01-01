// Le « facteur limitant » de l'avis de valeur (page 4) — calcul pur, testé.
/**
 * Le rendement d'une méthode du « facteur limitant » : loyers potentiels après
 * travaux et relocation ÷ (prix HAI + travaux), en %. C'est la règle de la
 * ligne Rendement (son prix en est tiré à l'envers), et donc celle de toutes
 * les lignes du tableau.
 */
export function rendementMethode(loyersValo: number, prix: number, travaux: number): number {
  const base = prix + Math.max(0, travaux);
  return prix > 0 && base > 0 ? (loyersValo / base) * 100 : 0;
}
