import { z } from 'zod';
import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type { WorkItemCategory } from '@shared/domain/ado';
import { AdoError, errorMessage } from './errors';

export interface StateEntry {
  name: string;
  category: WorkItemCategory;
}

export interface TypeStates {
  type: string;
  states: readonly StateEntry[];
  fetchedAtUtc: string;
  fetchedAtMono: number;
}

export interface StatesLoad {
  states: readonly StateEntry[];
  stale: boolean;
}

const statesSchema = z.object({
  value: z.array(
    z.object({
      name: z.string().min(1).max(64),
      category: z.string().optional(),
    }),
  ),
});

const CATEGORY_ALIASES: Record<string, WorkItemCategory> = {
  proposed: 'Proposed',
  inprogress: 'InProgress',
  resolved: 'Resolved',
  completed: 'Completed',
  removed: 'Removed',
};

export function toCategory(value: unknown): WorkItemCategory {
  if (typeof value !== 'string') {
    return 'Unknown';
  }
  return CATEGORY_ALIASES[value.trim().toLowerCase()] ?? 'Unknown';
}

export function parseStates(body: unknown): StateEntry[] {
  const parsed = statesSchema.safeParse(body);
  if (!parsed.success) {
    throw new AdoError('ADO_INVALID_RESPONSE', errorMessage('ADO_INVALID_RESPONSE'), true);
  }

  return parsed.data.value.map((entry) => ({
    name: entry.name,
    category: toCategory(entry.category),
  }));
}

export function resolveCategory(states: readonly StateEntry[], state: string): WorkItemCategory {
  const exact = states.find((entry) => entry.name === state);
  if (exact) {
    return exact.category;
  }
  const lower = state.toLowerCase();
  return states.find((entry) => entry.name.toLowerCase() === lower)?.category ?? 'Unknown';
}

export function inProgressState(states: readonly StateEntry[]): string | null {
  return states.find((entry) => entry.category === 'InProgress')?.name ?? null;
}

export class StateCategoryResolver {
  private readonly cache = new Map<string, TypeStates>();

  constructor(
    private readonly options: {
      fetch: (type: string) => Promise<StateEntry[]>;
      logger: Logger;
      clock: Clock;
      ttlMs: number;
    },
  ) {}

  async load(type: string): Promise<StatesLoad> {
    const cached = this.cache.get(type);
    const now = this.options.clock.nowMonoMs();

    if (cached && now - cached.fetchedAtMono <= this.options.ttlMs) {
      return { states: cached.states, stale: false };
    }

    try {
      const states = await this.options.fetch(type);
      this.cache.set(type, {
        type,
        states,
        fetchedAtUtc: this.options.clock.nowUtc(),
        fetchedAtMono: now,
      });
      this.options.logger.debug('ado.states.resolved', {
        type,
        count: states.length,
        inProgressState: inProgressState(states),
        source: 'network',
      });
      return { states, stale: false };
    } catch (error) {
      if (!cached) {
        throw error;
      }
      this.options.logger.warn('ado.states.stale', {
        type,
        ageMs: now - cached.fetchedAtMono,
      });
      return { states: cached.states, stale: true };
    }
  }

  async resolve(type: string, state: string): Promise<WorkItemCategory> {
    const loaded = await this.load(type);
    return resolveCategory(loaded.states, state);
  }

  async inProgressState(type: string): Promise<string | null> {
    const loaded = await this.load(type);
    return inProgressState(loaded.states);
  }
}
