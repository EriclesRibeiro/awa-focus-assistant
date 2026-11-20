import { convert, type SelectorDefinition } from 'html-to-text';
import { z } from 'zod';
import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type { AdoWarning, DetailsResult, WorkItemDetails } from '@shared/domain/ado';
import { AdoError, errorMessage, warningForError } from './errors';

export interface RawDetails {
  descriptionHtml: string;
  acceptanceHtml: string;
}

const detailsSchema = z.object({
  fields: z.record(z.string(), z.unknown()).optional(),
});

export function parseDetailsBody(body: unknown): RawDetails {
  const parsed = detailsSchema.safeParse(body);
  if (!parsed.success) {
    throw new AdoError('ADO_INVALID_RESPONSE', errorMessage('ADO_INVALID_RESPONSE'), true);
  }

  const fields = parsed.data.fields ?? {};
  const description = fields['System.Description'];
  const acceptance = fields['Microsoft.VSTS.Common.AcceptanceCriteria'];

  return {
    descriptionHtml: typeof description === 'string' ? description : '',
    acceptanceHtml: typeof acceptance === 'string' ? acceptance : '',
  };
}

const HTML_SELECTORS: SelectorDefinition[] = [
  { selector: 'script', format: 'skip' },
  { selector: 'style', format: 'skip' },
  { selector: 'iframe', format: 'skip' },
  { selector: 'object', format: 'skip' },
  { selector: 'embed', format: 'skip' },
  { selector: 'img', format: 'skip' },
  { selector: 'a', options: { ignoreHref: true } },
];

export function htmlToText(html: string, maxChars: number): string {
  if (!html) {
    return '';
  }

  let text: string;
  try {
    text = convert(html, {
      wordwrap: false,
      selectors: HTML_SELECTORS,
    });
  } catch {
    return '';
  }

  const normalized = text
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return normalized.slice(0, Math.max(0, maxChars));
}

interface DetailsEntry {
  details: WorkItemDetails;
  fetchedAtMono: number;
}

export interface DetailsServiceOptions {
  fetch: (workItemId: number) => Promise<RawDetails>;
  logger: Logger;
  clock: Clock;
  ttlMs: number;
  maxItems: number;
  maxChars: number;
  concurrency?: number;
}

const DEFAULT_CONCURRENCY = 2;

export class DetailsService {
  private readonly cache = new Map<number, DetailsEntry>();
  private readonly inFlight = new Map<number, Promise<DetailsResult>>();
  private readonly concurrency: number;
  private active = 0;
  private readonly waiters: Array<() => void> = [];

  constructor(private readonly options: DetailsServiceOptions) {
    this.concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  }

  async get(workItemId: number): Promise<DetailsResult> {
    const cached = this.cache.get(workItemId);
    const now = this.options.clock.nowMonoMs();

    if (cached && now - cached.fetchedAtMono <= this.options.ttlMs) {
      this.touch(workItemId, cached);
      return { details: cached.details, source: 'cache', stale: false };
    }

    const pending = this.inFlight.get(workItemId);
    if (pending) {
      return pending;
    }

    const promise = this.fetchOne(workItemId, cached);
    this.inFlight.set(workItemId, promise);
    try {
      return await promise;
    } finally {
      this.inFlight.delete(workItemId);
    }
  }

  private async fetchOne(
    workItemId: number,
    cached: DetailsEntry | undefined,
  ): Promise<DetailsResult> {
    await this.acquire();
    const startedAt = this.options.clock.nowMonoMs();

    try {
      const raw = await this.options.fetch(workItemId);
      const details: WorkItemDetails = {
        workItemId,
        descriptionText: htmlToText(raw.descriptionHtml, this.options.maxChars),
        acceptanceCriteriaText: htmlToText(raw.acceptanceHtml, this.options.maxChars),
        fetchedAtUtc: this.options.clock.nowUtc(),
      };
      this.store(workItemId, {
        details,
        fetchedAtMono: this.options.clock.nowMonoMs(),
      });
      this.options.logger.debug('ado.details.fetched', {
        workItemId,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
        chars: details.descriptionText.length + details.acceptanceCriteriaText.length,
      });
      return { details, source: 'network', stale: false };
    } catch (error) {
      const adoError =
        error instanceof AdoError
          ? error
          : new AdoError('ADO_NETWORK', errorMessage('ADO_NETWORK'), true);
      const warning = this.warningFor(adoError, workItemId);

      if (cached) {
        this.options.logger.warn('ado.details.stale', {
          workItemId,
          code: adoError.code,
        });
        return { details: cached.details, source: 'cache', stale: true, warning };
      }

      return { details: null, source: 'network', stale: false, warning };
    } finally {
      this.release();
    }
  }

  private warningFor(error: AdoError, workItemId: number): AdoWarning {
    let action: AdoWarning['action'] = 'retry';
    if (error.code === 'ADO_UNAUTHORIZED') {
      action = 'renew-pat';
    } else if (error.code === 'ADO_FORBIDDEN') {
      action = 'open-settings';
    } else if (error.code === 'ADO_NOT_CONNECTED' || error.code === 'ADO_MISSING_SECRET') {
      action = 'reconnect';
    }
    return { ...warningForError(error, action), workItemId };
  }

  private store(workItemId: number, entry: DetailsEntry): void {
    this.cache.delete(workItemId);
    this.cache.set(workItemId, entry);
    while (this.cache.size > this.options.maxItems) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.cache.delete(oldest);
    }
  }

  private touch(workItemId: number, entry: DetailsEntry): void {
    this.cache.delete(workItemId);
    this.cache.set(workItemId, entry);
  }

  private acquire(): Promise<void> {
    if (this.active < this.concurrency) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.waiters.push(() => {
        this.active += 1;
        resolve();
      });
    });
  }

  private release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.waiters.shift();
    if (next) {
      next();
    }
  }
}
