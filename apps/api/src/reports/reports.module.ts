import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  PERMISSIONS,
  reportCreateSchema,
  reportSettingsSchema,
  type ReportCreateInput,
  type ReportSettingsInput,
} from '@smge/shared';
import { AiModule } from '../ai/ai.module';
import {
  CurrentUser,
  RequirePermissions,
  type AuthedRequest,
  type RequestUser,
} from '../common/decorators/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { requestMeta } from '../common/utils/request';
import { ReportsService } from './reports.service';

/** Laporan untuk atasan. Khusus Super Admin: dijaga DataScopeInterceptor, karena mencakup data semua staf. */
@Controller('reports')
@RequirePermissions(PERMISSIONS.ANALYTICS_READ)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  list() {
    return this.reports.list();
  }

  @Get('settings')
  settings() {
    return this.reports.getSettings();
  }

  @Put('settings')
  updateSettings(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(reportSettingsSchema)) body: ReportSettingsInput,
    @Req() req: AuthedRequest,
  ) {
    return this.reports.updateSettings(user, body.aiChatAnalysis, requestMeta(req));
  }

  @Get('costs')
  costs() {
    return this.reports.costs();
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.detail(id);
  }

  @Post()
  create(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(reportCreateSchema)) body: ReportCreateInput,
    @Req() req: AuthedRequest,
  ) {
    return this.reports.create(user, body, requestMeta(req));
  }
}

@Module({
  imports: [AiModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
