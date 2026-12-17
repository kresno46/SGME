import type { ReportAskInput, ReportCreateInput, ReportVerdictInput } from '@smge/shared';
import type {
  ReportAccuracyDto,
  ReportAnswerDto,
  ReportCostsDto,
  ReportDetailDto,
  ReportDto,
  ReportSettingsDto,
  ReportTrendPoint,
} from '@smge/types';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

const KEY = ['reports'] as const;
const busy = (r: { status: ReportDto['status'] }) =>
  r.status === 'PENDING' || r.status === 'RUNNING';

export function useReports() {
  return useQuery({
    queryKey: [...KEY, 'list'],
    queryFn: () => api.get<ReportDto[]>('/reports'),
    // Selama ada yang sedang disusun, periksa berkala.
    refetchInterval: (q) => (q.state.data?.some(busy) ? 3000 : false),
  });
}

export function useReport(id: string | null) {
  return useQuery({
    queryKey: [...KEY, 'detail', id],
    queryFn: () => api.get<ReportDetailDto>(`/reports/${id}`),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && busy(q.state.data) ? 3000 : false),
  });
}

/** Laporan langsung: dihitung server saat diminta (tanpa AI), disegarkan tiap menit. */
export function useLiveReport(range: ReportCreateInput, enabled: boolean) {
  return useQuery({
    queryKey: [...KEY, 'live', range.from, range.to],
    queryFn: () => api.get<ReportDetailDto>(`/reports/live?from=${range.from}&to=${range.to}`),
    enabled,
    refetchInterval: 60_000,
    placeholderData: keepPreviousData,
  });
}

export function useReportTrend() {
  return useQuery({
    queryKey: [...KEY, 'trend'],
    queryFn: () => api.get<ReportTrendPoint[]>('/reports/trend'),
  });
}

export function useReportCosts() {
  return useQuery({
    queryKey: [...KEY, 'costs'],
    queryFn: () => api.get<ReportCostsDto>('/reports/costs'),
    refetchInterval: (q) => (q.state.data?.reports.some(busy) ? 3000 : false),
  });
}

export function useCreateReport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ReportCreateInput) => api.post<ReportDto>('/reports', input),
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
  });
}

export function useReportSettings() {
  return useQuery({
    queryKey: [...KEY, 'settings'],
    queryFn: () => api.get<ReportSettingsDto>('/reports/settings'),
  });
}

export function useSaveReportSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (aiChatAnalysis: boolean) =>
      api.put<ReportSettingsDto>('/reports/settings', { aiChatAnalysis }),
    onSuccess: (data) => client.setQueryData([...KEY, 'settings'], data),
  });
}

export function useReportAccuracy() {
  return useQuery({
    queryKey: [...KEY, 'accuracy'],
    queryFn: () => api.get<ReportAccuracyDto>('/reports/ai-accuracy'),
  });
}

export function useRateInsight() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ chatId, verdict }: { chatId: string } & ReportVerdictInput) =>
      api.put<ReportAccuracyDto>(`/reports/insights/${chatId}/verdict`, { verdict }),
    onSuccess: (data) => client.setQueryData([...KEY, 'accuracy'], data),
  });
}

export function useAskReport(reportId: string) {
  return useMutation({
    mutationFn: (input: ReportAskInput) =>
      api.post<ReportAnswerDto>(`/reports/${reportId}/ask`, input),
  });
}
