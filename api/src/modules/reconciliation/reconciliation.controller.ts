import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Can, CurrentUser, CurrentUserData } from '../../common';
import { DaysQueryDto, NameTerminalDto, UpdateStatementLineDto } from './dto';
import { ReconciliationService } from './reconciliation.service';

@ApiTags('Reconciliation')
@ApiBearerAuth()
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Get('days')
  @Can('RECONCILIATION_VIEW')
  @ApiOperation({ summary: 'One row per business day' })
  days(@CurrentUser('organizationId') organizationId: string, @Query() query: DaysQueryDto) {
    return this.reconciliation.days(organizationId, query.from, query.to);
  }

  @Get('days/:date')
  @Can('RECONCILIATION_VIEW')
  day(@CurrentUser('organizationId') organizationId: string, @Param('date') date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Use a date like 2026-01-31');
    return this.reconciliation.dayDetail(organizationId, date);
  }

  @Get('statements')
  @Can('RECONCILIATION_VIEW')
  uploads(@CurrentUser('organizationId') organizationId: string) {
    return this.reconciliation.listUploads(organizationId);
  }

  @Post('statements')
  @Can('RECONCILIATION_MANAGE')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload a Moniepoint account statement (CSV)' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  upload(@CurrentUser() user: CurrentUserData, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded');
    return this.reconciliation.upload(user.organizationId, user.id, file.originalname, file.buffer.toString('utf-8'));
  }

  @Delete('statements/:id')
  @Can('RECONCILIATION_MANAGE')
  removeUpload(@CurrentUser('organizationId') organizationId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.reconciliation.removeUpload(organizationId, id);
  }

  @Patch('lines/:id')
  @Can('RECONCILIATION_MANAGE')
  updateLine(@CurrentUser() user: CurrentUserData, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStatementLineDto) {
    return this.reconciliation.updateLine(user.organizationId, user.id, id, dto);
  }

  @Post('lines/:id/send-to-queue')
  @Can('RECONCILIATION_MANAGE')
  sendToQueue(@CurrentUser('organizationId') organizationId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.reconciliation.sendToQueue(organizationId, id);
  }

  @Put('terminals/:terminalId')
  @Can('RECONCILIATION_MANAGE')
  nameTerminal(
    @CurrentUser('organizationId') organizationId: string,
    @Param('terminalId') terminalId: string,
    @Body() dto: NameTerminalDto,
  ) {
    return this.reconciliation.nameTerminal(organizationId, terminalId.slice(0, 40), dto.name);
  }
}
