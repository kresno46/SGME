'use client';

import { PERMISSIONS } from '@smge/shared';
import { RequirePermission } from '@/components/guards';
import { ReportCostsPage } from '@/features/reports/costs-page';

export default function Page() {
  return (
    <RequirePermission permission={PERMISSIONS.ANALYTICS_READ} superAdminOnly>
      <ReportCostsPage />
    </RequirePermission>
  );
}
