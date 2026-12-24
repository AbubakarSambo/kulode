import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Res,
  ParseUUIDPipe,
  BadRequestException,
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { ApiTags, ApiBearerAuth, ApiProduces } from '@nestjs/swagger';
import { OrdersService } from './orders.service';
import { DuplicateOrdersService } from './duplicate-orders.service';
import { SaleReturnsService } from './sale-returns.service';
import { OrderReceiptPdfService } from './order-receipt-pdf.service';
import { PaystackService } from '../paystack/paystack.service';
import { EmailService } from '../email/email.service';
import {
  CreateOrderDto,
  AddOrderItemsDto,
  UpdateOrderItemStatusDto,
  UpdateOrderItemDto,
  UpdateOrderItemAssigneeDto,
  UpdateOrderCustomerDto,
  RedeemRewardDto,
  ApplyMemberDiscountDto,
  UpdateOrderWaiterDto,
  UpdateOrderNotesDto,
  UpdateOrderSourceDto,
  CloseOrderDto,
  OrderFilterDto,
  MergeOrderDto,
  MoveOrderItemsDto,
  ApplyDiscountDto,
  ReassignOrderPaymentDto,
  MoveItemsToCustomerDto,
  VerifyApproverDto,
  CancelOrderDto,
  PrintBillPreviewDto,
  EmailReceiptDto,
  ReturnItemsDto,
  VoidDuplicateOrderDto,
} from './dto';
import { CurrentUser, CurrentUserData, Can } from '../../common';
import { SetOrderDeliveryDto } from './dto/set-order-delivery.dto';

@ApiTags('Orders')
@ApiBearerAuth()
@Controller('orders')
export class OrdersController {
  private readonly logger = new Logger(OrdersController.name);

  constructor(
    private readonly ordersService: OrdersService,
    private readonly orderReceiptPdfService: OrderReceiptPdfService,
    private readonly paystackService: PaystackService,
    private readonly emailService: EmailService,
    private readonly saleReturnsService: SaleReturnsService,
    private readonly duplicateOrdersService: DuplicateOrdersService,
  ) {}

  @Get()
  findAll(
    @CurrentUser('organizationId') organizationId: string,
    @Query() filter: OrderFilterDto,
  ) {
    return this.ordersService.findAll(organizationId, filter);
  }

  @Get(':id')
  findOne(
    @CurrentUser('organizationId') organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.ordersService.findOne(organizationId, id);
  }

  @Post()
  @Can('ORDER_SELL')
  create(
    @Body() dto: CreateOrderDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    // The till no longer asks who the waiter is — the person ringing the order up is the waiter.
    // Only WAITER/CASHIER accounts can be an order's waiter (the service validates that), so a
    // manager/admin placing an order leaves it unassigned. An explicit waiterId (e.g. from an
    // offline-queued request or an older client) is still honoured.
    const isFloorWaiter = user.roles.some((r) => r === 'WAITER' || r === 'CASHIER');
    const withWaiter = dto.waiterId || !isFloorWaiter ? dto : { ...dto, waiterId: user.id };
    return this.ordersService.create(user.organizationId, user.id, withWaiter);
  }

