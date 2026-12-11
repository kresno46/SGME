'use client';

import type { WhatsappContactHistoryDto } from '@smge/types';
import { useDebounce } from '@/hooks/use-debounce';
import { formatRelative } from '@/lib/utils';
import { useContactHistory } from './api';

export type ContactedHit = WhatsappContactHistoryDto['items'][number];

/** Kalimat lengkap: siapa yang pernah menghubungi dan kapan terakhir. Staf lain hanya dihitung, tidak disebut namanya. */
export function contactedText(h: ContactedHit) {
  const who =
    h.others > 0
      ? h.byMe
        ? `Pernah dihubungi Anda dan ${h.others} staf lain`
        : `Pernah dihubungi ${h.others} staf lain`
      : 'Pernah Anda hubungi';
  return `${who}, terakhir ${formatRelative(h.lastAt)}`;
}

/** Penanda kecil di samping nomor; kalimat lengkapnya ada di `title`. Hanya pemberitahuan, bukan larangan. */
export function ContactedMark({ hit }: { hit?: ContactedHit }) {
  if (!hit) return null;
  return (
    <span
      className="inline-block rounded bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium"
      title={contactedText(hit)}
    >
      Pernah dihubungi
    </span>
  );
}

/** Ringkasan untuk daftar penerima: berapa nomor yang sudah pernah dihubungi, dengan daftar yang bisa dibuka. */
export function ContactedNotice({ phones }: { phones: string[] }) {
  // Daftar berubah tiap ketukan saat mengetik; tunggu sebentar sebelum bertanya ke server.
  const key = useDebounce(phones.join(','), 500);
  const history = useContactHistory(key ? key.split(',') : []);
  const hits = phones.map((p) => history.data?.get(p)).filter((h): h is ContactedHit => !!h);
  if (hits.length === 0) return null;
  const byOthers = hits.filter((h) => h.others > 0).length;
  return (
    <div className="rounded-md border border-warning/50 bg-warning/10 p-2.5 text-xs">
      <p>
        {hits.length} dari {phones.length} nomor sudah pernah dihubungi
        {byOthers > 0 ? ` (${byOthers} oleh staf lain)` : ''}. Tetap boleh dikirim; ini hanya
        pemberitahuan.
      </p>
      <details className="mt-1">
        <summary className="cursor-pointer underline">Lihat nomornya</summary>
        <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto">
          {hits.slice(0, 100).map((h) => (
            <li key={h.phone}>
              +{h.phone} · {contactedText(h)}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
