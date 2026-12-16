import type { ReportChatRef } from '@smge/types';
import Link from 'next/link';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/primitives';

export const minutes = (m: number | null) =>
  m === null
    ? 'Tidak ada balasan'
    : m < 60
      ? `${m} menit`
      : `${Math.floor(m / 60)} jam ${m % 60} menit`;

export function ChatLink({ chat }: { chat: ReportChatRef }) {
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

/** `ai` memberi penanda pada bagian yang ditulis atau dibaca AI, dan bingkai putus-putus supaya beda dari angka hitungan kode. */
export function Section({
  title,
  ai,
  children,
}: {
  title: string;
  ai?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={ai ? 'border-dashed border-primary/60' : undefined}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {title}
          {ai && <Badge>{ai}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** Judul kelompok bagian: menjelaskan dari mana angka atau teks di bawahnya berasal. */
export function GroupHeading({ title, note }: { title: string; note: string }) {
  return (
    <div className="pt-2">
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{note}</p>
    </div>
  );
}
