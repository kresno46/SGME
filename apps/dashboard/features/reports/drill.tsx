'use client';

import type { ReportDrillDto } from '@smge/types';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/overlays';
import { Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { cn, formatDateTime, formatNumber } from '@/lib/utils';

type Query = Record<string, string | boolean | undefined>;

/**
 * Angka laporan yang bisa diklik untuk melihat daftar di baliknya. `query` harus sama dengan filter yang dipakai
 * menghitung angkanya. Nol tidak bisa diklik.
 */
export function Drill({
  value,
  label,
  path,
  query,
  className,
}: {
  value: number;
  label: string;
  path: string;
  query: Query;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const text = formatNumber(value);
  if (!value) return <>{text}</>;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={`${text}, lihat daftar: ${label}`}
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex min-h-11 min-w-11 items-center rounded-sm underline decoration-muted-foreground/60 decoration-dotted decoration-1 underline-offset-4 transition-colors hover:text-brand-text hover:decoration-current focus-visible:outline-2 focus-visible:outline-ring sm:min-h-0 sm:min-w-0 print:no-underline',
          className,
        )}
      >
        {text}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && <DrillContent label={label} path={path} query={query} />}
      </Dialog>
    </>
  );
}

function DrillContent({ label, path, query }: { label: string; path: string; query: Query }) {
  const q = useQuery({
    queryKey: ['reports', 'drill', path, query],
    queryFn: () => api.get<ReportDrillDto>(path, query),
  });
  const d = q.data;
  return (
    <DialogContent className="max-w-xl">
      <DialogHeader className="pr-8">
        <DialogTitle className="leading-snug">{label}</DialogTitle>
        <DialogDescription>
          {!d
            ? q.isError
              ? 'Daftar belum termuat.'
              : 'Memuat daftar.'
            : d.total > d.items.length
              ? `Ditampilkan ${formatNumber(d.items.length)} dari ${formatNumber(d.total)}.`
              : `${formatNumber(d.total)} baris.`}
        </DialogDescription>
      </DialogHeader>
      {q.isError ? (
        <div role="alert" className="space-y-3 text-sm">
          <p className="text-destructive">{q.error.message}</p>
          <Button variant="outline" className="min-h-11 sm:min-h-9" onClick={() => q.refetch()}>
            Coba lagi
          </Button>
        </div>
      ) : !d ? (
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : !d.items.length ? (
        <p className="text-sm text-muted-foreground">
          Tidak ada baris. Datanya mungkin berubah sejak halaman dimuat.
        </p>
      ) : (
        <ul className="divide-y text-sm">
          {d.items.map((item) => {
            const body = (
              <>
                <span
                  className={cn(
                    'block font-medium [overflow-wrap:anywhere]',
                    item.href && 'text-brand-text',
                  )}
                >
                  {item.title}
                </span>
                {item.detail && (
                  <span className="block text-muted-foreground [overflow-wrap:anywhere]">
                    {item.detail}
                  </span>
                )}
                {item.at && (
                  <span className="block text-xs text-muted-foreground">
                    {item.atLabel} {formatDateTime(item.at)}
                  </span>
                )}
              </>
            );
            return (
              <li key={item.id}>
                {item.href ? (
                  <Link
                    href={item.href}
                    className="block min-h-11 rounded-md px-2 py-2.5 transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {body}
                  </Link>
                ) : (
                  <div className="px-2 py-2.5">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </DialogContent>
  );
}
