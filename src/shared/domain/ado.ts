import type { CachedWorkItem } from './store';

/** Resumo persistido de work item; nunca contém descrição ou critérios. */
export type WorkItemSummary = CachedWorkItem;

export type WorkItemCategory = CachedWorkItem['category'];

export type AdoWarningAction = 'none' | 'retry' | 'renew-pat' | 'reconnect' | 'open-settings';

export interface AdoWarning {
  code: string;
  severity: 'info' | 'warn' | 'error';
  message: string;
  action: AdoWarningAction;
  workItemId?: number;
  retryAfterUtc?: string | null;
}

export type ConnectionStatus =
  | 'disconnected'
  | 'validating'
  | 'connected'
  | 'offline'
  | 'expired'
  | 'forbidden'
  | 'missing-secret';

export interface ConnectionView {
  status: ConnectionStatus;
  lastRefreshAtUtc: string | null;
  nextRefreshAllowedAtUtc: string | null;
}

export interface CacheView {
  fetchedAtUtc: string | null;
  stale: boolean;
  items: readonly WorkItemSummary[];
}

export type RefreshReason = 'connect' | 'startup' | 'open' | 'expand' | 'manual';

export type InteractionReason = 'expand' | 'refresh' | 'select' | 'retry';

export interface RefreshResult {
  source: 'cache' | 'network';
  items: readonly WorkItemSummary[];
  fetchedAtUtc: string | null;
  stale: boolean;
  warnings: readonly AdoWarning[];
}

export interface WorkItemDetails {
  workItemId: number;
  descriptionText: string;
  acceptanceCriteriaText: string;
  fetchedAtUtc: string;
}

export interface DetailsResult {
  details: WorkItemDetails | null;
  source: 'cache' | 'network';
  stale: boolean;
  warning?: AdoWarning;
}

export type TransitionStatus = 'applied' | 'skipped' | 'pending' | 'failed';

export interface TransitionResult {
  status: TransitionStatus;
  workItemId: number;
  targetState?: string;
  error?: {
    code: string;
    message: string;
    retryable: boolean;
    status?: number;
  };
}

export interface ConnectInput {
  organization: string;
  project: string;
  pat: string;
  commandId: string;
}

export interface ConnectResult {
  connected: boolean;
  connection: ConnectionView;
  refresh: RefreshResult;
  warning?: AdoWarning;
}

export type AdoErrorCode =
  | 'ADO_INVALID_INPUT'
  | 'ADO_UNAUTHORIZED'
  | 'ADO_MISSING_SECRET'
  | 'ADO_FORBIDDEN'
  | 'ADO_NOT_FOUND'
  | 'ADO_CONFLICT'
  | 'ADO_VALIDATION'
  | 'ADO_RATE_LIMITED'
  | 'ADO_SERVER'
  | 'ADO_NETWORK'
  | 'ADO_TIMEOUT'
  | 'ADO_INVALID_RESPONSE'
  | 'ADO_PAYLOAD_TOO_LARGE'
  | 'ADO_REDIRECT_BLOCKED'
  | 'ADO_NO_INPROGRESS_STATE'
  | 'ADO_UNKNOWN_STATE'
  | 'ADO_ITEM_LIMIT'
  | 'ADO_NOT_CONNECTED'
  | 'ADO_OFFLINE';
