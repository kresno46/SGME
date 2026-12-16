'use client';

import {
  CHAT_OBJECTION_LABELS,
  CHAT_STAGE_LABELS,
  MIN_RATE_SAMPLE,
  baselineOf,
  buildInsights,
  reportCreateSchema,
} from '@smge/shared';
import type { ReportCampaign, ReportDetailDto, ReportDto, ReportMetrics } from '@smge/types';
import { Download, Loader2, Printer } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/overlays';
import { Button } from '@/components/ui/button';
import {
  Badge,
  Card,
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
import { ApiError, downloadUrl } from '@/lib/api';
import { HIDE_REPORT_AI } from '@/lib/feature-flags';
import { cn } from '@/lib/utils';
import {
  useCreateReport,
  useLiveReport,
  useReport,
  useReportTrend,
  useReports,
  useReportSettings,
  useSaveReportSettings,
} from './api';
import {
  ActionPanel,
  ActivityStrip,
  KpiRow,
  Method,
  ReachSection,
  SpeedSection,
  StaffTable,
  Summary,
} from './overview';
import { ActivitySection } from './activity';
import { ChatLink, GroupHeading, Section } from './parts';
import { TrendSection } from './trend';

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

/** Tujuh hari terakhir menurut WIB (hari ini ikut), sebagai 'YYYY-MM-DD'. */
function last7Days() {
  const today = Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: WIB }).format(new Date()));
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(today - 6 * DAY), to: iso(today) };
}

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Gagal. Coba lagi.');

function Generator({ onCreated }: { onCreated: () => void }) {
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
            onSuccess: () => {
              toast.success('Laporan sedang disusun.');
              onCreated();
            },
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
      {!HIDE_REPORT_AI && (
        <p className="text-xs text-muted-foreground">
          Laporan yang dibuat di sini disimpan dan bisa memuat ringkasan AI. Tab Langsung di sebelah
          kiri selalu tanpa AI.
        </p>
      )}
      {!HIDE_REPORT_AI && (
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
                Isi percakapan dikirim ke penyedia AI. Nama kontak, nomor, dan email disensor,
                tetapi nama yang ditulis di dalam pesan bisa ikut terkirim. Bila mati, laporan hanya
                berisi angka.
              </span>
              {settings.data && !settings.data.aiReady && (
                <span className="mt-1 block text-destructive">
                  AI belum dikonfigurasi di server (OPENAI_API_KEY).
                </span>
              )}
            </span>
          </label>
        </div>
      )}
    </Card>
  );
}

const stageLabel = (stage: string) => CHAT_STAGE_LABELS[stage as keyof typeof CHAT_STAGE_LABELS];

