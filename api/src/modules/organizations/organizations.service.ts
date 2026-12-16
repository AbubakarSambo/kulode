import { OWNER_ONLY_MESSAGE } from '../../common/guards/setup-access.guard';
import { Injectable, NotFoundException, ForbiddenException } from '@nestjs/common';
import { assertNotBecomingInvoicingOnly } from '../../common/org-modules';
import { parseEmailList } from '../../common/email-list';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateOrganizationDto, CreateDirectorDto, UpdateDirectorDto } from './dto';

@Injectable()
export class OrganizationsService {
  constructor(private prisma: PrismaService) {}

  async findOne(id: string) {
    const organization = await this.prisma.organization.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        email: true,
        phone: true,
        address: true,
        logo: true,
        rcNumber: true,
        tin: true,
        invoicePrefix: true,
        currency: true,
        taxRate: true,
        vatEnabled: true,
        entertainmentTaxRate: true,
        entertainmentTaxEnabled: true,
        serviceChargeRate: true,
        serviceChargeEnabled: true,
        showQrCode: true,
        showTakingsStrip: true,
        waitersOwnTablesOnly: true,
        attachCustomerAfterAutoClose: true,
        createCustomersFromTransfers: true,
        creditSaleApproval: true,
        itemUndoWindowSeconds: true,
        shiftStartTime: true,
        shiftEndTime: true,
        paymentTerms: true,
        defaultNotes: true,
        isPaystackVerified: true,
        bankAccountName: true,
        settlementBank: true,
        receiptBankName: true,
        receiptBankAccountNumber: true,
        receiptBankAccountName: true,
        receiptFooterMessage: true,
        ownerWhatsappPhone: true,
        ownerReportEmail: true,
        businessType: true,
        organizationSize: true,
        enabledModules: true,
        posMode: true,
        googleSheetId: true,
        isTestAccount: true,
        wentLiveAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    // Lets the client tag analytics events from the sales-demo orgs (the ones the demo job keeps
    // "live"), so scripted demo traffic can be filtered out of real usage dashboards.
    const demoOrgIds = (process.env.DEMO_ORG_IDS ?? '').split(',').map((v) => v.trim()).filter(Boolean);
    return { ...organization, isDemo: demoOrgIds.includes(organization.id) };
  }

