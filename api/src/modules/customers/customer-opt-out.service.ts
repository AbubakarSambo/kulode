import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { phoneDigitVariants } from '../../common/phone';
import { classifyReply } from '../invoice-collections/invoice-collections.inbound';

/**
 * A diner who replies STOP to any message from us stops getting customer messages (loyalty, Year in
 * review). Their consent is withdrawn and they are marked as opted out, so a bulk confirmation never
 * brings them back; only a staff member recording their yes again does. The reply is matched by phone
 * number, because STOP must be honoured even when it can't be tied to one particular message.
 */
@Injectable()
export class CustomerOptOutService implements OnModuleInit {
  private readonly logger = new Logger(CustomerOptOutService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsappService,
  ) {}

  onModuleInit(): void {
    this.whatsapp.onInboundMessage(async (message) => {
      await this.handleInbound(message.from, message.text);
    });
  }

  async handleInbound(from: string, text: string, now = new Date()): Promise<number> {
    if (classifyReply(text, now, 'Africa/Lagos').intent !== 'OPT_OUT') return 0;
    const digits = from.replace(/\D/g, '');
    if (!digits) return 0;
    const variants = phoneDigitVariants('+' + digits);
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM customers
      WHERE phone IS NOT NULL AND regexp_replace(phone, '[^0-9]', '', 'g') = ANY(${variants}::text[])
      LIMIT 200`;
    if (rows.length === 0) return 0;
    const res = await this.prisma.customer.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: {
        messageConsentAt: null,
        messageConsentById: null,
        messageConsentBatchId: null,
        messageOptedOutAt: now,
      } satisfies Prisma.CustomerUpdateManyMutationInput,
    });
    this.logger.log(`Customer STOP honoured for ${res.count} customer record(s)`);
    return res.count;
  }
}
