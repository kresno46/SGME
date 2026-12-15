'use client';

import { PERMISSIONS } from '@smge/shared';
import { RequirePermission } from '@/components/guards';
import { ReportsPage } from '@/features/reports/reports-page';

export default function Page() {
  return (
    <RequirePermission permission={PERMISSIONS.ANALYTICS_READ} superAdminOnly>
      <ReportsPage />
    </RequirePermission>
  );
}
