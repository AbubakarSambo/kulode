---
sources:
  - api/src/modules/users/**
  - api/src/modules/auth/auth.service.ts
  - api/src/common/pin.ts
  - client/src/pages/settings/UsersPage.tsx
  - client/src/pages/auth/PinLogin.tsx
  - client/src/lib/deviceOrgContext.ts
  - client/src/components/pos/ApproverPinField.tsx
---

# Users, roles and PINs

Status: live. Verified against code; screens checked on the demo businesses
(12 Dec 2026). For what each role can do, see
`access-plans-and-roles.md` and `generated/roles-and-permissions.md`.

## What it does

Each person who uses Tarione has their own account with one or more roles. Staff on the floor usually
sign in with a **4-digit PIN** on a shared device; managers and owners sign in with email and password.
Supervisors and up can also have an **approval PIN** for approving a cashier's voids and discounts.

## Who can manage accounts

Users page (**Users** in the menu, Manager and up):

| You are | You can add, edit, remove and set PINs for |
|---|---|
| Super Admin | Anyone |
| Admin | Anyone except Admins and Super Admins |
| Manager | Floor staff only: Waiter, Cashier, Supervisor, Pass, Runner, Kitchen, Storekeeper |

Nobody can change their own roles or delete their own account.

## Which roles a business can use

- **POS businesses** (POS only, or POS and invoicing): Waiter, Cashier, Supervisor, Manager, Pass, Runner,
  Kitchen, Storekeeper, Admin, Super Admin. New staff default to **Waiter** in a restaurant and
  **Cashier** in a retail shop.
- **Retail shops** can't use the restaurant roles: Waiter, Pass, Runner, Kitchen.
- **Invoicing-only businesses**: Staff, Accountant, Admin, Super Admin.

Picking a role that doesn't fit gives "Role "(role)" isn't valid for a POS / non-POS organization".

## Adding a person

1. **Users** → **Invite User**. Enter first and last name, role(s), and email.
2. **Email is required for Manager and up** (and for Staff/Accountant). They get an invitation email to set
   a password. If it didn't arrive, use **Resend invite** (only for accounts still marked **Pending
   Invite**).
3. **Floor staff can be added without an email.** The account shows **PIN login only**. Set their PIN
   straight away (they can't sign in otherwise).

Pro has no limit on users, and neither does an active trial. Free and Starter allow 1; past that:
"Your (plan) plan allows up to (n) user(s). Please upgrade to add more."

## PINs

### Sign-in PIN (floor staff)

- For accounts whose roles are all floor roles: Waiter, Cashier, Supervisor, Pass, Runner, Kitchen,
  Storekeeper. Anyone with Manager or above among their roles signs in with email and password.
- Set by a manager on the Users page: **Set quick-login PIN** (or **Reset PIN**). Exactly 4 digits.
- Each PIN must be different from every other staff member's at the business: "That PIN is already in use by
  another staff member — pick a different one".
- Floor staff can't set their own PIN: "Ask a manager to set your PIN from the Users page".

### Signing in with a PIN on a shared device

1. The device must first be signed in **once with an email and password** at that business (by a
   manager, say). That's how it learns which business it belongs to. Until then the PIN screen says "This
   device hasn't been set up yet — sign in with email and password first to enable quick PIN login."
2. After that, staff use the PIN screen. **Switch User** goes back to it.
3. After **5 wrong PINs**, PIN sign-in is locked for about 5 minutes: "Too many attempts — try again in a
   few minutes". The lock is for the whole business, not just one person.

If a device was last signed in to a different business, the PIN screen points at that business. Sign in with
email and password at the right one to switch it.

### Approval PIN (Supervisor and up)

- Lets the person approve a cashier's void, discount or item removal at the till by typing their PIN.
- Supervisors' sign-in PIN works for approvals too.
- Managers, Admins and Super Admins can hold an approval PIN that **can't be used to sign in**. They set it
  themselves under **My PIN** in the menu (it asks for their password), or an admin sets it on the Users
  page (**Set approval PIN**).
- **Remove PIN** on the Users page clears anyone's PIN.

## Removing a person

**Users** → remove. The account is deactivated, not erased, so their past orders keep their name.

## Troubleshooting

**A staff member can't sign in with their PIN**
1. Does the Users page say **PIN not set**? A manager sets it.
2. Is the PIN screen showing the right business name? If not, sign in with email and password on that
   device at the right business first.
3. Locked after wrong PINs? Wait about 5 minutes.
4. Does the person have Manager or above among their roles? They must use email and password.
5. Is the account inactive (removed)?

**"That PIN doesn't belong to a supervisor or manager" when approving**
The PIN typed belongs to someone below Supervisor, or doesn't exist. Use a supervisor's or manager's PIN.

**The invitation email never arrived**
Check spam, then **Resend invite**. If the email address is wrong, edit the user and resend.

**"Managers can only manage waiters, cashiers, supervisors and kitchen staff"**
A Manager tried to change another Manager or an Admin. An Admin has to do it.

**"Only a Super Admin can create or manage Admin accounts"**
An Admin tried to add or change an Admin. The Super Admin has to.

**"Please verify your email before logging in"**
Open the invitation or verification email and use its link. If it can't be found, use **Forgot password**
on the sign-in page: setting a new password from that email also verifies the address. The reset link
works for 1 hour.

**Can't add any more users**
The plan's user limit. Upgrade, or remove someone who's left.

## Internal notes (not for customers)

- `api/src/modules/users/users.service.ts`: `assertCanManageAccount`, `assertRoleMatchesModule`, user
  limit, PIN uniqueness, soft delete (`isActive: false`).
- PIN login: `api/src/modules/auth/auth.service.ts` `pinLogin`; 5 attempts, 5-minute lockout, kept in
  memory per organization (resets on deploy).
- The device's business is stored in the browser (`client/src/lib/deviceOrgContext.ts`), set on every
  email/password sign-in.
- Staff can belong to more than one business ("Managed from their own organization" on the Users page);
  their PIN at each business follows the roles they hold there.
