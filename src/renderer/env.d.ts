import type { AwaApi } from '@shared/contracts/awa-api';

declare global {
  interface Window {
    awa: AwaApi;
  }
}

export {};
