import type { Clock } from '@shared/contracts/time';
import type { AwaLogger } from '../logging/logger';
import { NapiKeyring } from '../secrets/napi-keyring';
import { SecretStore } from '../secrets/secret-store';
import { readInt, readString } from './env';

export interface CreateSecretStoreOptions {
  logger: AwaLogger;
  clock: Clock;
  env: NodeJS.ProcessEnv;
}

export function createSecretStore(options: CreateSecretStoreOptions): SecretStore {
  const { env } = options;
  const keyring = new NapiKeyring(options.logger.child({ component: 'keyring' }), options.clock);

  return new SecretStore({
    keyring,
    redactor: options.logger,
    logger: options.logger.child({ component: 'secrets' }),
    clock: options.clock,
    target: {
      service: readString(env, 'AWA_SECRET_SERVICE', 'AWA'),
      targetPrefix: readString(env, 'AWA_SECRET_TARGET_PREFIX', 'AWA/AzureDevOps/'),
      maxTargetLength: readInt(env, 'AWA_SECRET_MAX_TARGET_LENGTH', 256, 1),
    },
    maxPatLength: readInt(env, 'AWA_SECRET_MAX_PAT_LENGTH', 512, 1),
    lockTimeoutMs: readInt(env, 'AWA_SECRET_LOCK_TIMEOUT_MS', 10_000, 1),
  });
}
