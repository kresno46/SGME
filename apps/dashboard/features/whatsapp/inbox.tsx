'use client';

import {
  WHATSAPP_CAPTION_MAX_LENGTH,
  WHATSAPP_MAX_MESSAGE_LENGTH,
  WHATSAPP_MESSAGE_STATUS_LABELS,
} from '@smge/shared';
import type { WhatsappChatDto, WhatsappMessageDto } from '@smge/types';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Download,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  MessageCircle,
  MessageSquarePlus,
  Paperclip,
  Search,
  Send,
  Smartphone,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/common';
import {} from '@/components/ui/overlays';
import { Button } from '@/components/ui/button';
import { Badge, Card, Input, Skeleton, Textarea } from '@/components/ui/primitives';
import { useDebounce } from '@/hooks/use-debounce';
import { ApiError } from '@/lib/api';
import { cn, formatDateTime, formatRelative } from '@/lib/utils';
import { useChats, useMarkRead, useSend, useSessions, useThread } from './api';
import {
  ATTACHMENT_ACCEPT,
  formatSize,
  isAudioAttachment,
  prepareAttachment,
} from './attachment-file';
import { NewChatDialog } from './new-chat-dialog';

const chatTitle = (c: Pick<WhatsappChatDto, 'contactName' | 'contactPhone'>) =>
  c.contactName || (c.contactPhone ? `+${c.contactPhone}` : 'Kontak tanpa nama');

function Ticks({ status }: { status: WhatsappMessageDto['status'] }) {
  const label = WHATSAPP_MESSAGE_STATUS_LABELS[status];
  const cls = 'size-3.5 shrink-0';
  if (status === 'SENDING') return <Clock className={cls} aria-label={label} />;
  if (status === 'FAILED')
    return <AlertCircle className={cn(cls, 'text-destructive')} aria-label={label} />;
  if (status === 'SENT') return <Check className={cls} aria-label={label} />;
  if (status === 'DELIVERED') return <CheckCheck className={cls} aria-label={label} />;
  if (status === 'READ')
    return <CheckCheck className={cn(cls, 'text-brand-text')} aria-label={label} />;
  return null;
}

/**
 * Teks di bawah lampiran. Pesan lampiran disimpan dengan baris penanda `[Lampiran: …]` (diikuti keterangan bila ada);
 * karena lampirannya sendiri tampil, baris itu dibuang. WhatsApp mengisi isi pesan dokumen dengan nama berkas, yang
 * sudah tampil di kartu berkas.
 */
const captionOf = (m: WhatsappMessageDto) => {
  if (!m.media) return m.body;
  const text = m.body.replace(/^\[Lampiran: [^\]]*\]\n?/, '');
  return text.trim() === m.media.filename ? '' : text;
};

/** Pratinjau daftar chat: pesan gambar tanpa keterangan tertulis `[Lampiran: image/…]`, ditampilkan sebagai "Gambar". */
function previewLabel(preview: string | null) {
  if (!preview) return 'Belum ada pesan';
  const kind = /^\[Lampiran: (image|video|audio)\/[^\]]*\]$/.exec(preview)?.[1];
  return kind ? { image: 'Gambar', video: 'Video', audio: 'Suara' }[kind] : preview;
}

function MessageImage({ m, onLoad }: { m: WhatsappMessageDto; onLoad?: () => void }) {
  const [failed, setFailed] = useState(false);
  // Stiker WhatsApp berupa WebP tanpa keterangan: ditampilkan kecil, bukan sebesar foto.
  const sticker = m.media?.mimetype === 'image/webp' && !captionOf(m).trim();
  if (failed) return <p className="text-muted-foreground">[Gambar tidak bisa dimuat]</p>;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- diambil dari API dengan cookie sesi, bukan dari next/image
    <img
      src={`/api/whatsapp/messages/${m.id}/media`}
      alt={sticker ? 'Stiker' : 'Gambar'}
      loading="lazy"
      onLoad={onLoad}
      onError={() => setFailed(true)}
      className={cn(
        'mb-1 h-auto rounded-lg object-contain',
        sticker ? 'max-h-36 max-w-36' : 'max-h-72 max-w-full',
      )}
    />
  );
}

