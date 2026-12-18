import { CHAT_SENTIMENT_LABELS } from '@smge/shared';
import type { ReportMetrics, ReportNarrative } from '@smge/types';
import { Badge } from '@/components/ui/primitives';
import { ChatLink, Section } from './parts';

type Variant = 'destructive' | 'warning' | 'secondary';

const PRIORITY: Record<
  NonNullable<ReportNarrative['actions'][number]['priority']>,
  [string, Variant]
> = {
  SEGERA: ['Segera', 'destructive'],
  MINGGU_INI: ['Minggu ini', 'warning'],
  BERIKUTNYA: ['Berikutnya', 'secondary'],
};
const SEVERITY: Record<
  NonNullable<ReportNarrative['problems']>[number]['severity'],
  [string, Variant]
> = {
  TINGGI: ['Tinggi', 'destructive'],
  SEDANG: ['Sedang', 'warning'],
  RENDAH: ['Rendah', 'secondary'],
};
const SENTIMENT_BAR: Record<string, string> = {
  POSITIF: 'bg-success',
  NETRAL: 'bg-muted-foreground/40',
  NEGATIF: 'bg-destructive',
};

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1 pl-5 text-sm">
    {items.map((t, i) => (
      <li key={i}>{t}</li>
    ))}
  </ul>
);

/** Laporan yang ditulis AI: ringkasan, sorotan dan masalah, langkah, per staf, suara pelanggan, dan hal untuk atasan. */
export function NarrativeSections({ n, m }: { n: ReportNarrative; m: ReportMetrics }) {
  const sentiment = m.sentiment ?? [];
  const sentimentTotal = sentiment.reduce((a, s) => a + s.count, 0);
  const questions = m.openQuestions ?? [];
  const staff = n.staffNotes.filter((s) => s.note || s.strength || s.improvement);
  const forBoss = n.decisions?.length || n.risks.length || n.dataLimits?.length;

  return (
    <>
      <Section title="Ringkasan dan langkah berikutnya" ai="Ditulis AI">
        <p className="max-w-prose text-sm leading-relaxed">{n.summary}</p>
        {n.checked && (
          <p className="mt-2 max-w-prose text-xs text-muted-foreground">
            {n.checked.removed
              ? `${n.checked.removed} kalimat dari AI tidak ditampilkan karena angkanya tidak bisa dipastikan dari data.`
              : 'Angka di teks AI diisi sistem dari data laporan.'}{' '}
            Kesimpulannya tetap ditulis AI dan bisa keliru.
          </p>
        )}
        {n.actions.length > 0 && (
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm">
            {n.actions.map((a, i) => (
              <li key={i}>
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {a.title}
                  {a.priority && (
                    <Badge variant={PRIORITY[a.priority][1]}>{PRIORITY[a.priority][0]}</Badge>
                  )}
                </p>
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
      </Section>

      {(n.highlights?.length || n.problems?.length) && (
        <Section title="Sorotan dan masalah" ai="Ditulis AI">
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-sm font-semibold">Yang berjalan baik</h4>
              {n.highlights?.length ? (
                <ul className="space-y-3 text-sm">
                  {n.highlights.map((h, i) => (
                    <li key={i}>
                      <p className="font-medium">{h.title}</p>
                      <p className="text-muted-foreground">{h.detail}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Tidak ada yang menonjol.</p>
              )}
            </div>
            <div>
              <h4 className="mb-2 text-sm font-semibold">Yang perlu perhatian</h4>
              {n.problems?.length ? (
                <ul className="space-y-3 text-sm">
                  {n.problems.map((p, i) => (
                    <li key={i}>
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        {p.title}
                        <Badge variant={SEVERITY[p.severity][1]}>
                          Dampak {SEVERITY[p.severity][0].toLowerCase()}
                        </Badge>
                      </p>
                      <p className="text-muted-foreground">{p.detail}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Tidak ada masalah besar.</p>
              )}
            </div>
          </div>
        </Section>
      )}

      {staff.length > 0 && (
        <Section title="Analisis per staf" ai="Ditulis AI">
          <ul className="grid gap-4 text-sm md:grid-cols-2">
            {staff.map((s, i) => (
              <li key={i} className="space-y-1 rounded-md border p-3">
                <p className="font-medium">{s.staff}</p>
                {s.note && <p>{s.note}</p>}
                {s.strength && (
                  <p>
                    <span className="font-medium text-emerald-700 dark:text-success">Baik: </span>
                    {s.strength}
                  </p>
                )}
                {s.improvement && (
                  <p>
                    <span className="font-medium">Perlu diperbaiki: </span>
                    {s.improvement}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(sentimentTotal > 0 || questions.length > 0 || n.customerVoice) && (
        <Section title="Suara pelanggan" ai="Dibaca AI">
          {n.customerVoice && (
            <p className="max-w-prose text-sm leading-relaxed">{n.customerVoice}</p>
          )}
          {sentimentTotal > 0 && (
            <div className="mt-4">
              <h4 className="mb-2 text-sm font-semibold">
                Nada pelanggan ({sentimentTotal} chat dibaca)
              </h4>
              <ul className="space-y-2 text-sm">
                {sentiment.map((s) => (
                  <li
                    key={s.sentiment}
                    className="grid grid-cols-[6rem_1fr_auto] items-center gap-3"
                  >
                    <span>
                      {CHAT_SENTIMENT_LABELS[s.sentiment as keyof typeof CHAT_SENTIMENT_LABELS] ??
                        s.sentiment}
                    </span>
                    <span className="h-2 rounded-full bg-muted">
                      <span
                        className={`block h-2 rounded-full ${SENTIMENT_BAR[s.sentiment] ?? 'bg-primary'}`}
                        style={{ width: `${Math.round((s.count / sentimentTotal) * 100)}%` }}
                      />
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {s.count} ({Math.round((s.count / sentimentTotal) * 100)}%)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {questions.length > 0 && (
            <div className="mt-4">
              <h4 className="mb-2 text-sm font-semibold">
                Pertanyaan yang belum dijawab ({questions.length})
              </h4>
              <ul className="space-y-2 text-sm">
                {questions.map((q) => (
                  <li key={q.chatId}>
                    <ChatLink chat={q} />
                    <span className="text-muted-foreground"> · {q.staffName}</span>
                    <p>“{q.question}”</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Section>
      )}

      {forBoss ? (
        <Section title="Untuk atasan" ai="Ditulis AI">
          <div className="space-y-4">
            {!!n.decisions?.length && (
              <div>
                <h4 className="mb-1 text-sm font-semibold">Perlu diputuskan</h4>
                <List items={n.decisions} />
              </div>
            )}
            {n.risks.length > 0 && (
              <div>
                <h4 className="mb-1 text-sm font-semibold">Risiko</h4>
                <List items={n.risks} />
              </div>
            )}
            {!!n.dataLimits?.length && (
              <div>
                <h4 className="mb-1 text-sm font-semibold">Keterbatasan data</h4>
                <List items={n.dataLimits} />
              </div>
            )}
          </div>
          <p className="mt-4 text-xs text-muted-foreground">
            Bagian bertanda AI ditulis atau dibaca AI dari angka dan percakapan di laporan ini.
            Periksa chatnya sebelum mengambil keputusan penting.
          </p>
        </Section>
      ) : null}
    </>
  );
}
