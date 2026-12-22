import { bareReference } from '../reconciliation/matching';

/**
 * Reading Moniepoint's webhook event log. Their spec leaves the shape of an event undescribed, so
 * the reference and delivery status are searched for rather than read from fixed fields.
 */

export type Delivery = 'SUCCESS' | 'PENDING' | 'FAILED';
/** NO_EVENT: not in their log. UNKNOWN: the log couldn't be read well enough to say. */
export type MissedDelivery = Delivery | 'NO_EVENT' | 'UNKNOWN';

const RANK: Record<Delivery, number> = { SUCCESS: 3, PENDING: 2, FAILED: 1 };

/** Every [key, value] in the event, opening payloads that arrive as JSON text. */
function* entries(node: unknown, depth = 0): Generator<[string, unknown]> {
  if (!node || typeof node !== 'object' || depth > 6) return;
  for (const [key, value] of Object.entries(node)) {
    yield [key, value];
    if (typeof value === 'string' && value.startsWith('{')) {
      try {
        yield* entries(JSON.parse(value), depth + 1);
      } catch {
        // not JSON after all
      }
    } else {
      yield* entries(value, depth + 1);
    }
  }
}

export function readEvent(event: unknown): { reference: string | null; delivery: Delivery | null } {
  const all = [...entries(event)];
  const named = all.find(([k, v]) => /^transactionReference$/i.test(k) && typeof v === 'string' && v);
  const shaped = all.find(([, v]) => typeof v === 'string' && /^[^{\s]+_BUSINESS_(CREDIT|DEBIT)_\d+$/.test(v));
  const reference = (named ?? shaped)?.[1] as string | undefined;
  // Top-level fields come first, so the event's own status wins over one inside the payload
  const status = all.find(([k, v]) => /status/i.test(k) && typeof v === 'string' && v in RANK);
  return {
    reference: reference ? bareReference(reference) : null,
    delivery: (status?.[1] as Delivery | undefined) ?? null,
  };
}

/** The best delivery seen per reference: one success means it got through, whatever failed before. */
export function deliveries(events: unknown[]): { byReference: Map<string, Delivery | null>; readable: number } {
  const byReference = new Map<string, Delivery | null>();
  let readable = 0;
  for (const event of events) {
    const { reference, delivery } = readEvent(event);
    if (!reference) continue;
    readable++;
    const seen = byReference.get(reference);
    if (seen === undefined || (delivery && (!seen || RANK[delivery] > RANK[seen]))) byReference.set(reference, delivery);
  }
  return { byReference, readable };
}

export function deliveryOf(
  reference: string,
  log: ReturnType<typeof deliveries>,
  truncated: boolean,
): MissedDelivery {
  const found = log.byReference.get(reference);
  if (found !== undefined) return found ?? 'UNKNOWN';
  // Only say Moniepoint has no event when we could read their log and read all of it
  return log.readable > 0 && !truncated ? 'NO_EVENT' : 'UNKNOWN';
}

/** A sample event for working out their format, with anything secret-looking blanked. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, /secret|signature|authorization|token|api.?key/i.test(k) ? '<hidden>' : redact(v)]),
  );
}
