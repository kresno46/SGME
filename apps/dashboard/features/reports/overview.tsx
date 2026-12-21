'use client';

import {
  MIN_RATE_SAMPLE,
  delta,
  minutesText,
  replyRate,
  type Baseline,
  type Delta,
  type Insight,
} from '@smge/shared';
import type { LiveDrillQuery } from '@smge/shared';
import type { ReportMetrics, ReportOutreach, ReportReplySpeed, ReportTotals } from '@smge/types';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, Minus } from 'lucide-react';
import { useState } from 'react';
import {
  Card,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/primitives';
import { Button } from '@/components/ui/button';
import { cn, formatDateTime } from '@/lib/utils';
import { ChatLink, Section, STACK, useOpenForPrint } from './parts';

const TONE = {
  good: 'text-emerald-700 dark:text-success',
  bad: 'text-destructive',
  neutral: 'text-muted-foreground',
} as const;

const pct = (v: number) => Math.round(v * 100);

/** Hanya diisi untuk laporan langsung; laporan tersimpan adalah snapshot, daftarnya tidak akan cocok. */
export type DrillFn = (
  metric: LiveDrillQuery['metric'],
  value: number,
  label: string,
) => React.ReactNode;
const plain: DrillFn = (_metric, value) => value;

// ---------------------------------------------------------------- kesimpulan

const INSIGHT_LINK: Record<NonNullable<Insight['to']>, string> = {
  follow: '#aksi-follow',
  unanswered: '#aksi-unanswered',
  claims: '#aksi-claims',
  reach: '#hasil-nomor',
};

export function Summary({ insights }: { insights: Insight[] }) {
  if (!insights.length) return null;
  const todo = insights.filter((i) => i.tone === 'warn');
  const notes = insights.filter((i) => i.tone !== 'warn');
  return (
    <Section title="Kesimpulan">
      {todo.length > 0 && (
        <>
          <p className="mb-2 text-sm font-medium">Perlu ditindaklanjuti</p>
          <ul className="space-y-2.5">
            {todo.map((i) => (
              <li key={i.text} className="flex gap-2 text-base">
                <AlertTriangle
                  aria-label="Perlu perhatian"
                  className="mt-1 size-4 shrink-0 text-amber-700 dark:text-warning"
                />
                <span>
                  {i.text}
                  {i.to && (
                    <a
                      href={INSIGHT_LINK[i.to]}
                      className="ml-2 inline-flex min-h-11 items-center whitespace-nowrap rounded-sm text-sm font-medium text-brand-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring print:hidden sm:min-h-0"
                    >
                      Lihat daftar
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {notes.length > 0 && (
        <ul
          className={cn(
            'space-y-2 text-sm text-muted-foreground',
            todo.length > 0 && 'mt-4 border-t pt-4',
          )}
        >
          {notes.map((i) => (
            <li key={i.text} className="flex gap-2">
              {i.tone === 'good' ? (
                <CheckCircle2
                  aria-label="Membaik"
                  className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-success"
                />
              ) : (
                <span aria-hidden className="size-4 shrink-0" />
              )}
              <span>{i.text}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        Disusun otomatis dari angka di bawah dengan aturan tetap, tanpa AI.
      </p>
    </Section>
  );
}

// ---------------------------------------------------------------- angka utama

function DeltaLine({ d, unit, against }: { d: Delta | null; unit: string; against: string }) {
  if (!d) return <p className="text-xs text-muted-foreground">Belum ada pembanding</p>;
  const Icon = d.dir === 'up' ? ArrowUp : d.dir === 'down' ? ArrowDown : Minus;
  const word =
    d.dir === 'flat' ? 'sama' : `${d.dir === 'up' ? 'naik' : 'turun'} ${Math.abs(d.diff)} ${unit}`;
  return (
    <p className="text-xs">
      <span className={cn('inline-flex items-center gap-0.5 font-medium', TONE[d.tone])}>
        <Icon aria-hidden className="size-3.5" />
        {word}
      </span>{' '}
      <span className="text-muted-foreground">{against}</span>
    </p>
  );
}

export function KpiRow({
  m,
  baseline,
  drill = plain,
}: {
  m: ReportMetrics;
  baseline: Baseline | null;
  drill?: DrillFn;
}) {
  const o = m.outreach;
  const cur = o ? replyRate(o.current) : null;
  const prev = o ? replyRate(o.previous) : null;
  const rated = !!cur && cur.value !== null && cur.closed >= MIN_RATE_SAMPLE;
  const rateRef = baseline
    ? baseline.replyRate
    : prev && prev.value !== null && prev.closed >= MIN_RATE_SAMPLE
      ? prev.value
      : null;
  const refLabel = baseline ? `rata-rata ${baseline.weeks} minggu` : 'periode sebelumnya';
  const medRef = baseline ? baseline.medianReplyMinutes : m.previous.medianReplyMinutes;
  const med = m.current.medianReplyMinutes;

  const tiles: Array<{
    label: string;
    value: React.ReactNode;
    line: React.ReactNode;
    sub: string;
    help: string;
  }> = [];
  if (o && cur) {
    tiles.push(
      {
        label: 'Nomor dihubungi',
        value: drill('contacted', o.current.contacted, 'Nomor dihubungi'),
        line: (
          <DeltaLine
            d={delta(o.current.contacted, o.previous.contacted, 'none', 0)}
            unit="nomor"
            against={`dari periode sebelumnya (${o.previous.contacted})`}
          />
        ),
        sub: '',
        help: 'Nomor yang pesan pertamanya dikirim staf, bukan pelanggan.',
      },
      {
        label: 'Tingkat balas dalam 3 hari',
        value: rated ? `${pct(cur.value!)}%` : '–',
        line: (
          <DeltaLine
            d={rated && rateRef !== null ? delta(pct(cur.value!), pct(rateRef), 'up', 2) : null}
            unit="poin"
            against={rateRef === null ? '' : `dari ${refLabel} (${pct(rateRef)}%)`}
          />
        ),
        sub: cur.closed
          ? `${o.current.replied} dari ${cur.closed} nomor yang bisa dinilai${cur.closed < MIN_RATE_SAMPLE ? ' (sampel kecil)' : ''}`
          : 'Belum ada nomor yang bisa dinilai',
        help: 'Persen nomor yang membalas dalam 3 hari sejak dihubungi staf.',
      },
    );
  }
  tiles.push(
    {
      label: 'Biasanya staf membalas dalam',
      value: med === null ? '–' : minutesText(med),
      line: (
        <DeltaLine
          d={delta(med, medRef, 'down', 2)}
          unit="menit"
          against={medRef === null ? '' : `dari ${refLabel} (${minutesText(medRef)})`}
        />
      ),
      sub: med === null ? 'Tidak ada balasan staf pada periode' : '',
      help: 'Lama dari pesan pelanggan sampai balasan pertama staf (nilai tengah).',
    },
    {
      label: 'Menunggu balasan lebih dari 24 jam',
      value: drill('unanswered', m.current.unanswered, 'Menunggu balasan lebih dari 24 jam'),
      line: (
        <DeltaLine
          d={delta(m.current.unanswered, m.previous.unanswered, 'down', 0)}
          unit="chat"
          against={`dari periode sebelumnya (${m.previous.unanswered})`}
        />
      ),
      sub: '',
      help: 'Chat yang pesan terakhirnya dari pelanggan dan belum dibalas lebih dari sehari.',
    },
  );

  return (
    <Card className="p-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className="space-y-0.5">
            <dt className="text-sm text-muted-foreground">{t.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{t.value}</dd>
            <dd>{t.line}</dd>
            {t.sub && <dd className="text-xs text-muted-foreground">{t.sub}</dd>}
            <dd className="pt-1 text-xs text-muted-foreground">{t.help}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

export function ActivityStrip({ m, drill = plain }: { m: ReportMetrics; drill?: DrillFn }) {
  const items: Array<[string, React.ReactNode, string]> = [
    [
      'Chat aktif',
      drill('activeChats', m.current.activeChats, 'Chat aktif'),
      `sebelumnya ${m.previous.activeChats}`,
    ],
    [
      'Chat baru',
      drill('newChats', m.current.newChats, 'Chat baru'),
      `sebelumnya ${m.previous.newChats}`,
    ],
    ['Pesan masuk', m.current.inbound, `sebelumnya ${m.previous.inbound}`],
    ['Pesan keluar', m.current.outbound, `sebelumnya ${m.previous.outbound}`],
    ['Minta berhenti dihubungi', m.optOuts.current, `sebelumnya ${m.optOuts.previous}`],
    ['Kirim terjadwal terkirim', m.broadcast.sent, `gagal ${m.broadcast.failed}`],
  ];
  return (
    <Card className="p-5">
      <h3 className="mb-3 text-sm font-semibold">Aktivitas pesan</h3>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-6">
        {items.map(([label, value, note]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            <dd className="text-xs text-muted-foreground">{note}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

// ---------------------------------------------------------------- jangkauan nomor

interface Seg {
  label: string;
  value: number;
  className: string;
  metric?: LiveDrillQuery['metric'];
}

/** Satu bar terbagi: tiap bagian selebar jumlahnya, dengan legenda angka dan persen di bawahnya. */
function SegBar({ segs, label, drill = plain }: { segs: Seg[]; label: string; drill?: DrillFn }) {
  const total = segs.reduce((n, s) => n + s.value, 0);
  return (
    <div>
      <div role="img" aria-label={label} className="flex h-3 gap-0.5 overflow-hidden rounded-full">
        {segs
          .filter((s) => s.value > 0)
          .map((s) => (
            <div
              key={s.label}
              className={cn('min-w-1', s.className)}
              style={{ flexGrow: s.value, flexBasis: 0 }}
            />
          ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
        {segs.map((s) => (
          <li key={s.label} className="flex items-center gap-1.5">
            <span aria-hidden className={cn('size-2.5 rounded-sm', s.className)} />
            <span>{s.label}</span>
            <span className="font-medium tabular-nums">
              {s.metric ? drill(s.metric, s.value, s.label) : s.value}
            </span>
            <span className="tabular-nums text-muted-foreground">
              ({total ? pct(s.value / total) : 0}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReachSection({
  o,
  ai,
  drill,
}: {
  o: ReportOutreach;
  ai: boolean;
  drill?: DrillFn;
}) {
  if (o.contacted === 0) return null;
  return (
    <Section title="Hasil menghubungi nomor" id="hasil-nomor">
      <p className="mb-3 text-sm">
        <span className="font-semibold tabular-nums">{o.contacted}</span> nomor dihubungi staf lebih
        dulu. Hasilnya dalam 3 hari:
      </p>
      <SegBar
        drill={drill}
        label={`${o.replied} membalas, ${o.waiting} masih menunggu, ${o.notReplied} tidak membalas`}
        segs={[
          { label: 'Membalas', value: o.replied, className: 'bg-success', metric: 'replied' },
          {
            metric: 'waiting',
            label: 'Masih menunggu (belum final)',
            value: o.waiting,
            className: 'bg-muted-foreground/30',
          },
          {
            label: 'Tidak membalas',
            value: o.notReplied,
            className: 'bg-muted-foreground',
            metric: 'notReplied',
          },
        ]}
      />
      {ai && o.analyzedReplies > 0 && (
        <p className="mt-3 text-sm">
          Berminat menurut AI:{' '}
          <span className="font-semibold tabular-nums">
            {o.interested} dari {o.analyzedReplies}
          </span>{' '}
          balasan yang sudah dibaca.
        </p>
      )}
      {o.notReplied > 0 && (
        <div className="mt-6">
          <h4 className="mb-2 text-sm font-semibold">
            Dari {o.notReplied} nomor yang tidak membalas, berapa kali staf menghubungi lagi
          </h4>
          <SegBar
            drill={drill}
            label={`${o.noFollowUp} belum dihubungi lagi, ${o.followedOnce} sekali, ${o.followedMore} dua kali atau lebih`}
            segs={[
              {
                label: 'Belum dihubungi lagi',
                value: o.noFollowUp,
                className: 'bg-destructive/70',
                metric: 'noFollowUp',
              },
              {
                label: '1 kali',
                value: o.followedOnce,
                className: 'bg-muted-foreground/35',
                metric: 'followedOnce',
              },
              {
                metric: 'followedMore',
                label: '2 kali atau lebih',
                value: o.followedMore,
                className: 'bg-muted-foreground/65',
              },
            ]}
          />
          {o.lateReplies > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              {o.lateReplies} dari yang tidak membalas akhirnya membalas setelah lewat 3 hari.
            </p>
          )}
        </div>
      )}
      {(o.checked > 0 || o.skipped + o.failed > 0) && (
        <dl className="mt-6 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {o.checked > 0 && (
            <div>
              <dt className="text-muted-foreground">Tidak punya WhatsApp</dt>
              <dd>
                <span className="font-semibold tabular-nums">{o.notOnWhatsapp}</span> dari{' '}
                {o.checked} nomor yang dicek ({pct(o.notOnWhatsapp / o.checked)}%)
              </dd>
            </div>
          )}
          {o.skipped + o.failed > 0 && (
            <div>
              <dt className="text-muted-foreground">Tidak terkirim</dt>
              <dd>
                <span className="font-semibold tabular-nums">{o.skipped + o.failed}</span> nomor
                {': '}
                {[
                  o.skipped > 0 &&
                    `${o.skipped} dilewati karena ada di daftar larangan atau sudah minta berhenti`,
                  o.failed > 0 && `${o.failed} gagal kirim`,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </dd>
            </div>
          )}
        </dl>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- perlu tindakan

const SHOWN = 5;

function ActionList<T>({
  id,
  title,
  total,
  items,
  render,
}: {
  id: string;
  title: string;
  total: number;
  items: T[];
  render: (item: T) => React.ReactNode;
}) {
  const [all, setAll] = useState(false);
  const rows = all ? items : items.slice(0, SHOWN);
  return (
    <div id={id} className="scroll-mt-20">
      <h4 className="mb-2 text-sm font-semibold">
        {title} ({total})
      </h4>
      <ul className="space-y-2.5 text-sm">{rows.map(render)}</ul>
      {items.length > SHOWN && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="mt-2 min-h-11 rounded-sm text-sm font-medium text-brand-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring print:hidden sm:min-h-0"
        >
          {all ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${items.length})`}
        </button>
      )}
      {total > items.length && (
        <p className="mt-1 text-xs text-muted-foreground">
          Daftar ini memuat {items.length} yang terbaru dari {total}.
        </p>
      )}
    </div>
  );
}

export function ActionPanel({ m }: { m: ReportMetrics }) {
  const toFollow = m.outreach?.toFollow;
  const empty = !m.unanswered.length && !toFollow?.items.length && !m.claims.length;
  return (
    <Section title="Perlu tindakan">
      {empty ? (
        <p className="text-sm text-muted-foreground">Tidak ada yang perlu ditindak sekarang.</p>
      ) : (
        <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 xl:grid-cols-3">
          {m.unanswered.length > 0 && (
            <ActionList
              id="aksi-unanswered"
              title="Belum dibalas lebih dari 24 jam"
              total={m.unanswered.length}
              items={m.unanswered}
              render={(u) => (
                <li key={u.chatId}>
                  <ChatLink chat={u} />
                  <span className="block text-muted-foreground">
                    {u.staffName} · menunggu sejak {formatDateTime(u.waitingSince)}
                  </span>
                </li>
              )}
            />
          )}
          {toFollow && toFollow.items.length > 0 && (
            <ActionList
              id="aksi-follow"
              title="Perlu dihubungi lagi"
              total={toFollow.total}
              items={toFollow.items}
              render={(i) => (
                <li key={i.chatId}>
                  <ChatLink chat={i} />
                  <span className="block text-muted-foreground">
                    {i.staffName} · dihubungi {formatDateTime(i.contactedAt)}
                  </span>
                </li>
              )}
            />
          )}
          {m.claims.length > 0 && (
            <ActionList
              id="aksi-claims"
              title="Klaim terlarang"
              total={m.claims.length}
              items={m.claims}
              render={(c) => (
                <li key={`${c.chatId}-${c.sentAt}`}>
                  <ChatLink chat={c} />
                  <span className="block text-muted-foreground">
                    {c.staffName} · {formatDateTime(c.sentAt)} · {c.label}
                  </span>
                  <span className="block [overflow-wrap:anywhere]">“{c.quote}”</span>
                </li>
              )}
            />
          )}
        </div>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- tabel staf

const fast = (r: ReportReplySpeed) => r.within5 + r.within60;
const speedTotal = (r: ReportReplySpeed) => r.within5 + r.within60 + r.within1440 + r.over1440;

interface StaffRow {
  id: string;
  name: string;
  reach?: ReportOutreach;
  speed?: ReportReplySpeed;
  totals?: ReportTotals;
  claims: number;
}

export function StaffTable({
  m,
  baseline,
  ai,
}: {
  m: ReportMetrics;
  baseline: Baseline | null;
  ai: boolean;
}) {
  const o = m.outreach;
  const team = o ? replyRate(o.current) : null;
  // "Dibalas ≤ 1 jam" dan "Belum dihubungi lagi" sudah ada ringkasannya di bagian lain; di sini disembunyikan dulu.
  const [more, setMore] = useState(false);
  useOpenForPrint(setMore);
  const ids = new Map<string, string>();
  for (const s of [...(o?.staff ?? []), ...m.staff, ...(m.replySpeed?.staff ?? [])])
    ids.set(s.userId, s.name);
  const rows: StaffRow[] = [...ids].map(([id, name]) => ({
    id,
    name,
    reach: o?.staff.find((s) => s.userId === id),
    speed: m.replySpeed?.staff.find((s) => s.userId === id),
    totals: m.staff.find((s) => s.userId === id),
    claims: m.claims.filter((c) => c.staffName === name).length,
  }));
  rows.sort(
    (a, b) => (b.reach?.contacted ?? 0) - (a.reach?.contacted ?? 0) || a.name.localeCompare(b.name),
  );
  if (!rows.length) return null;
  const all: StaffRow = {
    id: 'all',
    name: 'Semua staf',
    reach: o?.current,
    speed: m.replySpeed?.total,
    totals: m.current,
    claims: m.claims.length,
  };

  const rateCell = (r: ReportOutreach | undefined, isTeam: boolean) => {
    if (!r) return '–';
    const x = replyRate(r);
    if (!x.closed || x.value === null) return <span className="text-muted-foreground">–</span>;
    const small = x.closed < MIN_RATE_SAMPLE;
    const low = !isTeam && !small && !!team && team.value !== null && x.value <= team.value - 0.15;
    return (
      <>
        <span className={cn(small && 'text-muted-foreground')}>{pct(x.value)}%</span>
        <span className="block text-xs font-normal text-muted-foreground">
          {r.replied} dari {x.closed}
          {small ? ', sampel kecil' : ''}
        </span>
        {low && (
          <span className="block text-xs font-normal text-destructive">jauh di bawah tim</span>
        )}
      </>
    );
  };
  const line = (r: StaffRow) => {
    const total = r.speed ? speedTotal(r.speed) : 0;
    const med = r.totals?.medianReplyMinutes ?? null;
    return (
      <>
        <TableCell data-label="Dihubungi" className={cn(STACK.cell, 'tabular-nums')}>
          {r.reach ? r.reach.contacted : '–'}
        </TableCell>
        <TableCell data-label="Tingkat balas" className={cn(STACK.cell, 'tabular-nums')}>
          {rateCell(r.reach, r.id === 'all')}
        </TableCell>
        {more && (
          <TableCell data-label="Dibalas ≤ 1 jam" className={cn(STACK.cell, 'tabular-nums')}>
            {total && r.speed ? (
              <>
                {pct(fast(r.speed) / total)}%
                <span className="block text-xs font-normal text-muted-foreground">
                  dari {total}
                </span>
              </>
            ) : (
              '–'
            )}
          </TableCell>
        )}
        <TableCell data-label="Waktu balas" className={cn(STACK.cell, 'tabular-nums')}>
          {med === null ? '–' : minutesText(med)}
        </TableCell>
        {more && (
          <TableCell data-label="Belum dihubungi lagi" className={cn(STACK.cell, 'tabular-nums')}>
            {r.reach && r.reach.notReplied > 0 ? (
              <>
                {r.reach.noFollowUp}
                <span className="block text-xs font-normal text-muted-foreground">
                  dari {r.reach.notReplied}
                </span>
              </>
            ) : (
              '–'
            )}
          </TableCell>
        )}
        {ai && (
          <TableCell data-label="Berminat (AI)" className={cn(STACK.cell, 'tabular-nums')}>
            {r.reach && r.reach.analyzedReplies > 0
              ? `${r.reach.interested} dari ${r.reach.analyzedReplies}`
              : '–'}
          </TableCell>
        )}
        <TableCell data-label="Menunggu > 24 jam" className={cn(STACK.cell, 'tabular-nums')}>
          {r.totals ? r.totals.unanswered : '–'}
        </TableCell>
        <TableCell data-label="Klaim" className={cn(STACK.cell, 'tabular-nums')}>
          {r.claims}
        </TableCell>
      </>
    );
  };

  const sticky = 'sticky left-0 z-10 whitespace-nowrap bg-card max-sm:static max-sm:bg-transparent';
  return (
    <Section title="Per staf">
      <div className="mb-2 flex justify-end print:hidden">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-expanded={more}
          className="min-h-11 sm:min-h-8"
          onClick={() => setMore(!more)}
        >
          {more ? 'Sembunyikan kolom lain' : 'Tampilkan semua kolom'}
        </Button>
      </div>
      <div className="overflow-x-auto">
        <Table className={STACK.body}>
          <TableHeader className={STACK.head}>
            <TableRow>
              <TableHead className={sticky}>Staf</TableHead>
              <TableHead>Dihubungi</TableHead>
              <TableHead>Tingkat balas</TableHead>
              {more && <TableHead>Dibalas ≤ 1 jam</TableHead>}
              <TableHead>Waktu balas</TableHead>
              {more && <TableHead>Belum dihubungi lagi</TableHead>}
              {ai && <TableHead>Berminat (AI)</TableHead>}
              <TableHead>Menunggu &gt; 24 jam</TableHead>
              <TableHead>Klaim</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className={STACK.body}>
            {[all, ...rows].map((r) => (
              <TableRow
                key={r.id}
                className={cn(STACK.row, r.id === 'all' && 'font-semibold max-sm:bg-muted/40')}
              >
                <TableCell className={cn('font-medium', sticky, STACK.title)}>{r.name}</TableCell>
                {line(r)}
              </TableRow>
            ))}
            {baseline && (
              <TableRow className={cn('text-muted-foreground', STACK.row)}>
                <TableCell
                  className={cn(
                    'sticky left-0 z-10 bg-card font-medium max-sm:static max-sm:bg-transparent',
                    STACK.title,
                  )}
                >
                  Rata-rata {baseline.weeks} minggu
                </TableCell>
                <TableCell className="max-sm:hidden">–</TableCell>
                <TableCell data-label="Tingkat balas" className={cn('tabular-nums', STACK.cell)}>
                  {baseline.replyRate === null ? '–' : `${pct(baseline.replyRate)}%`}
                </TableCell>
                {more && <TableCell className="max-sm:hidden">–</TableCell>}
                <TableCell data-label="Waktu balas" className={cn('tabular-nums', STACK.cell)}>
                  {baseline.medianReplyMinutes === null
                    ? '–'
                    : minutesText(baseline.medianReplyMinutes)}
                </TableCell>
                {more && <TableCell className="max-sm:hidden">–</TableCell>}
                {ai && <TableCell className="max-sm:hidden">–</TableCell>}
                <TableCell className="max-sm:hidden">–</TableCell>
                <TableCell className="max-sm:hidden">–</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <p className="mt-3 max-w-prose text-xs text-muted-foreground">
        Persentase dari kurang dari {MIN_RATE_SAMPLE} nomor ditandai sampel kecil dan tidak dinilai.
        Tingkat balas dipengaruhi kualitas daftar nomor, bukan hanya kerja staf.
      </p>
    </Section>
  );
}

// ---------------------------------------------------------------- kecepatan balas

export function SpeedSection({ speed }: { speed: NonNullable<ReportMetrics['replySpeed']> }) {
  const t = speed.total;
  const total = speedTotal(t);
  if (!total) return null;
  return (
    <Section title="Kecepatan membalas pelanggan">
      <p className="mb-3 text-sm">
        <span className="font-semibold tabular-nums">{pct(fast(t) / total)}%</span> pesan pelanggan
        dibalas dalam 1 jam ({fast(t)} dari {total}).
      </p>
      <SegBar
        label={`${t.within5} sampai 5 menit, ${t.within60} sampai 1 jam, ${t.within1440} sampai 24 jam, ${t.over1440} lebih dari 24 jam`}
        segs={[
          { label: 'Sampai 5 menit', value: t.within5, className: 'bg-success' },
          { label: '5 menit sampai 1 jam', value: t.within60, className: 'bg-success/55' },
          { label: '1 sampai 24 jam', value: t.within1440, className: 'bg-muted-foreground/45' },
          { label: 'Lebih dari 24 jam', value: t.over1440, className: 'bg-destructive/70' },
        ]}
      />
    </Section>
  );
}

// ---------------------------------------------------------------- cara menghitung

export function Method() {
  return (
    <details className="rounded-lg border bg-card p-4 text-sm print:hidden">
      <summary className="cursor-pointer font-medium focus-visible:outline-2 focus-visible:outline-ring">
        Cara menghitung angka di halaman ini
      </summary>
      <ul className="mt-3 max-w-prose list-disc space-y-1.5 pl-5 text-muted-foreground">
        <li>
          Nomor dihubungi: nomor yang pesan pertamanya sejak awal dikirim staf pada periode ini.
          Pelanggan yang menghubungi lebih dulu tidak dihitung.
        </li>
        <li>
          Membalas: balasan apa pun dari pelanggan dalam 3 hari sejak pesan pertama. Tingkat balas
          hanya dari nomor yang batas 3 harinya sudah lewat; yang masih menunggu belum dihitung,
          jadi angka periode terbaru bisa naik.
        </li>
        <li>
          Belum dihubungi lagi: dari yang tidak membalas, staf tidak mengirim pesan lagi dalam 3
          hari itu. Pesan berjarak kurang dari 6 jam dari pesan sebelumnya dianggap satu kontak.
        </li>
        <li>
          Waktu balas: dari pesan pelanggan yang menunggu sampai balasan pertama staf. Malam dan
          hari libur ikut dihitung.
        </li>
        <li>
          Tanpa WhatsApp: nomor yang dicek pada periode ini lewat Cek nomor, chat baru, atau kirim
          terjadwal.
        </li>
        <li>
          Patokan: rata-rata sampai 4 laporan mingguan tersimpan sebelum periode ini, memakai angka
          saat laporan itu dibuat (jadi tingkat balasnya sedikit lebih rendah dari hasil akhir).
          Bila belum ada 2 minggu, pembandingnya periode sebelumnya yang sama panjang.
        </li>
        <li>
          Persentase dari kurang dari {MIN_RATE_SAMPLE} nomor tidak dinilai. Kesimpulan di atas
          disusun dengan aturan tetap, bukan AI.
        </li>
      </ul>
    </details>
  );
}
