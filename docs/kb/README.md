# Support knowledge base

What the Tarione support agent (and anyone answering customers) knows about the product.

- `generated/`: built from the code by `node scripts/kb/generate-kb.mjs`. Never edit by hand. A PR check
  (`.github/workflows/kb.yml`) fails when a code change alters these files and they weren't regenerated.
  - `roles-and-permissions.md`: the permission matrix and who may call each API endpoint
  - `screens-and-access.md`: every screen, its menu label and what gates it
  - `status-glossary.md`: every status and option value in the database
  - `error-glossary.md`: every error message the API sends
- `explanations/`: plain-language meanings merged into the generated files, written by people. Keyed by
  `Enum.VALUE` (statuses) and by `code:CODE` or exact message text (errors). When code changes the wording,
  the old key shows up under "NEEDS REVIEW" in the generated file.
- `articles/`: written pages in customer language: what a feature does, how to use it, what goes wrong and
  how to fix it. Each ends with internal notes pointing at the code. Nothing here is for customers' eyes
  only in the sense of being secret: this repo is public, so never put customer names, numbers or support
  chats here.

"NEEDS REVIEW" anywhere means a person has to look: the script couldn't read something, or the code looks
inconsistent.
