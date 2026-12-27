// The last check on a reply, in code, because an instruction to the model is not a guarantee. Returns
// why the reply must not reach a customer, or null when it is fine.
const INTERNAL_NAME =
  /diagnose_\w+|get_account_context|\b(?:account_check|handoff_reason|customer_message|knowledge_base)\b|<\/?(?:article|business)\b|Internal notes|\b(?:api|client)\/src\b|\b[\w-]+\.(?:md|tsx?|mjs|prisma|service|controller)\b|You draft replies for Tarione/i;
const INTERNAL_CODE = /\b[A-Z]{2,}(?:_[A-Z]+)+\b/g;
// Payment types the app really shows in capitals with an underscore.
const SHOWN_CODES = new Set(['MONIEPOINT_POS', 'MONIEPOINT_TRANSFER', 'BANK_TRANSFER']);
// The knowledge base holds no web links, so any other site was made up or planted.
const LINK = /\b(?:https?:\/\/|www\.)([\w.-]+)|\b(?:wa\.me|bit\.ly|t\.me)\//gi;
const OUR_SITE = /(?:^|\.)tarione\.com\.?$/i;
// "so we can pin it down" is not a PIN.
const ASKS_FOR_SECRET =
  /(?:^|[.!?\n])(?![^.!?\n]*(?:\b(?:never|not|no one|nobody|without)\b|n['’]t\b))[^.!?\n]*\b(?:send|share|give|tell|forward|whatsapp)\s+(?:with\s+|to\s+)?(?:me|us|tarione)\b[^.!?\n]{0,40}\b(?:pin(?!\s+(?:it|this|them|the|down|which|exactly)\b)|password|passcode|otp|cvv|card (?:number|details)|bvn|api key)\b/i;

export function whyNotSafeToSend(reply: string): string | null {
  if (INTERNAL_NAME.test(reply)) return 'it mentions something internal';
  if ((reply.match(INTERNAL_CODE) ?? []).some((c) => !SHOWN_CODES.has(c))) return 'it mentions an internal code';
  for (const m of reply.matchAll(LINK)) if (!m[1] || !OUR_SITE.test(m[1])) return 'it has a link to another site';
  if (ASKS_FOR_SECRET.test(reply)) return 'it asks for a PIN, password or card details';
  return null;
}
