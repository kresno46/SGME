import { BROADCAST_ATTACHMENT_TYPES } from '@smge/shared';

const AUDIO = /\.(mp3|m4a|ogg|opus|wav)$/i;
const VIDEO = /\.(mp4|mov)$/i;
const DOCUMENT = /\.(pdf|docx?|xlsx?|pptx?|zip)$/i;

export const ATTACHMENT_ACCEPT =
  'image/*,.mp4,.mov,.mp3,.m4a,.ogg,.opus,.wav,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip';

export const isAudioAttachment = (name: string) => AUDIO.test(name);

export const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const MB = 1024 * 1024;
const IMAGE_MAX_BYTES = BROADCAST_ATTACHMENT_TYPES['image/jpeg']!.maxBytes;
const MEDIA_MAX_BYTES = 16 * MB;
const DOCUMENT_MAX_BYTES = 10 * MB;
const IMAGE_MAX_SIDE = 2560;

/**
 * Gambar selain JPEG (PNG, WebP, GIF, dll. yang bisa dibaca browser) diubah ke JPEG di sini, karena WAHA tidak
 * mengonversi dan server hanya menerima JPEG. Transparansi jadi latar putih; GIF animasi hanya bingkai pertama.
 * Hasil harus muat di batas JPEG: kualitas diturunkan bertahap, sisi terpanjang dibatasi IMAGE_MAX_SIDE.
 */
async function imageToJpeg(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('Gambar ini tidak bisa dibaca browser. Coba JPEG atau PNG.');
  }
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak bisa mengonversi gambar ini.');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.9, 0.8, 0.7, 0.6]) {
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, 'image/jpeg', quality),
    );
    if (blob && blob.size <= IMAGE_MAX_BYTES)
      return new File([blob], `${file.name.replace(/\.[^.]*$/, '') || 'gambar'}.jpg`, {
        type: 'image/jpeg',
      });
  }
  throw new Error(`Gambar masih lebih dari ${formatSize(IMAGE_MAX_BYTES)} setelah dikonversi.`);
}

/** Memeriksa jenis dan ukuran berkas pilihan, lalu mengembalikan berkas yang siap diunggah. */
export async function prepareAttachment(file: File): Promise<File> {
  const isJpeg = file.type === 'image/jpeg';
  const media = AUDIO.test(file.name) || VIDEO.test(file.name);
  const asIs = isJpeg || media || DOCUMENT.test(file.name);
  if (!asIs && !file.type.startsWith('image/')) throw new Error('Jenis berkas ini belum didukung.');
  // Gambar selain JPEG boleh sampai 10 MB sebelum konversi; hasil JPEG tetap dibatasi 5 MB.
  const limit = media ? MEDIA_MAX_BYTES : isJpeg ? IMAGE_MAX_BYTES : DOCUMENT_MAX_BYTES;
  if (file.size > limit)
    throw new Error(
      'Berkas terlalu besar. Video dan audio maks. 16 MB, dokumen maks. 10 MB, gambar maks. 5 MB (selain JPEG maks. 10 MB).',
    );
  return asIs ? file : imageToJpeg(file);
}
