// Reads the reply of the chat's second (presentation) model call, which is asked for JSON but
// sometimes returns nothing, broken JSON, or a complete object followed by stray text.

export interface PresenterReply {
  summary: string;
  layout: unknown[] | null;
}

// The first balanced {...} in the text, ignoring braces inside strings.
function firstObject(text: string): { json: string; rest: string } | null {
  const start = text.indexOf('{');
  if (start < 0) return null;

  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === '\\') i++;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === '{') {
      depth++;
    } else if (char === '}' && --depth === 0) {
      return { json: text.slice(start, i + 1), rest: text.slice(i + 1) };
    }
  }
  return null;
}

export function parsePresenterReply(text: string): PresenterReply | null {
  const object = firstObject(text);
  if (!object) return null;

  try {
    const parsed = JSON.parse(object.json);
    if (typeof parsed.summary !== 'string' || !parsed.summary.trim()) return null;

    const layout = Array.isArray(parsed.layout) ? parsed.layout : null;
    // The object closed early and left the layout outside it, so the charts would be lost.
    if (!layout && object.rest.includes('"layout"')) return null;

    return { summary: parsed.summary, layout };
  } catch {
    return null;
  }
}

// The summary text out of a reply that can't be parsed, so the user still gets an answer.
export function salvageSummary(text: string): string | null {
  const match = text.match(/"summary"\s*:\s*("(?:[^"\\]|\\.)*")/);
  if (!match) return null;
  try {
    return (JSON.parse(match[1]) as string).trim() || null;
  } catch {
    return null;
  }
}
