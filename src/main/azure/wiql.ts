import { z } from 'zod';
import type { Logger } from '@shared/contracts/logging';
import type { ConnectionManager } from './connection';
import { AdoError, errorMessage } from './errors';

export const ASSIGNED_WIQL =
  'SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @me ORDER BY [System.ChangedDate] DESC';

export const VALIDATION_WIQL =
  'SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.Id] = -1';

export interface WiqlResult {
  ids: number[];
  truncated: boolean;
}

const wiqlSchema = z.object({
  workItems: z.array(
    z.object({
      id: z.number().int().positive(),
    }),
  ),
});

export function parseWiql(body: unknown, maxItems: number): WiqlResult {
  const parsed = wiqlSchema.safeParse(body);
  if (!parsed.success) {
    throw new AdoError('ADO_INVALID_RESPONSE', errorMessage('ADO_INVALID_RESPONSE'), true);
  }

  const ids: number[] = [];
  const seen = new Set<number>();
  for (const item of parsed.data.workItems) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      ids.push(item.id);
    }
  }

  return {
    ids: ids.slice(0, maxItems),
    truncated: ids.length > maxItems,
  };
}

export class WiqlService {
  constructor(
    private readonly connection: ConnectionManager,
    private readonly logger: Logger,
    private readonly maxItems: number,
  ) {}

  async fetchAssignedIds(): Promise<WiqlResult> {
    const urls = this.connection.requireUrls();
    const response = await this.connection.request<unknown>({
      method: 'POST',
      endpoint: urls.wiql,
      body: JSON.stringify({ query: ASSIGNED_WIQL }),
      contentType: 'application/json',
    });
    this.connection.ensureOk(response);

    const result = parseWiql(response.body, this.maxItems);
    if (result.truncated) {
      this.logger.warn('ado.item.limit', { maxItems: this.maxItems });
    }
    return result;
  }
}
