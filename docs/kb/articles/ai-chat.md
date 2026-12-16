---
sources:
  - api/src/modules/ai/**
  - client/src/pages/ai-chat/**
  - client/src/pages/pos/PosAiChatPage.tsx
---

# AI Chat (ask questions about your business)

Status: live, **Pro plan**. Verified against code; not yet clicked through in the app.

## What it does

Owners type a question in plain words and get an answer built from their own data, often with figures,
charts and tables. Conversations are saved and can be reopened or deleted.

There are two versions:

| Version | For | Who | What it can look at |
|---|---|---|---|
| **AI Chat** in the POS menu ("Ask about your restaurant") | Restaurants and shops | Admin and Super Admin | Sales summary and trend, top menu items, orders and order detail, customers and their history, shifts and shift reports |
| **AI Chat** in Invoicing ("Ask about your business") | Invoicing businesses | Admin and up, Accountant | Financial summary, cash flow, outstanding invoices, top clients, expenses, products and services, clients and their history, invoices, payments, inventory, vendors |

Example questions it suggests: "How were sales today compared to yesterday?", "What are my best-selling menu
items this month?", "Show me my recent orders", "Which clients owe me the most money?", "What were my biggest
expenses last quarter?"

## Good to know

- It **only reads**. It can't change orders, prices, settings or anything else.
- It only sees **this business's** data.
- It remembers the last 10 messages of the conversation.
- Answers come from an AI model and can be wrong. Check important figures against **Reports**.
- Lists it looks at are capped (about 50 rows), so "all orders this year" may be summarised rather than
  complete.

## Troubleshooting

**AI Chat isn't in the menu**
It needs the **Pro** plan. On the POS side it's Admin and Super Admin only.

**"Sorry, something went wrong. Please try again."**
Try again, or ask a shorter, more specific question. **Escalate** if it keeps happening.

**"Sorry, something went wrong formatting the report. Please try asking again."**
The answer couldn't be put together after a few tries. Ask again. **Escalate** if it keeps happening.

**The answer has text but no charts or tables**
Ask again. Not every question gets a chart.

**The answer doesn't match Reports**
Trust Reports. Note the question and **escalate** so it can be checked.

## Internal notes (not for customers)

- `api/src/modules/ai/ai.service.ts`: DeepSeek (`deepseek-chat`) via the OpenAI SDK; two stages (a tool
  calling "data analyst" loop, then a layout/synthesis step). Needs `DEEPSEEK_API_KEY`, otherwise "AI
  features are not configured on this environment".
- The layout step is tried up to three times when the model returns an empty or broken reply
  (`presenter-reply.ts`). If all fail, the summary is shown without charts when it can be recovered, and
  Sentry gets "AI chat: no usable reply from the model".
- POS tools: `pos-ai-data.service.ts` wraps existing org-scoped services.
- Customer data (names, phone numbers, order details) is sent to an outside AI provider when the chat runs.
  Worth knowing before the support bot design copies this pattern.
