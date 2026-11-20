import { DEFAULT_ADO_CONFIG, type AdoConfig } from '@main/azure/config';
import { AzureDevOpsGateway } from '@main/azure/gateway';
import { FakeClock } from '../../focus/helpers/fake-clock';
import { RecordingLogger } from '../../focus/helpers/recording-logger';
import { FakeHttpClient } from './fake-http-client';
import {
  FakeConfigPort,
  FakeFocusPort,
  InMemoryCachePort,
  InMemoryPendingPort,
  InMemoryScopeStore,
  InMemorySecretPort,
} from './fakes';

export interface GatewayHarness {
  gateway: AzureDevOpsGateway;
  client: FakeHttpClient;
  secret: InMemorySecretPort;
  cache: InMemoryCachePort;
  scopeStore: InMemoryScopeStore;
  pending: InMemoryPendingPort;
  focus: FakeFocusPort;
  config: FakeConfigPort;
  logger: RecordingLogger;
  clock: FakeClock;
  ado: AdoConfig;
}

export function createHarness(overrides: Partial<AdoConfig> = {}): GatewayHarness {
  const ado = { ...DEFAULT_ADO_CONFIG, ...overrides };
  const client = new FakeHttpClient();
  const secret = new InMemorySecretPort();
  const cache = new InMemoryCachePort();
  const scopeStore = new InMemoryScopeStore();
  const pending = new InMemoryPendingPort();
  const focus = new FakeFocusPort();
  const config = new FakeConfigPort();
  const logger = new RecordingLogger();
  const clock = new FakeClock();

  const gateway = new AzureDevOpsGateway({
    client,
    secret,
    cache,
    scopeStore,
    pending,
    focus,
    config,
    logger,
    clock,
    ado,
  });

  return {
    gateway,
    client,
    secret,
    cache,
    scopeStore,
    pending,
    focus,
    config,
    logger,
    clock,
    ado,
  };
}

export async function waitFor(condition: () => boolean, timeoutMs = 1000): Promise<void> {
  const startedAt = Date.now();
  while (!condition()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error('waitFor timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
