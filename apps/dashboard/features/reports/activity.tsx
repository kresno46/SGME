'use client';

import { hourRange, peakWindow } from '@smge/shared';
import type { ReportMetrics } from '@smge/types';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Fold } from './parts';

const AXIS = { fontSize: 11, fill: 'var(--muted-foreground)' };
const WIB = 'Asia/Jakarta';

interface Point {
  label: string;
  /** Teks tooltip bila label sumbu dipersingkat */
  full?: string;
  value: number;
  /** Batang yang ikut rentang tersibuk disorot; yang lain diredam */
  hot?: boolean;
}

function MiniBar({
  title,
  unit,
  data,
  note,
  interval,
}: {
  title: string;
  unit: string;
  data: Point[];
  note?: string;
  interval?: number | 'preserveStartEnd';
}) {
  const total = data.reduce((n, p) => n + p.value, 0);
  const emphasis = data.some((p) => p.hot);
  return (
    <div>
      <h4 className="text-sm font-semibold">
        {title} <span className="font-normal text-muted-foreground tabular-nums">({total})</span>
      </h4>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      <div className="mt-2 h-40" role="img" aria-label={`${title}: total ${total} ${unit}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis
              dataKey="label"
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              interval={interval}
            />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip
              cursor={{ fill: 'var(--muted)' }}
              formatter={(v) => [`${v} ${unit}`, '']}
              separator=""
              labelFormatter={(l, payload) => payload?.[0]?.payload?.full ?? String(l)}
              contentStyle={{
                background: 'var(--popover)',
                border: '1px solid var(--border)',
                borderRadius: 8,
                fontSize: 12,
                color: 'var(--popover-foreground)',
              }}
            />
            <Bar dataKey="value" radius={[3, 3, 0, 0]} maxBarSize={28}>
              {data.map((p) => (
                <Cell
                  key={p.label}
                  fill={emphasis && !p.hot ? 'var(--muted-foreground)' : 'var(--chart-volume)'}
                  fillOpacity={emphasis && !p.hot ? 0.35 : 1}
                />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const dayParts = (day: string) => {
  const d = new Date(`${day}T12:00:00+07:00`);
  const f = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('id-ID', { ...o, timeZone: WIB }).format(d);
  return {
    weekday: f({ weekday: 'short' }),
    num: f({ day: 'numeric' }),
    full: f({ weekday: 'short', day: 'numeric', month: 'short' }),
  };
};

/** Ritme per hari (nomor dihubungi, pesan keluar dan masuk) dan jam tersibuk pesan, semuanya menurut WIB. */
export function ActivitySection({
  activity,
}: {
  activity: NonNullable<ReportMetrics['activity']>;
}) {
  const { days, hours } = activity;
  const messages = days.reduce((n, d) => n + d.inbound + d.outbound, 0);
  if (!messages) return null;
  const inPeak = peakWindow(hours.inbound);
  const outPeak = peakWindow(hours.outbound);
  const hourly = (counts: number[], peak: ReturnType<typeof peakWindow>): Point[] =>
    counts.map((value, h) => ({
      label: String(h).padStart(2, '0'),
      value,
      hot: !!peak && h >= peak.from && h < peak.to,
    }));
  const daily = (key: 'contacted' | 'outbound' | 'inbound'): Point[] =>
    days.map((d) => {
      const p = dayParts(d.day);
      // Seminggu: nama hari (terlihat akhir pekan sepi); lebih panjang: tanggal saja.
      return { label: days.length <= 7 ? p.weekday : p.num, full: p.full, value: d[key] };
    });

  const peaks = [
    inPeak && `Pesan masuk paling ramai jam ${hourRange(inPeak)} WIB`,
    outPeak && `pesan keluar jam ${hourRange(outPeak)}`,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <Fold title="Ritme harian dan jam sibuk" summary={peaks || 'Buka untuk melihat grafiknya'}>
      <div className="grid gap-x-6 gap-y-6 lg:grid-cols-3">
        <MiniBar
          title="Nomor dihubungi per hari"
          unit="nomor"
          data={daily('contacted')}
          interval="preserveStartEnd"
        />
        <MiniBar
          title="Pesan keluar per hari"
          unit="pesan"
          data={daily('outbound')}
          interval="preserveStartEnd"
        />
        <MiniBar
          title="Pesan masuk per hari"
          unit="pesan"
          data={daily('inbound')}
          interval="preserveStartEnd"
        />
      </div>
      <div className="mt-8 grid gap-x-6 gap-y-6 lg:grid-cols-2">
        <MiniBar
          title="Pesan masuk per jam"
          unit="pesan"
          data={hourly(hours.inbound, inPeak)}
          interval={2}
          note={
            inPeak
              ? `Tersibuk jam ${hourRange(inPeak)} WIB`
              : 'Terlalu sedikit pesan untuk menentukan jam tersibuk'
          }
        />
        <MiniBar
          title="Pesan keluar per jam"
          unit="pesan"
          data={hourly(hours.outbound, outPeak)}
          interval={2}
          note={
            outPeak
              ? `Tersibuk jam ${hourRange(outPeak)} WIB`
              : 'Terlalu sedikit pesan untuk menentukan jam tersibuk'
          }
        />
      </div>
      <p className="mt-4 max-w-prose text-xs text-muted-foreground">
        Jam menurut WIB. Dihubungi adalah nomor yang pesan pertamanya sejak awal dikirim staf pada
        hari itu. Tiap grafik punya skala sendiri supaya pesan masuk yang sedikit tetap terbaca.
      </p>
    </Fold>
  );
}
