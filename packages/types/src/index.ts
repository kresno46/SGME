/**
 * Bentuk respons API (DTO) yang dikonsumsi dashboard.
 * Tanggal dikirim sebagai string ISO-8601.
 */

type RoleCode = 'SUPER_ADMIN' | 'ADMIN' | 'MARKETING_OPERATOR' | 'VIEWER';
type MarketingLane = 'OFFICIAL' | 'OUTBOUND';
type DataSource = 'ACTUAL' | 'MANUAL' | 'SIMULATED';

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiErrorBody {
  statusCode: number;
  message: string;
  /** Detail error validasi per field */
  errors?: Record<string, string[]>;
  /** Informasi tambahan, mis. daftar prospek duplikat pada error 409 */
  details?: unknown;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: RoleCode;
  roleName: string;
  permissions: string[];
  twoFactorEnabled: boolean;
}

export type LoginResponse =
  | { status: 'AUTHENTICATED'; user: AuthUser }
  | { status: 'TWO_FACTOR_REQUIRED'; challengeToken: string };

export interface UserDto {
  id: string;
  email: string;
  name: string;
  role: RoleCode;
  roleName: string;
  status: 'ACTIVE' | 'DISABLED';
  twoFactorEnabled: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
}

export interface RoleDto {
  id: string;
  code: RoleCode;
  name: string;
  description: string | null;
  permissions: string[];
  userCount: number;
}

