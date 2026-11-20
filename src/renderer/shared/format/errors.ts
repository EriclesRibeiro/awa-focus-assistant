import type { IpcError } from '@shared/contracts/ipc';

const MESSAGES: Record<string, string> = {
  ADO_UNAUTHORIZED: 'PAT inválido ou expirado.',
  ADO_FORBIDDEN: 'O PAT não tem permissão para work items.',
  ADO_NOT_FOUND: 'Organização ou projeto não encontrado.',
  ADO_NETWORK: 'Não foi possível falar com o Azure DevOps.',
  ADO_TIMEOUT: 'O Azure DevOps demorou demais para responder.',
  ADO_NOT_CONNECTED: 'Conecte-se ao Azure DevOps para continuar.',
  ADO_OFFLINE: 'Sem conexão. Exibindo a última lista carregada.',
  ADO_MISSING_SECRET: 'O PAT não está mais disponível. Reconecte.',
  SECRET_UNAVAILABLE: 'O Windows Credential Manager não está disponível.',
  STORE_READ_ONLY: 'Não foi possível gravar a configuração.',
  WINDOW_SHORTCUT_CONFLICT: 'Esse atalho já está em uso.',
  WINDOW_SHORTCUT_INVALID: 'Atalho inválido. Use ao menos um modificador e uma tecla.',
  WINDOW_SETTINGS_FAILED: 'Não foi possível abrir as configurações.',
  IPC_RATE_LIMITED: 'Aguarde um instante e tente novamente.',
  IPC_BUSY: 'Aguarde um instante e tente novamente.',
  IPC_UNAUTHORIZED: 'A janela não tem permissão para esta ação.',
};

export function messageFor(error: IpcError): string {
  const mapped = MESSAGES[error.code];
  if (mapped) {
    return mapped;
  }
  if (error.message.trim().length > 0) {
    return error.message;
  }
  return 'Ocorreu um erro. Tente novamente.';
}

export function messageForCode(code: string): string {
  return MESSAGES[code] ?? 'Ocorreu um erro. Tente novamente.';
}
