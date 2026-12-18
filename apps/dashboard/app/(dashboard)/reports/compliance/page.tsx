'use client';

import { PERMISSIONS } from '@smge/shared';
import { RequirePermission } from '@/components/guards';
import { CompliancePage } from '@/features/reports/compliance-page';

export default function Page() {
  return (
    <RequirePermission permission={PERMISSIONS.ANALYTICS_READ} superAdminOnly>
      <CompliancePage />
    </RequirePermission>
  );
}
