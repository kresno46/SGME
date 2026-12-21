'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const TABS = [
  { href: '/reports', label: 'WhatsApp' },
  { href: '/reports/leads', label: 'Prospek' },
  { href: '/reports/tiktok', label: 'TikTok' },
  { href: '/reports/compliance', label: 'Aturan & izin' },
];

/** Bagian-bagian menu Reporting. Tautan biasa, bukan Tabs: tiap bagian punya alamat sendiri. */
export function ReportingNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Bagian reporting" className="mb-6 flex overflow-x-auto border-b print:hidden">
      {TABS.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              '-mb-px inline-flex min-h-11 items-center whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors sm:px-4',
              active
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
