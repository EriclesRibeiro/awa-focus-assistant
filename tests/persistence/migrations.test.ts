import { afterEach, describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@main/persistence/schema';
import { migrateDoc, MIGRATIONS } from '@main/persistence/migrations';

afterEach(() => {
  delete MIGRATIONS.state[0];
  delete MIGRATIONS.sessions[0];
  delete MIGRATIONS.cache[0];
});

describe('migrations', () => {
  it('returns the document when it is already current', () => {
    const raw = { value: 1 };
    expect(migrateDoc('state', raw, CURRENT_SCHEMA_VERSION)).toBe(raw);
  });

  it('throws when a required migration is missing', () => {
    expect(() => migrateDoc('state', {}, 0)).toThrow(
      expect.objectContaining({ code: 'STORE_INVALID_SCHEMA' }),
    );
  });

  it('applies a registered migration', () => {
    MIGRATIONS.state[0] = (raw) => ({ ...(raw as object), migrated: true });

    expect(migrateDoc('state', { value: 1 }, 0)).toMatchObject({
      value: 1,
      migrated: true,
    });
  });
});
