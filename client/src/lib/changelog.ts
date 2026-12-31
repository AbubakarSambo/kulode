export interface ChangelogFeature {
  title: string
  description: string
  tag: string
}

export interface ChangelogEntry {
  version: string
  title: string
  date: string
  type: 'major' | 'minor' | 'patch'
  features: ChangelogFeature[]
}

export const changelogData: Record<string, ChangelogEntry> = {
  '1.25.6': {
    version: '1.25.6',
    date: '2026-12-31',
    title: 'Easier Customer Lists',
    type: 'patch',
    features: [
      {
        title: 'Back Keeps Your Place',
        description: 'Going back from a customer now returns you to the same page, search and name in the list.',
        tag: 'UI Polish',
      },
      {
        title: 'Download Your Customers',
        description: 'Managers and admins can download the customer list, with phone numbers and emails, as a spreadsheet file.',
        tag: 'New Feature',
      },
    ],
  },
  '1.25.5': {
    version: '1.25.5',
    date: '2026-12-31',
    title: 'Clearer Help Chat Errors',
    type: 'patch',
    features: [
      {
        title: 'Know When It Is the Connection',
        description: 'If a Help chat question cannot be sent, the chat now tells you to check the device\'s Wi-Fi or internet.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.25.4': {
    version: '1.25.4',
    date: '2026-12-30',
    title: 'A Better Help Chat',
    type: 'patch',
    features: [
      {
        title: 'Clearer Help With Tables',
        description:
          'The Help chat gives better steps for adding and editing tables, and gives you a few minutes to try them before it calls in our team. Money problems still reach us straight away.',
        tag: 'Stability',
      },
    ],
  },
  '1.25.3': {
    version: '1.25.3',
    date: '2026-12-30',
    title: 'Dollar Sales Across All Businesses',
    type: 'patch',
    features: [
      {
        title: 'US Dollar Items in All Businesses',
        description:
          'The All Businesses page now shows your US dollar items, for the group total and for each business, beside the naira figures.',
        tag: 'Stability',
      },
    ],
  },
  '1.25.2': {
    version: '1.25.2',
    date: '2026-12-30',
    title: 'Top Items for Shops',
    type: 'patch',
    features: [
      {
        title: 'Your Best Sellers on the Dashboard',
        description:
          'Shops and pharmacies now see their best-selling products in Top Items on the dashboard.',
        tag: 'Stability',
      },
    ],
  },
  '1.25.1': {
    version: '1.25.1',
    date: '2026-12-29',
    title: 'Dollar Sales on the Dashboard',
    type: 'patch',
    features: [
      {
        title: 'US Dollar Items on the Dashboard',
        description:
          'The dashboard now shows your US dollar items beside the naira totals. The naira average order value no longer counts orders that were charged only in dollars.',
        tag: 'Stability',
      },
    ],
  },
  '1.25.0': {
    version: '1.25.0',
    date: '2026-12-29',
    title: 'Split Payments at the Retail Till',
    type: 'minor',
    features: [
      {
        title: 'Pay Two Ways on One Sale',
        description:
          'A customer can pay part in cash and the balance by transfer or card. Tick Split payment at checkout, enter the first amount and pick how the rest is paid.',
        tag: 'New Feature',
      },
    ],
  },
  '1.24.2': {
    version: '1.24.2',
    date: '2026-12-29',
    title: 'Dollar Amounts When Closing a Bill',
    type: 'patch',
    features: [
      {
        title: 'Amount Due Shows Dollars',
        description: 'When a bill has dollar-priced items, Amount Due now shows the dollar amount instead of only naira.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.24.1': {
    version: '1.24.1',
    date: '2026-12-29',
    title: 'Dollar Items in Shift and Item Reports',
    type: 'patch',
    features: [
      {
        title: 'US Dollar Items in More Reports',
        description:
          'Dollar-priced items now appear in their own section on the downloaded shift report and on the Item Sales report, next to your naira figures.',
        tag: 'Stability',
      },
    ],
  },
  '1.24.0': {
    version: '1.24.0',
    date: '2026-12-28',
    title: 'Price Menu Items in US Dollars',
    type: 'minor',
    features: [
      {
        title: 'US Dollar Menu Items',
        description:
          'Charge a flat dollar fee for something, like a lounge pass? Set its price in US dollars. Bills show it in dollars beside the naira total, and the Sales Report counts and totals it on its own.',
        tag: 'New Feature',
      },
    ],
  },
  '1.23.0': {
    version: '1.23.0',
    date: '2026-12-28',
    title: 'Leave VAT Off a Shop Sale',
    type: 'minor',
    features: [
      {
        title: 'VAT Tick Box for Shops and Pharmacies',
        description:
          'Selling something that should not carry VAT? Untick VAT above the total to leave it off that sale. The next sale has VAT on again, and a held sale remembers your choice.',
        tag: 'New Feature',
      },
    ],
  },
  '1.22.1': {
    version: '1.22.1',
    date: '2026-12-27',
    title: 'No More Limits on Pro',
    type: 'patch',
    features: [
      {
        title: 'No User Limit on Pro',
        description:
          'Pro no longer stops at 20 users. Add every waiter, cashier and manager you need at no extra cost.',
        tag: 'New Feature',
      },
      {
        title: 'No Invoice Limit on Pro',
        description: 'Pro no longer stops at 100 invoices a month. Send as many as your business needs.',
        tag: 'New Feature',
      },
    ],
  },
  '1.22.0': {
    version: '1.22.0',
    date: '2026-12-24',
    title: 'Void an Order That Was Entered Twice',
    type: 'minor',
    features: [
      {
        title: 'Void as Duplicate',
        description:
          'When the same sale has been entered and paid twice, the owner or an Admin can now void the extra one. Sales, cash-up figures, stock, wallets and loyalty are put right.',
        tag: 'New Feature',
      },
    ],
  },
  '1.21.0': {
    version: '1.21.0',
    date: '2026-12-22',
    title: 'Check Missed Moniepoint Notifications',
    type: 'minor',
    features: [
      {
        title: 'Find Payments Moniepoint Never Told Us About',
        description:
          'On the Moniepoint settings page, Admins can now check which payments never reached Tarione and whether Moniepoint tried to send them.',
        tag: 'New Feature',
      },
    ],
  },
  '1.20.1': {
    version: '1.20.1',
    date: '2026-12-22',
    title: 'Managers Can Reconcile',
    type: 'patch',
    features: [
      {
        title: 'Managers Can Now Handle Daily Reconciliation',
        description:
          'Managers can upload statements, match money to sales, explain items and name terminals, not just view them.',
        tag: 'New Feature',
      },
    ],
  },
  '1.20.0': {
    version: '1.20.0',
    date: '2026-12-22',
    title: 'Daily Reconciliation',
    type: 'minor',
    features: [
      {
        title: 'Check Your Moniepoint Money Against Your Sales',
        description:
          'Upload your Moniepoint statement on the new Daily Reconciliation page to see, day by day, which card and transfer sales arrived, what arrived with no sale, and what was recorded but never came in.',
        tag: 'New Feature',
      },
      {
        title: 'Terminals, Charges and Your Bank Transfer',
        description:
          'Each day shows totals for every terminal, the charges Moniepoint took and the amount that went on to your bank.',
        tag: 'New Feature',
      },
    ],
  },
  '1.19.0': {
    version: '1.19.0',
    date: '2026-12-22',
    title: 'Returns for Retail',
    type: 'minor',
    features: [
      {
        title: 'Take Goods Back on a Paid Sale',
        description:
          'When a shopper brings something back, open the sale and tap Return Items. Pick what is coming back and how the money goes back: cash, the way they paid, or store credit. A cashier needs a supervisor PIN, and the sale itself is never changed.',
        tag: 'New Feature',
      },
      {
        title: 'Stock and Cash Stay Right',
        description:
          'Returned goods go back on the shelf, or are written off if they cannot be resold. A cash refund lowers that shift\'s expected takings, so the till still balances. The sales report, dashboard and shift report take returns off sales on the day the goods came back, and you can print a return receipt.',
        tag: 'New Feature',
      },
    ],
  },
  '1.18.5': {
    version: '1.18.5',
    date: '2026-12-20',
    title: 'Choose How the Customer Paid',
    type: 'patch',
    features: [
      {
        title: 'No Payment Method Pre-Selected',
        description:
          'When closing an order, no payment method is selected any more, so a card or transfer payment is no longer recorded as cash because the cashier did not change the default. Tap how the customer paid, then confirm.',
        tag: 'Stability',
      },
      {
        title: 'Editing a Menu Item With No Description',
        description:
          'You can now save a menu item that has no description. Before, saving could fail silently.',
        tag: 'Stability',
      },
    ],
  },
  '1.18.4': {
    version: '1.18.4',
    date: '2026-12-20',
    title: 'A Till Can Print Its Own Bills',
    type: 'patch',
    features: [
      {
        title: 'Print Bills on This Computer\'s Own Printer',
        description:
          'A till with its own printer plugged in can now print its bills there, while every other device keeps sending bills to your bill printer. Tick the new option on the Printers page on that computer.',
        tag: 'New Feature',
      },
    ],
  },
  '1.18.3': {
    version: '1.18.3',
    date: '2026-12-22',
    title: 'Moniepoint Decides How a Payment Came In',
    type: 'patch',
    features: [
      {
        title: 'Cash Payments That Were Really Transfers',
        description:
          'When a cashier records an order as cash but Moniepoint confirms the money came in as a transfer or by card, the payment now shows as the Moniepoint payment, so your cash count stays right. The POS Payments list shows what the cashier originally picked.',
        tag: 'Stability',
      },
    ],
  },
  '1.18.2': {
    version: '1.18.2',
    date: '2026-12-16',
    title: 'Tidier Customer Names',
    type: 'patch',
    features: [
      {
        title: 'Names No Longer in All Capitals',
        description: 'Customers added from transfers are now written as "Ada Obi" rather than "ADA OBI".',
        tag: 'UI Polish',
      },
    ],
  },
  '1.18.1': {
    version: '1.18.1',
    date: '2026-12-16',
    title: 'Transfer Customers on the Customers Page',
    type: 'patch',
    features: [
      {
        title: 'Transfer Customers Now Listed',
        description: 'Customers added from transfers now show on the Customers page.',
        tag: 'Stability',
      },
    ],
  },
  '1.18.0': {
    version: '1.18.0',
    date: '2026-12-16',
    title: 'Link Transfer Customers',
    type: 'minor',
    features: [
      {
        title: 'Link to an Existing Customer',
        description: 'When someone added from a transfer is already in your Customers, open them and tap "Link to existing customer". Their orders and later transfers move across.',
        tag: 'New Feature',
      },
    ],
  },
  '1.17.0': {
    version: '1.17.0',
    date: '2026-12-16',
    title: 'Customers From Transfers',
    type: 'minor',
    features: [
      {
        title: 'Add Transfer Payers as Customers',
        description: 'Turn it on under Organization settings and anyone who pays for an order by Moniepoint transfer is added to Customers, tagged "Auto from transfer".',
        tag: 'New Feature',
      },
    ],
  },
  '1.16.1': {
    version: '1.16.1',
    date: '2026-12-16',
    title: 'Missed Transfer Fix',
    type: 'patch',
    features: [
      {
        title: 'Transfers That Did Not Close an Order',
        description: 'Some successful Moniepoint transfers were being missed. They now close the matching order.',
        tag: 'Stability',
      },
    ],
  },
  '1.16.0': {
    version: '1.16.0',
    date: '2026-12-16',
    title: 'Your Own Receipt Message',
    type: 'minor',
    features: [
      {
        title: 'Choose the Closing Line on Receipts',
        description: 'Change the "Thank you for dining with us!" line on printed bills and receipts in Settings, under Organization.',
        tag: 'New Feature',
      },
    ],
  },
  '1.15.9': {
    version: '1.15.9',
    date: '2026-12-16',
    title: 'Password Reset Fix',
    type: 'patch',
    features: [
      {
        title: 'Signing In After a Password Reset',
        description: 'Invited staff who reset their password, without using the invite email, can now keep signing in.',
        tag: 'Stability',
      },
    ],
  },
  '1.15.8': {
    version: '1.15.8',
    date: '2026-12-16',
    title: 'Larger Statement Text',
    type: 'patch',
    features: [
      {
        title: 'Larger Text on Statements',
        description: 'Text on customer statements is a little larger again.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.15.7': {
    version: '1.15.7',
    date: '2026-12-16',
    title: 'Easier to Read Statements',
    type: 'patch',
    features: [
      {
        title: 'Bigger, Complete Customer Statements',
        description: 'Customer statements now use bigger text and include the whole wallet history, not only the page you were looking at.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.15.6': {
    version: '1.15.6',
    date: '2026-12-16',
    title: 'More Reliable AI Chat',
    type: 'patch',
    features: [
      {
        title: 'Fewer AI Chat Errors',
        description: 'AI Chat now tries again by itself when an answer comes back broken, so you see "something went wrong" far less often and lose charts less.',
        tag: 'Stability',
      },
    ],
  },
  '1.15.5': {
    version: '1.15.5',
    date: '2026-12-16',
    title: 'Faster PIN Sign-In',
    type: 'patch',
    features: [
      {
        title: 'Quicker PIN Sign-In',
        description: 'Signing in with your PIN is faster, especially in businesses with many staff. Your first sign-in after this update takes as long as before; the ones after it are quick.',
        tag: 'Performance',
      },
    ],
  },
  '1.15.4': {
    version: '1.15.4',
    date: '2026-12-16',
    title: 'Sync Errors Name the Order',
    type: 'patch',
    features: [
      {
        title: 'Know Which Order Failed',
        description: 'When something fails to sync, the red banner now shows the table, the amount and when it was saved, so you know which order to check.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.15.3': {
    version: '1.15.3',
    date: '2026-12-16',
    title: 'No More Repeat Items on a Weak Connection',
    type: 'patch',
    features: [
      {
        title: 'Items Are Added Once',
        description: 'When the internet dropped at the wrong moment, items could be added, printed and billed a second time once it came back. Each action is now applied once.',
        tag: 'Stability',
      },
    ],
  },
  '1.15.2': {
    version: '1.15.2',
    date: '2026-12-15',
    title: 'Moniepoint Payments That Arrive First',
    type: 'patch',
    features: [
      {
        title: 'Hand Closes Find Their Moniepoint Payment',
        description: 'If a Moniepoint payment arrives before the order is closed by hand, and the cashier then records the same amount, Tarione now links the two instead of leaving the payment in Unreconciled Transfers. Nothing is added to the bill, so the money is never counted twice.',
        tag: 'Stability',
      },
      {
        title: 'Moniepoint Matched Label',
        description: 'On the POS Payments list, a payment recorded by hand that has been matched to its Moniepoint payment now shows a "Moniepoint matched" label, so you can see at a glance that it is accounted for.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.15.1': {
    version: '1.15.1',
    date: '2026-12-14',
    title: 'Deleted Categories Off Your Menu',
    type: 'patch',
    features: [
      {
        title: 'No More Old Category Tags',
        description: 'Menu items no longer show tags for categories you have deleted, so the tags match what you can switch on and off.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.15.0': {
    version: '1.15.0',
    date: '2026-12-14',
    title: 'Know When an Online Order Arrives',
    type: 'minor',
    features: [
      {
        title: 'WhatsApp for New Online Orders',
        description: 'A paid online order now sends a WhatsApp to your online orders number, or to the owner if none is set.',
        tag: 'New Feature',
      },
    ],
  },
  '1.14.0': {
    version: '1.14.0',
    date: '2026-12-14',
    title: 'Choose Your Online Menu',
    type: 'minor',
    features: [
      {
        title: 'Pick What Guests Can Order Online',
        description: 'Under Settings, Online ordering, untick any category you only want to sell in house. It stays on your till.',
        tag: 'New Feature',
      },
      {
        title: 'Decline From the Till',
        description: "A cashier can now turn down a new online order they can't fulfil, and the guest is refunded automatically. Cancelling an order after accepting it still needs a supervisor.",
        tag: 'UI Polish',
      },
    ],
  },
  '1.13.2': {
    version: '1.13.2',
    date: '2026-12-13',
    title: 'Final Total Discount Fixed',
    type: 'patch',
    features: [
      {
        title: 'Set a Final Total on Bills With Tax',
        description: 'Entering the final amount a guest pays now works on bills with VAT or a service charge. The Apply Discount button no longer stays greyed out.',
        tag: 'Stability',
      },
    ],
  },
  '1.13.1': {
    version: '1.13.1',
    date: '2026-12-13',
    title: 'Warning When Menu Items Will Not Print',
    type: 'patch',
    features: [
      {
        title: 'Spot Items That Print Nowhere',
        description: "The Menu and Printers screens now warn you when some items won't print in the kitchen or at the bar because their category isn't set on any printer, and show which categories to add.",
        tag: 'Stability',
      },
    ],
  },
  '1.13.0': {
    version: '1.13.0',
    date: '2026-12-13',
    title: 'Move Items to the Right Customer',
    type: 'minor',
    features: [
      {
        title: 'Move Items Between Customer Tabs',
        description: 'When a drink or dish on a paid tab belongs to someone else, a manager can move just those items to the right customer. The first customer gets the amount back, the right customer is charged, and the sale stays on the day it happened.',
        tag: 'New Feature',
      },
    ],
  },
  '1.12.3': {
    version: '1.12.3',
    date: '2026-12-13',
    title: 'Correct Wallet Sales After a Reassign',
    type: 'patch',
    features: [
      {
        title: 'Reassigned Payments Count Once',
        description: 'When a wallet payment is moved to the right customer, the order now keeps a single payment, so your sales and payment figures no longer count it twice. Orders already reassigned have been corrected.',
        tag: 'Stability',
      },
    ],
  },
  '1.12.2': {
    version: '1.12.2',
    date: '2026-12-13',
    title: 'Dockets Print Once',
    type: 'patch',
    features: [
      {
        title: 'No More Double Dockets',
        description: 'If the print agent was set up on more than one computer, or installed twice, some kitchen and bar dockets could print twice. Each docket now prints once, however many agents are running.',
        tag: 'Stability',
      },
    ],
  },
  '1.12.1': {
    version: '1.12.1',
    date: '2026-12-13',
    title: 'Fewer Unmatched Moniepoint Payments',
    type: 'patch',
    features: [
      {
        title: 'Late Moniepoint Confirmations Find Their Order',
        description: 'If a cashier closes an order by hand and the Moniepoint payment arrives a few minutes later, Tarione now links the payment to that order instead of listing it in Unreconciled Transfers. Nothing is added to the bill, so the money is never counted twice.',
        tag: 'Stability',
      },
    ],
  },
  '1.12.0': {
    version: '1.12.0',
    date: '2026-12-13',
    title: 'Moniepoint Payments Close More Orders',
    type: 'minor',
    features: [
      {
        title: 'Use a Waiting Moniepoint Payment at Close & Pay',
        description: 'When a Moniepoint card payment or transfer arrives but could not be matched to an order, Close & Pay now shows it on any order it could belong to, with a "Use this payment" button. One tap applies it and closes the order, so you no longer record the same money twice under another payment type.',
        tag: 'New Feature',
      },
      {
        title: 'Small Moniepoint Shortfalls No Longer Leave a Balance',
        description: 'A Moniepoint payment up to ₦50 short of the bill now closes the order and writes off the difference, instead of leaving a few naira for someone to add by hand.',
        tag: 'Stability',
      },
    ],
  },
  '1.11.5': {
    version: '1.11.5',
    date: '2026-12-13',
    title: 'Easier Bill Splitting',
    type: 'patch',
    features: [
      {
        title: 'Choose How Many to Move Without Mistakes',
        description: 'When you tick an item to split a bill, you now see only the "Move" buttons, so you can no longer remove the item from the order by tapping the wrong minus. If the number on the order goes down while it is ticked, the split now uses the new number and no longer fails.',
        tag: 'Stability',
      },
    ],
  },
  '1.11.4': {
    version: '1.11.4',
    date: '2026-12-12',
    title: 'Clearer Payment Names When You Close a Shift',
    type: 'patch',
    features: [
      {
        title: 'Shift Payment Methods Are Easy to Read',
        description: 'When you closed a shift, payments recorded automatically from Moniepoint showed up as codes like "MONIEPOINT_POS" and "BANK_TRANSFER". The close shift form, Recent Shifts and the downloaded shift report now show plain names like "Moniepoint Pos" and "Bank Transfer".',
        tag: 'UI Polish',
      },
    ],
  },
  '1.11.3': {
    version: '1.11.3',
    date: '2026-12-12',
    title: 'Reports Now Follow Your Own Clock',
    type: 'patch',
    features: [
      {
        title: 'Sales Land on the Right Day and Hour',
        description: 'Your dashboard, sales reports, item sales and leaderboard were counting the business day one hour behind Nigerian time. A sale just after your day starts could show up on the day before, and the busiest-hours chart and the breakfast, lunch and dinner split were an hour early. Every report now uses your own time, so each sale counts on the right day and in the right hour.',
        tag: 'Stability',
      },
    ],
  },
  '1.11.2': {
    version: '1.11.2',
    date: '2026-12-12',
    title: 'No More Reloading Over and Over',
    type: 'patch',
    features: [
      {
        title: 'A Page That Fails to Load No Longer Keeps Reloading',
        description: 'On a weak connection the app could reload every few seconds and become unusable. It now reloads once, and if the page still does not load, it asks you to check your internet and tap "Try again".',
        tag: 'Stability',
      },
    ],
  },
  '1.11.1': {
    version: '1.11.1',
    date: '2026-12-11',
    title: 'Add the Customer After a Card or Transfer Payment',
    type: 'patch',
    features: [
      {
        title: 'Waiters Have 5 Minutes to Add the Customer',
        description: 'When a card swipe or bank transfer pays an order, it closes straight away. For the next 5 minutes the waiter can still add the customer, with no reason or supervisor PIN, so the customer gets their loyalty credit for that order. The order shows a reminder while the time is open. Turn it on under Settings, Organization, "Add the customer after a card or transfer payment". It is off until you do.',
        tag: 'Stability',
      },
    ],
  },
  '1.11.0': {
    version: '1.11.0',
    date: '2026-12-11',
    title: 'Takeout Packs on Online Orders',
    type: 'minor',
    features: [
      {
        title: 'Takeout Packs Are Charged Automatically',
        description: 'Give a dish a takeout pack on the Menu page and online pickup and delivery orders add one pack for every portion of it, at the pack\'s own price, so 40 meals add 40 packs. The pack price shows on the dish, and as "Takeaway packs" on the guest\'s bill before they pay. Dishes with no pack, like drinks, add nothing.',
        tag: 'New Feature',
      },
      {
        title: 'Set Packs for a Whole Category',
        description: 'On the Menu page, filter by category, tick the dishes and tap "Takeout Pack" to set the pack for all of them at once.',
        tag: 'New Feature',
      },
    ],
  },
  '1.10.1': {
    version: '1.10.1',
    date: '2026-12-11',
    title: 'Online Orders Reach the Kitchen When You Accept Them',
    type: 'patch',
    features: [
      {
        title: 'Guest Notes Now Print on the Kitchen Docket',
        description: 'When a guest types something in "Anything we should know?" on an online order, such as "no ice" or an allergy, it now prints under their name on the kitchen and bar docket instead of only showing on the order screen.',
        tag: 'Stability',
      },
      {
        title: 'Kitchen Docket Prints When You Accept, Not When the Guest Pays',
        description: 'A paid online order no longer prints in the kitchen until someone taps Accept order. If you decline an order you have not accepted, the kitchen no longer gets a cancelled docket for something it never saw.',
        tag: 'Stability',
      },
    ],
  },
  '1.10.0': {
    version: '1.10.0',
    date: '2026-12-10',
    title: 'Put a Split Bill Back Together',
    type: 'minor',
    features: [
      {
        title: 'Merge a Split Bill Back In One Tap',
        description: 'If guests change their mind after a split, tap "Merge Bill 2 back in" next to the bills on the table. Everything on that bill moves onto the one you are viewing and the empty bill is closed.',
        tag: 'New Feature',
      },
    ],
  },
  '1.9.0': {
    version: '1.9.0',
    date: '2026-12-10',
    title: 'Charge a Guest an Exact Final Total',
    type: 'minor',
    features: [
      {
        title: 'Set the Final Total When Giving a Discount',
        description: 'When a guest has agreed a flat price, choose "Final Total" in Apply Discount and type the all-in amount. The discount is worked out for you, so the bill comes to exactly that figure with VAT and service charge included. You see the breakdown before you confirm.',
        tag: 'New Feature',
      },
      {
        title: 'Clearer Discount Amount Label',
        description: 'The Fixed Amount box now says it is taken off the subtotal before tax, so it is no longer mistaken for the final bill.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.8.0': {
    version: '1.8.0',
    date: '2026-12-12',
    title: 'Undo a Whole Order, Right After You Punch It',
    type: 'minor',
    features: [
      {
        title: 'Undo Order Without a Manager',
        description: 'Opened an order by mistake? The waiter who punched it in sees an "Undo Order" button for a few seconds, as long as nothing has been paid and the kitchen has not started on it. The kitchen or bar still gets a cancellation slip, and these corrections no longer show up as voids in your reports.',
        tag: 'New Feature',
      },
      {
        title: 'Shorter Default Undo Time',
        description: 'The undo window is now 20 seconds by default for new items and whole orders. You can change it in Settings, or set it to 0 to always ask for a PIN.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.7.0': {
    version: '1.7.0',
    date: '2026-12-12',
    title: 'Undo a Wrong Tap Without a Manager',
    type: 'minor',
    features: [
      {
        title: 'Take Back a New Item Within a Minute',
        description: 'Punched in the wrong item? The waiter who added it can now remove it right away, with no supervisor PIN. The kitchen or bar still gets a cancellation slip so nothing gets made by mistake. After the window, removing an item needs a PIN as before.',
        tag: 'New Feature',
      },
      {
        title: 'Set Your Own Undo Time',
        description: 'Choose how many seconds the undo window lasts in Settings, or set it to 0 to always ask for a PIN.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.6.0': {
    version: '1.6.0',
    date: '2026-12-10',
    title: 'Split a Bill Without Using a Second Table',
    type: 'minor',
    features: [
      {
        title: 'Split to New Bill, Right on the Same Table',
        description: 'Tick the items a guest wants to pay for separately and tap "Split to New Bill". The second bill stays on the same table, so you no longer need to borrow a free table to give a guest their own check.',
        tag: 'New Feature',
      },
      {
        title: 'Tables With Two Bills Are Easy to Spot',
        description: 'A table with a split check now shows how many bills it has and the combined amount. Tap it and pick which bill to open. Inside a bill, quick buttons jump to the other bills on the same table.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.5.1': {
    version: '1.5.1',
    date: '2026-10-28',
    title: 'Safer Wallet Top-ups From Transfers',
    type: 'patch',
    features: [
      {
        title: 'Customer Search Starts Fresh Each Time',
        description: 'When crediting an unreconciled transfer to a wallet (or applying it to an order), the customer and order lists no longer stay filtered to your previous search, so the last customer you picked isn\'t sitting at the top by mistake. The sender\'s name is also shown so you can check it matches.',
        tag: 'Stability',
      },
    ],
  },
  '1.5.0': {
    version: '1.5.0',
    date: '2026-10-28',
    title: 'Run More Than One Business',
    type: 'minor',
    features: [
      {
        title: 'Add Another Business to Your Login',
        description: 'Opening a second branch or a new business? Tap your business name under your name in the menu and choose "New organization". You use the same email and password, and switch between your businesses from the same menu. Each new business starts with its own 30-day free trial.',
        tag: 'New Feature',
      },
    ],
  },
  '1.4.3': {
    version: '1.4.3',
    date: '2026-10-27',
    title: 'My PIN on Phones',
    type: 'patch',
    features: [
      {
        title: 'Set Your PIN From Your Phone',
        description: 'On a phone, "My PIN" is now in the More menu on the bottom bar, so admins and managers can set their approval PIN without a computer.',
        tag: 'Improvement',
      },
    ],
  },
  '1.4.2': {
    version: '1.4.2',
    date: '2026-10-27',
    title: 'Set Your Own PIN and Void Reasons',
    type: 'patch',
    features: [
      {
        title: 'Set Your Own Approval PIN',
        description: 'Admins and managers can now set their own approval PIN from "My PIN" at the bottom of the sidebar. You confirm it with your password, so you no longer need a Super Admin to do it for you.',
        tag: 'Improvement',
      },
      {
        title: 'Voids Need a Reason',
        description: 'Voiding an order now asks for a reason, just like a discount. The reason and who voided it show on the cancelled order.',
        tag: 'Improvement',
      },
    ],
  },
  '1.4.1': {
    version: '1.4.1',
    date: '2026-10-26',
    title: 'Cashiers Can Add Menu Items Again',
    type: 'patch',
    features: [
      {
        title: 'Cashiers Can Add Menu Items',
        description: 'Cashiers and supervisors can add new menu items and categories (including CSV import). Changing prices and deleting items stays with managers, and the Menu page only shows the buttons each person can use.',
        tag: 'Improvement',
      },
    ],
  },
  '1.4.0': {
    version: '1.4.0',
    date: '2026-10-25',
    title: 'Supervisor Approvals and Clearer Staff Roles',
    type: 'minor',
    features: [
      {
        title: 'Set Supervisor and Manager PINs Now',
        description: 'Cashiers now need a supervisor or manager to approve voids, discounts and removing items from an order. Owners: go to Settings → Users and tap the key icon to set a PIN for yourself and your supervisors. The approver types their PIN on the cashier\'s screen — it works the moment it\'s saved.',
        tag: 'Action Needed',
      },
      {
        title: 'Supervisors Run the Floor',
        description: 'Supervisors can now sell, take payment, correct payments on the wrong customer, and top up wallets, and they sign in with a PIN like the rest of the floor team.',
        tag: 'Improvement',
      },
      {
        title: 'Managers Run the Business',
        description: 'Managers can now set up tables, menu, order types and payment types, adjust stock, fix wallet balances, grant customer credit, and add or manage floor staff. They land on the dashboard when they sign in.',
        tag: 'Improvement',
      },
      {
        title: 'Straight Into the App',
        description: 'The setup screens are gone — new and existing accounts go straight to their dashboard.',
        tag: 'Improvement',
      },
    ],
  },
  '1.3.1': {
    version: '1.3.1',
    date: '2026-07-26',
    title: 'Offline Support for Adding Items and Closing Orders',
    type: 'patch',
    features: [
      {
        title: 'Add Items or Close Out Even While Offline',
        description: 'You can now add more items to an order or close it out with cash, bank transfer, card, or other offline-friendly methods even if your connection drops mid-order — everything queues on the device and syncs automatically once you\'re back online, the same way order creation already did.',
        tag: 'Stability',
      },
      {
        title: 'Safer Retries',
        description: 'Orders and their updates can no longer be accidentally duplicated if a request is retried after a shaky connection — each action is now confirmed as a single, safe operation server-side.',
        tag: 'Stability',
      },
    ],
  },
  '1.3.0': {
    version: '1.3.0',
    date: '2026-07-26',
    title: 'Restaurant POS — Tables, Menu, Orders & Shifts',
    type: 'minor',
    features: [
      {
        title: 'Restaurant Point of Sale',
        description: 'Take dine-in, takeaway, delivery, and third-party orders from a new Restaurant POS section — manage your menu and categories, seat and track tables in real time, and send orders straight to the kitchen.',
        tag: 'New Feature',
      },
      {
        title: 'Flexible Order Payments',
        description: 'Close out an order with cash, bank transfer, card, or a Paystack checkout link, and print or download a receipt the moment it settles.',
        tag: 'New Feature',
      },
      {
        title: 'Works Through Connectivity Drops',
        description: 'Orders taken while your connection is down are saved on the device and sent automatically the moment you\'re back online — no lost orders during a power or network outage.',
        tag: 'New Feature',
      },
      {
        title: 'Shift & Till Reconciliation',
        description: 'Open a shift with a starting cash float and close it by counting the till — Tari1 shows you the expected cash total and flags any variance automatically.',
        tag: 'New Feature',
      },
    ],
  },
  '1.2.2': {
    version: '1.2.2',
    date: '2026-07-03',
    title: 'Modern Segmented Stepper, Interactive Navigation & Clear Session Cache',
    type: 'patch',
    features: [
      {
        title: 'Modern Segmented Stepper',
        description: 'Replaced the circle-and-line stepper with a sleek, minimalist progress pill bar layout (Concept A) at the top of the card. Completed steps show green or warning amber pills with micro-sized check/exclamation indicators, active step is highlighted in primary blue, and upcoming steps are grey.',
        tag: 'New Feature',
      },
      {
        title: 'Interactive Progress Bar',
        description: 'Previously completed or warning onboarding steps are now clickable segments, allowing you to jump back directly to edit details without clicking "Back" multiple times.',
        tag: 'UI Polish',
      },
      {
        title: 'Clear Session Cache on Logout',
        description: 'Fixed session pollution by clearing the global React Query cache on logout. This prevents outstanding balances or onboarding checklist progress from a previous session from displaying when logging in as a new user.',
        tag: 'Stability',
      },
    ],
  },
  '1.2.1': {
    version: '1.2.1',
    date: '2026-07-02',
    title: 'PDF Invoice Footer — Logo Centered, Brand Tagline & URL',
    type: 'patch',
    features: [
      {
        title: 'PDF Logo Properly Centered',
        description: 'Fixed the Tari1 logo alignment in downloaded invoices. It was pinned to the left margin due to a PDFKit bug — now uses the fit+align technique to centre correctly across the full page width.',
        tag: 'Stability',
      },
      {
        title: 'New Footer Tagline',
        description: 'Replaced "Powered by Tari1" with the new brand message: "Built with Tari1: Work smarter, stay organized. · tarione.com" — concise, memorable, and includes the website URL for discoverability.',
        tag: 'UI Polish',
      },
      {
        title: 'Report PDF Footer Updated',
        description: 'Financial report PDFs now also show the updated "Built with Tari1 · tarione.com" attribution, consistent with the invoice footer.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.2.0': {
    version: '1.2.0',
    date: '2026-07-02',
    title: 'PDF Footer Polish, WhatsApp Contact Picker & Billing Card Spacing',
    type: 'minor',
    features: [
      {
        title: 'PDF Footer — Catchy Brand Tagline',
        description: 'Replaced "Powered by Tari1" with a more memorable message: "Invoice beautifully managed by Tari — Built for Nigerian businesses." Logo is now properly centred using PDFKit\'s align option instead of a hardcoded X offset.',
        tag: 'UI Polish',
      },
      {
        title: 'WhatsApp — Contact Picker Fallback',
        description: 'When a client has no phone number saved, WhatsApp now opens with the message pre-filled and lets you choose from your existing contacts. The old approach (api.whatsapp.com/send with no phone) showed a "number not available" error — this is now fixed by using wa.me/?text= which opens the share picker.',
        tag: 'Stability',
      },
      {
        title: 'Billing Items Card Spacing Improved',
        description: 'Increased padding inside each line item card (p-5/p-6), gap between cards (space-y-4), and internal field gap (gap-5) for a more breathable, scannable layout on both mobile and desktop.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.1.9': {
    version: '1.1.9',
    date: '2026-07-02',
    title: 'Onboarding UX Overhaul — Resume, Links & Step Tracking',
    type: 'patch',
    features: [
      {
        title: 'Add Item Auto-Focus & Expand',
        description: 'Adding a new billing line item now automatically collapses advanced settings and opens the new card in focus on mobile.',
        tag: 'UI Polish',
      },
      {
        title: 'Advanced Settings Accordion Exclusivity',
        description: 'Opening the Advanced Settings (VAT, Discount, Terms) now collapses all open line item cards so you can see the section clearly.',
        tag: 'UI Polish',
      },
      {
        title: 'Desktop Billing Items Layout Fixed',
        description: 'Removed duplicate column header row from web view; field labels now always appear above inputs for clean, scannable layout on both mobile and desktop.',
        tag: 'UI Polish',
      },
      {
        title: 'Payment Link Domain Fixed',
        description: 'WhatsApp, Copy Link and PDF now correctly resolve to your current domain (localhost in dev, app.tarione.com in production). The hardcoded pay.tarione.com fallback has been removed.',
        tag: 'Stability',
      },
      {
        title: 'PDF FRONTEND_URL Configuration',
        description: 'Added FRONTEND_URL to api/.env so PDF-generated payment links resolve correctly in local development.',
        tag: 'Stability',
      },
      {
        title: 'Onboarding Resume Now Restores Progress',
        description: 'Resuming setup from the dashboard now returns you to your last active step, not step 1. Your form data (client details, billing items, bank info) is preserved across sessions.',
        tag: 'Stability',
      },
      {
        title: 'Step Progress Colour Coding',
        description: 'The onboarding step tracker now shows green pills for completed steps, blue for the active step, and grey for upcoming steps — making it clear exactly where you are in the setup.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.1.8': {
    version: '1.1.8',
    title: 'Onboarding Celebration Replay Link Removal & Link Auditing',
    date: '2026-07-02',
    type: 'patch',
    features: [
      {
        title: 'Replay Action Removal',
        description: 'Removed the Replay link and separator from the footer of the onboarding milestone completion screen.',
        tag: 'UI Polish',
      },
      {
        title: 'Environment-Aware Public Redirects',
        description: 'Audited and verified public sharing links to resolve correctly to local address in development and production checkout in deployment.',
        tag: 'Stability',
      },
    ],
  },
  '1.1.7': {
    version: '1.1.7',
    title: 'Payout Card Style Alignments & Celebration Screen Action Hierarchy',
    date: '2026-07-02',
    type: 'patch',
    features: [
      {
        title: 'Premium Card Style propagation',
        description: 'Updated Payout Bank and Invoice Preview card shadows, borders, and corner radius to align with DESIGN.md rules.',
        tag: 'UI Polish',
      },
      {
        title: 'Payout Verify Button Wrapping Fix',
        description: 'Added min-w-0 to the account number input field to prevent it from pushing Verify button out of container view on mobile devices.',
        tag: 'Stability',
      },
      {
        title: 'Celebration Navigation Links',
        description: 'Changed Go to Dashboard from a button into a clean text link in the footer to keep WhatsApp sharing as the prominent call-to-action.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.1.6': {
    version: '1.1.6',
    title: 'Onboarding Web Full-Screen Experience & Card Layout Polishing',
    date: '2026-07-02',
    type: 'patch',
    features: [
      {
        title: 'Full-Screen Layout on Web',
        description: 'Migrated onboarding stepper and celebration screens to full-screen page layouts on desktop, removing tight centered modal constraints.',
        tag: 'UI Polish',
      },
      {
        title: 'Desktop Row Layout Alignments',
        description: 'Fixed Step 3 cards crushing on desktop by keeping cards always expanded and hiding inline label headers.',
        tag: 'Stability',
      },
      {
        title: 'Premium Card Shadows & Rounded Corners',
        description: 'Updated Step 3 card borders, rounded corners, and shadows to align with DESIGN.md premium styling rules.',
        tag: 'UI Polish',
      },
      {
        title: 'Onboarding Resume Setup Step Tracking',
        description: 'Corrected the resume setup target step mapping to correctly load the saved active step from local storage instead of forcing step 1.',
        tag: 'Stability',
      },
    ],
  },
  '1.1.5': {
    version: '1.1.5',
    title: 'Mobile Onboarding Header Icons & Celebration Screen Refinement',
    date: '2026-07-01',
    type: 'patch',
    features: [
      {
        title: 'Inline Step Header Icons',
        description: 'Positioned step-specific icons directly to the left of the active heading titles throughout the mobile onboarding flow.',
        tag: 'UI Polish',
      },
      {
        title: 'Line Item Card Accordions',
        description: 'Overhauled Step 3 line items list into collapsible accordion cards to make multi-item entry clean and remove internal scrollbars.',
        tag: 'UI Polish',
      },
      {
        title: 'Bank Dropdown Z-Index Fix',
        description: 'Fixed z-index clipping by adjusting card layout overflow settings on Step 4 bank selection dropdowns.',
        tag: 'Stability',
      },
      {
        title: 'Milestone Celebration Screen Redesign',
        description: 'Updated the completion screen to feature unlocked badge status indicators, a structured invoice card, and a prominent WhatsApp sharing button.',
        tag: 'New Feature',
      },
    ],
  },
  '1.1.4': {
    version: '1.1.4',
    title: 'Mobile Onboarding Redesign & Accordion Preview',
    date: '2026-07-01',
    type: 'patch',
    features: [
      {
        title: 'Full-Screen Mobile Onboarding',
        description: 'Redesigned the onboarding modal to occupy full-screen real estate on mobile devices for a native, immersive mobile onboarding experience.',
        tag: 'UI Polish',
      },
      {
        title: 'Pill-Selector Personalization',
        description: 'Upgraded team size and job role dropdowns into clean, selectable button pills to make initial setup faster and more touch-friendly.',
        tag: 'UI Polish',
      },
      {
        title: 'Quantity Stepper Controls',
        description: 'Added interactive plus and minus buttons to the line item quantity selector to save typing and make quantity adjustments a breeze.',
        tag: 'New Feature',
      },
      {
        title: 'Responsive Preview Accordions',
        description: 'Introduced responsive collapsible panels in the final step to toggle between Payout Bank setup and Live Invoice Preview on mobile devices.',
        tag: 'New Feature',
      },
    ],
  },
  '1.1.3': {
    version: '1.1.3',
    title: 'Mobile Navigation Polish & Icon Alignment',
    date: '2026-06-30',
    type: 'minor',
    features: [
      {
        title: 'Hugeicons Mobile Consistency',
        description: 'Replaced all mobile navigation Lucide icons with custom Hugeicons, aligning them perfectly with the desktop experience.',
        tag: 'UI Polish',
      },
      {
        title: 'AI Chat and Platform Admin Routes on Mobile',
        description: 'Added missing AI Chat route to mobile Operations grid, creating a balanced 3x3 layout, and added Platform Admin entry at the bottom drawer if authorized.',
        tag: 'New Feature',
      },
      {
        title: 'Safe-Area Layout & iOS Viewport Fixes',
        description: 'Updated container heights to use dynamic viewport units (dvh) and fixed broken Tailwind CSS safe-area-inset calculations that caused elements to overlap on Safari.',
        tag: 'Stability',
      },
    ],
  },
  '1.1.2': {
    version: '1.1.2',
    title: 'Advanced AI Data Viz & Chat Organization',
    date: '2026-06-30',
    type: 'minor',
    features: [
      {
        title: 'Temporal Grouping for Chat History',
        description: 'Tired of endless scrolling? Chat threads are now intelligently grouped by date (Today, Yesterday, Previous 7 Days, etc.), making it effortless to find your past analyses.',
        tag: 'UI Polish',
      },
      {
        title: 'Multi-Series Charts',
        description: 'The AI can now generate advanced Stacked Bar Charts and Multi-Line Charts, giving you deep comparative insights into month-over-month product sales and more.',
        tag: 'New Feature',
      },
      {
        title: 'Expansive Chat Layout',
        description: 'We dramatically widened the AI Chat interface to take full advantage of desktop screens, giving your data visualizations the breathing room they deserve.',
        tag: 'UI Polish',
      },
    ],
  },
  '1.1.1': {
    version: '1.1.1',
    title: 'The AI Chat Polish Update',
    date: '2026-06-30',
    type: 'patch',
    features: [
      {
        title: 'Bulletproof Layouts',
        description: 'Enhanced the AI chat interface with a new responsive design that ensures charts and metrics look perfect on any screen size without overlapping.',
        tag: 'UI Polish',
      },
      {
        title: 'Accidental Deletion Protection',
        description: 'Added a safety confirmation dialog when deleting chat threads to prevent accidental loss of your important data insights.',
        tag: 'Stability',
      },
      {
        title: 'Streamlined Navigation',
        description: 'Reorganized the sidebar menu to group reporting tools together logically and removed clutter to keep your workspace focused.',
        tag: 'UI Polish',
      },
      {
        title: 'Reliable AI Responses',
        description: 'Upgraded the backend AI processor to guarantee flawless data formatting, ensuring reports always load perfectly without technical glitches.',
        tag: 'Stability',
      },
    ],
  },
  '1.1.0': {
    version: '1.1.0',
    title: 'The Automation & Performance Release',
    date: '2026-06-29',
    type: 'minor',
    features: [
      {
        title: 'Automated Reminders',
        description: 'Tari now automatically sends friendly payment reminders to clients before invoices expire, helping you get paid up to 5 days faster.',
        tag: 'New Feature',
      },
      {
        title: 'High-Speed Ledgers',
        description: 'We optimized backend indexes. Invoice lists now load up to 3x faster, even for organizations with high transaction volumes.',
        tag: 'Performance',
      },
      {
        title: 'Smarter Validation Checks',
        description: 'Real-time fields validation now guards invoice creation pages, catching formatting mistakes before they leave your dashboard.',
        tag: 'Security',
      },
    ],
  },
}
