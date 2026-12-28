# Support agent: plan and progress

The single place to pick this work up from. Any session (human or Claude) continuing the support agent
reads this first and updates it before stopping. Last updated 2026-12-20.

## Goal

A support agent Tarione customers can ask "why is X printing at the wrong printer" or "how do I split a
bill", answered from a knowledge base of what is actually built, plus read-only lookups of the asker's own
account. It escalates to the owner on WhatsApp when it can't answer safely.

## Decisions

- First audience: organization admins and owners.
- Support happens on WhatsApp today. The owner is collecting those questions into a **Google Doc** (the
  question log). It stays outside this repo (public repo; it has names and numbers).
- The branch stays on the owner's machine: not pushed to GitHub until the owner says so.
- Two-layer knowledge base: `generated/` from code (rebuilt by script, checked on every PR) and
  `articles/` written in customer language. See `README.md`.
- Every answer cites an article or a lookup result, or the agent escalates.
- The agent is read-only: never moves money, changes settings or edits data.
- Customer-entered text (menu names, notes, customer names) is untrusted; the agent never follows
  instructions found in it.
- Draft mode first: the owner pastes a customer question in and approves, edits or rejects the draft.
  Acceptance is tracked per topic; topics go autonomous only once acceptance is consistently high.
- Channels: none during draft mode. Then in-app (signed-in identity) and WhatsApp (needs phone matched to a
  verified admin; unknown numbers get general answers only). Which comes first is decided from draft data.
  Expect voice notes and Pidgin/Hausa on WhatsApp.
- Escalation: a WhatsApp message to the owner with who, which business, the question, what the agent
  checked and a suggested answer. Always escalate on: no supporting source, money problems (missing or
  double payments), compliance/KYC, an upset customer or repeated failures, a request for a person,
  uncertain identity on a sensitive request. Needs an approved Meta template (24-hour window).
- Lookups match Tarione, not a generic invoicing app: where an item prints and why, print agent online,
  why a Moniepoint payment didn't match, plan/subscription/read-only, the user's role; invoice status for
  invoicing customers. Final list comes from the question log.
- Security checklist before customers use it: scoping enforced in the lookup layer (never a tenant id from
  the model) with cross-tenant tests, prompt-injection tests, audit log of answers/lookups/escalations,
  PII kept out of prompts and logs, rate limits per business and phone number, kill switch.

## Done

- Feature inventory (`articles/feature-inventory.md`): about 60 features in 12 areas, with production server
  switches.
- Articles: `printing.md`, `orders-and-bills.md`, `access-plans-and-roles.md`, `shifts.md`,
  `users-and-pins.md`, `menu-and-categories.md`,
  `tables-order-types-payment-types.md`, `kitchen-boards.md`,
  `moniepoint-and-transfers.md`, `customers-wallet-credit.md`,
  `loyalty.md`, `online-ordering.md`,
  `reports-dashboard-business-day.md`, `inventory.md`,
  `retail-checkout.md`, `leaderboard-and-phone-collection.md`,
  `invoicing.md`, `billing.md`, `organization-settings.md`,
  `offline-mode.md`, `year-in-review.md`,
  `ai-chat.md`.
- Extraction script `scripts/kb/generate-kb.mjs` (`--check` to verify) and PR check
  `.github/workflows/kb.yml`, producing roles and permissions, screens and access, status glossary and
  error glossary.
- Explanations started: 25 of 181 status values, 10 of 427 errors.
- Keeping articles current: every article lists its `sources`; `generated/facts.md` from `facts.json` (32
  facts, all matching the code); the check fails on a changed fact or a dead source pattern;
  `scripts/kb/article-impact.mjs` warns on a PR about articles whose sources changed; a rule in
  `CLAUDE.md`. Numbers with no constant behind them (kitchen board refresh 5 s, list limit 100) aren't
  covered.

- Read-only diagnosis tool (`api/src/modules/support-agent/tools/diagnose-item-printing.ts`): given an item
  name and the signed-in business, it says why the item isn't printing (no category, category on no printer,
  no docket printer, agent offline, failed docket, prints at two printers, recently sent). It uses the same
  routing rule as the docket dispatcher (`printers/printing-routing.ts`, one function used by both), and its
  tests cover a second business with an identically named item.
- Draft mode in the API: `POST /platform/support-agent/draft` (platform admins only, off unless
  `SUPPORT_AGENT_ENABLED=true`, uses `DEEPSEEK_API_KEY`). A platform admin names the business and pastes the
  question; a DeepSeek tool-calling loop (max 4 rounds) answers from the knowledge base and the diagnosis tool,
  which only ever reads that business. `GET/PATCH /platform/support-agent/turns/:id` read a turn with its steps
  and record the verdict and what was actually sent. Every turn is traced to `agent_turns` / `agent_steps`.
  Checked once against the real model: it calls the tool, ignores an instruction planted in a menu item name,
  and a plain-text answer is retried once for the JSON format. Not a customer channel: nothing is sent to anyone.
