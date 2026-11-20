import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import type { IpcResult, WindowRole } from '@shared/contracts/ipc';
import type { ZodType } from 'zod';
import {
  busy,
  invalidArgument,
  payloadTooLarge,
  rateLimited,
  toIpcError,
  unauthorized,
  type IpcFailure,
} from './ipc-errors';
import type { InFlight } from './in-flight';
import type { RateLimiter } from './rate-limit';
import type { SenderValidator } from './sender';
import type { IpcInvokeEvent } from './transport';
import type { WindowEntry, WindowRegistry } from './window-registry';

export interface CommandContext {
  role: WindowRole;
  windowId: number;
  displayId: string | null;
  commandId: string;
}

export interface ChannelDefinition {
  name: string;
  roles: readonly WindowRole[];
  schema: ZodType<unknown>;
  rateClass: 'read' | 'mutating';
  long?: boolean;
  handler: (context: CommandContext, request: unknown) => Promise<unknown>;
}

export interface IpcRouterOptions {
  definitions: readonly ChannelDefinition[];
  registry: WindowRegistry;
  validator: SenderValidator;
  limiter: RateLimiter;
  inFlight: InFlight;
  logger: Logger;
  clock: Clock;
  maxPayloadBytes: number;
  busyRetryMs: number;
}

export class IpcRouter {
  private readonly channels = new Map<string, ChannelDefinition>();

  constructor(private readonly options: IpcRouterOptions) {
    for (const definition of options.definitions) {
      this.channels.set(definition.name, definition);
    }
  }

  async handle(
    event: IpcInvokeEvent,
    channel: string,
    payload: unknown,
  ): Promise<IpcResult<unknown>> {
    const definition = this.channels.get(channel);
    if (!definition) {
      this.options.logger.warn('ipc.sender.rejected', {
        channel,
        senderId: event.sender.id,
        reason: 'unknown-channel',
      });
      return this.failure(unauthorized());
    }

    const validation = this.options.validator.validate(event, definition.roles);
    if (!validation.ok) {
      this.options.logger.warn('ipc.sender.rejected', {
        channel,
        senderId: event.sender.id,
        reason: validation.reason,
      });
      return this.failure(unauthorized());
    }

    const payloadBytes = this.payloadBytes(payload);
    if (payloadBytes === null || payloadBytes > this.options.maxPayloadBytes) {
      return this.failure(payloadTooLarge());
    }

    const parsed = definition.schema.safeParse(payload ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.flatMap((issue) =>
        issue.code === 'unrecognized_keys'
          ? issue.keys
          : [issue.path.length > 0 ? issue.path.join('.') : '_'],
      );
      return this.failure(invalidArgument(details));
    }

    const entry = validation.entry;
    const decision = this.options.limiter.consume(
      `${entry.webContentsId}:${definition.rateClass}`,
      definition.rateClass,
      this.options.clock.nowMonoMs(),
    );
    if (!decision.allowed) {
      this.options.logger.warn('ipc.rate_limited', {
        channel,
        role: entry.role,
        retryAfterMs: Math.ceil(decision.retryAfterMs),
      });
      return this.failure(rateLimited(Math.ceil(decision.retryAfterMs)));
    }

    if (definition.long && this.options.inFlight.isBusy(channel)) {
      this.options.logger.debug('ipc.busy', {
        channel,
        role: entry.role,
      });
      return this.failure(busy(this.options.busyRetryMs));
    }

    const context: CommandContext = {
      role: entry.role,
      windowId: entry.webContentsId,
      displayId: entry.displayId,
      commandId: extractCommandId(parsed.data),
    };
    const startedAt = this.options.clock.nowMonoMs();

    try {
      const value = definition.long
        ? await this.options.inFlight.run(channel, () => definition.handler(context, parsed.data))
        : await definition.handler(context, parsed.data);

      this.options.logger.info('ipc.command.completed', {
        channel,
        role: context.role,
        commandId: context.commandId,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
        ok: true,
      });
      return { ok: true, value };
    } catch (error) {
      const ipcError = toIpcError(error);
      if (ipcError.code === 'IPC_INTERNAL') {
        this.options.logger.error('ipc.command.internal_error', {
          channel,
          role: context.role,
          errorName: error instanceof Error ? error.name : 'Unknown',
        });
      } else {
        this.options.logger.warn('ipc.command.failed', {
          channel,
          role: context.role,
          code: ipcError.code,
          durationMs: this.options.clock.nowMonoMs() - startedAt,
        });
      }
      return { ok: false, error: ipcError };
    }
  }

  private failure(error: IpcFailure): IpcResult<never> {
    return { ok: false, error: toIpcError(error) };
  }

  private payloadBytes(payload: unknown): number | null {
    try {
      return Buffer.byteLength(JSON.stringify(payload ?? null), 'utf8');
    } catch {
      return null;
    }
  }
}

function extractCommandId(payload: unknown): string {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    'commandId' in payload &&
    typeof (payload as { commandId?: unknown }).commandId === 'string'
  ) {
    return (payload as { commandId: string }).commandId;
  }
  return 'none';
}

export type { WindowEntry };
