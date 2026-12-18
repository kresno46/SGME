import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  complianceDrillQuerySchema,
  complianceQuerySchema,
  liveDrillQuerySchema,
  PERMISSIONS,
  reportAskSchema,
  reportCreateSchema,
  reportLiveQuerySchema,
  reportSettingsSchema,
  reportVerdictSchema,
  type ComplianceDrillQuery,
  type ComplianceQuery,
  type LiveDrillQuery,
  type ReportAskInput,
  type ReportCreateInput,
  type ReportLiveQuery,
  type ReportSettingsInput,
  type ReportVerdictInput,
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

  @Get('ai-accuracy')
  accuracy() {
    return this.reports.accuracy();
  }

  @Put('insights/:chatId/verdict')
  setVerdict(
    @CurrentUser() user: RequestUser,
    @Param('chatId', ParseUUIDPipe) chatId: string,
    @Body(new ZodValidationPipe(reportVerdictSchema)) body: ReportVerdictInput,
    @Req() req: AuthedRequest,
  ) {
    return this.reports.setVerdict(user, chatId, body.verdict, requestMeta(req));
  }

  @Get('costs')
  costs() {
    return this.reports.costs();
  }

  @Get('trend')
  trend() {
    return this.reports.trend();
  }

  @Get('compliance')
  compliance(@Query(new ZodValidationPipe(complianceQuerySchema)) query: ComplianceQuery) {
    return this.reports.compliance(query);
  }

  @Get('compliance/detail')
  complianceDetail(
    @Query(new ZodValidationPipe(complianceDrillQuerySchema)) query: ComplianceDrillQuery,
  ) {
    return this.reports.complianceDetail(query);
  }

  @Get('live')
  live(@Query(new ZodValidationPipe(reportLiveQuerySchema)) query: ReportLiveQuery) {
    return this.reports.live(query);
  }

  @Get('live/detail')
  liveDetail(@Query(new ZodValidationPipe(liveDrillQuerySchema)) query: LiveDrillQuery) {
    return this.reports.liveDetail(query);
  }

  @Get('live/export')
  async exportLive(
    @CurrentUser() user: RequestUser,
    @Query(new ZodValidationPipe(reportLiveQuerySchema)) query: ReportLiveQuery,
    @Req() req: AuthedRequest,
    @Res() res: Response,
  ) {
    const { csv, day } = await this.reports.exportLiveCsv(user, query, requestMeta(req));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="laporan-${day}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(csv);
  }

  @Get(':id/export')
  async export(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthedRequest,
    @Res() res: Response,
  ) {
    const { csv, day } = await this.reports.exportCsv(user, id, requestMeta(req));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="laporan-${day}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(csv);
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.detail(id);
  }

  @Post(':id/ask')
  ask(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reportAskSchema)) body: ReportAskInput,
  ) {
    return this.reports.ask(id, body.question);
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
