import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle } from '@nestjs/throttler';
import {
  BROADCAST_ATTACHMENT_MAX_BYTES,
  BROADCAST_ATTACHMENT_TYPES,
  isPreviewableMedia,
  PERMISSIONS,
  whatsappBroadcastSchema,
  whatsappChatsQuerySchema,
  whatsappCheckNumbersSchema,
  whatsappContactHistorySchema,
  whatsappContactsQuerySchema,
  whatsappNumberSchema,
  whatsappOptOutRemoveSchema,
  whatsappSendAttachmentSchema,
  whatsappSendSchema,
  whatsappStartChatSchema,
  type WhatsappBroadcastInput,
  type WhatsappChatsQuery,
  type WhatsappCheckNumbersInput,
  type WhatsappContactHistoryInput,
  type WhatsappNumberInput,
  type WhatsappOptOutRemoveInput,
  type WhatsappSendInput,
  type WhatsappStartChatInput,
} from '@smge/shared';
import type { Request, Response } from 'express';
import {
  CurrentUser,
  Public,
  RequestUser,
  RequirePermissions,
  SkipCsrf,
} from '../common/decorators/auth.decorators';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DncService } from '../leads/dnc.service';
import { LeadsModule } from '../leads/leads.module';
import { requestMeta } from '../common/utils/request';
import {
  RECIPIENT_FILE_MAX_BYTES,
  RECIPIENT_FILE_PATTERN,
  readRecipientFile,
} from './recipient-file';
import { WAHA_GATEWAY, createWahaGateway } from './waha-gateway';
import { WhatsappBroadcastService } from './whatsapp-broadcast.service';
import { WhatsappChatService } from './whatsapp-chat.service';
import { WhatsappHistoryService } from './whatsapp-history.service';
import { WhatsappIngestService } from './whatsapp-ingest.service';
import { WhatsappMonitorService } from './whatsapp-monitor.service';
import { WhatsappSessionService } from './whatsapp-session.service';

const USE = PERMISSIONS.WHATSAPP_USE;

@Controller('whatsapp')
export class WhatsappController {
  constructor(
    private readonly sessions: WhatsappSessionService,
    private readonly chats: WhatsappChatService,
    private readonly history: WhatsappHistoryService,
    private readonly broadcasts: WhatsappBroadcastService,
    private readonly dnc: DncService,
  ) {}

  @Get('config')
  @RequirePermissions(USE)
  config() {
    return this.sessions.config();
  }

  // ── Nomor milik user yang sedang login ──

  @Get('sessions')
  @RequirePermissions(USE)
  listSessions(@CurrentUser() user: RequestUser) {
    return this.sessions.list(user);
  }

  @Get('sessions/health')
  @RequirePermissions(USE)
  health(@CurrentUser() user: RequestUser) {
    return this.sessions.health(user);
  }

