'use client';

import { CHAT_OBJECTION_LABELS, CHAT_STAGE_LABELS, reportCreateSchema } from '@smge/shared';
import type {
  ReportChatRef,
  ReportDetailDto,
  ReportDto,
  ReportMetrics,
  ReportTotals,
} from '@smge/types';
import { FileText, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { EmptyState, PageHeader } from '@/components/common';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Label,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/primitives';
import { ApiError } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import {
  useCreateReport,
  useReport,
  useReports,
  useReportSettings,
  useSaveReportSettings,
} from './api';

const DAY = 86_400_000;
const WIB = 'Asia/Jakarta';
const dateLabel = (d: Date) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: WIB }).format(d);
export const periodLabel = (r: Pick<ReportDto, 'periodStart' | 'periodEnd'>) =>
  `${dateLabel(new Date(r.periodStart))} – ${dateLabel(new Date(Date.parse(r.periodEnd) - 1))}`;
export const STATUS_LABELS = {
  PENDING: 'menunggu',
  RUNNING: 'sedang disusun',
  DONE: 'selesai',
  FAILED: 'gagal',
} as const;

/** Senin–Minggu minggu lalu menurut WIB, sebagai 'YYYY-MM-DD'. */
function lastWeek() {
  const today = Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: WIB }).format(new Date()));
  const monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(monday - 7 * DAY), to: iso(monday - DAY) };
}

const minutes = (m: number | null) =>
  m === null
    ? 'Tidak ada balasan'
    : m < 60
      ? `${m} menit`
      : `${Math.floor(m / 60)} jam ${m % 60} menit`;

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Gagal. Coba lagi.');

function ChatLink({ chat }: { chat: ReportChatRef }) {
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
    </Link>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Generator() {
  const [range, setRange] = useState(lastWeek);
  const create = useCreateReport();
  const settings = useReportSettings();
  const save = useSaveReportSettings();
  const parsed = reportCreateSchema.safeParse(range);

  return (
    <Card className="space-y-4 p-5">
      <form
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (!parsed.success) return;
          create.mutate(parsed.data, {
            onSuccess: () => toast.success('Laporan sedang disusun.'),
            onError: (err) => toast.error(errorText(err)),
          });
        }}
      >
        {(['from', 'to'] as const).map((key) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`report-${key}`}>{key === 'from' ? 'Dari' : 'Sampai'}</Label>
            <Input
              id={`report-${key}`}
              type="date"
              value={range[key]}
              onChange={(e) => setRange({ ...range, [key]: e.target.value })}
              className="min-h-11 sm:min-h-9"
            />
          </div>
        ))}
        <Button
          type="submit"
          disabled={!parsed.success || create.isPending}
          className="min-h-11 sm:min-h-9"
        >
          {create.isPending && <Loader2 className="animate-spin" />}
          Buat laporan
        </Button>
      </form>
      {!parsed.success && (
        <p role="alert" className="text-sm text-destructive">
          {parsed.error.issues[0]?.message}
        </p>
      )}
      <div className="border-t pt-4">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm">
          <Checkbox
            className="mt-0.5"
            // Langsung berubah saat diklik; kembali bila server menolak.
            checked={save.isPending ? save.variables : (settings.data?.aiChatAnalysis ?? false)}
            disabled={!settings.data || save.isPending}
            onChange={(e) =>
              save.mutate(e.target.checked, { onError: (err) => toast.error(errorText(err)) })
            }
          />
          <span>
            <span className="font-medium">AI membaca isi chat dan menulis ringkasan</span>
            <span className="mt-0.5 block text-muted-foreground">
              Isi percakapan dikirim ke penyedia AI. Nama kontak, nomor, dan email disensor, tetapi
              nama yang ditulis di dalam pesan bisa ikut terkirim. Bila mati, laporan hanya berisi
              angka.
            </span>
            {settings.data && !settings.data.aiReady && (
              <span className="mt-1 block text-destructive">
                AI belum dikonfigurasi di server (OPENAI_API_KEY).
              </span>
            )}
          </span>
        </label>
      </div>
    </Card>
  );
}

const NUMBERS: Array<[keyof ReportTotals, string]> = [
  ['activeChats', 'Chat aktif'],
  ['newChats', 'Chat baru'],
  ['inbound', 'Pesan masuk'],
  ['outbound', 'Pesan keluar'],
  ['unanswered', 'Belum dibalas lebih dari 24 jam'],
  ['medianReplyMinutes', 'Median waktu balas'],
];

const stageLabel = (stage: string) => CHAT_STAGE_LABELS[stage as keyof typeof CHAT_STAGE_LABELS];

