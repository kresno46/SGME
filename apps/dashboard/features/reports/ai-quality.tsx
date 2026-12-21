'use client';

import { REPORT_QUESTION_MAX, reportAskSchema } from '@smge/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge, Input, Label } from '@/components/ui/primitives';
import { ApiError } from '@/lib/api';
import { useAskReport, useRateInsight, useReportAccuracy } from './api';
import { Section } from './parts';

const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Gagal. Coba lagi sebentar lagi.';

/** Seberapa sering analisis AI dinilai benar oleh staf. Tanpa penilaian, tidak ada cara tahu AI-nya tepat atau tidak. */
export function AccuracyNote() {
  const { data } = useReportAccuracy();
  if (!data) return null;
  const rated = data.right + data.wrong;
  return (
    <p className="mb-3 text-sm text-muted-foreground">
      {rated
        ? `Menurut penilaian staf, ${data.right} dari ${rated} analisis AI benar (${Math.round((data.right / rated) * 100)}%).`
        : 'Belum ada analisis yang dinilai. Tandai Benar atau Salah di bawah supaya ketepatan AI bisa diukur.'}
    </p>
  );
}

/** Dua tombol penilaian satu analisis; menekan tombol yang sama lagi menghapus penilaian. */
export function Rating({ chatId }: { chatId: string }) {
  const { data } = useReportAccuracy();
  const rate = useRateInsight();
  const current = rate.isPending ? rate.variables?.verdict : data?.verdicts[chatId];
  return (
    <div
      className="mt-1.5 flex items-center gap-2 print:hidden"
      role="group"
      aria-label="Penilaian analisis AI"
    >
      <span className="text-xs text-muted-foreground">Analisis ini:</span>
      {(['RIGHT', 'WRONG'] as const).map((v) => (
        <Button
          key={v}
          type="button"
          size="sm"
          variant={current === v ? 'default' : 'outline'}
          aria-pressed={current === v}
          disabled={!data || rate.isPending}
          className="min-h-11 sm:min-h-8"
          onClick={() =>
            rate.mutate(
              { chatId, verdict: current === v ? null : v },
              { onError: (e) => toast.error(errorText(e)) },
            )
          }
        >
          {v === 'RIGHT' ? 'Benar' : 'Salah'}
        </Button>
      ))}
    </div>
  );
}

const EXAMPLES = [
  'Siapa yang paling perlu dihubungi lagi sekarang?',
  'Kenapa tingkat balas berubah dibanding sebelumnya?',
  'Staf mana yang perlu dibantu?',
];

interface Qa {
  question: string;
  answer: string;
  enoughData: boolean;
}

/** Tanya jawab atas satu laporan tersimpan. AI hanya melihat angka dan hasil analisis di laporan itu. */
export function AskPanel({ reportId }: { reportId: string }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Qa[]>([]);
  const ask = useAskReport(reportId);
  const parsed = reportAskSchema.safeParse({ question });

  const submit = (q: string) => {
    const input = reportAskSchema.safeParse({ question: q });
    if (!input.success) return;
    ask.mutate(input.data, {
      onSuccess: (a) => {
        setHistory((h) => [{ question: input.data.question, ...a }, ...h].slice(0, 5));
        setQuestion('');
      },
      onError: (e) => toast.error(errorText(e)),
    });
  };

  return (
    <div className="print:hidden">
      <Section title="Tanya AI tentang laporan ini" ai="Dijawab AI">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            submit(question);
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="report-question">Pertanyaan</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="report-question"
                value={question}
                maxLength={REPORT_QUESTION_MAX}
                onChange={(e) => setQuestion(e.target.value)}
                className="min-h-11 sm:min-h-9"
              />
              <Button
                type="submit"
                disabled={!parsed.success || ask.isPending}
                className="min-h-11 sm:min-h-9"
              >
                {ask.isPending && <Loader2 className="animate-spin" />}
                Tanya
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              AI menjawab hanya dari angka dan hasil analisis di laporan ini, tidak membaca chat
              lagi. Jangan menulis nama atau nomor pelanggan.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((q) => (
              <Button
                key={q}
                type="button"
                variant="outline"
                size="sm"
                disabled={ask.isPending}
                className="h-auto min-h-11 max-w-full shrink whitespace-normal py-2 text-left sm:min-h-8"
                onClick={() => submit(q)}
              >
                {q}
              </Button>
            ))}
          </div>
        </form>
        {!!history.length && (
          <ul className="mt-4 space-y-4 border-t pt-4 text-sm" aria-live="polite">
            {history.map((h, i) => (
              <li key={`${i}-${h.question}`} className="space-y-1">
                <p className="font-medium">{h.question}</p>
                <p>{h.answer}</p>
                {!h.enoughData && <Badge variant="warning">Data laporan tidak cukup</Badge>}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
