import { registerAs } from "@nestjs/config";

export const appConfig = registerAs("app", () => ({
  port: parseInt(process.env.PORT || "3000", 10),
  nodeEnv: process.env.NODE_ENV || "development",
  platformFeePercent: parseFloat(process.env.PLATFORM_FEE_PERCENT || "0"),
  corsOrigins: process.env.CORS_ORIGINS, // comma-separated list of allowed origins
  // Internal ops inbox — notified when something needs manual attention in a 3rd-party dashboard
  // (e.g. a new vendor payout subaccount awaiting Paystack's manual review)
  platformOpsEmail: process.env.PLATFORM_OPS_EMAIL,
}));

export const databaseConfig = registerAs("database", () => ({
  url: process.env.DATABASE_URL,
}));

export const jwtConfig = registerAs("jwt", () => ({
  secret: process.env.JWT_SECRET || "super-secret-key",
  expiresIn: process.env.JWT_EXPIRES_IN || "7d",
}));

export const resendConfig = registerAs("resend", () => ({
  apiKey: process.env.RESEND_API_KEY,
  fromEmail: process.env.RESEND_FROM_EMAIL || "Tari1 <noreply@tarione.com>",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
  brandWebsiteUrl: process.env.BRAND_WEBSITE_URL || "https://www.tarione.com",
}));

export const googleConfig = registerAs("google", () => ({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  callbackUrl:
    process.env.GOOGLE_CALLBACK_URL ||
    "http://localhost:3000/api/v1/auth/google/callback",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:5173",
}));

