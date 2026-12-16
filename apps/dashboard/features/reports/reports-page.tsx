'use client';

import { CHAT_OBJECTION_LABELS, CHAT_STAGE_LABELS, reportCreateSchema } from '@smge/shared';
import type {
  ReportCampaign,
  ReportChatRef,
  ReportOutreach,
  ReportReplySpeed,
  ReportDetailDto,
  ReportDto,
  ReportMetrics,
  ReportTotals,
} from '@smge/types';
import { Download, FileText, Loader2, Printer } from 'lucide-react';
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
import { ApiError, downloadUrl } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import {
  useCreateReport,
  useReport,
  useReports,
  useReportSettings,
  useSaveReportSettings,
} from './api';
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

type Outreach = NonNullable<ReportMetrics['outreach']>;

/** Tingkat balas hanya dari kelompok yang batas 3 harinya sudah lewat; yang masih menunggu belum boleh dihitung gagal. */
const replyRate = (o: ReportOutreach) => {
  const closed = o.replied + o.notReplied;
  return closed ? `${Math.round((o.replied / closed) * 100)}%` : '-';
};

function OutreachSection({ outreach }: { outreach: Outreach }) {
  const { current: o, previous: p } = outreach;
  const cards: Array<[string, string | number, string]> = [
    ['Nomor dihubungi', o.contacted, `Sebelumnya: ${p.contacted}`],
    [
      'Membalas dalam 3 hari',
      o.replied,
      `Tingkat balas ${replyRate(o)} (sebelumnya ${replyRate(p)})`,
    ],
    ['Masih menunggu balasan', o.waiting, 'Batas 3 harinya belum lewat'],
    [
      'Tidak membalas',
      o.notReplied,
      o.lateReplies ? `${o.lateReplies} membalas setelah 3 hari` : 'Lewat 3 hari tanpa balasan',
    ],
    [
      'Tidak punya WhatsApp',
      o.notOnWhatsapp,
      `Dari ${o.checked} nomor yang dicek (sebelumnya ${p.notOnWhatsapp} dari ${p.checked})`,
    ],
    [
      'Dilewati atau gagal kirim',
      o.skipped + o.failed,
      `${o.skipped} dilewati (daftar larangan, berhenti), ${o.failed} gagal`,
    ],
  ];
  return (
    <Section title="Jangkauan nomor">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-3">
        {cards.map(([label, value, note]) => (
          <div key={label}>
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
            <dd className="text-xs text-muted-foreground">{note}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-sm">
        Median waktu sampai dibalas:{' '}
        {o.medianReplyMinutes === null ? '-' : minutes(o.medianReplyMinutes)}.
        {o.analyzedReplies > 0 &&
          ` Berminat menurut AI: ${o.interested} dari ${o.analyzedReplies} balasan yang sudah dibaca.`}
      </p>
      {outreach.staff.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Staf</TableHead>
                <TableHead>Dihubungi</TableHead>
                <TableHead>Membalas</TableHead>
                <TableHead>Tingkat balas</TableHead>
                <TableHead>Menunggu</TableHead>
                <TableHead>Tidak membalas</TableHead>
                <TableHead>Median balas</TableHead>
                <TableHead>Berminat (AI)</TableHead>
                <TableHead>Tanpa WA</TableHead>
                <TableHead>Dilewati</TableHead>
                <TableHead>Gagal</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {outreach.staff.map((s) => (
                <TableRow key={s.userId}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="tabular-nums">{s.contacted}</TableCell>
                  <TableCell className="tabular-nums">{s.replied}</TableCell>
                  <TableCell className="tabular-nums">{replyRate(s)}</TableCell>
                  <TableCell className="tabular-nums">{s.waiting}</TableCell>
                  <TableCell className="tabular-nums">{s.notReplied}</TableCell>
                  <TableCell className="tabular-nums">
                    {s.medianReplyMinutes === null ? '-' : minutes(s.medianReplyMinutes)}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {s.analyzedReplies ? `${s.interested} dari ${s.analyzedReplies}` : '-'}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {s.notOnWhatsapp} dari {s.checked}
                  </TableCell>
                  <TableCell className="tabular-nums">{s.skipped}</TableCell>
                  <TableCell className="tabular-nums">{s.failed}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <p className="mt-4 max-w-prose text-xs text-muted-foreground">
        Hanya nomor yang pesan pertamanya dikirim staf; pelanggan yang menghubungi duluan tidak
        dihitung. Balasan apa pun dihitung bila datang dalam 3 hari. Tingkat balas hanya dari nomor
        yang batas 3 harinya sudah lewat, jadi angka yang masih menunggu bisa berubah. Angka periode
        sebelumnya dihitung ulang saat laporan ini dibuat. Tanpa WA adalah nomor yang dicek (Cek
        nomor, chat baru, atau kirim terjadwal) pada periode ini.
      </p>
    </Section>
  );
}

const percent = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : '-';

const SPEED: Array<[keyof ReportReplySpeed, string]> = [
  ['within5', 'Sampai 5 menit'],
  ['within60', '5 menit sampai 1 jam'],
  ['within1440', '1 sampai 24 jam'],
  ['over1440', 'Lebih dari 24 jam'],
];

function ReplySpeedSection({ speed }: { speed: NonNullable<ReportMetrics['replySpeed']> }) {
  const sum = (r: ReportReplySpeed) => SPEED.reduce((n, [k]) => n + r[k], 0);
  const rows = [{ userId: 'total', name: 'Semua staf', ...speed.total }, ...speed.staff];
  if (sum(speed.total) === 0) return null;
  return (
    <Section title="Kecepatan membalas pelanggan">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Staf</TableHead>
              <TableHead>Balasan</TableHead>
              {SPEED.map(([key, label]) => (
                <TableHead key={key}>{label}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow
                key={r.userId}
                className={r.userId === 'total' ? 'font-semibold' : undefined}
              >
                <TableCell className="font-medium">{r.name}</TableCell>
                <TableCell className="tabular-nums">{sum(r)}</TableCell>
                {SPEED.map(([key]) => (
                  <TableCell key={key} className="tabular-nums">
                    {r[key]} ({percent(r[key], sum(r))})
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="mt-3 max-w-prose text-xs text-muted-foreground">
        Tiap pesan pelanggan yang dibalas staf dihitung sekali, diukur dari pesan pelanggan pertama
        yang menunggu sampai balasan pertama staf. Waktu malam dan hari libur ikut dihitung. Yang
        belum dibalas ada di daftar Belum dibalas.
      </p>
    </Section>
  );
}

function FollowUpSection({ outreach }: { outreach: Outreach }) {
  if (outreach.current.notReplied === 0) return null;
  const rows = [
    { userId: 'total', name: 'Semua staf', ...outreach.current },
    ...outreach.staff.filter((s) => s.notReplied > 0),
  ];
  return (
    <Section title="Tindak lanjut nomor yang tidak membalas">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Staf</TableHead>
              <TableHead>Tidak membalas</TableHead>
              <TableHead>Tanpa tindak lanjut</TableHead>
              <TableHead>1 kali</TableHead>
              <TableHead>2 kali atau lebih</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow
                key={r.userId}
                className={r.userId === 'total' ? 'font-semibold' : undefined}
              >
                <TableCell className="font-medium">{r.name}</TableCell>
                <TableCell className="tabular-nums">{r.notReplied}</TableCell>
                <TableCell className="tabular-nums">
                  {r.noFollowUp} ({percent(r.noFollowUp, r.notReplied)})
                </TableCell>
                <TableCell className="tabular-nums">{r.followedOnce}</TableCell>
                <TableCell className="tabular-nums">{r.followedMore}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {outreach.toFollow && outreach.toFollow.items.length > 0 && (
        <div className="mt-5">
          <h4 className="text-sm font-semibold">Perlu dikejar ({outreach.toFollow.total})</h4>
          <p className="text-xs text-muted-foreground">
            Tidak membalas dan belum pernah ditindaklanjuti. Yang terbaru dihubungi di atas
            {outreach.toFollow.total > outreach.toFollow.items.length
              ? `; ${outreach.toFollow.items.length} teratas dari ${outreach.toFollow.total}`
              : ''}
            .
          </p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {outreach.toFollow.items.map((i) => (
              <li key={i.chatId}>
                <ChatLink chat={i} />{' '}
                <span className="text-muted-foreground">
                  · {i.staffName} · dihubungi {formatDateTime(i.contactedAt)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 max-w-prose text-xs text-muted-foreground">
        Dari nomor yang tidak membalas dalam 3 hari: berapa kali staf menghubungi lagi dalam 3 hari
        itu. Pesan yang berjarak kurang dari 6 jam dari pesan sebelumnya (misalnya suara lalu teks)
        dianggap satu kontak.
      </p>
    </Section>
  );
}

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
                <TableCell className="tabular-nums">
                  {percent(c.replied, c.replied + c.notReplied)}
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="hidden text-sm font-medium print:block">{periodLabel(report)}</p>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button asChild variant="outline" className="min-h-11 sm:min-h-9">
            <a href={downloadUrl(`/reports/${report.id}/export`, {})} download>
              <Download /> Unduh CSV
            </a>
          </Button>
          <Button variant="outline" className="min-h-11 sm:min-h-9" onClick={() => window.print()}>
            <Printer /> Cetak atau simpan PDF
          </Button>
        </div>
      </div>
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

      {m.outreach && <OutreachSection outreach={m.outreach} />}
      {m.outreach && <FollowUpSection outreach={m.outreach} />}
      {m.replySpeed && <ReplySpeedSection speed={m.replySpeed} />}
      {m.campaigns && <CampaignSection campaigns={m.campaigns} />}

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
          <Button asChild variant="outline" className="min-h-11 print:hidden sm:min-h-9">
            <Link href="/reports/costs">Biaya laporan</Link>
          </Button>
        }
      />
      <div className="space-y-4">
        <div className="print:hidden">
          <Generator />
        </div>
        <TrendSection />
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
            <div className="space-y-1.5 print:hidden">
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
