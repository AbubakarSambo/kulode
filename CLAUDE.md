# TariOne: instructions for Claude

@GEMINI.md

The file above holds the stack, the hard rules and the design system. It was written first for another
assistant, so two details are out of date: its working-directory paths are one person's Windows machine,
and tenant data is scoped with `organizationId` (not `tenantId`). Follow the rules, ignore the paths.

## How changes ship

- Never push to `main` or `staging`. Branch off `origin/staging`, open a PR into `staging`, wait for the
  checks, merge it. Only then open a PR from `staging` into `main` and merge that.
- Merge only when the person you are working with asks you to.
- Merging to `main` deploys production (API on Railway, client on Vercel). A merged PR can still fail to
  build there, so after merging to `main`, check that the production deploy went green before saying done.
- Commit messages: `type(area): what changed`, e.g. `fix(platform): ...`. Keep the PR description short.

## Before you push

- Help docs: a change to what a customer sees (screens, wording, rules, timings, who can do what) updates
  the article in `docs/kb/articles/` in the same PR, without being asked. Run
  `node scripts/kb/article-impact.mjs` and go through every article it lists. Only when customers see no
  difference, put `KB: no change needed - <why>` in the PR description instead. A new feature that no
  article covers needs one written; the script can't tell you that.
- API: run `npm run build` in `api/`. Jest does not catch everything the build does (a missing import passed
  all tests and broke the production build). If you get odd Prisma type errors, run `npx prisma generate`.
- Client: run `npm run build` and `npx vitest run <the folders you touched>` in `client/`. The build rewrites
  `client/tsconfig.tsbuildinfo`; discard that change (`git checkout client/tsconfig.tsbuildinfo`) before committing.
- A change to the Prisma schema needs a migration folder (timestamp name, like the existing ones). Production
  runs `prisma migrate deploy` on start.

## Support knowledge base

`docs/kb/` is what the support agent answers customers from, so keep it true in the same PR as the code.

- If you change something a customer sees (wording, rules, timings, limits, who can do what), update the
  article that describes it in `docs/kb/articles/`. Each article lists the code it covers in its `sources`
  at the top; `node scripts/kb/article-impact.mjs` lists the articles your branch touches.
- Run `node scripts/kb/generate-kb.mjs` after changing routes, permissions, enums, error messages or any
  constant in `docs/kb/facts.json`, and commit what it writes. If it says a fact changed, update the
  articles it names, then the `value` in `facts.json`.
- New feature: add an article (same layout as the others, with `sources` and an "Internal notes (not for
  customers)" section) and add its exact numbers to `facts.json`.
- Write articles from the code, never from comments, old docs or other articles. No customer names or
  numbers (this repo is public).

## Data and secrets

- This repo is public. Never commit keys, passwords, connection strings, customer names or phone numbers,
  in code, comments, tests or docs.
- Production data is for reading only, through a read-only database login the owner hands out. Never write
  to production by hand; if data needs fixing, build it as a change that goes through the PR flow.
- Timestamps are stored in UTC. Restaurants think in Lagos time (UTC+1), and their business day runs from
  about 5am to 5am, not midnight to midnight.