function MessageVideo({ m, onLoad }: { m: WhatsappMessageDto; onLoad?: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <p className="text-muted-foreground">[Video tidak bisa diputar]</p>;
  return (
    <video
      src={`/api/whatsapp/messages/${m.id}/media`}
      controls
      playsInline
      preload="metadata"
      aria-label="Video"
      onLoadedMetadata={onLoad}
      onError={() => setFailed(true)}
      className="mb-1 max-h-72 max-w-full rounded-lg"
    />
  );
}

const mediaUrl = (m: WhatsappMessageDto, download = false) =>
  `/api/whatsapp/messages/${m.id}/media${download ? '?download=1' : ''}`;

/** Unduh berkas asli dari database; nama berkas dibawa server lewat Content-Disposition. */
function DownloadLink({ m, label = 'Unduh' }: { m: WhatsappMessageDto; label?: string }) {
  return (
    <a
      href={mediaUrl(m, true)}
      download
      className="inline-flex min-h-8 items-center gap-1 rounded-md text-xs font-medium text-brand-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Download className="size-3.5" aria-hidden />
      {label}
    </a>
  );
}

/** Suara, PDF, dan dokumen lain: kartu dengan nama berkas, ukuran, pemutar (suara), Pratinjau (PDF), dan Unduh. */
function MessageFile({ m }: { m: WhatsappMessageDto }) {
  const media = m.media!;
  const isAudio = media.mimetype.startsWith('audio/');
  const name = media.filename ?? (isAudio ? 'Pesan suara' : 'Berkas');
  return (
    <div className="mb-1 min-w-52 space-y-2 rounded-lg border bg-background/40 p-2.5">
      <div className="flex items-center gap-2.5">
        <FileText className="size-8 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0">
          <p className="break-words text-sm font-medium [overflow-wrap:anywhere]">{name}</p>
          <p className="text-xs text-muted-foreground">{formatSize(media.size)}</p>
        </div>
      </div>
      {isAudio && (
        <audio src={mediaUrl(m)} controls preload="none" aria-label={name} className="w-full" />
      )}
      <div className="flex flex-wrap items-center gap-x-4">
        {media.mimetype === 'application/pdf' && (
          <a
            href={mediaUrl(m)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-8 items-center gap-1 rounded-md text-xs font-medium text-brand-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Pratinjau
          </a>
        )}
        <DownloadLink m={m} />
      </div>
    </div>
  );
}

function Bubble({ m, onMediaLoad }: { m: WhatsappMessageDto; onMediaLoad?: () => void }) {
  const out = m.direction === 'OUTBOUND';
  return (
    <div className={cn('flex', out ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-xs sm:max-w-[70%]',
          out
            ? 'rounded-br-sm border border-primary/30 bg-primary/15'
            : 'rounded-bl-sm border bg-card',
        )}
      >
        {m.media &&
          (m.media.mimetype.startsWith('video/') ? (
            <>
              <MessageVideo m={m} onLoad={onMediaLoad} />
              <DownloadLink m={m} />
            </>
          ) : m.media.mimetype.startsWith('image/') ? (
            <>
              <MessageImage m={m} onLoad={onMediaLoad} />
              <DownloadLink m={m} />
            </>
          ) : (
            <MessageFile m={m} />
          ))}
        {(!m.media || captionOf(m).trim()) && (
          <p className="whitespace-pre-wrap break-words">{captionOf(m)}</p>
        )}
        <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground">
          <span title={formatDateTime(m.sentAt)}>
            {new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(
              new Date(m.sentAt),
            )}
          </span>
          {out && <Ticks status={m.status} />}
        </p>
        {m.status === 'FAILED' && (
          <p className="mt-1 text-xs text-destructive">
            {m.failureReason === 'timeout' || m.failureReason === 'stuck'
              ? 'Status tidak pasti; periksa ponsel sebelum mengirim ulang.'
              : `Gagal terkirim${m.failureReason ? ` (${m.failureReason})` : ''}. Kirim ulang dari kotak balasan.`}
          </p>
        )}
      </div>
    </div>
  );
}

function newClientId() {
  return crypto.randomUUID().replaceAll('-', '');
}

/** Sama dengan batas kirim per chat per menit bawaan server. */
const MAX_FILES = 10;
type Attachment = { id: string; file: File };

function Composer({ chatId, disabledReason }: { chatId: string; disabledReason: string | null }) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  // Satu ID per niat kirim; dipakai ulang saat mencoba lagi setelah gagal agar tidak terkirim ganda.
  const clientId = useRef(newClientId());
  const send = useSend(chatId);
  // Keterangan menempel pada berkas pertama yang bukan suara: voice note tidak punya caption.
  const captioned = files.find((f) => !isAudioAttachment(f.file.name));
  const captionTooLong = !!files.length && text.trim().length > WHATSAPP_CAPTION_MAX_LENGTH;
  const voiceWithText = !!files.length && !captioned && !!text.trim();
  const ready =
    (!!files.length || !!text.trim()) &&
    !captionTooLong &&
    !voiceWithText &&
    !preparing &&
    !sending;

  const pick = async (picked: File[]) => {
    if (!picked.length) return;
    setPreparing(true);
    const added: Attachment[] = [];
    for (const f of picked.slice(0, MAX_FILES - files.length))
      try {
        added.push({ id: newClientId(), file: await prepareAttachment(f) });
      } catch (e) {
        toast.error(`${f.name}: ${e instanceof Error ? e.message : 'tidak bisa dipakai'}`);
      }
    if (picked.length > MAX_FILES - files.length)
      toast.error(`Maksimal ${MAX_FILES} berkas sekali kirim`);
    setFiles((cur) => [...cur, ...added]);
    setPreparing(false);
    if (picker.current) picker.current.value = '';
  };

  /** Server memberi jarak antar pesan (429); berkas berikutnya menunggu sebentar lalu dicoba lagi. */
  const sendWaiting = async (input: Parameters<typeof send.mutateAsync>[0]) => {
    for (let attempt = 0; ; attempt++)
      try {
        return await send.mutateAsync(input);
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 429) || attempt >= 4) throw e;
        await new Promise((done) => setTimeout(done, 2_500));
      }
  };

  const submit = async () => {
    if (!ready) return;
    setSending(true);
    const body = text.trim();
    try {
      if (!files.length) {
        await sendWaiting({ text: body, clientMessageId: clientId.current });
        clientId.current = newClientId();
        setText('');
      }
      // Berurutan; yang sudah terkirim langsung hilang dari daftar, jadi mengulang hanya mengirim sisanya.
      for (const item of files) {
        const caption = item === captioned ? body : '';
        await sendWaiting({ text: caption, clientMessageId: item.id, file: item.file });
        setFiles((cur) => cur.filter((f) => f.id !== item.id));
        if (caption) setText('');
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Pesan gagal dikirim');
    } finally {
      setSending(false);
    }
  };

  if (disabledReason)
    return (
      <p className="border-t bg-muted/40 p-3 text-center text-sm text-muted-foreground">
        {disabledReason}
      </p>
    );

  return (
    <div className="space-y-2 border-t p-3">
      {files.length > 0 && (
        <ul className="max-h-40 space-y-1 overflow-y-auto" aria-label="Berkas yang akan dikirim">
          {files.map(({ id, file }) => (
            <li
              key={id}
              className="flex items-center gap-2 rounded-md border bg-card py-1 pl-3 pr-1 text-sm"
            >
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {formatSize(file.size)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Hapus lampiran ${file.name}`}
                disabled={sending}
                onClick={() => setFiles((cur) => cur.filter((f) => f.id !== id))}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {captionTooLong && (
        <p role="alert" className="text-xs text-destructive">
          Keterangan lampiran maksimal {WHATSAPP_CAPTION_MAX_LENGTH} karakter.
        </p>
      )}
      {voiceWithText && (
        <p role="alert" className="text-xs text-destructive">
          Pesan suara tidak bisa diberi keterangan. Kosongkan teks, kirim suaranya dulu.
        </p>
      )}
      <div className="flex items-end gap-2">
        <input
          ref={picker}
          type="file"
          multiple
          accept={ATTACHMENT_ACCEPT}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => void pick(Array.from(e.target.files ?? []))}
        />
        <Button
          variant="outline"
          size="icon"
          className="shrink-0"
          aria-label="Lampirkan berkas"
          title="Lampirkan berkas (bisa lebih dari satu)"
          disabled={preparing || sending || files.length >= MAX_FILES}
          onClick={() => picker.current?.click()}
        >
          {preparing ? <Loader2 className="animate-spin" /> : <Paperclip />}
        </Button>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void submit();
            }
          }}
          maxLength={WHATSAPP_MAX_MESSAGE_LENGTH}
          rows={2}
          placeholder={
            files.length ? 'Keterangan (opsional)' : 'Tulis balasan… (Ctrl/⌘ + Enter untuk kirim)'
          }
          aria-label="Balasan WhatsApp"
          className="min-h-12 min-w-0 resize-none"
        />
        <Button onClick={() => void submit()} disabled={!ready} aria-label="Kirim pesan">
          {sending ? <Loader2 className="animate-spin" /> : <Send />}
          <span className="hidden sm:inline">Kirim</span>
        </Button>
      </div>
    </div>
  );
}

function Thread({ chatId, onBack }: { chatId: string; onBack: () => void }) {
  const thread = useThread(chatId);
  const markRead = useMarkRead();
  const bottom = useRef<HTMLDivElement>(null);
  const unread = thread.data?.chat.unreadCount ?? 0;
  const count = thread.data?.messages.length ?? 0;

  useEffect(() => {
    if (unread > 0) markRead.mutate(chatId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hanya saat jumlah belum dibaca berubah
  }, [chatId, unread]);

  // Gambar menambah tinggi setelah dimuat. Selama pengguna berada di dasar thread, tetap di dasar; bila sedang
  // membaca pesan lama, posisinya tidak ditarik.
  const atEnd = useRef(true);
  const scrollToEnd = () => bottom.current?.scrollIntoView({ block: 'end' });
  useEffect(() => {
    atEnd.current = true;
    scrollToEnd();
  }, [chatId, count]);

  if (thread.isLoading || !thread.data)
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="ml-auto h-10 w-1/2" />
        <Skeleton className="h-10 w-3/5" />
      </div>
    );

  const { chat, messages, canReply, replyBlockedReason } = thread.data;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b p-3">
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          onClick={onBack}
          aria-label="Kembali ke daftar chat"
        >
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{chatTitle(chat)}</p>
          <p className="truncate text-xs text-muted-foreground">
            {chat.contactPhone
              ? chat.contactName
                ? `+${chat.contactPhone} · `
                : ''
              : 'Nomor disembunyikan WhatsApp · '}
            {`via ${chat.session.label}`}
            {!chat.mine && chat.owner && ` (milik ${chat.owner.name})`}
          </p>
        </div>
      </div>
      <div
        className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/30 p-4"
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
      >
        {messages.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {canReply
              ? 'Belum ada pesan. Tulis pesan pertama Anda di bawah, secara personal.'
              : 'Belum ada pesan.'}
          </p>
        ) : (
          messages.map((m) => (
            <Bubble
              key={m.id}
              m={m}
              onMediaLoad={() => {
                if (atEnd.current) scrollToEnd();
              }}
            />
          ))
        )}
        <div ref={bottom} />
      </div>
      <Composer
        key={chatId}
        chatId={chatId}
        disabledReason={canReply ? null : replyBlockedReason}
      />
    </div>
  );
}

const ALL_NUMBERS = 'all';

export function Inbox({ sessionLinked }: { sessionLinked: boolean }) {
  const mySessions = useSessions().data ?? [];
  const [pickedNumber, setNumberFilter] = useState<string | null>(null);
  // Lebih dari satu nomor: tiap nomor punya daftar chat sendiri, dan nomor pertama dibuka lebih dulu.
  const numberFilter = pickedNumber ?? (mySessions.length > 1 ? mySessions[0]!.id : ALL_NUMBERS);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  // ?chat=<id> membuka percakapan langsung, mis. dari tautan di halaman Laporan.
  const [selected, setSelected] = useState<string | null>(useSearchParams().get('chat'));
  const q = useDebounce(search, 300);
  const chats = useChats({
    search: q || undefined,
    unreadOnly,
    sessionId: numberFilter === ALL_NUMBERS ? undefined : numberFilter,
    page,
  });
  const items = useMemo(() => chats.data?.items ?? [], [chats.data]);

  return (
    <Card className="grid h-[calc(100dvh-16rem)] min-h-[28rem] grid-cols-1 overflow-hidden p-0 md:grid-cols-[22rem_1fr]">
      <div className={cn('flex min-h-0 flex-col border-r', selected && 'hidden md:flex')}>
        <div className="space-y-2 border-b p-3">
          <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari chat"
                aria-label="Cari chat"
                className="pl-8"
              />
            </div>
            <Button
              variant="outline"
              title="Mulai chat baru ke nomor atau kontak"
              aria-label="Chat baru"
              disabled={!sessionLinked}
              onClick={() => setNewChatOpen(true)}
            >
              <MessageSquarePlus /> Chat baru
            </Button>
          </div>
          {mySessions.length > 1 && (
            <div className="flex flex-wrap gap-1" role="group" aria-label="Nomor WhatsApp">
              {[
                ...mySessions.map((s) => ({ id: s.id, label: s.label })),
                { id: ALL_NUMBERS, label: 'Semua' },
              ].map((n) => (
                <button
                  key={n.id}
                  type="button"
                  aria-pressed={numberFilter === n.id}
                  onClick={() => {
                    setNumberFilter(n.id);
                    setSelected(null);
                    setPage(1);
                  }}
                  className={cn(
                    'max-w-full truncate rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                    numberFilter === n.id
                      ? 'border-primary bg-primary/10 text-brand-text'
                      : 'text-muted-foreground hover:bg-accent',
                  )}
                >
                  {n.label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setUnreadOnly((v) => !v);
              setPage(1);
            }}
            aria-pressed={unreadOnly}
            className="flex items-center gap-2 text-xs text-muted-foreground"
          >
            <Badge variant={unreadOnly ? 'default' : 'secondary'}>Belum dibaca</Badge>
            {chats.data && chats.data.unreadTotal > 0 && `${chats.data.unreadTotal} pesan baru`}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {chats.isLoading ? (
            <div className="space-y-2 p-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={MessageCircle}
              title={q || unreadOnly ? 'Tidak ada chat yang cocok' : 'Belum ada chat'}
              description={
                q || unreadOnly
                  ? 'Ubah kata kunci atau filter.'
                  : sessionLinked
                    ? 'Chat muncul di sini saat ada pesan masuk ke nomor Anda.'
                    : 'Tautkan nomor di tab "Nomor saya" untuk mulai menerima chat.'
              }
            />
          ) : (
            <ul>
              {items.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(c.id)}
                    aria-current={selected === c.id ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-start gap-3 border-b px-3 py-3 text-left transition-colors hover:bg-accent',
                      selected === c.id && 'bg-primary/10',
                    )}
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-brand-text">
                      {chatTitle(c).replace(/^\+/, '').slice(0, 2).toUpperCase()}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span
                          className={cn(
                            'truncate text-sm',
                            c.unreadCount > 0 ? 'font-semibold' : 'font-medium',
                          )}
                        >
                          {chatTitle(c)}
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {formatRelative(c.lastMessageAt)}
                        </span>
                      </span>
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs text-muted-foreground">
                          {previewLabel(c.lastMessagePreview)}
                        </span>
                        {c.unreadCount > 0 && (
                          <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                            {c.unreadCount}
                          </span>
                        )}
                      </span>
                      {(mySessions.length > 1 || !c.mine) && (
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {!c.mine && c.owner ? `${c.owner.name} · ` : ''}
                          {c.session.label}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {chats.data && chats.data.totalPages > 1 && (
          <div className="flex items-center justify-between border-t p-2 text-sm">
            <Button
              variant="ghost"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft /> Sebelumnya
            </Button>
            <span className="tabular-nums text-muted-foreground">
              {page} / {chats.data.totalPages}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={page >= chats.data.totalPages}
              onClick={() => setPage(page + 1)}
            >
              Berikutnya <ChevronRight />
            </Button>
          </div>
        )}
      </div>

      <div className={cn('min-h-0', !selected && 'hidden md:block')}>
        {selected ? (
          <Thread chatId={selected} onBack={() => setSelected(null)} />
        ) : (
          <EmptyState
            icon={MessageCircle}
            title={sessionLinked ? 'Pilih chat' : 'Nomor belum tersambung'}
            description={
              sessionLinked
                ? 'Pilih percakapan di kiri untuk membaca dan membalas, atau tekan "Chat baru" untuk menghubungi nomor lain.'
                : 'Hubungkan nomor WhatsApp dulu supaya chat bisa masuk dan Anda bisa membalas.'
            }
            action={
              sessionLinked ? undefined : (
                <Button asChild>
                  <Link href="/whatsapp?tab=numbers">
                    <Smartphone /> Hubungkan nomor
                  </Link>
                </Button>
              )
            }
            className="h-full"
          />
        )}
      </div>
      <NewChatDialog
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        defaultSessionId={numberFilter === ALL_NUMBERS ? null : numberFilter}
        onStarted={(id, sessionId) => {
          setNewChatOpen(false);
          setNumberFilter(sessionId);
          setSearch('');
          setUnreadOnly(false);
          setPage(1);
          setSelected(id);
        }}
      />
    </Card>
  );
}
