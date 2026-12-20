import { ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

// The knowledge base the agent answers from: every article and generated file in one file, built by
// scripts/kb/generate-kb.mjs (CI fails when it is stale). The API deploys from api/ alone, so it can't
// read docs/kb directly.
const RELATIVE = join('kb-bundle', 'knowledge-base.md');

export type KnowledgeBase = { text: string; version: string };

let cached: KnowledgeBase | null = null;

export function loadKnowledgeBase(): KnowledgeBase {
  if (cached) return cached;
  // dist/modules/support-agent (compiled), src/modules/support-agent (tests), or the api folder itself.
  const candidates = [join(__dirname, '..', '..', '..', RELATIVE), join(process.cwd(), RELATIVE), join(process.cwd(), 'api', RELATIVE)];
  const file = candidates.find((c) => existsSync(c));
  if (!file) throw new ServiceUnavailableException('The support knowledge base is not part of this deploy');
  const text = readFileSync(file, 'utf8');
  cached = { text, version: `kb:${createHash('sha256').update(text).digest('hex').slice(0, 12)}` };
  return cached;
}