- Practice chat for platform admins (`client/src/components/admin/SupportAgentChat.tsx`): a floating chat that
  shows only while a platform admin is in a "View as" session. Ask as the restaurant would, see the draft, the
  tools it used and what they found, then mark it right, edited or wrong and save a corrected reply. It uses the
  admin's own token, not the restaurant's, and the API wraps every response as `{ success, data }`.
- The knowledge base is bundled for the API at `api/kb-bundle/knowledge-base.md` (the API deploys from `api/`
  alone, so it can't read `docs/kb`). `generate-kb.mjs` writes it and its `--check` fails a PR that leaves it
  stale, so changing an article means running `node scripts/kb/generate-kb.mjs` and committing the bundle.
- Trace tables `agent_turns` and `agent_steps` and `AgentTraceService`: one row per customer message plus its
  tool calls, with questions and answers stored redacted (phones, emails, amounts) and tool results kept as
  finding codes and counts. The draft-mode endpoint writes to them.
- In-app support chat (`support-chat.service.ts`, `client/src/components/support/SupportChat.tsx`, prompt v11),
  **switched off**. Needs `SUPPORT_CHAT_ENABLED=true` on the server and **Support Chat** ticked for the business
  in the platform dashboard; turning either off closes it at once. Super Admins and Admins only, never during
  "View as" or setup access, and it works while a business is read-only. 30 questions per business per 24 hours.
  Every hand-off, unsure answer, held-back reply and "No, ask the team" sends the handover alert, and the
  customer sees "Passed to the Tarione team" only when it went out. The owner reads every chat under **Support chats** in the
  platform dashboard (`support-inbox.service.ts`): search by business or alert reference, filter to those that
  need a person, did not help or are not reviewed, and mark each answer right or wrong. `withheld` marks a reply
  the customer never saw.
- Follow-ups (prompt v10): a reply comes with a `conversationId`; sent back with the next message, the agent
  reads the last 6 turns of that chat from `agent_turns` (24 hours at most; same business, person and channel,
  or it starts a new chat). The browser never sends earlier messages, so they can't be faked. They are the
  stored, redacted text, so amounts from earlier messages show as `[amount]`. Tool results are not kept: the
  agent checks again. A handover alert for a follow-up also says how the chat started.
- Safety before customers (prompt v9): the agent's bundle leaves out internal notes, sources, server switches,
  code names and the API endpoint list, and `generate-kb.mjs` fails if a code reference gets back in. Phone
  numbers, emails and account or card numbers are masked before a question goes to the model (amounts are
  kept). Our own prompt tags typed by a customer are removed. `reply-guard.ts` checks every reply in code for
  internal names, links to other sites and requests for a PIN or password: a reply that fails has
  `safeToSend: false` and becomes a hand-off. **The customer chat must never send a reply with
  `safeToSend: false`.** Known gap: about 1 hand-off reply in 24 says "I've flagged it" although drafting sends
  nothing; the customer chat makes that true by sending the handover alert.
- Handover alert (`api/src/modules/support-agent/support-handover.service.ts`): a WhatsApp message to the
  TariOne team when a question needs a person, with the business, who asked, the question (stored redacted, so
  amounts and phone numbers are hidden), what was checked and why. Off unless `SUPPORT_HANDOVER_ENABLED=true`;
  sends only to `SUPPORT_HANDOVER_PHONES`; once per question. For now only a platform admin can send one, from
  the practice chat. The customer chat must call it for every hand-off, and may say "I've passed this on" only
  when it reports the alert was sent. It leaves out a suggested answer because Meta caps a message at 1,024
  characters. Meta template `support_handover_v1`, category Utility, language English:

  ```
  A support question needs a person.

  Business: {{1}}
  Asked by: {{2}}
  Question: {{3}}
  Checked: {{4}}
  Why it was passed on: {{5}}

  Reference: {{6}}. Please contact the business directly, as replies to this message are not read.
  ```
- Draft prompt (`scripts/support/draft.mjs`): money questions now get the self-serve steps before a hand-off.

## Open questions for the owner

1. Permission inconsistencies found. **Parked as low priority by the owner (2026-12-12)**; no code changed:
   - any signed-in role can edit or deactivate customers, and create/edit/delete invoicing clients and
     invoices (no role check on those routes)
   - cashiers and waiters can't open the Kitchen/Drinks boards, but any role can change an item's status
   - any signed-in user can create a new organization
   - Inventory is Pro in the app but not on the server
   - the Free plan's invoicing block (`restrictedPages`) is never enforced
   - the schema comment on `MenuCategoryPrinter` contradicts the routing code
   - nine permissions have no description
2. Should `docs/kb/generated/` be committed to GitHub, given the repo is public and it maps every endpoint
   and who can call it? (Moot while the branch stays local.)
3. Resolved 2026-12-12: business days now use `Organization.timezone` (1.11.3, PR #423, on production).
   Left over: the AI chat's own month ranges still use the server clock.
4. Moniepoint POS TRANSFER vs TRANSFER: why some transfers never fire a webhook is unknown (one account,
   2026-10-30). Still open with Moniepoint support; worth checking production data for any non-`AP_TRSF`
   transfer references (needs the read-only DB login).
5. Resolved 2026-12-12: `POST /paystack/simulate-success` refuses in production ("Simulation only available
   in development environment"), so NODE_ENV is not development there.
6. The question log is a Google Doc. Its link is kept out of this public repo; it is in Claude's memory for
   this project (`tarione-support-question-log`), or ask the owner.

## Next

1. Feature articles: all written (Dec 2026). Smaller topics not yet covered on their own: expenses, vendors
   and tax (invoicing side), Google Sheets sync (paused), the platform owner's tools (not customer-facing).
2. Fill explanations for the statuses and errors customers actually hit (orders, payments, shifts,
   subscription, printing first).
3. Screens checked 2026-12-12 on local copies of the three demo businesses: 16 articles matched, with
   wording fixes. Still to click through: invoicing, AI chat, offline (internet off), year in review, the
   kitchen board workflow. App issues found (not article problems): the close-shift form and Recent Shifts
   showed raw method names (fixed in 1.11.4); the help text under Boss's WhatsApp Number(s) doesn't say the
   shift report goes there too (not fixed).
4. Question-style articles from the WhatsApp log, pointing into the feature articles.
5. Draft-mode agent (knowledge base only), used by the owner on real questions. Built: `scripts/support/`
   (`npm install` there once, then `node draft.mjs "question"`, or pipe the question in; `--stats` for the
   right/edited/wrong counts per topic). It sends all of `docs/kb/articles` and `docs/kb/generated` (about
   68k tokens; DeepSeek caches them automatically after the first draft) to DeepSeek V4 Pro, with the
   `DEEPSEEK_API_KEY` the app's AI chat uses, and asks for a reply, the articles used, what to check
   in the account, and whether to hand off. Drafts and verdicts are kept outside the repo, in
   `~/.tarione-support/drafts.jsonl`, because they hold customer questions. Next: run real questions through
   it and use the verdicts to decide what to fix and which channel comes first.
6. Read-only lookups, with tenant-scoping tests. Built: `diagnose_item_printing`
   (one dish, or the whole menu when the customer names none: what prints nowhere, what prints at several
   printers, failed dockets),
   `diagnose_stock_deduction` (why sales take nothing off stock: nothing in Inventory, no recipe, not marked
   Served, already at zero, not fully paid), `diagnose_order_closing` (what closed orders in the last 7 days:
   Moniepoint, a Paystack link or staff), `get_account_context` (the plan
   as it is right now, read-only or not, restaurant or retail, which pages the plan closes; it takes no input
   and reads only plan facts) and the loop that calls them (above). The same tool with the same arguments runs
   once per draft. Every draft is also told what kind of business is asking (restaurant, retail shop, or
   invoicing only), so it answers for that kind only and says plainly when a feature is not for them. The
   account tool also says whether online ordering is switched on and Paystack is set up. The prompt
   (`support-agent-v8`) lists the topics the account tool is for and says not to use it on how-to, printing,
   loyalty or payment questions. A regression set (57 invented cases,
   exact checks, no judge model; `npm run support:eval`, see `api/src/modules/support-agent/eval/README.md`) is
   built: run it before merging a prompt, tool or KB change, and add a case when the practice chat gets
   something wrong. Draft mode is switched on in production (the owner confirmed 2026-12-20, using the
   practice chat there); staging has not been checked. Still to build: more tools (Moniepoint payment match,
   the signed-in person's role, why an order closed), prompt-injection and cross-tenant tests against a real
   model beyond the few in the regression set, rate limits, and a judge model once there are about 30 verdicts
   from the practice chat to check it against. The local draft tool (item 5) still logs to a file, and its
   prompt is a copy of `api/src/modules/support-agent/prompt.ts`: keep the shared rules in step.
7. First customer channel, then the second.

## Working notes for whoever continues

- The knowledge base was merged to `main` on 2026-12-12 (PRs #429, #430). On the owner's machine, support
  work happens in a separate worktree at `../tarione-kb` so it doesn't disturb other work; branch off
  `origin/staging` for each change, as with app changes.
- After changing code, articles or explanations: `node scripts/kb/generate-kb.mjs` (needs `npm ci` in `api/`
  for the TypeScript compiler), then commit the generated files.
- Verify every claim against the code, not comments or earlier articles: they have been wrong several
  times (printer routing, subscription status, when recipe stock is deducted).
- Timestamps are UTC; restaurants think in Lagos time and a business day runs roughly 5am to 5am.