  @Post(':id/items')
  @Can('ORDER_SELL')
  async addItems(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddOrderItemsDto,
  ) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.addItems(user.organizationId, id, dto, user.id);
  }

  @Patch(':id/items/:itemId/status')
  updateItemStatus(
    @CurrentUser('organizationId') organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateOrderItemStatusDto,
  ) {
    return this.ordersService.updateItemStatus(organizationId, id, itemId, dto);
  }

  @Patch(':id/items/:itemId/assignee')
  updateItemAssignee(
    @CurrentUser('organizationId') organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateOrderItemAssigneeDto,
  ) {
    return this.ordersService.updateItemAssignee(organizationId, id, itemId, dto);
  }

  @Patch(':id/items/:itemId')
  @Can('ORDER_SELL')
  async updateItem(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateOrderItemDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.updateItem(user.organizationId, id, itemId, dto, user);
  }

  @Patch(':id/delivery')
  @Can('ORDER_SELL')
  async setDelivery(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetOrderDeliveryDto,
  ) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.setDelivery(user.organizationId, id, dto, user);
  }

  @Patch(':id/customer')
  @Can('ORDER_SELL')
  async setCustomer(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderCustomerDto,
  ) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.setCustomer(user.organizationId, id, dto, user);
  }

  @Post(':id/member-discount')
  @Can('LOYALTY_ENROL')
  async applyMemberDiscount(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApplyMemberDiscountDto,
  ) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.applyMemberDiscount(user.organizationId, id, user, dto.approverPin);
  }

  @Delete(':id/member-discount')
  @Can('LOYALTY_ENROL')
  async removeMemberDiscount(@CurrentUser() user: CurrentUserData, @Param('id', ParseUUIDPipe) id: string) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.removeMemberDiscount(user.organizationId, id);
  }

  @Post(':id/redeem-reward')
  @Can('LOYALTY_ENROL')
  async redeemReward(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RedeemRewardDto,
  ) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.redeemReward(user.organizationId, id, dto, user);
  }

  @Patch(':id/waiter')
  @Can('ORDER_SELL')
  async setWaiter(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderWaiterDto,
  ) {
    if (await this.ordersService.assertWaiterOwnsOrder(user, id)) {
      throw new ForbiddenException(OrdersService.TRANSFER_REFUSED);
    }
    return this.ordersService.setWaiter(user.organizationId, id, dto);
  }

  @Patch(':id/notes')
  @Can('ORDER_SELL')
  async setNotes(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderNotesDto,
  ) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.setNotes(user.organizationId, id, dto);
  }

  @Patch(':id/source')
  @Can('ORDER_SELL')
  async setSource(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateOrderSourceDto,
  ) {
    // A waiter held to their own tables can still reclassify the order where it sits, but not
    // move it to another table or off its table.
    const own = await this.ordersService.assertWaiterOwnsOrder(user, id);
    if (own && (dto.tableId ?? null) !== own.tableId) {
      throw new ForbiddenException(OrdersService.TRANSFER_REFUSED);
    }
    return this.ordersService.setSource(user.organizationId, id, dto);
  }

  @Post(':id/merge')
  @Can('ORDER_MERGE')
  merge(
    @CurrentUser('organizationId') organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MergeOrderDto,
  ) {
    return this.ordersService.mergeOrders(organizationId, id, dto.sourceOrderId);
  }

  @Post(':id/move-items')
  @Can('ORDER_MERGE_MOVE')
  async moveItems(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveOrderItemsDto,
  ) {
    // Splitting a bill on the waiter's own table stays open to them; moving items to another
    // table, or onto someone else's order, does not.
    const own = await this.ordersService.assertWaiterOwnsOrder(user, id);
    if (own) {
      if (dto.tableId && dto.tableId !== own.tableId) throw new ForbiddenException(OrdersService.TRANSFER_REFUSED);
      if (dto.destinationOrderId) await this.ordersService.assertWaiterOwnsOrder(user, dto.destinationOrderId);
    }
    return this.ordersService.moveItems(user.organizationId, id, dto);
  }

  @Post(':id/mark-awaiting-payment')
  @Can('ORDER_MERGE_MOVE')
  async markAwaitingPayment(
    @CurrentUser() user: CurrentUserData,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.markAwaitingPayment(user.organizationId, id);
  }

  @Post(':id/undo')
  @Can('ORDER_SELL')
  async undo(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: CurrentUserData) {
    await this.ordersService.assertWaiterOwnsOrder(user, id);
    return this.ordersService.undoOrder(user.organizationId, id, user);
  }

  @Post(':id/cancel')
  @Can('ORDER_VOID_DISCOUNT')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelOrderDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.ordersService.cancel(user.organizationId, id, user, dto.approverPin, dto.reason);
  }

  @Patch(':id/discount')
  @Can('ORDER_VOID_DISCOUNT')
  applyDiscount(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApplyDiscountDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.ordersService.applyDiscount(user.organizationId, id, user, dto);
  }

  // Lets the retail checkout check the PIN before it creates the sale, so a mistyped one doesn't
  // leave an unpaid order behind. Closing the order checks it again.
  @Post('verify-approver')
  @Can('PAYMENT_TAKE')
  async verifyApprover(@Body() dto: VerifyApproverDto, @CurrentUser() user: CurrentUserData) {
    await this.ordersService.resolveApprover(user.organizationId, user, dto.approverPin);
    return { approved: true };
  }

  @Post(':id/close')
  @Can('PAYMENT_TAKE')
  close(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseOrderDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.ordersService.closeWithPayment(user.organizationId, id, user.id, dto, user.roles);
  }

  @Post(':id/reassign-payment')
  @Can('PAYMENT_REASSIGN')
  reassignPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReassignOrderPaymentDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.ordersService.reassignPayment(user.organizationId, id, user.id, dto, user.roles);
  }

  @Get(':id/duplicate-candidates')
  @Can('ORDER_VOID_DUPLICATE')
  duplicateCandidates(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: CurrentUserData) {
    return this.duplicateOrdersService.candidates(user.organizationId, id);
  }

  @Post(':id/void-duplicate')
  @Can('ORDER_VOID_DUPLICATE')
  voidDuplicate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: VoidDuplicateOrderDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.duplicateOrdersService.voidDuplicate(user.organizationId, id, user.id, dto.originalOrderId, dto.reason);
  }

  @Get(':id/returns')
  @Can('ORDER_RETURN')
  listReturns(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: CurrentUserData) {
    return this.saleReturnsService.listForOrder(user.organizationId, id);
  }

  @Get(':id/returns/:returnId/receipt-data')
  @Can('ORDER_RETURN')
  returnReceiptData(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('returnId', ParseUUIDPipe) returnId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.saleReturnsService.getReturnReceipt(user.organizationId, id, returnId);
  }

  @Post(':id/returns/:returnId/print')
  @Can('ORDER_RETURN')
  printReturnReceipt(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('returnId', ParseUUIDPipe) returnId: string,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.saleReturnsService.printReturnReceipt(user.organizationId, id, returnId);
  }

  @Post(':id/returns')
  @Can('ORDER_RETURN')
  returnItems(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReturnItemsDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.saleReturnsService.returnItems(user.organizationId, id, user, dto);
  }

  @Post(':id/move-to-customer')
  @Can('ORDER_MOVE_TO_CUSTOMER')
  moveItemsToCustomer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MoveItemsToCustomerDto,
    @CurrentUser() user: CurrentUserData,
  ) {
    return this.ordersService.moveItemsToCustomer(user.organizationId, id, user.id, dto, user.roles);
  }

  @Post(':id/paystack-checkout')
  @Can('PAYMENT_TAKE')
  async paystackCheckout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseOrderDto,
    @CurrentUser('organizationId') organizationId: string,
  ) {
    if (!dto.customerEmail) {
      throw new BadRequestException('customerEmail is required to initialize a Paystack checkout');
    }
    const order = await this.ordersService.findOne(organizationId, id);
    const amount = dto.amount ?? Number(order.total);
    return this.paystackService.initializeOrderTransaction(organizationId, id, dto.customerEmail, amount);
  }

  // Sends the bill to the printer(s) set to print bills, through the print agent. Responds with
  // `queued: false` when no printer is, and the POS then prints through the browser instead.
  @Post('print-bill-preview')
  printBillPreview(
    @CurrentUser('organizationId') organizationId: string,
    @Body() dto: PrintBillPreviewDto,
  ) {
    return this.ordersService.printBillPreview(organizationId, dto);
  }

  @Post(':id/print-bill')
  printBill(
    @CurrentUser('organizationId') organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.ordersService.printBill(organizationId, id);
  }

  @Get(':id/receipt-data')
  receiptData(
    @CurrentUser('organizationId') organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.ordersService.getReceiptData(organizationId, id);
  }

  @Get(':id/receipt')
  @ApiProduces('application/pdf')
  async downloadReceipt(
    @CurrentUser('organizationId') organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const receipt = await this.ordersService.getReceiptData(organizationId, id);
    const pdfBuffer = await this.orderReceiptPdfService.generatePdf(receipt as any);

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${receipt.receiptNumber}.pdf"`,
      'Content-Length': pdfBuffer.length,
    });
    res.send(pdfBuffer);
  }

  // Emails the paid order's receipt (PDF attached) to an address the cashier confirms. Unlike the
  // payment-time notifications this is something a person asked for, so a failed send is an error.
  @Post(':id/receipt/email')
  @Can('ORDER_SELL')
  @Throttle({ global: { limit: 10, ttl: 60000 } })
  async emailReceipt(
    @CurrentUser('organizationId') organizationId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: EmailReceiptDto,
  ) {
    const receipt = await this.ordersService.getReceiptData(organizationId, id);
    if (receipt.status !== 'CLOSED_PAID') {
      throw new BadRequestException('A receipt can only be emailed once the order is paid');
    }
    const pdf = await this.orderReceiptPdfService.generatePdf(receipt as any);
    const paidOn = new Date(receipt.closedAt ?? receipt.createdAt).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const total = receipt.total.toLocaleString('en-NG', { style: 'currency', currency: receipt.organization.currency || 'NGN' });
    try {
      await this.emailService.sendOrderReceiptEmail(dto.email, receipt.organization.name, receipt.receiptNumber, total, paidOn, pdf);
    } catch (err) {
      this.logger.error(`Failed to email receipt ${receipt.receiptNumber}: ${(err as Error).message}`);
      throw new ServiceUnavailableException('We could not send the email. Please try again.');
    }
    return { sent: true };
  }
}
