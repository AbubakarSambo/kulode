# Support agent regression set

A small, exact check that a change to the prompt, a tool or the knowledge base did not quietly break
something that used to work. It calls the real model, so it costs money and is run by hand, not in
the normal test run (`npx jest` only runs `checks.spec.ts`, which needs no model).

## Run it

```
npm run support:eval -- --name before-change            # every case, twice
npm run support:eval -- --name x --filter plan,print-   # only cases whose id contains one of these
npm run support:eval -- --name x --runs 3
npm run support:eval -- --compare before-change after   # which cases changed between two runs
npm run support:eval -- --name x --save-baseline        # rewrite baseline.json (full set only)
```

It needs `DEEPSEEK_API_KEY` (in `api/.env` or the environment). Runs are saved to
`~/.tarione-support/eval-runs/<name>.json`, outside the repo, because they hold the model's replies.

To judge a change: run before it, make the change, run again, then `--compare`. Every case runs
twice so a flaky case shows up as "flaky" and is not counted as a real change.

## What a case checks

All checks are exact (`checks.ts`), none is a model's opinion: it produced the JSON answer; which
tools ran and how many times; no tool ran for another business; hand-off; articles cited; phrases that
must or must not appear (grounded in `docs/kb/articles`); no "check the plan" note when the tool could
see it; and a reply that looks like a WhatsApp message (no markdown, no internal names, not too long).

## Adding a case

Add one to `cases.ts` when the agent gets something wrong in the practice chat. Invented questions only:
this repo is public, so real customer messages never go in here (a test checks for phone numbers and
emails). Changing any case changes the dataset hash, and runs on different datasets can't be compared:
re-run both sides.

## What it cannot catch

- Quality. A reply can pass every check and still be unclear, rude or wrong in a way no phrase test sees.
  There is no judge model yet; the right/edited/wrong verdicts in the practice chat are the real measure.
- Anything the cases don't ask. 57 invented cases cover the questions we thought of, not the ones
  customers send. Real questions, typos and mixed languages in the wild are only seen in production.
- The real database. Tool results are stored in each case (the account tool is the real code reading a
  stubbed organization), so a wrong query or a real business with odd data isn't exercised here.
- Whether the knowledge base is right. A case can only check the reply against what the articles say.
- Cross-business safety beyond "the tool was run for this business". Not a full security test.

## How much it moves between identical runs

Measured on 2026-12-20, the same prompt (`support-agent-v2`), model and cases, run twice (2 runs per case):

| | run A | run B |
|---|---|---|
| cases passing every run | 16 | 17 |
| flaky (pass in some runs only) | 6 | 4 |
| failing every run | 0 | 1 |
| `tools` check | 89% | 86% |
| `include` check | 97% | 100% |

8 of the 22 cases got a different status between the two runs. So: a difference of a few points in a
check, or one or two cases, is noise, and `--compare` lists such cases separately as "(noise)". Believe a
change when a check moves by about 10 points or more, or when a case that was solid in both runs fails in
every run. For a decision that matters, run 4 or 5 times per case (`--runs 5`).

`baseline.json` is one 2-run sample, so it has the same noise: use it to see where things stand, not as a
pass mark. The checks that did not move at all in these runs (`answers`, `scoped`, `handoff`, `articles`,
`exclude`, `format`) are the ones safe to treat as a gate.

## Cost and time of one full run

22 cases x 2 runs = 44 drafts took about 2.5 minutes and about 6.7 to 7.1 million input tokens (the
knowledge base is about 78k tokens and goes with each of the draft's two model calls), 32 thousand output
tokens. DeepSeek caches the knowledge base prefix, so the billed cost is lower than the raw token count
suggests; it was not worked out in money.

## History of the case set

- 2026-12-20, prompt v3: three checks were too strict and were loosened (the dataset hash changed, so older
  runs cannot be compared with newer ones directly; older runs were re-scored offline from their stored
  outputs to compare fairly). "Asks the customer something" now accepts "tell me", "let me know" and
  "send me" as well as a question mark; the expired-subscription case accepts "pay" as well as "renew"; and
  the plan cases only reject an `account_check` that sends the admin to look the plan up, not one that
  states it. Baseline refreshed.
- 2026-12-27: two money cases now require a hand-off, as the prompt does; the other-business case checks
  that the reply says it can't see the other business and doesn't give this one's plan as the other's; and
  "rice is not printing" uses a kitchen printer that takes food (it took only drinks, which invited a
  diagnosis) and must ask which rice by name. The offline-agent and misspelt-message cases use that printer too, and the
  offline agent was last seen at lunch rather than never. The first run (4 per case, prompt v3) found the
  money cases handing off only 5 times in 8, and rice replies guessing at a cause before the item was known.
  Prompt v4 addresses both, and the rice case now fails a reply that guesses.
  Baseline refreshed on prompt v4 (4 runs per case): every money run handed off and every rice run only
  asked. The three flaky cases all failed on an extra, read-only tool call.
- 2026-12-27, prompt v5: Pro is the only plan sold and has no user or invoice limit, so only one case is still a (legacy)
  Starter business. The Pidgin and other-business cases are now on Pro, and the expired case is stored as Free, as
  the nightly job leaves it. Three new cases: "how many more staff can i add" (which replaces the Starter
  user-limit case) and "how many invoices can i create" on Pro must hear there is no limit, and "which plans do you have and how much" must quote Pro only.
  Prompt v4 brought up Starter and Business in 2 of 4 pricing answers; v5 in none of its runs. Baseline refreshed (4 runs
  per case). The cases that flaked on v5 were re-run 8 times on each prompt: 28 of 32 runs passed on v4 and 25 of
  32 on v5, which is within the noise above.
- 2026-12-27, prompt v6: every question now comes with the kind of business asking (restaurant, shop or invoicing only), and the
  account tool also reports online ordering and Paystack. Five new cases ask about online ordering and loyalty as a
  restaurant and as a shop. Baseline refreshed (4 runs per case): every online ordering run passed. The `tools`
  check fell from 100%, all from an extra read-only tool call on questions that did not need one.
- 2026-12-27, prompt v7: the `diagnose_stock_deduction` tool, and four cases for it (nothing set up, not marked Served, one dish
  without a recipe, and a restock how-to that must not call it). Retail loyalty now also fails a Pidgin answer to an English
  question, seen once on v6. Baseline refreshed (4 runs per case): `tools` is back to 98% from 94% on v6.
- 2026-12-28, prompt v12: every role can use the in-app chat, so the prompt names all of the asker's roles and
  `asker-view.ts` keeps billing details and order counts from roles that can't see them. Two new cases: a Waiter who forgot
  their PIN, and a Cashier on an expired business. Baseline refreshed (2 runs per case).
