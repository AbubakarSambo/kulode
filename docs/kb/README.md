# Support knowledge base

What the Tarione support agent (and anyone answering customers) knows about the product.

- `generated/`: built from the code by `node scripts/kb/generate-kb.mjs`. Never edit by hand. A PR check
  (`.github/workflows/kb.yml`) fails when a code change alters these files and they weren't regenerated.
  - `roles-and-permissions.md`: the permission matrix and who may call each API endpoint
  - `screens-and-access.md`: every screen, its menu label and what gates it
  - `status-glossary.md`: every status and option value in the database
  - `error-glossary.md`: every error message the API sends
  - `facts.md`: the exact numbers the articles quote (timings, limits, prices, defaults), read from the
    constants listed in `facts.json`
- `facts.json`: which constants count as facts, and the value each had when the articles were written. If
  the code changes one, the check fails and names the articles to update; update them, then the `value`.
- `explanations/`: plain-language meanings merged into the generated files, written by people. Keyed by
  `Enum.VALUE` (statuses) and by `code:CODE` or exact message text (errors). When code changes the wording,
  the old key shows up under "NEEDS REVIEW" in the generated file.
- `articles/`: written pages in customer language: what a feature does, how to use it, what goes wrong and
  how to fix it. Each starts with a `sources` list (the code it describes) and ends with internal notes
  pointing at the code. The check fails if a source pattern stops matching any file; on a PR,
  `scripts/kb/article-impact.mjs` fails when an article's sources changed but it didn't, unless the PR
  description has a line `KB: no change needed - <why>`. Nothing here is for customers' eyes
  only in the sense of being secret: this repo is public, so never put customer names, numbers or support
  chats here.

"NEEDS REVIEW" anywhere means a person has to look: the script couldn't read something, or the code looks
inconsistent.

## The bundle the API reads

The API deploys from `api/` alone, so it can't read this folder at runtime. `node scripts/kb/generate-kb.mjs`
also writes `api/kb-bundle/knowledge-base.md`: every article and every generated file in one file, which the
support agent loads. It leaves out what customers must not see (internal notes, sources, code names, the API
endpoint list), and the script fails if an article mentions code outside its internal notes. Changing an article means regenerating and committing the bundle; `--check` (and the
"Support docs check" on a PR) fails when it is stale.
