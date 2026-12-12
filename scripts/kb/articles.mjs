// Shared by generate-kb.mjs and article-impact.mjs: reads the hand-written support articles and the
// "sources" list at the top of each one, the code files whose behaviour that article describes.
//
// Front matter, the first lines of every article:
//
//   ---
//   sources:
//     - api/src/modules/online-ordering/**
//     - client/src/pages/pos/OnlineOrdersPage.tsx
//   ---
//
// Patterns are repo-relative. `*` matches within one folder, `**` across folders. No dependencies.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const ARTICLES_DIR = 'docs/kb/articles';

/** Every file git knows about (committed or staged), repo-relative with forward slashes. */
export function repoFiles(root) {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);
}

export function globToRegExp(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      // "dir/**" matches everything under dir; "**/" matches any number of folders.
      if (pattern[i + 2] === '/') {
        re += '(?:.*/)?';
        i += 2;
      } else {
        re += '.*';
        i += 1;
      }
    } else if (c === '*') re += '[^/]*';
    else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** The front matter of one article: its sources, and any problem reading them. */
export function readFrontMatter(text) {
  const lines = text.split('\n');
  if (lines[0] !== '---') return { sources: [], error: 'no front matter (the file must start with ---)' };
  const end = lines.indexOf('---', 1);
  if (end === -1) return { sources: [], error: 'front matter is not closed with ---' };
  const sources = [];
  let inSources = false;
  for (const line of lines.slice(1, end)) {
    if (/^sources:\s*$/.test(line)) inSources = true;
    else if (inSources && /^\s+-\s+/.test(line)) sources.push(line.replace(/^\s+-\s+/, '').trim());
    else if (/^\S/.test(line)) inSources = false;
  }
  if (sources.length === 0) return { sources, error: 'no sources listed' };
  return { sources, error: null };
}

/** Every article with its sources, sorted by file name. */
export function loadArticles(root) {
  const dir = path.join(root, ARTICLES_DIR);
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => {
      const file = `${ARTICLES_DIR}/${f}`;
      return { file, ...readFrontMatter(fs.readFileSync(path.join(dir, f), 'utf8')) };
    });
}

/** Problems that make the source lists untrustworthy: missing lists, and patterns that match nothing. */
export function sourceProblems(root) {
  const files = repoFiles(root);
  const problems = [];
  for (const a of loadArticles(root)) {
    if (a.error) {
      problems.push(`${a.file}: ${a.error}`);
      continue;
    }
    for (const s of a.sources) {
      const re = globToRegExp(s);
      if (!files.some((f) => re.test(f))) problems.push(`${a.file}: source "${s}" matches no file (renamed or removed?)`);
    }
  }
  return problems;
}
