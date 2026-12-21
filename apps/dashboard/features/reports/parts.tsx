'use client';

import type { ReportChatRef } from '@smge/types';
import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

export const minutes = (m: number | null) =>
  m === null
    ? 'Tidak ada balasan'
    : m < 60
      ? `${m} menit`
      : `${Math.floor(m / 60)} jam ${m % 60} menit`;

/** Tabel jadi kartu di layar sempit: tiap baris satu kartu, tiap sel diberi label dari `data-label`. */
export const STACK = {
  body: 'max-sm:block',
  head: 'max-sm:hidden',
  row: 'max-sm:mb-3 max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:gap-y-3 max-sm:rounded-lg max-sm:border! max-sm:p-3',
  title: 'max-sm:col-span-2 max-sm:block max-sm:p-0',
  cell: 'max-sm:block max-sm:p-0 max-sm:before:mb-0.5 max-sm:before:block max-sm:before:text-xs max-sm:before:font-normal max-sm:before:text-muted-foreground max-sm:before:content-[attr(data-label)]',
} as const;

/** Bagian yang dilipat harus terbuka saat dicetak, supaya PDF tidak kehilangan isinya. */
export function useOpenForPrint(open: (v: boolean) => void) {
  useEffect(() => {
    const on = () => flushSync(() => open(true));
    window.addEventListener('beforeprint', on);
    return () => window.removeEventListener('beforeprint', on);
  }, [open]);
}

/** Bagian rinci yang tertutup sampai dibuka; `summary` menampilkan intinya tanpa perlu membuka. Isinya baru dibuat saat terbuka. */
export function Fold({
  title,
  summary,
  children,
}: {
  title: string;
  summary?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useOpenForPrint(setOpen);
  return (
    <Card>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="group">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-6 py-4 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden
            className="size-4 shrink-0 transition-transform group-open:rotate-90 print:hidden"
          />
          <span className="font-semibold leading-none">{title}</span>
          {summary && <span className="text-sm text-muted-foreground">{summary}</span>}
        </summary>
        {open && <div className="px-6 pb-6">{children}</div>}
      </details>
    </Card>
  );
}

export function ChatLink({ chat }: { chat: ReportChatRef }) {
  if (!chat.openable)
    return (
      <span className="font-medium">
        {chat.contact} <span className="font-normal text-muted-foreground">(arsip)</span>
      </span>
    );
  return (
    <Link
      href={`/whatsapp?tab=chat&chat=${chat.chatId}`}
      className="rounded-sm font-medium text-brand-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
    >
      {chat.contact}
      <ChevronRight aria-hidden className="ml-0.5 inline size-3.5 align-[-2px] print:hidden" />
    </Link>
  );
}

/** `ai` memberi penanda pada bagian yang ditulis atau dibaca AI, dan bingkai putus-putus supaya beda dari angka hitungan kode. */
export function Section({
  title,
  ai,
  id,
  children,
}: {
  title: string;
  ai?: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <Card id={id} className={cn('scroll-mt-20', ai && 'border-dashed border-primary/60')}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {title}
          {ai && <Badge>{ai}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Judul kelompok bagian: menjelaskan dari mana angka atau teks di bawahnya berasal. */
export function GroupHeading({ title, note }: { title: string; note: string }) {
  return (
    <div className="pt-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{note}</p>
    </div>
  );
}
