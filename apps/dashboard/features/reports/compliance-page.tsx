'use client';

import { CONTACT_CHANNEL_LABELS, type ContactChannel } from '@smge/shared';
import type { ComplianceReportDto } from '@smge/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Ban, MailQuestion, ShieldCheck, UserX } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, PageHeader, StatCard } from '@/components/common';
import { Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { formatNumber } from '@/lib/utils';
import { Drill } from './drill';
import { lastDays, rangeError, ReportFilters, type Filters } from './filters';
import { ChatLink, Section } from './parts';
import { ReportingNav } from './reporting-nav';

const MAX_DAYS = 92;
const drill = (
  filters: Filters,
  metric: string,
  value: number,
  label: string,
  className?: string,
) => (
  <Drill
    className={className}
    path="/reports/compliance/detail"
    query={{ ...filters, metric }}
    value={value}
    label={label}
  />
);
const when = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(iso));
const shown = (list: { total: number; items: unknown[] }) =>
  list.total > list.items.length && (
    <p className="mt-3 text-xs text-muted-foreground">
      Ditampilkan {list.items.length} yang terbaru dari {formatNumber(list.total)}.
    </p>
  );

export function CompliancePage() {
  const [filters, setFilters] = useState<Filters>(() => lastDays(30));
  const q = useQuery({
    queryKey: ['reports', 'compliance', filters],
    queryFn: () => api.get<ComplianceReportDto>('/reports/compliance', { ...filters }),
    enabled: !rangeError(filters, MAX_DAYS),
    placeholderData: keepPreviousData,
  });
  const r = q.data;
  const loading = q.isPending;

  return (
    <>
      <PageHeader
        title="Reporting"
        description="Daftar larangan kontak, pesan yang perlu dicek, dan izin prospek. Dihitung dari data, tanpa AI."
      />
      <ReportingNav />

      <ReportFilters value={filters} onChange={setFilters} maxDays={MAX_DAYS} />
      {filters.staffId && (
        <p className="mb-4 text-xs text-muted-foreground">
          Daftar larangan berlaku untuk semua staf, jadi dua angka daftar larangan tidak ikut
          tersaring.
        </p>
      )}

      {q.isError ? (
        <EmptyState title="Gagal memuat aturan & izin" description={q.error.message} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Daftar larangan aktif"
              icon={Ban}
              loading={loading}
              value={drill(
                filters,
                'dncActive',
                r?.dnc.active.reduce((n, c) => n + c.count, 0) ?? 0,
                'Daftar larangan aktif',
              )}
              hint={
                r &&
                (r.dnc.active.length
                  ? r.dnc.active
                      .map(
                        (c) =>
                          `${CONTACT_CHANNEL_LABELS[c.channel as ContactChannel] ?? c.channel} ${formatNumber(c.count)}`,
                      )
                      .join(', ')
                  : 'Belum ada entri')
              }
            />
            <StatCard
              label="Masuk daftar periode ini"
              icon={UserX}
              loading={loading}
              value={drill(filters, 'dncAdded', r?.dnc.added ?? 0, 'Masuk daftar periode ini')}
              hint={r && `${formatNumber(r.dnc.addedByOptOut)} karena pelanggan minta berhenti`}
            />
            <StatCard
              label="Kiriman dicegah"
              icon={ShieldCheck}
              loading={loading}
              value={drill(filters, 'blocked', r?.blockedSends ?? 0, 'Kiriman dicegah')}
              hint="Penerima kirim terjadwal yang dilewati karena daftar larangan"
            />
            <StatCard
              label="DM belum terverifikasi"
              icon={MailQuestion}
              loading={loading}
              value={drill(
                filters,
                'unverified',
                r?.unverifiedDm.count ?? 0,
                'DM belum terverifikasi',
              )}
              hint={
                r &&
                (r.unverifiedDm.oldestAt
                  ? `Paling lama sejak ${when(r.unverifiedDm.oldestAt)}`
                  : 'Tidak ada yang menunggu dicek')
              }
            />
          </div>

          {loading && <Skeleton className="mt-4 h-48 w-full" />}
          {r && (
            <div className="mt-4 grid grid-cols-1 gap-4">
              <Section
                title={`Pesan ke nomor di daftar larangan (${formatNumber(r.afterDnc.total)})`}
              >
                {r.afterDnc.items.length ? (
                  <>
                    <ul className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                      {r.afterDnc.items.map((m, i) => (
                        <li key={`${m.chatId}-${m.sentAt}-${i}`}>
                          <ChatLink chat={m} />
                          <span className="block text-muted-foreground">
                            {m.broadcast ? 'Kirim terjadwal' : m.staffName}, {when(m.sentAt)}
                          </span>
                          <span className="block text-muted-foreground">
                            Masuk daftar sejak {when(m.listedAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {shown(r.afterDnc)}
                    <p className="mt-3 max-w-prose text-xs text-muted-foreground">
                      Belum tentu pelanggaran, misalnya staf menjawab pelanggan yang menghubungi
                      lagi. Buka chatnya untuk memastikan.
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Tidak ada pesan WhatsApp ke nomor yang sudah masuk daftar larangan pada periode
                    ini.
                  </p>
                )}
              </Section>

              <Section title={`Klaim terlarang di pesan staf (${formatNumber(r.claims.total)})`}>
                {r.claims.items.length ? (
                  <>
                    <ul className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                      {r.claims.items.map((m, i) => (
                        <li key={`${m.chatId}-${m.sentAt}-${i}`} className="min-w-0">
                          <ChatLink chat={m} />
                          <span className="block text-muted-foreground">
                            {m.staffName}, {when(m.sentAt)}
                          </span>
                          <span className="block text-destructive">{m.label}</span>
                          <span className="block break-words">“{m.quote}”</span>
                        </li>
                      ))}
                    </ul>
                    {shown(r.claims)}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Tidak ada pesan WhatsApp staf yang cocok dengan pola klaim terlarang pada
                    periode ini.
                  </p>
                )}
                <p className="mt-3 max-w-prose text-xs text-muted-foreground">
                  Dicari dengan pola kata, misalnya janji profit. Gambar, pesan suara, dan kalimat
                  di luar pola tidak terdeteksi.
                </p>
              </Section>

              <Consent consent={r.consent} filters={filters} />
            </div>
          )}
        </>
      )}
    </>
  );
}

function Consent({
  consent,
  filters,
}: {
  consent: ComplianceReportDto['consent'];
  filters: Filters;
}) {
  const without = consent.leads - consent.granted;
  return (
    <Section title="Izin kontak prospek">
      {consent.leads ? (
        <>
          <p className="text-sm">
            <span className="font-semibold tabular-nums">{formatNumber(consent.granted)}</span> dari{' '}
            <span className="tabular-nums">{formatNumber(consent.leads)}</span> prospek punya
            catatan izin yang masih berlaku.{' '}
            {drill(
              filters,
              'noConsent',
              without,
              'Prospek tanpa catatan izin',
              'justify-center sm:justify-start',
            )}{' '}
            belum punya.
          </p>
          <div aria-hidden className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${(consent.granted / consent.leads) * 100}%` }}
            />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Kondisi saat ini, tidak mengikuti pilihan periode di atas.
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Belum ada prospek.</p>
      )}
    </Section>
  );
}