export const paystackConfig = registerAs("paystack", () => ({
  secretKey: process.env.PAYSTACK_SECRET_KEY,
  publicKey: process.env.PAYSTACK_PUBLIC_KEY,
  baseUrl: "https://api.paystack.co",
  callbackUrl:
    process.env.PAYSTACK_CALLBACK_URL ||
    "http://localhost:5173/payment/callback",
  // Production: https://app.tarione.com/payment/callback
  // Largest renewal (NGN) charged to a bank-account mandate. Paystack publishes no per-debit limit,
  // so only monthly plans use Direct Debit by default; larger (annual) renewals stay on the card
  // until a bigger debit has been seen to succeed. Raise it once that has happened.
  directDebitMaxAmount: Number(process.env.DIRECT_DEBIT_MAX_AMOUNT) || 100000,
  // Paying a first plan from a bank account uses Paystack's "Bank" checkout channel (a one-off
  // debit the customer approves with their bank). It is on by default; set BANK_CHECKOUT_ENABLED=false
  // to hide it from customers (platform-flagged test accounts can still try it).
  bankCheckoutEnabled: process.env.BANK_CHECKOUT_ENABLED !== 'false',
  // Pilot: comma-separated org ids whose "pay by bank" first payment is a Direct Debit charge, which
  // takes the payment and creates the renewal mandate in one step, instead of Bank checkout.
  directDebitCheckoutOrgIds: (process.env.DIRECT_DEBIT_CHECKOUT_ORG_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
}));

export const moniepointConfig = registerAs("moniepoint", () => ({
  // Only token issuance (POST /v1/auth) lives here — confirmed working (real 401 "Invalid
  // credentials" response, not a 404, when tested with fake creds).
  baseUrl: process.env.MONIEPOINT_POS_BASE_URL || "https://channel.moniepoint.com",
  // Everything else (introspect, push transactions, webhook subscriptions) lives on this
  // separate host — confirmed from Moniepoint's real interactive API docs at
  // docs.pos.moniepoint.com, whose OpenAPI "Server" field is api.pos.moniepoint.com. (Two earlier
  // guesses — posapi.moniepoint.com and posapi.development.moniepoint.com from a stale Confluence
  // example — both 404'd in production before this was found.)
  posApiBaseUrl: process.env.MONIEPOINT_POS_API_BASE_URL || "https://api.pos.moniepoint.com",
  // Encrypts each restaurant's Moniepoint clientSecret at rest — see src/common/encryption.ts.
  // Must be set in production; the fallback exists only so local dev doesn't hard-crash.
  encryptionKey: process.env.MONIEPOINT_ENCRYPTION_KEY || "dev-only-insecure-key-change-me",
  // Bypasses real calls to Moniepoint and simulates PENDING -> SUCCESS shortly after a push —
  // for developing/demoing this flow before a restaurant's real terminal/credentials are on hand.
  mockMode: process.env.MONIEPOINT_MOCK_MODE === "true",
  // This environment's own public base URL — used to build the endpointUrl Moniepoint pushes
  // webhook events to (POST /v1/webhook-subscriptions). Differs per environment (staging vs
  // production), so must be set explicitly rather than derived.
  webhookBaseUrl: process.env.MONIEPOINT_WEBHOOK_BASE_URL,
}));

export const googleSheetsConfig = registerAs("googleSheets", () => ({
  // Service account JSON key, base64-encoded to survive .env quoting/newlines.
  credentialsBase64: process.env.GOOGLE_SHEETS_CREDENTIALS_BASE64,
  // Fallback spreadsheet used until an org-level Organization.googleSheetId exists.
  testSpreadsheetId: process.env.GOOGLE_SHEETS_TEST_SPREADSHEET_ID,
}));

export const accountingFeedConfig = registerAs("accountingFeed", () => ({
  // Long random shared secret for the read-only accounting sales feed (see FeedModule). A
  // single platform-wide secret, not per-org — which orgs' data it can see is controlled by
  // Organization.isAccountingFeedEnabled instead, so this never has to be rotated per tenant.
  secret: process.env.ACCOUNTING_FEED_SECRET,
}));

export const whatsappConfig = registerAs("whatsapp", () => ({
  phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
  accessToken: process.env.WHATSAPP_ACCESS_TOKEN,
  apiVersion: process.env.WHATSAPP_GRAPH_API_VERSION || "v21.0",
  reminderTemplateName:
    process.env.WHATSAPP_REMINDER_TEMPLATE_NAME || "payment_reminder",
  summaryTemplateName:
    process.env.WHATSAPP_SUMMARY_TEMPLATE_NAME || "daily_sales_summary",
  shiftReportTemplateName:
    process.env.WHATSAPP_SHIFT_REPORT_TEMPLATE_NAME || "shift_report_v3",
  templateLanguage: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en",
  // Customer loyalty messages. Off until the two templates are approved by Meta; while off,
  // messages stay queued (and are dropped after 48h) rather than being sent.
  loyaltyMessagesEnabled: process.env.WHATSAPP_LOYALTY_ENABLED === "true",
  loyaltyWelcomeTemplateName:
    process.env.WHATSAPP_LOYALTY_WELCOME_TEMPLATE_NAME || "loyalty_welcome_v1",
  loyaltyRewardTemplateName:
    process.env.WHATSAPP_LOYALTY_REWARD_TEMPLATE_NAME || "loyalty_reward_earned_v1",
  // "Year in review" link messages to diners. Off until the template is approved by Meta; while off,
  // nothing is sent (the owner is told sending is not switched on).
  wrappedMessagesEnabled: process.env.WHATSAPP_WRAPPED_ENABLED === "true",
  wrappedTemplateName:
    process.env.WHATSAPP_WRAPPED_TEMPLATE_NAME || "year_in_review_v1",
  webhookVerifyToken: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || "",
  // Meta app secret: signs every webhook POST (X-Hub-Signature-256). Required before replies are acted on.
  appSecret: process.env.WHATSAPP_APP_SECRET || "",
  // Approved template for payment receipts. Body: {{1}} customer, {{2}} amount paid, {{3}} invoice number, {{4}} balance left.
  // Owner-facing weekly collections summary. Body: {{1}} collected after reminders, {{2}} reminders sent, {{3}} overdue total, {{4}} invoices needing attention.
  weeklySummaryTemplateName: process.env.WHATSAPP_COLLECTIONS_SUMMARY_TEMPLATE_NAME || "collections_weekly_summary_v1",
  receiptTemplateName: process.env.WHATSAPP_RECEIPT_TEMPLATE_NAME || "payment_receipt_v1",
}));

export const demoConfig = registerAs("demo", () => ({
  // Comma-separated org ids the 15-minute demo job keeps "live" (see DemoModule). Leave unset
  // everywhere except the environment hosting the sales-demo restaurant.
  orgIds: process.env.DEMO_ORG_IDS || "",
}));
