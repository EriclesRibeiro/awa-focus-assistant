import { StoreError } from './errors';
import { CURRENT_SCHEMA_VERSION } from './schema';

export type MigrationFile = 'state' | 'sessions' | 'cache';
export type Migration = (raw: unknown) => unknown;

export const MIGRATIONS: Record<MigrationFile, Record<number, Migration>> = {
  state: {},
  sessions: {},
  cache: {},
};

export function migrateDoc(file: MigrationFile, raw: unknown, fromVersion: number): unknown {
  let version = fromVersion;
  let value = raw;

  while (version < CURRENT_SCHEMA_VERSION) {
    const migration = MIGRATIONS[file][version];
    if (!migration) {
      throw new StoreError('STORE_INVALID_SCHEMA', `Migração ausente para ${file} v${version}.`);
    }
    value = migration(value);
    version += 1;
  }

  return value;
}
