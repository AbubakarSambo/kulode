---
sources:
  - api/src/modules/support-agent/support-chat.service.ts
  - api/src/modules/support-agent/support-chat.controller.ts
  - client/src/components/support/**
  - api/src/modules/support-agent/asker-view.ts
---

# Support chat (Help button)

Status: being tried with a few businesses. If there is no **Help** button, it isn't switched on for that
business yet.

## What it does

A **Help** button at the bottom right of the app opens a chat with Tarione support. Ask how to do something, or
say what isn't working. An AI assistant answers. It can look at some of the business's own settings, for
example why a dish isn't printing, and it can pass the question to the Tarione team.

- **Who:** everyone at the business, whatever their role. It says who can do a step when you can't. Plan and
  billing details are only given to Admins and Super Admins.
- It **only reads**. It can't change orders, prices, payments or settings.
- It only sees **this business**. To ask about another one, switch to it first.
- It works even when the subscription has expired.
- Follow-up questions work: it remembers the last few messages. Reloading the app starts a new chat.
- Each business can ask **30 questions in 24 hours**, shared by everyone there.
- Never type a PIN, password or card number in it.

## When a person is needed

- **"Passed to the Tarione team. They will contact you."**: the team has been told, with the question and who
  asked. This always happens for missing or wrong payments and refunds.
- **"If this doesn't sort it, the Tarione team will contact you."**: it is something you may be able to fix
  from the steps given. The team is told after 5 minutes, unless a later answer in the chat sorts it out or
  you say it helped.
- **Did this help?** Press **No, ask the team** to pass the question on.
- **"This needs our team, but we couldn't alert them."**: email support@tarione.com.

## Troubleshooting

**There is no Help button**
It isn't switched on for the business yet. It's also hidden on the
**Sell** screen and inside an order, so it doesn't cover the till: open another page.

**"You have reached the number of support questions for today"**
The business has used its 30 questions. Email support@tarione.com, or try again later.

**"Couldn't reach Tarione. Check this device's Wi-Fi or internet, then try again."**
The question never got to us. Check that the device is online (other devices can be online when this one
isn't), then send it again.

**"That didn't go through"**
Try again. If it keeps happening, email support@tarione.com.

## Internal notes (not for customers)

- Switches: `SUPPORT_CHAT_ENABLED` and `SUPPORT_AGENT_ENABLED` on the server, `Organization.supportChatEnabled`
  per business (platform dashboard, org configuration).
- `asker-view.ts` strips billing details (non-admins) and order counts (no Payments page) from what the
  assistant sees.
- The team is told through `support-handover.service.ts` (WhatsApp template `support_handover_v1`).
- `SUPPORT_CHAT_DAILY_LIMIT` counts `agent_turns` with channel `in_app` in the last 24 hours. There is also a
  limit of 10 questions a minute.
- PostHog events: `support_chat_opened` (app), `support_chat_answered`, `support_chat_feedback` and
  `support_chat_limit_reached` (API), `support_chat_failed` (app, a send that got no answer), with the person's roles and never the question or answer.
