'use client';

import type { ReportCostSum } from '@smge/types';
import { Receipt } from 'lucide-react';
import Link from 'next/link';
import { EmptyState, PageHeader } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Card,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/primitives';
import { formatUsd } from '@/features/ai/ai-common';
import { formatNumber } from '@/lib/utils';
import { useReportCosts } from './api';
import { errorText, periodLabel, STATUS_LABELS } from './reports-page';

/** Biaya $0 karena harga kosong bukan berarti gratis, jadi tidak ditampilkan sebagai angka. */
function Cost({ sum }: { sum: ReportCostSum }) {
  const notes = [
    sum.estimated && 'perkiraan dari harga sekarang',
    sum.unpriced && sum.costUsd > 0 && 'belum termasuk model tanpa harga',
    sum.simulated && 'ada simulasi (gratis)',
    sum.calls === 0 && 'tanpa AI',
  ].filter(Boolean);
  return (
    <>
      <span className="tabular-nums">
        {sum.unpriced && sum.costUsd === 0 ? 'Belum bisa dihitung' : formatUsd(sum.costUsd)}
      </span>
      {notes.length > 0 && (
        <span className="block text-xs font-normal text-muted-foreground">{notes.join(', ')}</span>
      )}
    </>
  );
}

export function ReportCostsPage() {
  const costs = useReportCosts();
  const c = costs.data;

  return (
    <>
      <PageHeader
        title="Biaya laporan"
        description="Biaya pemakaian AI untuk menyusun laporan. Angka-angka laporan dihitung sendiri dan tidak berbiaya."
        actions={
          <Button asChild variant="outline" className="min-h-11 sm:min-h-9">
            <Link href="/reports">Kembali ke Reporting</Link>
          </Button>
        }
      />
      {costs.isLoading ? (
        <Skeleton className="h-48 w-full" />
      ) : costs.isError || !c ? (
        <p role="alert" className="text-sm text-destructive">
          {errorText(costs.error)}
        </p>
      ) : (
        <div className="space-y-4">
          {c.model && !c.priceConfigured && (
            <p role="status" className="rounded-md border border-destructive/50 p-3 text-sm">
              Harga model {c.model} belum diisi, jadi biaya belum tercatat dan batas biaya bulanan
              tidak berlaku.{' '}
              <Link href="/ai-sales?tab=settings" className="font-medium underline">
                Isi harga di pengaturan AI
              </Link>
              .
            </p>
          )}

          <Card className="p-5">
            <dl className="grid gap-5 sm:grid-cols-2">
              {(
                [
                  ['Bulan ini', c.thisMonth],
                  ['Sejak awal', c.allTime],
                ] as const
              ).map(([label, sum]) => (
                <div key={label}>
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-2xl font-semibold">
                    <Cost sum={sum} />
                  </dd>
                  <dd className="mt-1 text-xs tabular-nums text-muted-foreground">
                    {formatNumber(sum.chats)} chat dianalisis,{' '}
                    {formatNumber(sum.promptTokens + sum.completionTokens)} token
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card>
            {!c.reports.length ? (
              <EmptyState
                icon={Receipt}
                title="Belum ada laporan"
                description="Biaya muncul setelah laporan pertama dibuat."
              />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Laporan</TableHead>
                      <TableHead>Biaya</TableHead>
                      <TableHead>Chat dianalisis</TableHead>
                      <TableHead>Token masuk</TableHead>
                      <TableHead>Token keluar</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {c.reports.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="min-w-40">
                          <span className="font-medium">{periodLabel(r)}</span>
                          <span className="block text-xs text-muted-foreground">
                            {r.weekly ? 'mingguan' : 'manual'}, {STATUS_LABELS[r.status]}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Cost sum={r} />
                        </TableCell>
                        <TableCell className="tabular-nums">{formatNumber(r.chats)}</TableCell>
                        <TableCell className="tabular-nums">
                          {formatNumber(r.promptTokens)}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {formatNumber(r.completionTokens)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Card>
          <p className="max-w-prose text-xs text-muted-foreground">
            Laporan hanya membayar chat yang punya pesan baru sejak analisis sebelumnya, jadi
            membuat ulang periode yang sama biasanya lebih murah. Tagihan resmi tetap yang ada di
            akun penyedia AI.
          </p>
        </div>
      )}
    </>
  );
}