export interface SessionDto {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface AuditLogDto {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: unknown;
  ipAddress: string | null;
  createdAt: string;
}

export interface AccountIntegrationDto {
  id: string;
  provider: 'TIKTOK_LOGIN_KIT' | 'TIKTOK_BUSINESS_API' | 'MOCK';
  status: 'NOT_CONNECTED' | 'CONNECTED' | 'TOKEN_EXPIRED' | 'ERROR' | 'REVOKED';
  isSimulation: boolean;
  scopes: string[];
  tokenExpiresAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
}

export interface TikTokAccountDto {
  owner?: RefDto | null;
  id: string;
  username: string;
  displayName: string;
  profileUrl: string | null;
  avatarUrl: string | null;
  accountType: 'PERSONAL' | 'CREATOR' | 'BUSINESS';
  isVerified: boolean;
  followersCount: number;
  followersSource: DataSource;
  lane: MarketingLane;
  status: 'ACTIVE' | 'PAUSED' | 'RESTRICTED' | 'ARCHIVED';
  notes: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Status integrasi ringkas: integrasi terbaik yang dimiliki akun */
  integrationStatus: AccountIntegrationDto['status'];
  integrations: AccountIntegrationDto[];
  stats: {
    campaigns: number;
    leads: number;
    outreachTasks: number;
  };
}

export interface LaneSummary {
  lane: MarketingLane;
  accounts: number;
  /** Followers aktual + manual (tanpa simulasi) */
  followers: number;
  simulatedFollowers: number;
}

/** Nilai metrik selalu disertai asal datanya. null = belum tersedia di fase ini. */
export interface MetricValue {
  value: number | null;
  source: DataSource | null;
}

export interface DashboardDeliveryItem {
  id: string;
  taskId: string;
  accountId: string;
  accountUsername: string;
  username: string;
  status: 'QUEUED' | 'PROCESSING' | 'SENT' | 'FAILED' | 'UNVERIFIED' | 'CANCELLED';
  detail: string | null;
  updatedAt: string;
}

export interface DashboardOutreachOverview {
  activeAccounts: number;
  followersCollected: number;
  sentToday: number;
  sentLast7Days: number;
  deliveries: Record<DashboardDeliveryItem['status'], number>;
  accounts: Array<{
    id: string;
    username: string;
    displayName: string;
    status: TikTokAccountDto['status'];
    owner: RefDto | null;
    followersCollected: number;
    sentToday: number;
  }>;
  recent: DashboardDeliveryItem[];
  issues: DashboardDeliveryItem[];
}

export interface DashboardOverview {
  outreach: DashboardOutreachOverview;
  generatedAt: string;
  accounts: {
    total: number;
    active: number;
    /** Total followers dari data aktual + input manual (data simulasi TIDAK dijumlahkan) */
    totalFollowers: number;
    followersBySource: Record<DataSource, number>;
    byLane: LaneSummary[];
    top: Array<
      Pick<
        TikTokAccountDto,
        | 'id'
        | 'username'
        | 'displayName'
        | 'lane'
        | 'followersCount'
        | 'followersSource'
        | 'isVerified'
      >
    >;
  };
  metrics: {
    activeCampaigns: MetricValue;
    totalLeads: MetricValue;
    interestedLeads: MetricValue;
    conversations: MetricValue;
    outreachTasks: MetricValue;
    /** Registrasi terverifikasi (Conversion API backend Solid Mini) */
    registrations: MetricValue;
    /** Pengguna teraktivasi terverifikasi */
    activeUsers: MetricValue;
    /** Registrasi yang hanya dikonfirmasi operator (belum terverifikasi) */
    registrationsOperator: MetricValue;
  };
  users: { total: number; active: number };
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  version: string;
  uptimeSeconds: number;
  checks: Record<
    string,
    { status: 'up' | 'down' | 'skipped'; latencyMs?: number; message?: string }
  >;
}

// =====================================================================
// Fase 2 — Campaign, CRM, Outbound
// =====================================================================

type CampaignType =
  | 'BRAND_AWARENESS'
  | 'LEAD_ACQUISITION'
  | 'APP_INSTALL'
  | 'REGISTRATION'
  | 'USER_ACTIVATION'
  | 'ENGAGEMENT'
  | 'CONSENTED_FOLLOW_UP';
type CampaignStatus = 'DRAFT' | 'SCHEDULED' | 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
type LeadStatus =
  | 'NEW'
  | 'CONTACTED'
  | 'RESPONDED'
  | 'INTERESTED'
  | 'QUALIFIED'
  | 'REGISTERED'
  | 'ACTIVE'
  | 'NOT_INTERESTED'
  | 'DO_NOT_CONTACT';
type InterestLevel = 'UNKNOWN' | 'LOW' | 'MEDIUM' | 'HIGH';
type LeadSource =
  | 'TIKTOK_LEAD_GEN'
  | 'TIKTOK_MESSAGING_ADS'
  | 'INBOUND_DM'
  | 'LIVE'
  | 'LANDING_PAGE'
  | 'REFERRAL'
  | 'MANUAL'
  | 'IMPORT';
type ContactChannel = 'TIKTOK_DM' | 'WHATSAPP' | 'EMAIL' | 'PHONE' | 'SMS';
type OutreachTaskStatus =
  | 'DRAFT'
  | 'WAITING_REVIEW'
  | 'APPROVED'
  | 'BROWSER_SENT'
  | 'MANUALLY_SENT'
  | 'REPLIED'
  | 'FOLLOW_UP'
  | 'COMPLETED'
  | 'CANCELLED';

export interface RefDto {
  id: string;
  name: string;
}

export interface AccountRefDto {
  id: string;
  username: string;
  displayName: string;
  lane: MarketingLane;
}

export interface CampaignDto {
  id: string;
  name: string;
  lane: MarketingLane;
  type: CampaignType;
  status: CampaignStatus;
  target: string | null;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  /** Rupiah; string agar presisi desimal tidak hilang */
  budget: string | null;
  spend: string;
  spendSource: DataSource;
  trackingCode: string;
  operator: RefDto | null;
  accounts: AccountRefDto[];
  createdAt: string;
  updatedAt: string;
  stats: {
    leads: number;
    interestedLeads: number;
    /** Prospek berstatus Terdaftar/Aktif (termasuk konfirmasi operator) */
    registeredLeads: number;
    /** Registrasi terverifikasi backend Solid Mini, atribusi last-touch */
    registrationsVerified: number;
    outreachTasks: number;
    /** null bila belum ada prospek */
    costPerLead: number | null;
  };
}

export interface ConsentDto {
  id: string;
  channel: ContactChannel;
  status: 'GRANTED' | 'WITHDRAWN';
  source: string;
  evidence: string | null;
  grantedAt: string | null;
  withdrawnAt: string | null;
  recordedBy: RefDto | null;
}

export interface LeadDto {
  owner?: RefDto | null;
  id: string;
  name: string | null;
  tiktokUsername: string | null;
  email: string | null;
  phone: string | null;
  source: LeadSource;
  status: LeadStatus;
  interestLevel: InterestLevel;
  score: number;
  tags: string[];
  doNotContact: boolean;
  dataSource: DataSource;
  sourceAccount: AccountRefDto | null;
  sourceCampaign: RefDto | null;
  operator: RefDto | null;
  lastContactedAt: string | null;
  nextFollowUpAt: string | null;
  registeredAt: string | null;
  activatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Kanal dengan izin komunikasi yang masih berlaku */
  consentChannels: ContactChannel[];
}

export interface LeadActivityDto {
  id: string;
  type: string;
  summary: string;
  metadata: unknown;
  actor: RefDto | null;
  createdAt: string;
}

export interface LeadDetailDto extends LeadDto {
  notes: string | null;
  consents: ConsentDto[];
  activities: LeadActivityDto[];
  tasks: OutreachTaskDto[];
  /** Kontak lead tercatat di daftar larangan kontak */
  onBlocklist: boolean;
}

export interface DuplicateLeadDto {
  id: string;
  name: string | null;
  matchedOn: Array<'tiktokUsername' | 'email' | 'phone'>;
}

export interface DncEntryDto {
  id: string;
  channel: ContactChannel;
  valueNormalized: string;
  reason: string | null;
  addedBy: RefDto | null;
  createdAt: string;
}

export interface ImportRowIssue {
  row: number;
  message: string;
}

export interface LeadImportPreviewDto {
  totalRows: number;
  validRows: number;
  newLeads: number;
  duplicates: number;
  blocked: number;
  invalid: ImportRowIssue[];
  detectedColumns: Record<string, string>;
  sample: Array<{
    row: number;
    name: string | null;
    tiktokUsername: string | null;
    email: string | null;
    phone: string | null;
    status: 'new' | 'duplicate' | 'blocked';
  }>;
}

export interface LeadImportResultDto {
  created: number;
  updated: number;
  skipped: number;
  blocked: number;
  invalid: number;
}

export interface MessageTemplateDto {
  id: string;
  name: string;
  lane: MarketingLane | null;
  purpose: string;
  content: string;
  isActive: boolean;
  createdBy: RefDto | null;
  usageCount: number;
  updatedAt: string;
}

export interface OutreachTaskDto {
  id: string;
  status: OutreachTaskStatus;
  channel: ContactChannel;
  lead: Pick<
    LeadDto,
    | 'id'
    | 'name'
    | 'tiktokUsername'
    | 'email'
    | 'phone'
    | 'status'
    | 'interestLevel'
    | 'consentChannels'
  >;
  account: AccountRefDto;
  campaign: RefDto | null;
  template: RefDto | null;
  operator: RefDto | null;
  reviewer: RefDto | null;
  draftMessage: string | null;
  finalMessage: string | null;
  aiGenerated: boolean;
  priority: number;
  reviewNote: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  sentConfirmedAt: string | null;
  lastSentAt: string | null;
  sentCount: number;
  repliedAt: string | null;
  responseSummary: string | null;
  followUpAt: string | null;
  completedAt: string | null;
  outcome: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  /** Aksi yang diizinkan untuk pengguna saat ini pada status sekarang */
  allowedActions: string[];
}

export interface OutboundQueueItemDto {
  lead: LeadDto;
  priority: { score: number; reasons: string[] };
}

export interface OutboundSummaryDto {
  account: AccountRefDto;
  dailyLimit: number;
  createdToday: number;
  byStatus: Record<OutreachTaskStatus, number>;
  followUpsDue: number;
  /** Jumlah aktivitas DM TikTok terkirim/dikonfirmasi hari ini, termasuk follow-up. */
  sentToday: number;
  sentLast7Days: number;
  repliesLast7Days: number;
  /** null bila belum ada pesan terkirim */
  replyRate: number | null;
}

// =====================================================================
// Fase 3 — AI Sales Agent
// =====================================================================

export interface KnowledgeDocumentDto {
  id: string;
  title: string;
  category: string;
  content: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  version: number;
  publishedAt: string | null;
  updatedBy: RefDto | null;
  updatedAt: string;
}

export interface AiStatusDto {
  /** Provider siap dipakai (API key tersedia, atau mode simulasi) */
  configured: boolean;
  provider: 'openai' | 'simulated' | null;
  /** true = keluaran AI adalah simulasi (bukan model sungguhan) */
  simulated: boolean;
  model: string | null;
  mode: 'COPILOT' | 'AUTO_REPLY';
  /** Alasan bila belum dapat dipakai */
  notReadyReason: string | null;
  publishedDocuments: number;
  monthlyBudgetUsd: number | null;
  spentThisMonthUsd: number;
  priceConfigured: boolean;
}

/** Bagian umum dari setiap hasil AI. */
export interface AiResultMeta {
  /** null bila AI tidak dipanggil (mis. Knowledge Base kosong) */
  interactionId: string | null;
  model: string;
  simulated: boolean;
  usage: { promptTokens: number; completionTokens: number; costUsd: number | null };
  /** Dokumen Knowledge Base yang dipakai sebagai konteks */
  sources: Array<{ id: string; title: string }>;
}

export interface AiAnswerDto extends AiResultMeta {
  answer: string;
  /** AI menyarankan ditangani manusia (pertanyaan di luar KB, keluhan, nasihat keuangan, dll.) */
  handoff: boolean;
  handoffReason: string | null;
}

export interface AiDraftDto extends AiResultMeta {
  message: string;
  rationale: string;
}

export interface AiReplySuggestionDto extends AiResultMeta {
  reply: string;
  handoff: boolean;
  handoffReason: string | null;
  detectedIntent: string;
}

export interface AiLeadScoreDto extends AiResultMeta {
  score: number;
  interestLevel: 'UNKNOWN' | 'LOW' | 'MEDIUM' | 'HIGH';
  reasons: string[];
  recommendedAction: string;
}

export interface AiSummaryDto extends AiResultMeta {
  summary: string;
  keyPoints: string[];
  nextStep: string;
}

export interface AiUsageDto {
  days: number;
  totals: {
    interactions: number;
    promptTokens: number;
    completionTokens: number;
    costUsd: number;
    failed: number;
    blocked: number;
    simulated: number;
  };
  byType: Array<{ type: string; interactions: number; costUsd: number }>;
  byDay: Array<{ date: string; interactions: number; costUsd: number; tokens: number }>;
  byModel: Array<{ model: string; interactions: number; tokens: number; costUsd: number }>;
}

export interface AiInteractionDto {
  id: string;
  type: string;
  status: 'SUCCESS' | 'FAILED' | 'BLOCKED';
  model: string;
  user: RefDto | null;
  leadId: string | null;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  latencyMs: number | null;
  errorMessage: string | null;
  createdAt: string;
}

// =====================================================================
// Fase 4 — Integrasi TikTok
// =====================================================================

export interface FollowerImportResultDto {
  received: number;
  unique: number;
  duplicateRows: number;
  blocked: number;
  existing: number;
  self: number;
  created: number;
}

export type CapabilityStatus = 'READY' | 'NOT_CONFIGURED' | 'SIMULATION' | 'NOT_VERIFIED';

export interface IntegrationCapabilityDto {
  key:
    | 'LOGIN_KIT'
    | 'MOCK'
    | 'WEBHOOK'
    | 'BUSINESS_API'
    | 'LEAD_GENERATION'
    | 'MESSAGING'
    | 'CONVERSION_API';
  name: string;
  status: CapabilityStatus;
  description: string;
  /** Hal yang belum lengkap (env yang kosong, langkah verifikasi) */
  missing: string[];
}

export interface ConnectedAccountDto {
  account: AccountRefDto & {
    status: string;
    followersCount: number;
    followersSource: DataSource;
    lastSyncedAt: string | null;
  };
  integrations: Array<
    AccountIntegrationDto & { externalId: string | null; refreshExpiresAt: string | null }
  >;
}

export interface IntegrationsOverviewDto {
  capabilities: IntegrationCapabilityDto[];
  /** Provider yang boleh dipakai untuk menghubungkan akun saat ini */
  connectProviders: Array<'TIKTOK_LOGIN_KIT' | 'MOCK'>;
  callbackUrl: string | null;
  webhookUrl: string;
  scopes: string[];
  accounts: ConnectedAccountDto[];
  errorsLast24h: number;
}

export interface IntegrationLogDto {
  id: string;
  integrationId: string | null;
  provider: 'TIKTOK_LOGIN_KIT' | 'TIKTOK_BUSINESS_API' | 'MOCK';
  direction: 'OUTBOUND_REQUEST' | 'INBOUND_WEBHOOK' | 'INTERNAL';
  level: 'INFO' | 'WARN' | 'ERROR';
  operation: string;
  statusCode: number | null;
  success: boolean;
  message: string | null;
  durationMs: number | null;
  isSimulation: boolean;
  createdAt: string;
}

export interface SyncResultDto {
  integrationId: string;
  status: AccountIntegrationDto['status'];
  followersCount: number | null;
  message: string;
}

// =====================================================================
// Fase 5 — Tracking konversi & analitik
// =====================================================================

export interface TrackingLinkDto {
  id: string;
  code: string;
  name: string | null;
  campaign: RefDto;
  account: AccountRefDto | null;
  destinationUrl: string;
  /** Link pendek publik untuk dibagikan (bio, video, DM) */
  shortUrl: string;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  isActive: boolean;
  createdAt: string;
  stats: { clicks: number; uniqueVisitors: number; registrations: number };
}

export interface ConversionResultDto {
  ok: true;
  eventId: string;
  duplicate: boolean;
  leadMatched: boolean;
  attribution: { firstTouch: RefDto | null; lastTouch: RefDto | null };
}

export interface AnalyticsKpis {
  leads: number;
  contacted: number;
  replies: number;
  /** Pengunjung unik dari link/landing page (tidak terverifikasi) */
  visitors: number;
  storeClicks: number;
  installsVerified: number;
  registrationsVerified: number;
  /** Registrasi yang hanya dikonfirmasi operator (belum terverifikasi backend) */
  registrationsOperator: number;
  activationsVerified: number;
  /** registrasi terverifikasi / pengunjung, persen; null bila belum ada pengunjung */
  conversionRate: number | null;
  spend: number;
  spendSources: DataSource[];
  costPerLead: number | null;
  costPerRegistration: number | null;
  costPerActivatedUser: number | null;
  aiCostUsd: number;
}

export interface FunnelStageDto {
  type: string;
  label: string;
  count: number;
  verified: boolean;
}

export interface LanePerformanceDto {
  lane: MarketingLane;
  leads: number;
  contacted: number;
  replies: number;
  registrations: number;
  activations: number;
  spend: number;
  costPerLead: number | null;
  costPerRegistration: number | null;
}

export interface CampaignPerformanceDto {
  id: string;
  name: string;
  lane: MarketingLane;
  status: string;
  spend: number;
  spendSource: DataSource;
  leads: number;
  visitors: number;
  registrations: number;
  activations: number;
  costPerLead: number | null;
  costPerRegistration: number | null;
  costPerActivatedUser: number | null;
  conversionRate: number | null;
}

export interface AccountPerformanceDto {
  id: string;
  username: string;
  lane: MarketingLane;
  followers: number;
  followersSource: DataSource;
  leads: number;
  messagesSent: number;
  replies: number;
  replyRate: number | null;
  visitors: number;
  registrations: number;
}

export interface OperatorProductivityDto {
  id: string;
  name: string;
  leadsAssigned: number;
  tasksCreated: number;
  messagesSent: number;
  replies: number;
  tasksCompleted: number;
  registeredOutcomes: number;
}

export interface AnalyticsReportDto {
  range: { days: number; from: string; to: string; model: 'FIRST_TOUCH' | 'LAST_TOUCH' };
  kpis: AnalyticsKpis;
  funnel: FunnelStageDto[];
  lanes: LanePerformanceDto[];
  leadsGrowth: Array<{ date: string; OFFICIAL: number; OUTBOUND: number; NONE: number }>;
  leadStatus: Array<{ status: string; count: number }>;
  /** Prospek baru pada periode menurut sumbernya */
  leadSources: Array<{ source: string; count: number }>;
  tiktok: TiktokReportDto;
  campaigns: CampaignPerformanceDto[];
  accounts: AccountPerformanceDto[];
  operators: OperatorProductivityDto[];
}

export interface TiktokReportDto {
  accountsTotal: number;
  accountsActive: number;
  /** Tugas DM TikTok yang dibuat pada periode */
  tasksCreated: number;
  /** DM yang pertama kali terkirim pada periode */
  sent: number;
  /** DM yang balasannya dicatat operator pada periode */
  replied: number;
  /** Keadaan sekarang tiap tugas itu; satu tugas masuk tepat satu kelompok */
  outcomes: {
    /** Pesan pertamanya terlihat di chat oleh ekstensi browser */
    browser: number;
    /** Terkirim menurut operator (kirim manual atau mengonfirmasi hasil yang meragukan) */
    manual: number;
    pending: number;
    unverified: number;
    failed: number;
    /** Batal, atau ditutup tanpa pernah terkirim */
    cancelled: number;
  };
}

/** Daftar di balik satu angka di menu Reporting. `total` sama dengan angka yang diklik; `items` dibatasi. */
export interface ReportDrillDto {
  total: number;
  items: Array<{
    id: string;
    title: string;
    detail: string;
    /** Waktu yang relevan untuk baris ini, dengan `atLabel` sebagai keterangannya */
    at: string | null;
    atLabel: string;
    href: string | null;
  }>;
}

/** Tab Kepatuhan di Reporting. */
export interface ComplianceReportDto {
  range: { days: number; from: string; to: string };
  dnc: {
    /** Entri yang berlaku sekarang, per kanal */
    active: Array<{ channel: string; count: number }>;
    /** Entri baru pada periode */
    added: number;
    /** Bagian dari `added` yang dibuat karena pelanggan sendiri minta berhenti */
    addedByOptOut: number;
  };
  /** Penerima kirim terjadwal yang dilewati karena daftar larangan atau permintaan berhenti */
  blockedSends: number;
  /** DM TikTok yang hasilnya belum dipastikan, keadaan sekarang */
  unverifiedDm: { count: number; oldestAt: string | null };
  /** Prospek aktif sekarang, dan berapa yang punya catatan izin berlaku di kanal mana pun */
  consent: { leads: number; granted: number };
  /** Pesan WhatsApp keluar pada periode, ke nomor yang saat itu sudah ada di daftar larangan */
  afterDnc: {
    total: number;
    items: Array<ReportChatRef & { sentAt: string; listedAt: string; broadcast: boolean }>;
  };
  /** Pesan WhatsApp keluar pada periode yang memuat klaim terlarang */
  claims: { total: number; items: ReportMetrics['claims'] };
}

// ---------------------------------------------------------------------
// WhatsApp (WAHA)
// ---------------------------------------------------------------------

export interface WhatsappConfigDto {
  /** WAHA diaktifkan di server (WAHA_ENABLED + konfigurasi lengkap) */
  enabled: boolean;
  /** Batas jumlah nomor per user */
  maxSessionsPerUser: number;
  /** Server hanya memakai satu sesi bersama (WAHA lama); user tidak bisa menambah nomor */
  singleSession: boolean;
  /** Nomor baru menyinkronkan kontak ponsel ke WAHA sehingga kontak bisa dipilih */
  contactsSync: boolean;
  /** Batas chat baru yang dimulai dari SMGE per nomor per hari */
  newChatsPerDay: number;
  /** Riwayat chat dari ponsel diimpor otomatis setelah nomor ditautkan */
  historySync: boolean;
  historyDays: number;
  /** Kirim terjadwal ke daftar terpilih diaktifkan, beserta batasnya */
  broadcast: {
    enabled: boolean;
    maxRecipients: number;
    perDay: number;
    minDelaySeconds: number;
    maxDelaySeconds: number;
  };
}

/** Kontak dari ponsel yang tertaut ke satu nomor (hanya bila sinkronisasi kontak aktif). */
export interface WhatsappContactsDto {
  /** false bila nomor ini belum menyinkronkan kontak; pakai input nomor manual */
  available: boolean;
  items: Array<{ phone: string; name: string; saved: boolean }>;
}

/**
 * Nomor yang sudah pernah dikirimi pesan dari SMGE atau dari ponsel staf mana pun. Hanya yang pernah dihubungi
 * yang dikembalikan, tanpa nama stafnya. Ini penanda, bukan larangan: staf lain tetap boleh menghubungi.
 */
export interface WhatsappContactHistoryDto {
  items: Array<{
    phone: string;
    /** Jumlah staf lain (selain pemanggil) yang pernah mengirim pesan ke nomor ini */
    others: number;
    /** Pemanggil sendiri pernah mengirim pesan ke nomor ini */
    byMe: boolean;
    /** Pesan keluar terakhir dari siapa pun */
    lastAt: string;
  }>;
}

/** Hasil cek apakah nomor terdaftar di WhatsApp; `unchecked` = pengecekan berhenti sebelum sampai nomor ini. */
export interface WhatsappNumberCheckDto {
  results: Array<{ phone: string; status: 'registered' | 'not_registered' | 'unchecked' }>;
}

/** Satu nomor WhatsApp milik user yang sedang login. */
export interface WhatsappSessionDto {
  id: string;
  label: string;
  /** Jumlah chat di nomor ini; nomor tanpa chat boleh dihapus */
  chatCount: number;
  /** Impor riwayat chat dari ponsel */
  historySyncedAt: string | null;
  historySyncing: boolean;
  /** Jumlah chat yang diimpor pada sinkronisasi terakhir */
  historyChats: number;
  /** Kode kegagalan terakhir, mis. store_disabled (nomor perlu dipindai ulang) */
  historyError: string | null;
  /** Salah satu WahaSessionStatus */
  status: string;
  /** Nomor tertaut, disamarkan */
  connectedNumber: string | null;
  connectedName: string | null;
  /** Kode masalah saat berbicara dengan WAHA, tanpa isi pesan atau secret */
  problem: string | null;
  /** Sesi dibuat sebelum event status/ack didaftarkan; putuskan nomor lalu atur ulang */
  eventsOutdated: boolean;
  /** Nomor terputus tanpa disengaja */
  connectionLost: boolean;
  /** Diputus otomatis karena nomor WhatsApp yang sama sudah tertaut di akun/slot lain */
  duplicateBlocked: boolean;
  /** Terisi (tersamar) bila diputus karena slot berisi chat dari nomor ini tetapi dipindai nomor lain */
  lockedNumber: string | null;
  /** Pemakaian hari ini (hari WIB); batasnya ada di WhatsappConfigDto */
  usage: { newChats: number; scheduled: number };
}

export interface WhatsappAdminSessionDto {
  sessionId: string;
  label: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: RoleCode;
  userActive: boolean;
  status: string;
  connectedNumber: string | null;
  connectedName: string | null;
  problem: string | null;
  connectionLost: boolean;
  chatCount: number;
}

/** Nomor yang menolak dihubungi lewat WhatsApp. Larangan tidak punya batas waktu: berlaku sampai dicabut manual. */
export interface WhatsappOptOutDto {
  id: string;
  phone: string;
  name: string | null;
  /** decline = membalas 2 atas pertanyaan "mau tetap dapat info?", stop = mengetik stop, unknown = data lama */
  kind: 'decline' | 'stop' | 'unknown';
  /** Sejak kapan nomor ini tidak dihubungi */
  since: string;
}

export interface WhatsappChatDto {
  id: string;
  contactName: string | null;
  /** Digit nomor, null bila WhatsApp menyembunyikannya (chat @lid) */
  contactPhone: string | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  /** Nomor WhatsApp yang menerima chat ini; balasan selalu keluar dari nomor ini */
  session: { id: string; label: string };
  owner: { id: string; name: string } | null;
  /** Chat ada di nomor milik user yang sedang login */
  mine: boolean;
}

export interface WhatsappChatListDto extends Paginated<WhatsappChatDto> {
  unreadTotal: number;
}

export interface WhatsappMessageDto {
  id: string;
  direction: 'INBOUND' | 'OUTBOUND';
  status: 'RECEIVED' | 'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  body: string;
  failureReason: string | null;
  sentAt: string;
  /** Berkas yang tersimpan (gambar, video, suara, dokumen); isinya dari GET /whatsapp/messages/:id/media[?download=1] */
  media: { mimetype: string; filename: string | null; size: number } | null;
}

export interface WhatsappThreadDto {
  chat: WhatsappChatDto;
  messages: WhatsappMessageDto[];
  canReply: boolean;
  /** Alasan balasan tidak tersedia (bukan pemilik nomor, pelanggan minta berhenti, dll.) */
  replyBlockedReason: string | null;
}

export interface WhatsappSendResultDto {
  message: WhatsappMessageDto;
  status: 'sent' | 'duplicate';
}

/** Lampiran pengiriman terjadwal (isi file tidak pernah dikirim ke dashboard). */
export interface WhatsappAttachmentDto {
  id: string;
  filename: string;
  mimetype: string;
  size: number;
}

export interface WhatsappBroadcastDto {
  id: string;
  name: string;
  message: string;
  status: 'RUNNING' | 'PAUSED' | 'DONE' | 'CANCELLED';
  /** session_not_connected, too_many_failures, atau null (dijeda manual / tidak dijeda) */
  pauseReason: string | null;
  sessionId: string;
  sessionLabel: string;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  pending: number;
  nextSendAt: string | null;
  createdAt: string;
  finishedAt: string | null;
  attachment: Omit<WhatsappAttachmentDto, 'id'> | null;
}

export interface WhatsappBroadcastRecipientDto {
  id: string;
  phone: string;
  name: string | null;
  status: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
  /** dnc, opt_out, not_registered, self, cancelled, send_failed:<kode> */
  reason: string | null;
  chatId: string | null;
  sentAt: string | null;
}

export interface WhatsappBroadcastDetailDto extends WhatsappBroadcastDto {
  recipients: WhatsappBroadcastRecipientDto[];
}

export interface ReportTotals {
  activeChats: number;
  newChats: number;
  inbound: number;
  outbound: number;
  /** Chat yang pesan terakhirnya dari pelanggan dan belum dibalas lebih dari 24 jam (30 hari terakhir) */
  unanswered: number;
  /** Median menit sampai pesan pelanggan dibalas; null bila tidak ada balasan pada periode */
  medianReplyMinutes: number | null;
}

export interface ReportChatRef {
  chatId: string;
  contact: string;
  staffName: string;
  /** false bila nomornya sudah dihapus dari tampilan: chat tidak bisa dibuka dari aplikasi */
  openable: boolean;
}

/** Jangkauan nomor: dari nomor yang dihubungi staf, berapa yang membalas. Satu nomor dihitung sekali per staf. */
export interface ReportOutreach {
  /** Nomor yang pesan pertamanya dikirim staf pada periode (bukan pelanggan yang menghubungi duluan) */
  contacted: number;
  /** Membalas dalam 3 hari sejak pesan pertama */
  replied: number;
  /** Belum membalas dan batas 3 harinya belum lewat */
  waiting: number;
  /** Batas 3 hari lewat tanpa balasan */
  notReplied: number;
  /** Bagian dari notReplied yang akhirnya membalas setelah lewat 3 hari */
  lateReplies: number;
  /** Median menit dari pesan pertama sampai balasan pertama, hanya yang membalas dalam 3 hari */
  medianReplyMinutes: number | null;
  /** Dari replied yang sudah dibaca AI: berapa yang berminat (tertarik, mempertimbangkan, siap daftar) */
  interested: number;
  /** Dari replied: berapa yang sudah dibaca AI. 0 = penilaian minat belum ada. */
  analyzedReplies: number;
  /** Dari notReplied: berapa kali staf menghubungi lagi dalam 3 hari (pesan berjarak 6 jam atau lebih dihitung terpisah) */
  noFollowUp: number;
  followedOnce: number;
  followedMore: number;
  /** Nomor yang dicek ada atau tidaknya di WhatsApp pada periode */
  checked: number;
  notOnWhatsapp: number;
  /** Penerima kirim terjadwal yang dilewati karena daftar larangan atau berhenti */
  skipped: number;
  /** Penerima kirim terjadwal yang gagal terkirim (tidak termasuk nomor tanpa WhatsApp) */
  failed: number;
}

/** Jumlah balasan staf menurut lama pelanggan menunggu; tiap balasan masuk tepat satu kelompok. */
export interface ReportReplySpeed {
  /** Sampai 5 menit */
  within5: number;
  /** Lebih dari 5 menit sampai 1 jam */
  within60: number;
  /** Lebih dari 1 jam sampai 24 jam */
  within1440: number;
  over1440: number;
}

/** Satu hari (menurut WIB) pada periode laporan. */
export interface ReportDay {
  /** YYYY-MM-DD */
  day: string;
  /** Nomor yang pesan pertamanya sejak awal dikirim staf pada hari ini */
  contacted: number;
  inbound: number;
  outbound: number;
}

/** Tingkat balas satu kirim terjadwal. Hanya nomor yang cocok dengan percakapan staf yang tercatat balasannya. */
export interface ReportCampaign {
  broadcastId: string;
  name: string;
  /** Awal isi pesan, untuk membedakan kiriman bernama sama */
  message: string;
  staffName: string;
  sent: number;
  replied: number;
  waiting: number;
  notReplied: number;
}

/** Satu minggu pada grafik tren, diambil dari laporan mingguan seperti saat laporan itu dibuat. */
export interface ReportTrendPoint {
  reportId: string;
  periodStart: string;
  activeChats: number;
  unanswered: number;
  /** Median menit staf membalas pelanggan; null bila tidak ada balasan */
  medianReplyMinutes: number | null;
  /** Null pada laporan yang dibuat sebelum jangkauan nomor tersedia */
  outreach: { contacted: number; replied: number; waiting: number; notReplied: number } | null;
  staff: Array<{
    userId: string;
    name: string;
    contacted: number;
    replied: number;
    notReplied: number;
  }>;
}

export interface ReportMetrics {
  current: ReportTotals;
  previous: ReportTotals;
  optOuts: { current: number; previous: number };
  broadcast: { sent: number; failed: number };
  staff: Array<ReportTotals & { userId: string; name: string }>;
  unanswered: Array<ReportChatRef & { waitingSince: string }>;
  hot: Array<
    ReportChatRef & {
      stage: string;
      interest: string;
      summary: string;
      nextAction: string;
      /** Kutipan pesan pelanggan yang jadi dasar tahap; kosong pada laporan lama */
      evidence?: string;
    }
  >;
  /** Nada pelanggan menurut AI, hanya chat yang sudah dibaca ulang sejak nada dicatat */
  sentiment?: Array<{ sentiment: string; count: number }>;
  /** Pertanyaan pelanggan yang belum dijawab staf menurut AI */
  openQuestions?: Array<ReportChatRef & { question: string }>;
  stages: Array<{ stage: string; count: number }>;
  objections: Array<{ objection: string; count: number }>;
  claims: Array<ReportChatRef & { sentAt: string; label: string; quote: string }>;
  /** Tidak ada pada laporan yang dibuat sebelum corong tersedia */
  funnel?: {
    stages: Array<{
      stage: string;
      /** Pelanggan yang pernah sampai tahap ini atau lebih jauh */
      reached: number;
      /** Pelanggan yang sekarang berada di tahap ini */
      now: number;
      /** Median hari sejak masuk tahap, untuk yang sekarang di sini; null bila belum ada riwayat */
      medianDays: number | null;
    }>;
    rejected: number;
    notProspect: number;
  };
  /** Tidak ada pada laporan yang dibuat sebelum jangkauan nomor tersedia */
  outreach?: {
    current: ReportOutreach;
    /** Minggu lalu, dihitung ulang saat laporan ini dibuat sehingga balasan yang datang belakangan ikut terhitung */
    previous: ReportOutreach;
    staff: Array<ReportOutreach & { userId: string; name: string }>;
    /** Nomor yang tidak membalas dan tidak pernah ditindaklanjuti, terbaru dulu (maks. 30). Tidak ada pada laporan lama. */
    toFollow?: { total: number; items: Array<ReportChatRef & { contactedAt: string }> };
  };
  /** Tidak ada pada laporan yang dibuat sebelum sebaran waktu balas tersedia */
  replySpeed?: {
    total: ReportReplySpeed;
    staff: Array<ReportReplySpeed & { userId: string; name: string }>;
  };
  /** Kirim terjadwal yang terkirim pada periode, terbanyak dulu (maks. 20). Tidak ada pada laporan lama. */
  campaigns?: ReportCampaign[];
  /** Ritme per hari dan per jam (WIB). Tidak ada pada laporan yang dibuat sebelum fitur ini. */
  activity?: {
    days: ReportDay[];
    /** Jumlah pesan terkirim atau diterima menurut jam 0..23 */
    hours: { inbound: number[]; outbound: number[] };
  };
  /** Prospek yang sudah lama tidak ada pesan. Tidak ada pada laporan lama. */
  cold?: {
    total: number;
    items: Array<
      ReportChatRef & { stage: string | null; lastAt: string; silent: 'PELANGGAN' | 'STAF' }
    >;
  };
  /** `enabled` = AI boleh dipakai saat laporan dibuat; kosong pada laporan lama */
  ai: { analyzed: number; pending: number; note: string | null; enabled?: boolean };
}

export interface ReportNarrative {
  summary: string;
  actions: Array<{
    title: string;
    reason: string;
    who: string;
    chats: ReportChatRef[];
    /** Tidak ada pada laporan lama */
    priority?: 'SEGERA' | 'MINGGU_INI' | 'BERIKUTNYA';
  }>;
  risks: string[];
  /** Angka di teks sudah dicocokkan dengan data; `removed` = kalimat yang dibuang. Tidak ada pada laporan lama. */
  checked?: { removed: number };
  /** Laporan lama hanya punya `note`; yang baru memisahkan kekuatan dan hal yang perlu diperbaiki. */
  staffNotes: Array<{ staff: string; note?: string; strength?: string; improvement?: string }>;
  /** Bagian di bawah ini tidak ada pada laporan yang dibuat sebelum laporan AI diperluas. */
  highlights?: Array<{ title: string; detail: string }>;
  problems?: Array<{ title: string; detail: string; severity: 'TINGGI' | 'SEDANG' | 'RENDAH' }>;
  customerVoice?: string;
  decisions?: string[];
  dataLimits?: string[];
}

export interface ReportDto {
  id: string;
  periodStart: string;
  /** Tidak termasuk */
  periodEnd: string;
  status: 'PENDING' | 'RUNNING' | 'DONE' | 'FAILED';
  weekly: boolean;
  /** Memuat ringkasan atau analisis AI. Laporan tanpa AI seluruhnya dihitung kode. */
  withAi: boolean;
  errorMessage: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface ReportDetailDto extends ReportDto {
  metrics: ReportMetrics | null;
  narrative: ReportNarrative | null;
}

export interface ReportCostSum {
  calls: number;
  /** Chat yang berhasil dianalisis */
  chats: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  /** Sebagian biaya dihitung dari harga sekarang karena tidak tercatat saat panggilan */
  estimated: boolean;
  /** Ada pemakaian yang belum bisa dihitung: harga modelnya belum diisi */
  unpriced: boolean;
  /** Ada keluaran simulasi, yang tidak berbiaya */
  simulated: boolean;
}

export interface ReportCostRow
  extends
    ReportCostSum,
    Pick<ReportDto, 'id' | 'periodStart' | 'periodEnd' | 'status' | 'weekly' | 'createdAt'> {}

export interface ReportCostsDto {
  model: string | null;
  priceConfigured: boolean;
  thisMonth: ReportCostSum;
  allTime: ReportCostSum;
  reports: ReportCostRow[];
}

export interface ReportSettingsDto {
  aiChatAnalysis: boolean;
  /** Provider AI tersedia di server */
  aiReady: boolean;
}

/** Jawaban AI atas pertanyaan tentang satu laporan. */
export interface ReportAnswerDto {
  answer: string;
  /** false bila data laporan tidak cukup untuk menjawab */
  enoughData: boolean;
}

/** Penilaian staf atas analisis AI. `verdicts` berisi chat yang sudah dinilai, kuncinya ID chat di laporan. */
export interface ReportAccuracyDto {
  right: number;
  wrong: number;
  verdicts: Record<string, 'RIGHT' | 'WRONG'>;
}