  async assertReceiptBankUnchanged(organizationId: string, dto: UpdateOrganizationDto) {
    const current = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { receiptBankName: true, receiptBankAccountNumber: true, receiptBankAccountName: true },
    });
    const fields = ['receiptBankName', 'receiptBankAccountNumber', 'receiptBankAccountName'] as const;
    if (fields.some((f) => dto[f] !== undefined && (dto[f] || '') !== (current?.[f] || ''))) {
      throw new ForbiddenException({ statusCode: 403, code: 'OWNER_ONLY', message: OWNER_ONLY_MESSAGE });
    }
  }

  async update(id: string, dto: UpdateOrganizationDto) {
    const organization = await this.prisma.organization.findUnique({
      where: { id },
    });

    if (!organization) {
      throw new NotFoundException('Organization not found');
    }
    assertNotBecomingInvoicingOnly(organization.enabledModules, dto.enabledModules);

    const updated = await this.prisma.organization.update({
      where: { id },
      data: {
        ...(dto.name && { name: dto.name }),
        ...(dto.email && { email: dto.email }),
        ...(dto.phone && { phone: dto.phone }),
        ...(dto.address && { address: dto.address }),
        ...(dto.invoicePrefix && { invoicePrefix: dto.invoicePrefix }),
        ...(typeof dto.taxRate === 'number' && { taxRate: dto.taxRate }),
        ...(typeof dto.vatEnabled === 'boolean' && { vatEnabled: dto.vatEnabled }),
        ...(typeof dto.entertainmentTaxRate === 'number' && { entertainmentTaxRate: dto.entertainmentTaxRate }),
        ...(typeof dto.entertainmentTaxEnabled === 'boolean' && { entertainmentTaxEnabled: dto.entertainmentTaxEnabled }),
        ...(typeof dto.serviceChargeRate === 'number' && { serviceChargeRate: dto.serviceChargeRate }),
        ...(typeof dto.serviceChargeEnabled === 'boolean' && { serviceChargeEnabled: dto.serviceChargeEnabled }),
        ...(typeof dto.showQrCode === 'boolean' && { showQrCode: dto.showQrCode }),
        ...(typeof dto.showTakingsStrip === 'boolean' && { showTakingsStrip: dto.showTakingsStrip }),
        ...(typeof dto.waitersOwnTablesOnly === 'boolean' && { waitersOwnTablesOnly: dto.waitersOwnTablesOnly }),
        ...(typeof dto.attachCustomerAfterAutoClose === 'boolean' && { attachCustomerAfterAutoClose: dto.attachCustomerAfterAutoClose }),
        ...(typeof dto.createCustomersFromTransfers === 'boolean' && { createCustomersFromTransfers: dto.createCustomersFromTransfers }),
        ...(typeof dto.creditSaleApproval === 'boolean' && { creditSaleApproval: dto.creditSaleApproval }),
        ...(typeof dto.itemUndoWindowSeconds === 'number' && { itemUndoWindowSeconds: dto.itemUndoWindowSeconds }),
        ...(dto.shiftStartTime !== undefined && { shiftStartTime: dto.shiftStartTime }),
        ...(dto.shiftEndTime !== undefined && { shiftEndTime: dto.shiftEndTime }),
        ...(dto.paymentTerms !== undefined && { paymentTerms: dto.paymentTerms }),
        ...(dto.defaultNotes !== undefined && { defaultNotes: dto.defaultNotes }),
        ...('logo' in dto && { logo: dto.logo }),
        ...(dto.businessType !== undefined && { businessType: dto.businessType }),
        ...(dto.organizationSize !== undefined && { organizationSize: dto.organizationSize }),
        ...(dto.enabledModules !== undefined && { enabledModules: dto.enabledModules }),
        ...(dto.posMode !== undefined && { posMode: dto.posMode }),
        ...(dto.rcNumber !== undefined && { rcNumber: dto.rcNumber }),
        ...(dto.tin !== undefined && { tin: dto.tin }),
        ...('googleSheetId' in dto && { googleSheetId: dto.googleSheetId }),
        ...(dto.receiptBankName !== undefined && { receiptBankName: dto.receiptBankName }),
        ...(dto.receiptBankAccountNumber !== undefined && { receiptBankAccountNumber: dto.receiptBankAccountNumber }),
        ...(dto.receiptBankAccountName !== undefined && { receiptBankAccountName: dto.receiptBankAccountName }),
        ...(dto.receiptFooterMessage !== undefined && { receiptFooterMessage: dto.receiptFooterMessage.trim() || null }),
        ...(dto.ownerWhatsappPhone !== undefined && { ownerWhatsappPhone: dto.ownerWhatsappPhone }),
        ...(dto.ownerReportEmail !== undefined && { ownerReportEmail: parseEmailList(dto.ownerReportEmail).join(', ') || null }),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        email: true,
        phone: true,
        address: true,
        logo: true,
        rcNumber: true,
        tin: true,
        invoicePrefix: true,
        currency: true,
        taxRate: true,
        vatEnabled: true,
        entertainmentTaxRate: true,
        entertainmentTaxEnabled: true,
        serviceChargeRate: true,
        serviceChargeEnabled: true,
        showQrCode: true,
        showTakingsStrip: true,
        waitersOwnTablesOnly: true,
        attachCustomerAfterAutoClose: true,
        createCustomersFromTransfers: true,
        creditSaleApproval: true,
        itemUndoWindowSeconds: true,
        shiftStartTime: true,
        shiftEndTime: true,
        paymentTerms: true,
        defaultNotes: true,
        isPaystackVerified: true,
        receiptBankName: true,
        receiptBankAccountNumber: true,
        receiptBankAccountName: true,
        receiptFooterMessage: true,
        ownerWhatsappPhone: true,
        ownerReportEmail: true,
        businessType: true,
        organizationSize: true,
        enabledModules: true,
        posMode: true,
        googleSheetId: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return updated;
  }

  async listDirectors(organizationId: string) {
    return this.prisma.organizationDirector.findMany({
      where: { organizationId, isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async createDirector(organizationId: string, dto: CreateDirectorDto) {
    return this.prisma.organizationDirector.create({
      data: { organizationId, ...dto },
    });
  }

  async updateDirector(organizationId: string, directorId: string, dto: UpdateDirectorDto) {
    const director = await this.prisma.organizationDirector.findFirst({
      where: { id: directorId, organizationId },
    });

    if (!director) {
      throw new NotFoundException('Director not found');
    }

    return this.prisma.organizationDirector.update({
      where: { id: directorId },
      data: dto,
    });
  }

  async deleteDirector(organizationId: string, directorId: string) {
    const director = await this.prisma.organizationDirector.findFirst({
      where: { id: directorId, organizationId },
    });

    if (!director) {
      throw new NotFoundException('Director not found');
    }

    await this.prisma.organizationDirector.delete({ where: { id: directorId } });

    return { success: true };
  }

  async getPaystackStatus(id: string) {
    const organization = await this.prisma.organization.findUnique({
      where: { id },
      select: {
        isPaystackVerified: true,
        bankAccountName: true,
        settlementBank: true,
        paystackSubaccountCode: true,
      },
    });

    if (!organization) {
      throw new NotFoundException('Organization not found');
    }

    return {
      isSetup: !!organization.paystackSubaccountCode,
      isVerified: organization.isPaystackVerified,
      bankAccountName: organization.bankAccountName,
      settlementBank: organization.settlementBank,
    };
  }
}
