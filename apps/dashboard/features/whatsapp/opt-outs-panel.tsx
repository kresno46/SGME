'use client';

import type { WhatsappOptOutDto } from '@smge/types';
import { EmptyState, TableSkeleton } from '@/components/common';
import {
  Badge,
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/primitives';
import { formatDateTime } from '@/lib/utils';
import { useOptOuts } from './api';

const KIND: Record<WhatsappOptOutDto['kind'], { label: string; variant: 'secondary' | 'outline' }> =
  {
    decline: { label: 'Membalas 2', variant: 'secondary' },
    stop: { label: 'Mengetik stop', variant: 'secondary' },
    unknown: { label: 'Meminta berhenti', variant: 'outline' },
  };

/** "3 hari", "5 jam", "12 menit": sudah berapa lama nomor itu tidak dihubungi. */
function elapsed(iso: string) {
  const minutes = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (minutes < 60) return `${minutes} menit`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} jam`;
  return `${Math.floor(minutes / 1440)} hari`;
}

/** Nomor yang menolak dihubungi lewat WhatsApp. Larangannya tidak punya batas waktu. */
export function OptOutsPanel() {
  const q = useOptOuts();
  const rows = q.data ?? [];

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Nomor yang membalas 2 atau mengetik stop. Mereka tidak akan dikirimi pesan terjadwal maupun
        chat baru dari nomor mana pun. Larangan ini berlaku selamanya sampai dicabut di menu
        Prospek, tab Larangan kontak.
      </p>
      {q.isLoading ? (
        <TableSkeleton rows={4} cols={5} />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            title="Belum ada yang menolak"
            description="Nomor yang membalas 2 atau mengetik stop akan muncul di sini."
          />
        </Card>
      ) : (
        <Card className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nomor</TableHead>
                <TableHead>Cara menolak</TableHead>
                <TableHead>Sejak</TableHead>
                <TableHead>Sudah tidak dihubungi</TableHead>
                <TableHead>Sampai</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <p className="font-medium">{r.name ?? `+${r.phone}`}</p>
                    {r.name && <p className="text-xs text-muted-foreground">+{r.phone}</p>}
                  </TableCell>
                  <TableCell>
                    <Badge variant={KIND[r.kind].variant}>{KIND[r.kind].label}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {formatDateTime(r.since)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm tabular-nums">
                    {elapsed(r.since)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">Selamanya</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
