import { BadRequestException } from '@nestjs/common';
import {
  BROADCAST_ATTACHMENT_TYPES,
  detectAttachmentMime,
  type BroadcastAttachmentMime,
} from '@smge/shared';

/** Tipe dikenali dari isi berkas, lalu batas ukuran tipe itu diterapkan. */
export function checkAttachment(data: Buffer, filename: string): BroadcastAttachmentMime {
  const mime = detectAttachmentMime(data, filename);
  if (!mime)
    throw new BadRequestException(
      'Jenis berkas tidak didukung. Yang bisa: gambar JPEG, video MP4/MOV, audio, PDF, Word, Excel, PowerPoint, atau ZIP.',
    );
  const rule = BROADCAST_ATTACHMENT_TYPES[mime]!;
  if (data.length > rule.maxBytes)
    throw new BadRequestException(
      `${rule.label} maksimal ${Math.round(rule.maxBytes / 1024 / 1024)} MB.`,
    );
  return mime;
}

/**
 * Nama berkas yang aman ditampilkan, disimpan, dan dikirim: tanpa path, tanpa karakter kontrol atau simbol aneh, dan
 * dengan ekstensi yang sesuai isi file (nama dari klien tidak dipercaya). Multer membaca nama sebagai latin1, jadi
 * nama UTF-8 dikembalikan dulu.
 */
export function cleanFilename(original: string, mime: BroadcastAttachmentMime): string {
  const utf8 = Buffer.from(original, 'latin1').toString('utf8');
  const decoded = utf8.includes('�') ? original : utf8;
  const ext = BROADCAST_ATTACHMENT_TYPES[mime]!.ext;
  const base = decoded
    .replace(/^.*[\\/]/, '')
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .replace(/[^\p{L}\p{N}._ -]+/gu, '_')
    .trim()
    .slice(0, 80);
  return `${base || 'lampiran'}.${ext}`;
}
