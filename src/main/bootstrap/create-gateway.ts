import type { Clock } from '@shared/contracts/time';
import type { FocusEngine } from '../focus/focus-engine';
import type { AwaLogger } from '../logging/logger';
import type { LocalStore } from '../persistence/local-store';
import { StoreError } from '../persistence/errors';
import type { SecretStore } from '../secrets/secret-store';
import { resolveAdoConfig } from '../azure/config';
import { AzureDevOpsGateway } from '../azure/gateway';
import { UndiciHttpClient } from '../azure/http-client';
import type {
  CachePort,
  ConfigPort,
  FocusPort,
  PendingPort,
  ScopeStorePort,
  SecretPort,
} from '../azure/ports';

export interface CreateGatewayOptions {
  store: LocalStore;
  focus: FocusEngine;
  secretStore: SecretStore;
  logger: AwaLogger;
  clock: Clock;
  env: NodeJS.ProcessEnv;
  appVersion: string;
}

export function createAzureGateway(options: CreateGatewayOptions): AzureDevOpsGateway {
  const ado = resolveAdoConfig(options.env, options.appVersion);
  const logger = options.logger.child({ component: 'ado' });
  const client = new UndiciHttpClient({
    logger: logger.child({ component: 'http' }),
    clock: options.clock,
  });

  const secret: SecretPort = {
    readPat: (scope) => options.secretStore.readPat(scope),
    savePat: (scope, pat) => options.secretStore.savePat(scope, pat),
    deletePat: (scope) => options.secretStore.deletePat(scope),
  };

  const cache: CachePort = {
    read: () => options.store.getCache(),
    save: (data) => options.store.saveCache(data),
  };

  const scopeStore: ScopeStorePort = {
    initialize: async (scope, config) => {
      const outcome = await options.store.initialize(scope, config);
      if (!outcome.persisted) {
        throw new StoreError('STORE_WRITE_FAILED', 'Não foi possível persistir a configuração.');
      }
      return outcome;
    },
  };

  const pending: PendingPort = {
    read: () => options.store.getPendingTransition(),
    save: (transition) => options.store.savePendingTransition(transition),
  };

  const focus: FocusPort = {
    currentWorkItemId: () => options.focus.snapshot().focus?.workItemId ?? null,
    latestSessionId: () => options.focus.snapshot().focus?.sessionId ?? null,
  };

  const config: ConfigPort = {
    automationEnabled: () => options.store.getConfig().automationEnabled,
    currentConfig: () => options.store.getConfig(),
  };

  return new AzureDevOpsGateway({
    client,
    secret,
    cache,
    scopeStore,
    pending,
    focus,
    config,
    logger,
    clock: options.clock,
    ado,
  });
}
