---
sources:
  - api/src/modules/loyalty/**
  - client/src/pages/settings/LoyaltyPage.tsx
  - client/src/pages/settings/BulkConsentCard.tsx
  - client/src/pages/pos/LoyaltyReportPage.tsx
  - client/src/components/pos/MemberPanel.tsx
  - client/src/components/pos/MessageConsentRow.tsx
---

# Loyalty programme

Status: live, **restaurant mode only** ("Loyalty is only available for restaurant organizations").
WhatsApp loyalty messages are switched on in production. Verified against code; screens checked on the demo businesses
(12 Dec 2026).

## What it does

Guests who join become **members**. Every fully paid order adds to their **lifetime spend**, and reaching a
spend threshold earns a **reward**: a free item from a set list. Members can also get a **member discount**
on chosen items or categories. Members who agreed to messages get a WhatsApp **welcome** and a message when
they earn a reward.

## Who can do what

| Action | Who |
|---|---|
| Enrol a member, redeem a reward, apply a member discount | Waiter and up (stacking with another discount: Supervisor and up) |
| Set up rewards, discounts and expiry; switch loyalty on | Admin and Super Admin (Settings → Loyalty) |
| Loyalty reports and the welcome queue | Manager and up (**Loyalty** in the menu, shown once loyalty is on) |

## Setting up (Settings → Loyalty)

**Rewards**, each with:

- **Reward name**
- **Earned for every (₦ of lifetime spend)**: the threshold, for example every ₦100,000
- earned **again** at each multiple (2×, 3×…) or **only once**
- the menu items the guest can choose from
- **Most per order** (blank = no limit)
- **Cost of the free item to you (₦)**, for the reward-cost report

**Rewards expire after (days)**: default 90.

**Member discounts**: a **Discount name**, **Percentage off (%)**, and the **individual items** and/or
**whole categories** it applies to. Each needs at least one item or category.

**Switching on** needs at least one reward ("Add at least one reward before switching loyalty on").
**Spend only counts from the moment loyalty is first switched on**; earlier orders are never credited.

## Enrolling a member

From the order or the customer's page, staff enrol the guest with their **name** and **phone number**, and
must confirm **the customer agrees to receive loyalty offers and rewards**. Without that confirmation:
"Confirm the customer agrees to receive loyalty offers and rewards".

## How spend and rewards work

- An order counts when it's **fully paid** with a member attached.
- Spend = the order's items after discounts, **before service charge and VAT**. Free reward items add
  nothing.
- Only orders paid **after the guest enrolled** count.
- When lifetime spend passes a threshold, the reward appears on the member and expires after the set number
  of days.
- If a member is added to an order after it's paid (for example with "Add the customer after a card or
  transfer payment"), the spend is credited then.
- Moving the order to another customer takes the spend back; unused rewards it earned are cancelled.

Crediting never blocks a payment. If it fails, it's retried within the hour.

## Redeeming a reward

On the order, with the member attached: choose the reward and one of its items. The item is added free,
quantity 1, and a docket prints. Errors:

| Message | Meaning |
|---|---|
| "Attach the loyalty member to the order first" | No member on the order |
| "That reward belongs to a different customer" | Wrong member attached |
| "That reward is no longer available" / "That reward was just used" | Already used or expired |
| "That item is not one this reward can be used for" | Pick from the reward's items |

Voiding the order gives the reward back.

## Member discount

On the order, with a member attached: apply the member discount. Each item gets the best rate it qualifies
for (by the item itself or any of its categories); two discounts never stack on the same item. Errors:
"This customer is not a loyalty member", "None of the items on this order qualify for a member discount".
Adding it on top of a manual discount needs a supervisor. Applying a manual discount afterwards replaces
it.

## WhatsApp messages

Two messages, sent only to members with **message consent** and a valid phone number:

- **Welcome**, when they join. It describes the rewards, and is **only sent when exactly two rewards are
  active** (the approved message wording names two). Otherwise it's skipped.
- **Reward earned**, with the reward and its expiry date.

A member who replies **STOP** is never messaged again, even by a later bulk confirmation. Owners can confirm
consent for many customers at once (and undo that batch).

The **Welcome queue** (under Loyalty, Manager and up) lists members whose welcome failed, with retry or
resolve. Common reasons: "No message consent recorded", "No valid phone number", "The welcome message
template needs exactly two active rewards".

## Reports (Loyalty in the menu)

Summary, how many guests are members, reward costs, a members list (CSV), and each member's history.

## Troubleshooting

**A member's spend didn't go up**
1. Was the order fully paid? Part-paid orders don't count yet.
2. Was the member attached to the order, and enrolled before it was paid?
3. Was it paid before loyalty was switched on?
4. Service charge and VAT don't count.

**A member didn't get a reward they expected**
Check their lifetime spend against the threshold, whether the reward is once-only and already earned, or
whether it expired.

**Members aren't getting WhatsApp messages**
1. Did staff record consent at enrolment?
2. Is the phone number valid?
3. For the welcome: are exactly two rewards active?
4. Did the member reply STOP?
Check the Welcome queue for the reason.

**Loyalty isn't in the menu**
It shows only after loyalty is switched on, and only for Manager and up. Retail shops don't have loyalty.

## Internal notes (not for customers)

- Earning: `api/src/modules/loyalty/loyalty.earn.ts` (`creditOrder`: CLOSED_PAID, member, after
  `loyaltyStartAt` and `enrolledAt` unless forced; spend = subtotal − discount). Hourly catch-up in
  `loyalty.cron.ts`.
- Messages: `loyalty.sender.ts` (skip reasons), templates `loyalty_welcome_v1`,
  `loyalty_reward_earned_v1`; gated by `WHATSAPP_LOYALTY_ENABLED` (on in prod); test orgs never send.
- Discount maths: `loyalty.discount.ts`. Redemption: `OrdersService.redeemReward`.
