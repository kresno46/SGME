'use client';

import { PERMISSIONS } from '@smge/shared';
import type { WhatsappOptOutDto } from '@smge/types';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ConfirmDialog, EmptyState, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Badge,
  Card,
  Checkbox,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/primitives';
import { useAuth } from '@/hooks/use-auth';
import { formatDateTime } from '@/lib/utils';
import { useOptOuts, useRemoveOptOuts } from './api';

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

/** Nomor yang menolak dihubungi lewat WhatsApp. Larangannya tidak punya batas waktu; pemilik dnc:manage bisa mencabutnya. */
export function OptOutsPanel() {
  const { can } = useAuth();
  const canRemove = can(PERMISSIONS.DNC_MANAGE);
  const q = useOptOuts();
  const remove = useRemoveOptOuts();
  const rows = q.data ?? [];
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  // Pilihan yang barisnya sudah hilang (dihapus, atau daftar dimuat ulang) tidak ikut terhitung.
  const ids = rows.filter((r) => selected.has(r.id)).map((r) => r.id);
  const allSelected = rows.length > 0 && ids.length === rows.length;

  const toggle = (id: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Nomor yang membalas 2 atau mengetik stop. Mereka tidak akan dikirimi pesan terjadwal maupun
        chat baru dari nomor mana pun. Larangan ini berlaku selamanya sampai dicabut di menu
        Prospek, tab Larangan kontak.
        {canRemove &&
          ' Pilih nomor lalu hapus dari daftar bila pemiliknya sudah setuju dihubungi lagi.'}
      </p>
      {canRemove && ids.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/40 px-3 py-2">
          <span className="text-sm">{ids.length} nomor dipilih</span>
          <Button variant="destructive" size="sm" onClick={() => setConfirming(true)}>
            <Trash2 />
            Hapus dari daftar
          </Button>
        </div>
      )}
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
                {canRemove && (
                  <TableHead className="w-10">
                    <Checkbox
                      aria-label="Pilih semua"
                      checked={allSelected}
                      onChange={(e) =>
                        setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())
                      }
                    />
                  </TableHead>
                )}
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
                  {canRemove && (
                    <TableCell>
                      <Checkbox
                        aria-label={`Pilih ${r.name ?? `+${r.phone}`}`}
                        checked={selected.has(r.id)}
                        onChange={(e) => toggle(r.id, e.target.checked)}
                      />
                    </TableCell>
                  )}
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
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        destructive
        title={`Hapus ${ids.length} nomor dari daftar?`}
        description="Hanya lakukan bila pemilik nomor sudah setuju dihubungi lagi. Nomor yang dihapus bisa menerima pesan terjadwal dan chat baru. Status prospek terkait tidak berubah otomatis."
        confirmLabel="Hapus"
        onConfirm={async () => {
          const { removed } = await remove.mutateAsync(ids);
          setSelected(new Set());
          toast.success(`${removed} nomor dihapus dari daftar`);
        }}
      />
    </div>
  );
}
