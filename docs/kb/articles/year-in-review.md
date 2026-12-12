---
sources:
  - api/src/modules/wrapped/**
  - api/src/modules/year-review/**
  - client/src/pages/wrapped/**
  - client/src/pages/year-review/**
  - client/src/pages/settings/WrappedSettingsPage.tsx
---

# Year in review (for the owner and for regulars)

Status: live, **restaurants only** ("Year in review is for restaurants"). WhatsApp sending for regulars is
switched on in production (`WHATSAPP_WRAPPED`). Verified against code; not yet clicked through in the app.

There are two separate things:

1. **Your year in review**: the owner's own story of the year.
2. **Regulars' year in review**: a short story for each regular customer, shared by link or WhatsApp.

## Who can do what

| Action | Who |
|---|---|
| **Your year in review** (`/year-in-review`) | Admin and Super Admin |
| Switch on, build and send regulars' reviews (Settings → **Year in review**) | Admin and Super Admin |

## Your year in review (owner)

**Watch your year** plays a story of the year: sales, best month and weekday, top dishes and drinks, the dish
that grew most on last year, new and returning customers, and how many orders each team member took.

- A day runs until **5am**, so a late-night order counts on the evening it started.
- Cheap add-ons (packs, cups, water, under ₦1,500) are left out of top dishes.
- Customers saved with only a phone number have no name to show.
- **Include sales in the pictures I share**: off keeps money out of images saved for sharing.

## Regulars' year in review

Each regular with **at least 3 separate visit days** in the year gets a personal story: how often they came,
their favourite dishes and drinks, favourite day and time, longest weekly streak, and, if it flatters them,
"top X%" of guests (only for the top 25%, and only when the restaurant has at least 20 such customers).
**It never shows any money.**

### Steps (Settings → Year in review)

1. **Let my regulars see their year**: the switch. Off turns every link off ("Year in review is off. Every
   link is now switched off.").
2. **Build**: creates a review for every regular with 3 or more visits ("No reviews yet. Press Build…").
   Building again refreshes them.
3. **Try it on yourself**: **Send a test to me** sends a sample to the owner's WhatsApp.
4. **Send on WhatsApp**: to everyone, or one diner (**Send it to this number**), or copy a diner's link
   (**Use this diner's link**).
5. **How it's going**: how many were **Sent on WhatsApp**, **Opened**, **Watched to the end**, **Shared it**,
   and **Tapped Powered by TariOne**.

A single diner's link can be switched off (revoked).

### Who gets a WhatsApp message

Only diners who **agreed to receive messages** (recorded by staff, see `loyalty.md`) and have a valid phone
number. Nothing is sent automatically: the owner presses Send. Messages that can't go out within 48 hours
are dropped rather than sent late. Demo businesses never message customers.

## Troubleshooting

**A regular didn't get a review**
They need 3 or more separate days with an order on their customer profile this year. Orders without the
customer attached don't count. Press Build again after attaching them.

**A regular didn't get the WhatsApp message**
No message consent, no valid number, or they replied STOP. Copy their link and share it another way.

**"No one to send to"**
No regular has both a review and message consent.

**"WhatsApp sending isn't switched on yet."**
WhatsApp sending is off for the platform. Share links instead, and **escalate** if it should be on.

**The link says "Not found"**
Year in review was switched off, or that diner's link was revoked.

## Internal notes (not for customers)

- Diner reviews: `api/src/modules/wrapped/` (`MIN_VISITS` 3, `MIN_ITEM_PRICE_NGN` 1500, trading day from
  05:00, sender batches 20 per org and 100 per run, 48 h stale). Owner review: `api/src/modules/year-review/`.
- Gated by `LOYALTY_CONFIGURE` (Admin) for the settings, `YEAR_IN_REVIEW_VIEW` (Admin) for the owner page.
