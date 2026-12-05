import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { InvoiceWriteOffService } from './invoice-write-off.service';

const invoice = (o: Record<string, unknown> = {}) => ({
  id: 'inv-1', organizationId: 'org-1', status: 'PARTIALLY_PAID', total: 350000, amountPaid: 300000, writtenOffAmount: 0, ...o,
});

function setup(inv: any, opts: { updateCount?: number; record?: any } = {}) {
  const tx: any = {
    invoice: {
      findFirst: jest.fn().mockResolvedValue(inv),
      updateMany: jest.fn().mockResolvedValue({ count: opts.updateCount ?? 1 }),
      update: jest.fn().mockResolvedValue({}),
    },
    invoiceWriteOff: {
      create: jest.fn(async ({ data }: any) => ({ id: 'wo-1', ...data })),
      findFirst: jest.fn().mockResolvedValue(opts.record ?? null),
      update: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([]),
    },
  };
  const prisma: any = { ...tx, $transaction: jest.fn(async (fn: any) => fn(tx)) };
  const inventory: any = { deductOnPayment: jest.fn(), reversePaymentDeduction: jest.fn() };
  return { tx, inventory, service: new InvoiceWriteOffService(prisma, inventory) };
}

describe('InvoiceWriteOffService.writeOff', () => {
  it('writes off the whole balance by default and settles the invoice', async () => {
    const { service, tx, inventory } = setup(invoice());
    const res = await service.writeOff('inv-1', 'org-1', 'admin-1', { reason: 'DISPUTED', note: 'Agreed 300k' });
    const data = tx.invoice.updateMany.mock.calls[0][0].data;
    expect(data).toMatchObject({ total: 300000, writtenOffAmount: 50000, status: 'PAID' });
    expect(tx.invoiceWriteOff.create.mock.calls[0][0].data).toMatchObject({ amount: 50000, reason: 'DISPUTED', note: 'Agreed 300k', createdById: 'admin-1', invoiceId: 'inv-1' });
    expect(inventory.deductOnPayment).toHaveBeenCalledTimes(1);
    expect(res.status).toBe('PAID');
  });

  it('a partial write-off keeps it partially paid, with a smaller balance', async () => {
    const { service, tx, inventory } = setup(invoice());
    const res = await service.writeOff('inv-1', 'org-1', 'admin-1', { amount: 20000, reason: 'GOODWILL' });
    const data = tx.invoice.updateMany.mock.calls[0][0].data;
    expect(data).toMatchObject({ total: 330000, writtenOffAmount: 20000 });
    expect(data).not.toHaveProperty('status');
    expect(inventory.deductOnPayment).not.toHaveBeenCalled();
    expect(res.status).toBe('PARTIALLY_PAID');
  });

  it('adds to an earlier write-off', async () => {
    const { service, tx } = setup(invoice({ total: 330000, writtenOffAmount: 20000 }));
    await service.writeOff('inv-1', 'org-1', 'admin-1', { reason: 'OTHER' });
    expect(tx.invoice.updateMany.mock.calls[0][0].data).toMatchObject({ total: 300000, writtenOffAmount: 50000, status: 'PAID' });
  });

  it('refuses more than the balance, and nothing at all', async () => {
    const { service } = setup(invoice());
    await expect(service.writeOff('inv-1', 'org-1', 'a', { amount: 50000.01, reason: 'OTHER' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.writeOff('inv-1', 'org-1', 'a', { amount: 0, reason: 'OTHER' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('tells you to cancel an invoice nothing was paid on', async () => {
    const { service } = setup(invoice({ status: 'SENT', amountPaid: 0 }));
    await expect(service.writeOff('inv-1', 'org-1', 'a', { reason: 'BAD_DEBT' })).rejects.toThrow('Cancel it instead');
  });

  it.each(['DRAFT', 'PAID', 'CANCELLED'])('refuses a %s invoice', async (status) => {
    const { service } = setup(invoice({ status }));
    await expect(service.writeOff('inv-1', 'org-1', 'a', { reason: 'OTHER' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('only finds invoices in the same business', async () => {
    const { service, tx } = setup(null);
    await expect(service.writeOff('inv-1', 'org-1', 'a', { reason: 'OTHER' })).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.invoice.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'inv-1', organizationId: 'org-1', deletedAt: null });
  });

  it('does not write over a payment that landed at the same moment', async () => {
    const { service, tx } = setup(invoice(), { updateCount: 0 });
    await expect(service.writeOff('inv-1', 'org-1', 'a', { reason: 'OTHER' })).rejects.toBeInstanceOf(ConflictException);
    expect(tx.invoiceWriteOff.create).not.toHaveBeenCalled();
    expect(tx.invoice.updateMany.mock.calls[0][0].where).toMatchObject({ total: 350000, amountPaid: 300000 });
  });
});

describe('InvoiceWriteOffService.undo', () => {
  const record = { id: 'wo-1', invoiceId: 'inv-1', organizationId: 'org-1', amount: 50000, reversedAt: null };

  it('puts the balance back and reopens a settled invoice', async () => {
    const { service, tx, inventory } = setup(invoice({ status: 'PAID', total: 300000, writtenOffAmount: 50000 }), { record });
    const res = await service.undo('inv-1', 'wo-1', 'org-1', 'admin-2');
    expect(tx.invoice.update.mock.calls[0][0].data).toMatchObject({ total: 350000, writtenOffAmount: 0, status: 'PARTIALLY_PAID' });
    expect(tx.invoiceWriteOff.update.mock.calls[0][0].data).toMatchObject({ reversedById: 'admin-2' });
    expect(inventory.reversePaymentDeduction).toHaveBeenCalledTimes(1);
    expect(res.status).toBe('PARTIALLY_PAID');
  });

  it('a reversed partial write-off leaves the status alone', async () => {
    const { service, tx, inventory } = setup(invoice({ total: 330000, writtenOffAmount: 20000 }), { record: { ...record, amount: 20000 } });
    await service.undo('inv-1', 'wo-1', 'org-1', 'admin-2');
    expect(tx.invoice.update.mock.calls[0][0].data).toMatchObject({ total: 350000, writtenOffAmount: 0 });
    expect(tx.invoice.update.mock.calls[0][0].data).not.toHaveProperty('status');
    expect(inventory.reversePaymentDeduction).not.toHaveBeenCalled();
  });

  it('cannot be reversed twice', async () => {
    const { service } = setup(invoice(), { record: { ...record, reversedAt: new Date() } });
    await expect(service.undo('inv-1', 'wo-1', 'org-1', 'a')).rejects.toThrow('already been reversed');
  });

  it('is scoped to the business', async () => {
    const { service, tx } = setup(invoice(), { record: null });
    await expect(service.undo('inv-1', 'wo-1', 'org-1', 'a')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.invoiceWriteOff.findFirst.mock.calls[0][0].where).toEqual({ id: 'wo-1', invoiceId: 'inv-1', organizationId: 'org-1' });
  });
});