function Funnel({ funnel }: { funnel: NonNullable<ReportMetrics['funnel']> }) {
  const base = funnel.stages[0]?.reached ?? 0;
  return (
    <Section title="Corong pelanggan" ai="Dibaca AI">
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

const percent = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : '-';

function CampaignSection({ campaigns }: { campaigns: ReportCampaign[] }) {
  if (!campaigns.length) return null;
  return (
    <Section title="Tingkat balas per kirim terjadwal">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Kiriman</TableHead>
              <TableHead>Staf</TableHead>
              <TableHead>Terkirim</TableHead>
              <TableHead>Membalas</TableHead>
              <TableHead>Menunggu</TableHead>
              <TableHead>Tidak membalas</TableHead>
              <TableHead>Tingkat balas</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {campaigns.map((c) => (
              <TableRow key={c.broadcastId}>
                <TableCell className="max-w-xs">
                  <span className="font-medium">{c.name}</span>
                  <span className="block truncate text-xs text-muted-foreground" title={c.message}>
                    {c.message}
                  </span>
                </TableCell>
                <TableCell>{c.staffName}</TableCell>
                <TableCell className="tabular-nums">{c.sent}</TableCell>
                <TableCell className="tabular-nums">{c.replied}</TableCell>
                <TableCell className="tabular-nums">{c.waiting}</TableCell>
                <TableCell className="tabular-nums">{c.notReplied}</TableCell>
                <TableCell
                  className={cn(
                    'tabular-nums',
                    c.replied + c.notReplied < MIN_RATE_SAMPLE && 'text-muted-foreground',
                  )}
                >
                  {percent(c.replied, c.replied + c.notReplied)}
                  {c.replied + c.notReplied < MIN_RATE_SAMPLE && (
                    <span className="block text-xs">sampel kecil</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="mt-3 max-w-prose text-xs text-muted-foreground">
        Balasan dari nomor yang sama dalam 3 hari setelah pesan terkirim. Nomor yang tersimpan tanpa
        nomor telepon (kontak berformat lain) tidak bisa dicocokkan, jadi dihitung tidak membalas.
        Tingkat balas hanya dari yang batas 3 harinya sudah lewat.
      </p>
    </Section>
  );
}

function Cold({ cold, ai }: { cold: NonNullable<ReportMetrics['cold']>; ai: boolean }) {
  return (
    <Section title={`Prospek dingin (${cold.total})`}>
      {cold.items.length ? (
        <>
          <ul className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {cold.items.map((c) => (
              <li key={c.chatId}>
                <ChatLink chat={c} />
                <span className="block text-muted-foreground">
                  {ai && c.stage ? `${stageLabel(c.stage)}, ` : ''}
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

function Detail({ report, exportHref }: { report: ReportDetailDto; exportHref: string }) {
  const m = report.metrics!;
  // Bagian AI hanya untuk laporan tersimpan yang memang dibuat dengan AI.
  const ai = report.withAi && !HIDE_REPORT_AI;
  const n = report.narrative;
  const trend = useReportTrend();
  const baseline = baselineOf(trend.data ?? [], report.periodStart);
  const insights = buildInsights({
    outreach: m.outreach ?? null,
    totals: m.current,
    previousTotals: m.previous,
    baseline,
    claims: m.claims.length,
    hours: m.activity?.hours ?? null,
  });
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="hidden text-sm font-medium print:block">{periodLabel(report)}</p>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button asChild variant="outline" className="min-h-11 sm:min-h-9">
            <a href={exportHref} download>
              <Download /> Unduh CSV
            </a>
          </Button>
          <Button variant="outline" className="min-h-11 sm:min-h-9" onClick={() => window.print()}>
            <Printer /> Cetak atau simpan PDF
          </Button>
        </div>
      </div>
      {!HIDE_REPORT_AI && m.ai.enabled && m.ai.note && (
        <p role="status" className="rounded-md border bg-muted p-3 text-sm">
          {m.ai.note}
        </p>
      )}

      {ai && n && (
        <Section title="Ringkasan dan langkah berikutnya" ai="Ditulis AI">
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

      {ai && (
        <GroupHeading
          title="Angka dari data chat"
          note="Dihitung kode, tanpa AI. Bagian dengan bingkai putus-putus dan penanda AI berasal dari AI."
        />
      )}
      <Summary insights={insights} />
      <KpiRow m={m} baseline={baseline} />
      <ActivityStrip m={m} />
      {m.outreach && <ReachSection o={m.outreach.current} ai={ai} />}
      <ActionPanel m={m} />
      <StaffTable m={m} baseline={baseline} ai={ai} />
      {m.replySpeed && <SpeedSection speed={m.replySpeed} />}
      {m.activity && <ActivitySection activity={m.activity} />}
      {m.campaigns && <CampaignSection campaigns={m.campaigns} />}
      {m.cold && <Cold cold={m.cold} ai={ai} />}

      {ai && (
        <GroupHeading
          title="Analisis AI dari isi chat"
          note="Dibaca AI dari percakapan pelanggan. Bisa keliru, jadi periksa chatnya sebelum bertindak."
        />
      )}
      {ai && m.funnel && m.funnel.stages[0]!.reached > 0 && <Funnel funnel={m.funnel} />}
      {ai && (
        <Section title="Pelanggan prioritas" ai="Dibaca AI">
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
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {ai && !m.funnel && m.stages.length > 0 && (
          <Section title="Tahap pelanggan" ai="Dibaca AI">
            {bars(
              m.stages.map((s) => ({
                label: CHAT_STAGE_LABELS[s.stage as keyof typeof CHAT_STAGE_LABELS],
                count: s.count,
              })),
            )}
          </Section>
        )}
        {ai && m.objections.length > 0 && (
          <Section title="Keberatan pelanggan" ai="Dibaca AI">
            {bars(
              m.objections.map((o) => ({
                label: CHAT_OBJECTION_LABELS[o.objection as keyof typeof CHAT_OBJECTION_LABELS],
                count: o.count,
              })),
            )}
          </Section>
        )}
      </div>
      <Method />
    </div>
  );
}

function LiveRange({
  range,
  onChange,
  updatedAt,
  fetching,
}: {
  range: { from: string; to: string };
  onChange: (r: { from: string; to: string }) => void;
  updatedAt: number;
  fetching: boolean;
}) {
  const parsed = reportCreateSchema.safeParse(range);
  const today = last7Days().to;
  return (
    <Card className="space-y-3 p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        {(['from', 'to'] as const).map((key) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`live-${key}`}>{key === 'from' ? 'Dari' : 'Sampai'}</Label>
            <Input
              id={`live-${key}`}
              type="date"
              max={today}
              value={range[key]}
              onChange={(e) => onChange({ ...range, [key]: e.target.value })}
              className="min-h-11 sm:min-h-9"
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="min-h-11 sm:min-h-9"
          onClick={() => onChange(last7Days())}
        >
          7 hari terakhir
        </Button>
      </div>
      {!parsed.success ? (
        <p role="alert" className="text-sm text-destructive">
          {parsed.error.issues[0]?.message}
        </p>
      ) : (
        <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
          {fetching && <Loader2 className="size-3.5 animate-spin" />}
          Angka langsung dari data chat, diperbarui otomatis tiap menit.
          {updatedAt > 0 &&
            ` Terakhir ${new Intl.DateTimeFormat('id-ID', { timeStyle: 'medium', timeZone: WIB }).format(updatedAt)} WIB.`}
        </p>
      )}
    </Card>
  );
}

type ViewState = {
  r: ReportDetailDto | undefined;
  err: unknown;
  pending: boolean;
  hidden?: boolean;
};

function ReportView({ v, exportHref }: { v: ViewState; exportHref: string }) {
  const { r, err, pending } = v;
  if (v.hidden) return null;
  if (pending) return <Skeleton className="h-48 w-full" />;
  if (err)
    return (
      <p role="alert" className="text-sm text-destructive">
        {errorText(err)}
      </p>
    );
  if (!r) return null;
  if (r.status === 'FAILED')
    return (
      <p role="alert" className="text-sm text-destructive">
        {r.errorMessage}
      </p>
    );
  if (r.status !== 'DONE' || !r.metrics)
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Laporan sedang disusun.
        {HIDE_REPORT_AI ? '' : ' Dengan AI, bisa beberapa menit.'}
      </p>
    );
  return <Detail report={r} exportHref={exportHref} />;
}

/** Penanda tetap di atas laporan tersimpan: dibuat dengan AI atau tidak. */
function ModeBanner({ report }: { report: ReportDto }) {
  const ai = report.withAi && !HIDE_REPORT_AI;
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border px-4 py-3 text-sm print:hidden',
        ai ? 'border-dashed border-primary/60' : 'bg-muted/40',
      )}
    >
      <Badge variant={ai ? 'default' : 'secondary'}>{ai ? 'Dengan AI' : 'Tanpa AI'}</Badge>
      <span className="text-muted-foreground">
        {ai
          ? 'Ringkasan dan analisis dibaca AI dari isi chat, bisa keliru. Angka tetap dihitung kode.'
          : 'Seluruh isi laporan ini dihitung kode dari data chat.'}
      </span>
    </div>
  );
}

export function ReportsPage() {
  const reports = useReports();
  const [tab, setTab] = useState<'live' | 'saved'>('live');
  const [range, setRange] = useState(last7Days);
  const [picked, setPicked] = useState<string | null>(null);
  const valid = reportCreateSchema.safeParse(range).success;
  const live = useLiveReport(range, tab === 'live' && valid);
  // Tab tersimpan membuka laporan terbaru bila belum memilih.
  const savedId = picked ?? reports.data?.[0]?.id ?? null;
  const saved = useReport(tab === 'saved' ? savedId : null);
  const savedItem = reports.data?.find((x) => x.id === savedId);

  return (
    <>
      <PageHeader
        title="Laporan"
        description="Angka WhatsApp semua staf, dihitung langsung dari data chat. Laporan mingguan tersimpan otomatis tiap Senin pukul 06.00 WIB untuk grafik tren."
        actions={
          HIDE_REPORT_AI ? undefined : (
            <Button asChild variant="outline" className="min-h-11 print:hidden sm:min-h-9">
              <Link href="/reports/costs">Biaya laporan</Link>
            </Button>
          )
        }
      />
      <Tabs value={tab} onValueChange={(t) => setTab(t as 'live' | 'saved')}>
        <TabsList className="print:hidden">
          <TabsTrigger value="live">Langsung (tanpa AI)</TabsTrigger>
          <TabsTrigger value="saved">
            {HIDE_REPORT_AI ? 'Laporan tersimpan' : 'Tersimpan (bisa dengan AI)'}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="live" className="space-y-4">
          <div className="print:hidden">
            <LiveRange
              range={range}
              onChange={setRange}
              updatedAt={live.dataUpdatedAt}
              fetching={live.isFetching}
            />
          </div>
          <ReportView
            v={{ r: live.data, err: live.error, pending: live.isPending, hidden: !valid }}
            exportHref={downloadUrl('/reports/live/export', range)}
          />
        </TabsContent>
        <TabsContent value="saved" className="space-y-4">
          {!HIDE_REPORT_AI && (
            <div className="print:hidden">
              <Generator onCreated={() => setPicked(null)} />
            </div>
          )}
          {reports.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : !reports.data?.length ? (
            <p className="text-sm text-muted-foreground">
              Belum ada laporan tersimpan. Laporan mingguan dibuat otomatis tiap Senin pukul 06.00
              WIB
              {HIDE_REPORT_AI ? '.' : ', atau buat sendiri di atas.'}
            </p>
          ) : (
            <>
              <div className="space-y-1.5 print:hidden">
                <Label htmlFor="report-picker">Laporan yang ditampilkan</Label>
                <select
                  id="report-picker"
                  value={savedId ?? ''}
                  onChange={(e) => setPicked(e.target.value)}
                  className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm sm:min-h-9 sm:w-auto"
                >
                  {reports.data.map((x) => (
                    <option key={x.id} value={x.id}>
                      {periodLabel(x)} ({x.weekly ? 'mingguan' : 'manual'},{' '}
                      {STATUS_LABELS[x.status]}
                      {HIDE_REPORT_AI ? '' : x.withAi ? ', dengan AI' : ', tanpa AI'})
                    </option>
                  ))}
                </select>
              </div>
              {savedItem && !HIDE_REPORT_AI && <ModeBanner report={savedItem} />}
              <ReportView
                v={{ r: saved.data, err: saved.error, pending: saved.isPending }}
                exportHref={downloadUrl(`/reports/${savedId}/export`, {})}
              />
            </>
          )}
        </TabsContent>
      </Tabs>
      <div className="mt-4">
        <TrendSection />
      </div>
    </>
  );
}
