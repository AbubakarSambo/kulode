import { REPLIES_PAGE_SIZE, topicOf, WhatsappRepliesService } from './whatsapp-replies.service';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'r1', body: 'Thanks', messageType: 'text', intent: 'OTHER', receivedAt: new Date('2026-12-28T11:30:00Z'), phone: '2348000000000',
  templateName: 'loyalty_welcome_v1', sentAt: new Date('2026-12-28T10:00:00Z'), exact: true, organizationId: 'org-1', business: 'Test Kitchen', isTestAccount: false, ...over,
});

function setup(rows: unknown[]) {
  const prisma = { $queryRaw: jest.fn().mockResolvedValue(rows) };
  return { prisma, service: new WhatsappRepliesService(prisma as any) };
}

describe('topicOf', () => {
  it.each([
    ['loyalty_reward_earned_v1', 'loyalty'],
    ['year_in_review_v1', 'year_in_review'],
    ['shift_report_v3', 'reports'],
    ['daily_sales_summary', 'reports'],
    ['collections_weekly_summary_v1', 'reports'],
    ['payment_reminder', 'invoices'],
    ['pre_due', 'invoices'],
    ['due', 'invoices'],
    ['overdue_2', 'invoices'],
    ['payment_receipt_v1', 'invoices'],
    ['online_order_ready_v1', 'online_orders'],
    ['support_handover_v1', 'support'],
    ['something_new_v1', 'other'],
    [null, 'none'],
  ])('%s is %s', (template, topic) => expect(topicOf(template)).toBe(topic));
});

describe('WhatsappRepliesService', () => {
  it('returns replies with their topic, and none for a number we never messaged', async () => {
    const { service } = setup([
      row(),
      row({ id: 'r2', templateName: null, sentAt: null, exact: null, organizationId: null, business: null, isTestAccount: null }),
    ]);
    const { replies, hasMore } = await service.list({});
    expect(replies[0]).toMatchObject({ topic: 'loyalty', exact: true, business: 'Test Kitchen' });
    expect(replies[1]).toMatchObject({ topic: 'none', exact: false, isTestAccount: false });
    expect(hasMore).toBe(false);
  });

  it('says when there is another page, without returning the extra row', async () => {
    const { service } = setup(Array.from({ length: REPLIES_PAGE_SIZE + 1 }, (_, i) => row({ id: `r${i}` })));
    const { replies, hasMore } = await service.list({ page: 1 });
    expect(replies).toHaveLength(REPLIES_PAGE_SIZE);
    expect(hasMore).toBe(true);
  });
});