function Funnel({ funnel }: { funnel: NonNullable<ReportMetrics['funnel']> }) {
  const base = funnel.stages[0]?.reached ?? 0;
  return (
    <Section title="Corong pelanggan">
      <ol className="space-y-3 text-sm">
        {funnel.stages.map((s, i) => {
          const before = funnel.stages[i - 1]?.reached;
          return (
            <li key={s.stage}>
              <div className="mb-1 flex flex-wrap justify-between gap-x-3">
                <span className="font-medium">{stageLabel(s.stage)}</span>
                <span className="tabular-nums">
                  {s.reached} orang
                  {before ? ` (${Math.round((s.reached / before) * 100)}% naik)` : ''}
                </span>
              </div>
              <div aria-hidden className="h-2 rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${base ? (s.reached / base) * 100 : 0}%` }}
                />
              </div>
              {s.now > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {s.now} masih di tahap ini
                  {s.medianDays === null ? '' : `, median ${s.medianDays} hari`}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-sm">
        Menolak: {funnel.rejected}. Bukan prospek (tidak dihitung): {funnel.notProspect}.
      </p>
      <p className="mt-1 max-w-prose text-xs text-muted-foreground">
        Menghitung pelanggan yang aktif pada periode ini. Persentase adalah bagian dari tahap di
        atasnya yang sampai ke tahap itu. Tahap selain Baru dibaca AI dari isi chat.
      </p>
    </Section>
  );
}

function Cold({ cold }: { cold: NonNullable<ReportMetrics['cold']> }) {
  return (
    <Section title={`Prospek dingin (${cold.total})`}>
      {cold.items.length ? (
        <>
          <ul className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {cold.items.map((c) => (
              <li key={c.chatId}>
                <ChatLink chat={c} />
                <span className="block text-muted-foreground">
                  {c.stage ? `${stageLabel(c.stage)}, ` : ''}
                  {c.staffName}
                </span>
                <span className="block text-muted-foreground">
                  {c.silent === 'STAF' ? 'Staf belum membalas' : 'Pelanggan diam'} sejak{' '}
                  {dateLabel(new Date(c.lastAt))}
                </span>
              </li>
            ))}
          </ul>
          {cold.total > cold.items.length && (
            <p className="mt-3 text-xs text-muted-foreground">
              Ditampilkan {cold.items.length} yang paling layak dihubungi dulu.
            </p>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Tidak ada prospek yang diam 7 hari atau lebih.
        </p>
      )}
    </Section>
  );
}

function Detail({ report }: { report: ReportDetailDto }) {
  const m = report.metrics!;
  const n = report.narrative;
  const show = (key: keyof ReportTotals, t: ReportTotals) =>
    key === 'medianReplyMinutes' ? minutes(t[key]) : String(t[key]);
  const bars = (rows: Array<{ label: string; count: number }>) => {
    const max = Math.max(...rows.map((r) => r.count));
    return (
      <ul className="space-y-2.5 text-sm">
        {rows.map((r) => (
          <li key={r.label}>
            <div className="mb-1 flex justify-between gap-3">
              <span>{r.label}</span>
              <span className="tabular-nums">{r.count}</span>
            </div>
            <div aria-hidden className="h-1.5 rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${(r.count / max) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="space-y-4">
      {m.ai.note && (
        <p role="status" className="rounded-md border bg-muted p-3 text-sm">
          {m.ai.note}
        </p>
      )}

      {n && (
        <Section title="Ringkasan dan langkah berikutnya">
          <p className="max-w-prose text-sm leading-relaxed">{n.summary}</p>
          {n.actions.length > 0 && (
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm">
              {n.actions.map((a, i) => (
                <li key={i}>
                  <p className="font-medium">{a.title}</p>
                  <p className="text-muted-foreground">
                    {a.reason} Penanggung jawab: {a.who}.
                  </p>
                  {a.chats.length > 0 && (
                    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                      {a.chats.map((c) => (
                        <ChatLink key={c.chatId} chat={c} />
                      ))}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          )}
          {n.risks.length > 0 && (
            <>
              <h4 className="mt-5 text-sm font-semibold">Risiko</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
                {n.risks.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </>
          )}
          {n.staffNotes.length > 0 && (
            <>
              <h4 className="mt-5 text-sm font-semibold">Catatan per staf</h4>
              <ul className="mt-1 space-y-1 text-sm">
                {n.staffNotes.map((s, i) => (
                  <li key={i}>
                    <span className="font-medium">{s.staff}:</span> {s.note}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            Ringkasan ditulis AI dari angka dan percakapan di bawah. Periksa chatnya sebelum
            mengambil keputusan penting.
          </p>
        </Section>
      )}

      <Card className="p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
          {NUMBERS.map(([key, label]) => (
            <div key={key}>
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{show(key, m.current)}</dd>
              <dd className="text-xs text-muted-foreground">Sebelumnya: {show(key, m.previous)}</dd>
            </div>
          ))}
          <div>
            <dt className="text-sm text-muted-foreground">Minta berhenti dihubungi</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{m.optOuts.current}</dd>
            <dd className="text-xs text-muted-foreground">Sebelumnya: {m.optOuts.previous}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Kirim terjadwal terkirim</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{m.broadcast.sent}</dd>
            <dd className="text-xs text-muted-foreground">Gagal: {m.broadcast.failed}</dd>
          </div>
        </dl>
      </Card>

      {m.funnel && m.funnel.stages[0]!.reached > 0 && <Funnel funnel={m.funnel} />}

      {m.claims.length > 0 && (
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle className="text-destructive">Pesan staf berisi klaim terlarang</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-3 text-sm">
              {m.claims.map((c, i) => (
                <li key={i}>
                  <p>
                    <ChatLink chat={c} /> · {c.staffName} · {formatDateTime(c.sentAt)}
                  </p>
                  <p className="text-muted-foreground">{c.label}</p>
                  <p className="mt-0.5 [overflow-wrap:anywhere]">“{c.quote}”</p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Belum dibalas">
          {m.unanswered.length ? (
            <ul className="space-y-2 text-sm">
              {m.unanswered.map((u) => (
                <li key={u.chatId}>
                  <ChatLink chat={u} />
                  <span className="block text-muted-foreground">
                    {u.staffName} · menunggu sejak {formatDateTime(u.waitingSince)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Tidak ada chat yang menunggu balasan.</p>
          )}
        </Section>
        <Section title="Pelanggan prioritas">
          {m.hot.length ? (
            <ul className="space-y-3 text-sm">
              {m.hot.map((h) => (
                <li key={h.chatId}>
                  <ChatLink chat={h} />
                  <span className="text-muted-foreground">
                    {' '}
                    · {CHAT_STAGE_LABELS[h.stage as keyof typeof CHAT_STAGE_LABELS]} · {h.staffName}
                  </span>
                  <p>{h.summary}</p>
                  <p className="text-muted-foreground">Langkah: {h.nextAction}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Belum ada. Daftar ini terisi dari analisis AI atas isi chat.
            </p>
          )}
        </Section>
      </div>

      {m.cold && <Cold cold={m.cold} />}

      {m.staff.length > 0 && (
        <Section title="Per staf">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Staf</TableHead>
                  {NUMBERS.map(([key, label]) => (
                    <TableHead key={key}>{label}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {m.staff.map((s) => (
                  <TableRow key={s.userId}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    {NUMBERS.map(([key]) => (
                      <TableCell key={key} className="tabular-nums">
                        {show(key, s)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {!m.funnel && m.stages.length > 0 && (
          <Section title="Tahap pelanggan">
            {bars(
              m.stages.map((s) => ({
                label: CHAT_STAGE_LABELS[s.stage as keyof typeof CHAT_STAGE_LABELS],
                count: s.count,
              })),
            )}
          </Section>
        )}
        {m.objections.length > 0 && (
          <Section title="Keberatan pelanggan">
            {bars(
              m.objections.map((o) => ({
                label: CHAT_OBJECTION_LABELS[o.objection as keyof typeof CHAT_OBJECTION_LABELS],
                count: o.count,
              })),
            )}
          </Section>
        )}
      </div>
    </div>
  );
}

export function ReportsPage() {
  const reports = useReports();
  const [picked, setPicked] = useState<string | null>(null);
  const id = picked ?? reports.data?.[0]?.id ?? null;
  const report = useReport(id);
  const r = report.data;

  return (
    <>
      <PageHeader
        title="Laporan"
        description="Ringkasan WhatsApp semua staf. Dibuat otomatis tiap Senin pukul 06.00 WIB."
        actions={
          <Button asChild variant="outline" className="min-h-11 sm:min-h-9">
            <Link href="/reports/costs">Biaya laporan</Link>
          </Button>
        }
      />
      <div className="space-y-4">
        <Generator />
        {reports.isLoading ? (
          <Skeleton className="h-48 w-full" />
        ) : reports.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorText(reports.error)}
          </p>
        ) : !reports.data?.length ? (
          <Card>
            <EmptyState
              icon={FileText}
              title="Belum ada laporan"
              description="Pilih rentang tanggal lalu tekan Buat laporan."
            />
          </Card>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="report-picker">Laporan yang ditampilkan</Label>
              <select
                id="report-picker"
                value={id ?? ''}
                onChange={(e) => setPicked(e.target.value)}
                className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm sm:min-h-9 sm:w-auto"
              >
                {reports.data.map((x) => (
                  <option key={x.id} value={x.id}>
                    {periodLabel(x)} ({x.weekly ? 'mingguan' : 'manual'}, {STATUS_LABELS[x.status]})
                  </option>
                ))}
              </select>
            </div>
            {!r ? (
              <Skeleton className="h-48 w-full" />
            ) : r.status === 'FAILED' ? (
              <p role="alert" className="text-sm text-destructive">
                {r.errorMessage}
              </p>
            ) : r.status !== 'DONE' || !r.metrics ? (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> Laporan sedang disusun. Dengan AI, bisa
                beberapa menit.
              </p>
            ) : (
              <Detail report={r} />
            )}
          </>
        )}
      </div>
    </>
  );
}
