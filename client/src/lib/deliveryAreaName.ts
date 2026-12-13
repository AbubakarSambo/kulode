/** "Asokoro delivery", "Delivery - Gwarinpa" or "Mabushi delivery1" becomes the area's name. */
export function areaNameFromDish(name: string): string {
  const stripped = name
    .replace(/^\s*delivery\b(\s*(fee|charge)\b)?(\s+to\b)?[\s\-–—:(]*/i, '')
    .replace(/[\s\-–—:(]*\bdelivery(\s*(fee|charge))?\s*\d*\)?\s*$/i, '')
    .replace(/\)\s*$/, '')
    .trim()
  return stripped || name.trim()
}
