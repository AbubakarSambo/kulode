import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common';
import { Can } from '../../common/decorators/roles.decorator';
import { DeliveryAreaDto, ImportDeliveryAreasDto } from './delivery-areas.dto';
import { DeliveryAreasService } from './delivery-areas.service';

@ApiTags('Delivery areas')
@ApiBearerAuth()
@Controller('delivery-areas')
export class DeliveryAreasController {
  constructor(private readonly service: DeliveryAreasService) {}

  // Anyone who can sell picks from this list at the till.
  @Get()
  @Can('ORDER_SELL')
  list(@CurrentUser('organizationId') organizationId: string) {
    return this.service.list(organizationId);
  }

  @Post()
  @Can('MENU_MANAGE')
  create(@CurrentUser('organizationId') organizationId: string, @Body() dto: DeliveryAreaDto) {
    return this.service.create(organizationId, dto);
  }

  @Post('import')
  @Can('MENU_MANAGE')
  importFromMenu(@CurrentUser('organizationId') organizationId: string, @Body() dto: ImportDeliveryAreasDto) {
    return this.service.importFromMenu(organizationId, dto.menuItemIds);
  }

  @Put(':id')
  @Can('MENU_MANAGE')
  update(@CurrentUser('organizationId') organizationId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DeliveryAreaDto) {
    return this.service.update(organizationId, id, dto);
  }

  @Delete(':id')
  @Can('MENU_MANAGE')
  remove(@CurrentUser('organizationId') organizationId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(organizationId, id);
  }
}
