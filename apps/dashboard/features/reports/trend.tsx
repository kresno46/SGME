'use client';

import type { ReportTrendPoint } from '@smge/types';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';
import { useReportTrend } from './api';

const week = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso));
const AXIS = { fontSize: 11, fill: 'var(--muted-foreground)' };
const COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
];
/** Warna teks legenda mengikuti tema; warna seri tetap di penandanya. */
const legendText = (v: string) => <span className="text-foreground">{v}</span>;
const rate = (replied: number, notReplied: number) =>
  replied + notReplied ? Math.round((replied / (replied + notReplied)) * 100) : null;

function Chart({
  title,
  label,
  children,
}: {
  title: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      <div className="h-56" role="img" aria-label={label}>
        <ResponsiveContainer width="100%" height="100%">
          {children as React.ReactElement}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Tren mingguan dari laporan mingguan yang sudah jadi. Tiap titik adalah angka saat laporannya dibuat. */
export function TrendSection() {
  const { data } = useReportTrend();
  const points = (data ?? []).filter(
    (p): p is ReportTrendPoint & { outreach: NonNullable<ReportTrendPoint['outreach']> } =>
      !!p.outreach,
  );
  if (points.length < 2) return null;

  // Staf yang paling banyak menghubungi, maksimal lima, agar garisnya tetap terbaca.
  const totals = new Map<string, { name: string; n: number }>();
  for (const p of points)
    for (const s of p.staff)
      totals.set(s.userId, { name: s.name, n: (totals.get(s.userId)?.n ?? 0) + s.contacted });
  const top = [...totals].sort((a, b) => b[1].n - a[1].n).slice(0, 5);

  const rows = points.map((p) => ({
    week: week(p.periodStart),
    Membalas: p.outreach.replied,
    'Tidak membalas': p.outreach.notReplied,
    Menunggu: p.outreach.waiting,
    Semua: rate(p.outreach.replied, p.outreach.notReplied),
    median: p.medianReplyMinutes,
    ...Object.fromEntries(
      top.map(([id, t]) => {
        const s = p.staff.find((x) => x.userId === id);
        return [t.name, s ? rate(s.replied, s.notReplied) : null];
      }),
    ),
  }));

  return (
    <Card className="print:hidden">
      <CardHeader>
        <CardTitle>Tren {points.length} minggu terakhir</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid gap-6 lg:grid-cols-3">
          <Chart
            title="Nomor yang dihubungi"
            label="Grafik batang jumlah nomor yang dihubungi per minggu, dibagi membalas, tidak membalas, dan menunggu"
          >
            <BarChart data={rows}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="week" tick={AXIS} axisLine={false} tickLine={false} />
              <YAxis
                allowDecimals={false}
                tick={AXIS}
                axisLine={false}
                tickLine={false}
                width={32}
              />
              <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.6 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
              <Bar dataKey="Membalas" stackId="a" fill="var(--success)" />
              <Bar dataKey="Tidak membalas" stackId="a" fill="var(--muted-foreground)" />
              <Bar
                dataKey="Menunggu"
                stackId="a"
                fill="color-mix(in oklab, var(--muted-foreground) 30%, var(--card))"
              />
            </BarChart>
          </Chart>
          <Chart
            title="Tingkat balas (%)"
            label="Grafik garis tingkat balas dalam 3 hari per minggu, untuk semua staf dan per staf"
          >
            <LineChart data={rows}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="week" tick={AXIS} axisLine={false} tickLine={false} />
              <YAxis
                domain={[0, 100]}
                unit="%"
                tick={AXIS}
                axisLine={false}
                tickLine={false}
                width={40}
              />
              <Tooltip formatter={(v) => (v === null ? '-' : `${v}%`)} />
              <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
              <Line
                dataKey="Semua"
                stroke="var(--foreground)"
                strokeWidth={2.5}
                strokeDasharray="5 3"
                dot={false}
                connectNulls
              />
              {top.map(([id, t], i) => (
                <Line
                  key={id}
                  dataKey={t.name}
                  stroke={COLORS[i]}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls
                />
              ))}
            </LineChart>
          </Chart>
          <Chart
            title="Lama staf membalas pelanggan (menit)"
            label="Grafik garis lama staf membalas pelanggan per minggu, dalam menit"
          >
            <LineChart data={rows}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="week" tick={AXIS} axisLine={false} tickLine={false} />
              <YAxis tick={AXIS} axisLine={false} tickLine={false} width={40} />
              <Tooltip formatter={(v) => (v === null ? '-' : `${v} menit`)} />
              <Line
                name="Waktu balas"
                dataKey="median"
                stroke="var(--chart-3)"
                strokeWidth={2}
                dot={{ r: 3 }}
                connectNulls
              />
            </LineChart>
          </Chart>
        </div>
        <p className="mt-4 max-w-prose text-xs text-muted-foreground">
          Tiap titik adalah angka saat laporan mingguannya dibuat, jadi minggu yang baru berlalu
          masih bisa naik ketika balasan datang belakangan (lihat Sebelumnya di laporan berikutnya).
          Tingkat balas hanya dari nomor yang batas 3 harinya sudah lewat. Hanya laporan yang sudah
          memuat jangkauan nomor yang tampil.
        </p>
      </CardContent>
    </Card>
  );
}
