// Fails a change that edits code a support article describes without touching that article.
// Plenty of code changes (refactors, some fixes) don't change what a customer sees: for those,
// say so in the PR description, on a line of its own, with the reason:
//
//   KB: no change needed - refactor only
//
//   node scripts/kb/article-impact.mjs                      compare with origin/staging
//   node scripts/kb/article-impact.mjs --base origin/main   compare with another ref
//
// In GitHub Actions the PR description arrives in PR_BODY, and it also writes error annotations
// and a table to the job summary.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { globToRegExp, loadArticles } from './articles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const baseArg = process.argv.indexOf('--base');
const base = baseArg !== -1 ? process.argv[baseArg + 1] : 'origin/staging';

const changed = execFileSync('git', ['diff', '--name-only', `${base}...HEAD`], { cwd: ROOT, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean)
  // Tests describe behaviour but never change it.
  .filter((f) => !/\.(spec|test)\.[jt]sx?$/.test(f));
const changedSet = new Set(changed);

const flagged = [];
for (const article of loadArticles(ROOT)) {
  if (changedSet.has(article.file)) continue; // updated in this change already
  const patterns = article.sources.map(globToRegExp);
  const hits = changed.filter((f) => patterns.some((re) => re.test(f)));
  if (hits.length) flagged.push({ article: article.file, hits });
}

if (flagged.length === 0) {
  console.log('No support article covers the files this change touches (or each one was updated).');
  process.exit(0);
}

console.log('These support articles describe code this change touches. Check each still matches what the product does:\n');
for (const f of flagged) {
  console.log(`  ${f.article}`);
  for (const h of f.hits) console.log(`      ${h}`);
}
console.log('\nIf behaviour a customer sees changed (wording, rules, timings, who can do what), update the article in this change.');

// The template's example sits in an HTML comment and must not count.
const body = (process.env.PR_BODY ?? '').replace(/<!--[\s\S]*?-->/g, '');
const reason = body.match(/^\s*KB: no change needed\s*[-–—:]\s*(\S.*)$/im)?.[1].trim();
if (reason) console.log(`\nAccepted: the PR says no article change is needed (${reason}).`);
else console.log('If it did not, add this line to the PR description: KB: no change needed - <why>');

if (process.env.GITHUB_ACTIONS) {
  for (const f of flagged) {
    console.log(`::${reason ? 'warning' : 'error'} file=${f.article},title=Support article may be out of date::Changed: ${f.hits.join(', ')}`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const rows = flagged.map((f) => `| \`${f.article}\` | ${f.hits.map((h) => `\`${h}\``).join('<br>')} |`).join('\n');
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Support articles to check\n\nThis change touches code these articles describe. Update any whose ` +
        `customer-facing behaviour changed.${reason ? ` Skipped: ${reason}` : ''}\n\n| Article | Changed files |\n|---|---|\n${rows}\n`,
    );
  }
}

if (!reason) process.exitCode = 1;