  @Post('sessions')
  @HttpCode(200)
  @RequirePermissions(USE)
  createSession(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(whatsappNumberSchema)) body: WhatsappNumberInput,
    @Req() req: Request,
  ) {
    return this.sessions.create(user, body, requestMeta(req));
  }

  @Patch('sessions/:id')
  @RequirePermissions(USE)
  renameSession(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(whatsappNumberSchema)) body: WhatsappNumberInput,
  ) {
    return this.sessions.rename(user, id, body);
  }

  @Delete('sessions/:id')
  @RequirePermissions(USE)
  removeSession(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('withChats') withChats: string | undefined,
    @Req() req: Request,
  ) {
    return this.sessions.remove(user, id, requestMeta(req), withChats === 'true');
  }

  @Post('sessions/:id/start')
  @HttpCode(200)
  @RequirePermissions(USE)
  start(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.sessions.start(user, id, requestMeta(req));
  }

  @Post('sessions/:id/stop')
  @HttpCode(200)
  @RequirePermissions(USE)
  stop(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.sessions.stop(user, id, requestMeta(req));
  }

  @Post('sessions/:id/logout')
  @HttpCode(200)
  @RequirePermissions(USE)
  logout(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.sessions.logout(user, id, requestMeta(req));
  }

  @Post('sessions/:id/reset')
  @HttpCode(200)
  @RequirePermissions(USE)
  reset(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.sessions.reset(user, id, requestMeta(req));
  }

  @Post('sessions/:id/sync-history')
  @HttpCode(200)
  @RequirePermissions(USE)
  syncHistory(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.history.request(user, id);
  }

  @Get('sessions/:id/qr')
  @RequirePermissions(USE)
  async qr(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { image, contentType } = await this.sessions.qr(user, id);
    // QR berlaku sebentar dan setara kunci masuk ke WhatsApp orang ini: jangan di-cache siapa pun.
    res
      .set({
        'Content-Type': contentType,
        'Cache-Control': 'no-store, max-age=0',
        Pragma: 'no-cache',
      })
      .send(image);
  }

  // ── Kirim terjadwal ke daftar terpilih ──

  @Get('broadcasts')
  @RequirePermissions(USE)
  listBroadcasts(@CurrentUser() user: RequestUser) {
    return this.broadcasts.list(user);
  }

  @Post('broadcasts')
  @HttpCode(200)
  @RequirePermissions(USE)
  createBroadcast(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(whatsappBroadcastSchema)) body: WhatsappBroadcastInput,
    @Req() req: Request,
  ) {
    return this.broadcasts.create(user, body, requestMeta(req));
  }

  /**
   * Lampiran disimpan sementara lalu dikaitkan lewat `attachmentId` saat pengiriman dibuat. Tipe dan ukuran
   * diperiksa dari isi file di service, jadi tidak ada filter berdasarkan nama atau tipe kiriman klien di sini.
   */
  @Post('broadcasts/attachments')
  @HttpCode(200)
  @RequirePermissions(USE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: BROADCAST_ATTACHMENT_MAX_BYTES, files: 1 } }),
  )
  uploadAttachment(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    if (!file) throw new BadRequestException('Pilih satu berkas');
    return this.broadcasts.uploadAttachment(user, file, requestMeta(req));
  }

  /** Hanya membaca file dan mengembalikan penerima; penyimpanan tetap lewat POST /broadcasts. */
  @Post('broadcasts/import-recipients')
  @HttpCode(200)
  @RequirePermissions(USE)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: RECIPIENT_FILE_MAX_BYTES, files: 1 },
      fileFilter: (_req, file, cb) => {
        const ok = RECIPIENT_FILE_PATTERN.test(file.originalname);
        cb(ok ? null : new BadRequestException('Hanya file CSV atau Excel (.xlsx)'), ok);
      },
    }),
  )
  importRecipients(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Pilih file CSV atau Excel');
    return readRecipientFile(file);
  }

  @Get('broadcasts/:id/export')
  @RequirePermissions(USE)
  async exportBroadcast(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const csv = await this.broadcasts.exportCsv(user, id, requestMeta(req));
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="laporan-kirim-terjadwal-${stamp}.csv"`,
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.send(csv);
  }

  @Get('broadcasts/:id')
  @RequirePermissions(USE)
  getBroadcast(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.broadcasts.detail(user, id);
  }

  @Post('broadcasts/:id/pause')
  @HttpCode(200)
  @RequirePermissions(USE)
  pauseBroadcast(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.broadcasts.pause(user, id, requestMeta(req));
  }

  @Post('broadcasts/:id/resume')
  @HttpCode(200)
  @RequirePermissions(USE)
  resumeBroadcast(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.broadcasts.resume(user, id, requestMeta(req));
  }

  @Post('broadcasts/:id/cancel')
  @HttpCode(200)
  @RequirePermissions(USE)
  cancelBroadcast(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
  ) {
    return this.broadcasts.cancel(user, id, requestMeta(req));
  }

  // ── Memulai chat ──

  @Get('sessions/:id/contacts')
  @RequirePermissions(USE)
  contacts(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(whatsappContactsQuerySchema))
    q: { search?: string; savedOnly: boolean },
  ) {
    return this.chats.contacts(user, id, q.search, q.savedOnly);
  }

  @Get('sessions/:id/contacts/export')
  @RequirePermissions(USE)
  async exportContacts(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const csv = await this.chats.exportContacts(user, id, requestMeta(req));
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kontak-whatsapp-${stamp}.csv"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(csv);
  }

  @Post('contact-history')
  @HttpCode(200)
  @RequirePermissions(USE)
  contactHistory(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(whatsappContactHistorySchema)) body: WhatsappContactHistoryInput,
  ) {
    return this.chats.contactHistory(user, body.phones);
  }

  @Post('sessions/:id/check-numbers')
  @HttpCode(200)
  @RequirePermissions(USE)
  checkNumbers(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(whatsappCheckNumbersSchema)) body: WhatsappCheckNumbersInput,
    @Req() req: Request,
  ) {
    return this.chats.checkNumbers(user, id, body.phones, requestMeta(req));
  }

  @Post('sessions/:id/chats')
  @HttpCode(200)
  @RequirePermissions(USE)
  startChat(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(whatsappStartChatSchema)) body: WhatsappStartChatInput,
    @Req() req: Request,
  ) {
    return this.chats.start(user, id, body, requestMeta(req));
  }

  // ── Chat ──

  @Get('chats')
  @RequirePermissions(USE)
  listChats(
    @CurrentUser() user: RequestUser,
    @Query(new ZodValidationPipe(whatsappChatsQuerySchema)) q: WhatsappChatsQuery,
  ) {
    return this.chats.list(user, q);
  }

  @Get('chats/:id')
  @RequirePermissions(USE)
  thread(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chats.thread(user, id);
  }

  /**
   * Berkas pesan: dipakai langsung oleh <img>/<video>/<audio>/tab baru di dashboard (cookie sesi ikut terkirim).
   * Gambar, video, suara, dan PDF tampil inline; selain itu, atau dengan `?download=1`, diunduh. Permintaan Range
   * dilayani karena Safari tidak memutar video tanpanya.
   */
  @Get('messages/:id/media')
  @RequirePermissions(USE)
  async media(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('download') download: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { mimetype, filename, data } = await this.chats.media(id);
    const inline = download !== '1' && isPreviewableMedia(mimetype);
    const ext = (BROADCAST_ATTACHMENT_TYPES as Record<string, { ext: string }>)[mimetype]?.ext;
    const name = filename ?? (ext ? `berkas.${ext}` : 'berkas');
    res.setHeader('Content-Type', mimetype);
    res.setHeader('Accept-Ranges', 'bytes');
    // Tipe dari isi berkas dan tidak boleh ditebak ulang browser; sandbox menutup skrip (penampil PDF Chrome tetap
    // jalan saat PDF dibuka di tab sendiri).
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    const encoded = encodeURIComponent(name).replace(
      /['()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encoded}`,
    );
    res.setHeader('Cache-Control', 'private, max-age=86400');
    // shortcut: seluruh berkas dibaca dari DB untuk tiap potongan; pindah ke object storage bila video sering diputar.
    const range = req.range(data.length);
    if (range === -1) {
      res.status(416).setHeader('Content-Range', `bytes */${data.length}`);
      return res.end();
    }
    if (Array.isArray(range) && range.type === 'bytes' && range.length === 1) {
      const { start, end } = range[0]!;
      res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${data.length}`);
      res.setHeader('Content-Length', String(end - start + 1));
      return res.end(data.subarray(start, end + 1));
    }
    res.setHeader('Content-Length', String(data.length));
    res.end(data);
  }

  @Post('chats/:id/read')
  @HttpCode(200)
  @RequirePermissions(USE)
  read(@CurrentUser() user: RequestUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.chats.markRead(user, id);
  }

  @Post('chats/:id/send')
  @HttpCode(200)
  @RequirePermissions(USE)
  send(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(whatsappSendSchema)) body: WhatsappSendInput,
    @Req() req: Request,
  ) {
    return this.chats.send(user, id, body, requestMeta(req));
  }

  /** Sama seperti send, ditambah satu berkas (multipart, field `file`). Tipe dan ukuran dicek dari isinya. */
  @Post('chats/:id/send-attachment')
  @HttpCode(200)
  @RequirePermissions(USE)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: BROADCAST_ATTACHMENT_MAX_BYTES, files: 1 } }),
  )
  sendAttachment(
    @CurrentUser() user: RequestUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(whatsappSendAttachmentSchema)) body: WhatsappSendInput,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    if (!file) throw new BadRequestException('Pilih satu berkas');
    return this.chats.sendAttachment(user, id, body, file, requestMeta(req));
  }

  // ── Nomor yang menolak dihubungi ──

  @Get('opt-outs')
  @RequirePermissions(USE)
  optOuts(@CurrentUser() user: RequestUser) {
    return this.dnc.whatsappOptOuts(user);
  }

  @Post('opt-outs/remove')
  @HttpCode(200)
  @RequirePermissions(PERMISSIONS.DNC_MANAGE)
  removeOptOuts(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(whatsappOptOutRemoveSchema)) body: WhatsappOptOutRemoveInput,
    @Req() req: Request,
  ) {
    return this.dnc.removeWhatsappOptOuts(user, body.ids, requestMeta(req));
  }

  // ── Super Admin ──

  @Get('admin/sessions')
  @RequirePermissions(USE)
  adminList(@CurrentUser() user: RequestUser) {
    return this.sessions.adminList(user);
  }

  @Post('admin/sessions/:sessionId/stop')
  @HttpCode(200)
  @RequirePermissions(USE)
  async adminStop(
    @CurrentUser() user: RequestUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: Request,
  ) {
    await this.sessions.adminStop(user, sessionId, requestMeta(req));
    return { ok: true };
  }

  @Post('admin/sessions/:sessionId/logout')
  @HttpCode(200)
  @RequirePermissions(USE)
  async adminLogout(
    @CurrentUser() user: RequestUser,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
    @Req() req: Request,
  ) {
    await this.sessions.adminLogout(user, sessionId, requestMeta(req));
    return { ok: true };
  }
}

/** Webhook dari WAHA: publik, tanpa CSRF, diverifikasi dengan HMAC-SHA512 per sesi. */
@Controller('webhooks/waha')
export class WahaWebhookController {
  constructor(private readonly ingest: WhatsappIngestService) {}

  @Public()
  @SkipCsrf()
  @SkipThrottle()
  @Post(':sessionKey')
  @HttpCode(200)
  receive(
    @Param('sessionKey') sessionKey: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Headers('x-webhook-hmac') signature?: string,
  ) {
    return this.ingest.handle(sessionKey, req.rawBody, signature);
  }
}

@Module({
  imports: [LeadsModule],
  controllers: [WhatsappController, WahaWebhookController],
  providers: [
    { provide: WAHA_GATEWAY, useFactory: createWahaGateway },
    WhatsappSessionService,
    WhatsappChatService,
    WhatsappIngestService,
    WhatsappHistoryService,
    WhatsappBroadcastService,
    WhatsappMonitorService,
  ],
  exports: [WhatsappMonitorService],
})
export class WhatsappModule {}
