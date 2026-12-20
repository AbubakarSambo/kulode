// Masks what must not be kept in a support trace: phone numbers, email addresses and money
// amounts. Applied to every question, answer and tool argument before it is stored. It is a net, not
// a guarantee: tool results are stored as finding codes and counts so they don't depend on it.
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Nigerian formats (+234 803 123 4567, 0803-123-4567) and any other run of 8+ digits.
const PHONE = /(?:\+?234[\s-]?|\b0)[789][01]\d[\s-]?\d{3}[\s-]?\d{4}\b|\+?\d[\d\s-]{6,}\d/g;
const AMOUNT = /(?:₦|NGN\s?|N(?=\d))\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:naira|NGN)\b/gi;

export function redactText(text: string): string {
  return text.replace(EMAIL, '[email]').replace(PHONE, '[phone]').replace(AMOUNT, '[amount]');
}

export function redactValue<T>(value: T): T {
  if (typeof value === 'string') return redactText(value) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => redactValue(v)) as unknown as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactValue(v)])) as T;
  }
  return value;
}
