// Masks what must not be kept in a support trace: phone numbers, email addresses and money
// amounts. Applied to every question, answer and tool argument before it is stored. It is a net, not
// a guarantee: tool results are stored as finding codes and counts so they don't depend on it.
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Nigerian formats (+234 803 123 4567, 0803-123-4567) and any other run of 8+ digits.
const PHONE = /(?:\+?234[\s-]?|\b0)[789][01]\d[\s-]?\d{3}[\s-]?\d{4}\b|\+?\d[\d\s-]{6,}\d/g;
const AMOUNT = /(?:₦|NGN\s?|N(?=\d))\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:naira|NGN)\b/gi;

// What must not leave for the model provider: contact details and account or card numbers. Unlike the
// stored trace it keeps amounts, dates and short numbers, because the answer often depends on them
// ("a payment of 12,500 didn't close the order").
const NIGERIAN_PHONE = /(?:\+?234[\s-]?\(?0?\)?|\b0)[789][01]\d[\s-]?\d{3}[\s-]?\d{4}\b/g;
const FOREIGN_PHONE = /\+\d{1,3}(?:[\s-]?\d{2,4}){2,4}\b/g;
const CARD = /\b\d{4}([\s-])\d{4}\1\d{4}\1\d{2,7}\b/g;
const LONG_NUMBER = /\b\d{10,}\b/g; // bank account, BVN, card

export function maskForModel(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(NIGERIAN_PHONE, '[phone]')
    .replace(FOREIGN_PHONE, '[phone]')
    .replace(CARD, '[number]')
    .replace(LONG_NUMBER, '[number]')
    // The prompt marks its own parts with these tags. Typed by a customer they could close the message
    // early and pose as the system, for example with a second <business> block.
    .replace(/<\s*\/?\s*(?:customer_message|earlier_message|earlier_reply|business|knowledge_base|article|system)\b[^>]*>?/gi, ' ');
}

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
