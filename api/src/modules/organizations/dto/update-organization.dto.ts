import { ApiPropertyOptional } from '@nestjs/swagger';
import { EmailListConstraint } from '../../../common/email-list';
import {
  IsString,
  IsEmail,
  IsOptional,
  MaxLength,
  IsNumber,
  IsBoolean,
  IsInt,
  IsEnum,
  Matches,
  Validate,
  Min,
  Max,
} from 'class-validator';
import { OrgModule, PosMode } from '@prisma/client';

const TIME_OF_DAY_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export class UpdateOrganizationDto {
  @ApiPropertyOptional({ example: 'CleanTex' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional({ example: 'info@cleantex.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '+234 123 456 7890' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  phone?: string;

  @ApiPropertyOptional({ example: '123 Main Street, Lagos' })
  @IsOptional()
  @IsString()
  address?: string;

  @ApiPropertyOptional({ example: 'INV' })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  invoicePrefix?: string;

  @ApiPropertyOptional({ example: 7.5, description: 'Tax rate percentage' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  taxRate?: number;

  @ApiPropertyOptional({ example: false, description: 'Enable VAT (applies to both invoices and POS orders)' })
  @IsOptional()
  @IsBoolean()
  vatEnabled?: boolean;

  @ApiPropertyOptional({ example: 5, description: 'Entertainment/consumption tax rate percentage (POS orders only)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  entertainmentTaxRate?: number;

  @ApiPropertyOptional({ example: false, description: 'Enable entertainment/consumption tax (POS orders only)' })
  @IsOptional()
  @IsBoolean()
  entertainmentTaxEnabled?: boolean;

  @ApiPropertyOptional({ example: 10, description: 'Service charge rate percentage (POS orders only)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  serviceChargeRate?: number;

  @ApiPropertyOptional({ example: false, description: 'Enable the service charge (POS orders only)' })
  @IsOptional()
  @IsBoolean()
  serviceChargeEnabled?: boolean;

  @ApiPropertyOptional({ example: 'Payment due within 30 days of invoice date.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  paymentTerms?: string;

  @ApiPropertyOptional({ example: 'Thank you for your business!' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  defaultNotes?: string;

  @ApiPropertyOptional({ example: false, description: 'Show business address QR code on invoice PDF' })
  @IsOptional()
  @IsBoolean()
  showQrCode?: boolean;

  @ApiPropertyOptional({ example: false, description: "Show floor staff a live strip of today's takings on the POS pages" })
  @IsOptional()
  @IsBoolean()
  showTakingsStrip?: boolean;

  @ApiPropertyOptional({ example: false, description: "Waiters can only work their own tables; moving a table or changing its waiter is cashier and up" })
  @IsOptional()
  @IsBoolean()
  waitersOwnTablesOnly?: boolean;

  @ApiPropertyOptional({ example: false, description: 'After a POS or transfer closes an order, give the waiter a few minutes to add the customer without a supervisor' })
  @IsOptional()
  @IsBoolean()
  attachCustomerAfterAutoClose?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Add a customer on their own when the same sender pays by Moniepoint transfer on a second day' })
  @IsOptional()
  @IsBoolean()
  createCustomersFromTransfers?: boolean;

  @ApiPropertyOptional({ description: 'Need a supervisor or manager to approve wallet payments that put a customer into debt' })
  @IsOptional()
  @IsBoolean()
  creditSaleApproval?: boolean;

  @ApiPropertyOptional({ example: 60, description: 'Seconds after adding an item that the same waiter can remove it without a PIN (0 = off)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(600)
  itemUndoWindowSeconds?: number;

  @ApiPropertyOptional({
    example: '06:00',
    description: 'Start of the business day ("HH:mm", 24-hour) that reports/dashboards bucket "today" against',
  })
  @IsOptional()
  @IsString()
  @Matches(TIME_OF_DAY_PATTERN, { message: 'shiftStartTime must be in HH:mm format' })
  shiftStartTime?: string;

  @ApiPropertyOptional({
    example: '18:00',
    description:
      'End of the business day ("HH:mm", 24-hour). A value at or before shiftStartTime means the shift crosses midnight.',
  })
  @IsOptional()
  @IsString()
  @Matches(TIME_OF_DAY_PATTERN, { message: 'shiftEndTime must be in HH:mm format' })
  shiftEndTime?: string;

  @ApiPropertyOptional({ description: 'Logo URL' })
  @IsOptional()
  @IsString()
  logo?: string | null;

  @ApiPropertyOptional({ example: 'Freelance', description: 'Type of business' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  businessType?: string;

  @ApiPropertyOptional({ example: '2-10', description: 'Size of organization' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  organizationSize?: string;

  @ApiPropertyOptional({
    enum: OrgModule,
    example: 'INVOICING',
    description: 'Which feature modules (POS, invoicing, or both) this org has access to',
  })
  @IsOptional()
  @IsEnum(OrgModule)
  enabledModules?: OrgModule;

  @ApiPropertyOptional({
    enum: PosMode,
    description: 'Which checkout flow this org uses — restaurant (menu/tables/kitchen) or retail (barcode-scan catalog)',
  })
  @IsOptional()
  @IsEnum(PosMode)
  posMode?: PosMode;

  @ApiPropertyOptional({ example: 'RC1234567', description: 'CAC registration number' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  rcNumber?: string;

  @ApiPropertyOptional({ example: '12345678-0001', description: 'Tax Identification Number (TIN)' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  tin?: string;

  @ApiPropertyOptional({
    example: '1yrBFrddzXGCuHWJF1X56-Y_wvZyO2JU-lK3yxCilibA',
    description: 'ID of the Google Sheet shared with our service account, for the Sheets sync',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  googleSheetId?: string | null;

  @ApiPropertyOptional({ example: 'Moniepoint', description: 'Bank name shown on the printed pro forma receipt' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  receiptBankName?: string;

  @ApiPropertyOptional({ example: '8254866750', description: 'Account number shown on the printed pro forma receipt' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  receiptBankAccountNumber?: string;

  @ApiPropertyOptional({ example: 'CleanTex Ltd', description: 'Account name shown on the printed pro forma receipt' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  receiptBankAccountName?: string;

  @ApiPropertyOptional({
    example: 'Thank you for dining with us!',
    description: 'Closing line on the printed bill and receipt. Empty prints the default.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  receiptFooterMessage?: string;

  @ApiPropertyOptional({
    example: '08130000101, +2348030001111',
    description:
      'Comma-separated WhatsApp number(s) the manager sends the daily sales summary to (e.g. the owner/boss)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  ownerWhatsappPhone?: string;

  @ApiPropertyOptional({
    example: 'boss@example.com, accounts@example.com',
    description: 'Comma-separated email address(es) the end-of-day sales summary is emailed to (up to 5). Empty clears it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Validate(EmailListConstraint)
  ownerReportEmail?: string;
}
