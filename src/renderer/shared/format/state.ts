import type { ConnectionStatus, WorkItemCategory } from '@shared/domain/ado';

export type StateTone = 'neutral' | 'accent' | 'warning' | 'success' | 'danger' | 'muted';

export function stateTone(category: WorkItemCategory | undefined): StateTone {
  switch (category) {
    case 'Proposed':
      return 'neutral';
    case 'InProgress':
      return 'accent';
    case 'Resolved':
      return 'warning';
    case 'Completed':
      return 'success';
    case 'Removed':
      return 'danger';
    default:
      return 'muted';
  }
}

export function connectionLabel(status: ConnectionStatus): string {
  switch (status) {
    case 'connected':
      return 'Conectado';
    case 'validating':
      return 'Validando';
    case 'offline':
      return 'Offline';
    case 'expired':
      return 'PAT expirado';
    case 'forbidden':
      return 'Sem permissão';
    case 'missing-secret':
      return 'Sem PAT';
    default:
      return 'Não conectado';
  }
}

export function connectionTone(status: ConnectionStatus): StateTone {
  switch (status) {
    case 'connected':
      return 'success';
    case 'validating':
      return 'accent';
    case 'offline':
      return 'warning';
    case 'expired':
    case 'forbidden':
    case 'missing-secret':
      return 'danger';
    default:
      return 'muted';
  }
}
