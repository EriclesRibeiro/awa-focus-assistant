import { z } from 'zod';
import type { Logger } from '@shared/contracts/logging';
import type { WorkItemCategory, WorkItemSummary } from '@shared/domain/ado';
import type { AdoUrls } from './ado-urls';
import type { ConnectionManager } from './connection';
import { AdoError, errorMessage } from './errors';

export interface RawWorkItem {
  workItemId: number;
  title: string;
  state: string;
  workItemType: string;
  project: string | null;
  changedAtUtc: string | null;
}

export interface WorkItemBatchResult {
  items: RawWorkItem[];
  omitted: number;
  invalid: number;
}

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const itemSchema = z.object({
  id: z.number().int().positive(),
  fields: z.object({
    'System.Title': z.string().min(1).max(512),
    'System.State': z.string().min(1).max(64),
    'System.WorkItemType': z.string().min(1).max(64),
    'System.TeamProject': z.string().min(1).max(256).optional(),
    'System.ChangedDate': z.string().nullable().optional(),
  }),
});

const batchSchema = z.object({
  value: z.array(z.unknown()),
});

export function parseWorkItemBatch(body: unknown): { items: RawWorkItem[]; invalid: number } {
  const parsed = batchSchema.safeParse(body);
  if (!parsed.success) {
    throw new AdoError('ADO_INVALID_RESPONSE', errorMessage('ADO_INVALID_RESPONSE'), true);
  }

  const items: RawWorkItem[] = [];
  let invalid = 0;

  for (const raw of parsed.data.value) {
    const item = itemSchema.safeParse(raw);
    if (!item.success) {
      invalid += 1;
      continue;
    }

    const changedAt = item.data.fields['System.ChangedDate'];
    items.push({
      workItemId: item.data.id,
      title: item.data.fields['System.Title'],
      state: item.data.fields['System.State'],
      workItemType: item.data.fields['System.WorkItemType'],
      project: item.data.fields['System.TeamProject'] ?? null,
      changedAtUtc: typeof changedAt === 'string' && ISO_UTC.test(changedAt) ? changedAt : null,
    });
  }

  return { items, invalid };
}

export function toSummary(
  raw: RawWorkItem,
  category: WorkItemCategory,
  urls: AdoUrls,
): WorkItemSummary {
  return {
    workItemId: raw.workItemId,
    title: raw.title,
    state: raw.state,
    category,
    workItemType: raw.workItemType,
    url: urls.workItemUrl(raw.workItemId),
    changedAtUtc: raw.changedAtUtc,
  };
}

export class WorkItemService {
  private cache = new Map<number, WorkItemSummary>();
  private fetchedAtUtc: string | null = null;
  private cacheGeneration = 0;

  constructor(
    private readonly connection: ConnectionManager,
    private readonly logger: Logger,
    private readonly batchSize: number,
    private readonly maxItems: number,
  ) {}

  load(items: readonly WorkItemSummary[], fetchedAtUtc: string | null): void {
    this.cache = new Map(items.map((item) => [item.workItemId, { ...item }]));
    this.fetchedAtUtc = fetchedAtUtc;
  }

  items(): readonly WorkItemSummary[] {
    return [...this.cache.values()];
  }

  fetchedAt(): string | null {
    return this.fetchedAtUtc;
  }

  generation(): number {
    return this.cacheGeneration;
  }

  get(workItemId: number): WorkItemSummary | undefined {
    return this.cache.get(workItemId);
  }

  put(summary: WorkItemSummary): void {
    this.cache.set(summary.workItemId, { ...summary });
  }

  ageMs(nowUtc: string): number {
    if (!this.fetchedAtUtc) {
      return Number.POSITIVE_INFINITY;
    }
    return Date.parse(nowUtc) - Date.parse(this.fetchedAtUtc);
  }

  replace(items: readonly WorkItemSummary[], fetchedAtUtc: string): void {
    this.load(items, fetchedAtUtc);
  }

  updateAfterTransition(workItemId: number, state: string, category: WorkItemCategory): boolean {
    const current = this.cache.get(workItemId);
    if (!current) {
      return false;
    }
    this.cache.set(workItemId, { ...current, state, category });
    this.cacheGeneration += 1;
    return true;
  }

  async fetchByIds(ids: readonly number[]): Promise<WorkItemBatchResult> {
    const unique = [...new Set(ids)].slice(0, this.maxItems);
    const urls = this.connection.requireUrls();
    const result: WorkItemBatchResult = { items: [], omitted: 0, invalid: 0 };

    for (let index = 0; index < unique.length; index += this.batchSize) {
      const chunk = unique.slice(index, index + this.batchSize);
      const response = await this.connection.request<unknown>({
        method: 'GET',
        endpoint: urls.workItems(chunk),
      });
      this.connection.ensureOk(response);

      const parsed = parseWorkItemBatch(response.body);
      result.items.push(...parsed.items);
      result.invalid += parsed.invalid;
      result.omitted += Math.max(0, chunk.length - parsed.items.length - parsed.invalid);
    }

    if (result.omitted > 0) {
      this.logger.warn('ado.batch.omitted', { count: result.omitted });
    }
    if (result.invalid > 0) {
      this.logger.warn('ado.batch.invalid', { count: result.invalid });
    }

    return result;
  }
}
