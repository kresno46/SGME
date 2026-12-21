'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/overlays';
import { Input, Label } from '@/components/ui/primitives';
import { useAssignableUsers } from '@/hooks/use-lookups';

const DAY = 86_400_000;
const PRESETS = [7, 30, 90];
const ALL = '__all__';

export interface Filters {
  from: string;
  to: string;
  staffId?: string;
}

/** `days` hari terakhir menurut WIB (hari ini ikut), sebagai 'YYYY-MM-DD'. */
export function lastDays(days: number) {
  const today = Date.parse(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()),
  );
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { from: iso(today - (days - 1) * DAY), to: iso(today) };
}

export function rangeError(f: Filters, maxDays: number) {
  if (!f.from || !f.to) return 'Isi tanggal awal dan akhir';
  if (f.from > f.to) return 'Tanggal awal harus sebelum tanggal akhir';
  if ((Date.parse(f.to) - Date.parse(f.from)) / DAY >= maxDays)
    return `Rentang paling panjang ${maxDays} hari`;
  return null;
}

/** Filter periode dan staf, sama di semua bagian Reporting. `children` untuk filter khusus satu bagian. */
export function ReportFilters({
  value,
  onChange,
  maxDays,
  children,
}: {
  value: Filters;
  onChange: (f: Filters) => void;
  maxDays: number;
  children?: React.ReactNode;
}) {
  const staff = useAssignableUsers();
  const error = rangeError(value, maxDays);
  const today = lastDays(1).to;
  // Tanggal disembunyikan kecuali dibuka, atau rentang yang aktif bukan salah satu tombol hari.
  const [open, setOpen] = useState(false);
  const custom = !PRESETS.some((d) => {
    const r = lastDays(d);
    return value.from === r.from && value.to === r.to;
  });
  const showDates = open || custom || !!error;
  return (
    <div className="mb-4 space-y-3 print:hidden">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Periode</span>
        {PRESETS.map((days) => {
          const range = lastDays(days);
          const on = value.from === range.from && value.to === range.to;
          return (
            <Button
              key={days}
              type="button"
              variant={on ? 'secondary' : 'ghost'}
              aria-pressed={on}
              className="min-h-11 sm:min-h-9"
              onClick={() => onChange({ ...value, ...range })}
            >
              {days} hari
            </Button>
          );
        })}
        <Button
          type="button"
          variant={showDates ? 'secondary' : 'ghost'}
          aria-expanded={showDates}
          aria-controls="filter-dates"
          className="min-h-11 sm:min-h-9"
          onClick={() => setOpen(!showDates)}
        >
          Atur tanggal
        </Button>
      </div>
      {showDates && (
        <div id="filter-dates" className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-end">
          {(['from', 'to'] as const).map((key) => (
            <div key={key} className="min-w-0 space-y-1.5">
              <Label htmlFor={`filter-${key}`}>{key === 'from' ? 'Dari' : 'Sampai'}</Label>
              <Input
                id={`filter-${key}`}
                type="date"
                max={today}
                value={value[key]}
                onChange={(e) => onChange({ ...value, [key]: e.target.value })}
                className="min-h-11 sm:min-h-9 sm:w-40"
              />
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap sm:items-end">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="filter-staff">Staf</Label>
          <Select
            value={value.staffId ?? ALL}
            onValueChange={(v) => onChange({ ...value, staffId: v === ALL ? undefined : v })}
          >
            <SelectTrigger id="filter-staff" className="min-h-11 w-full sm:min-h-9 sm:w-52">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Semua staf</SelectItem>
              {staff.data?.map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {children}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
