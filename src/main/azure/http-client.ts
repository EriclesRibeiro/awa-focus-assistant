import { randomUUID } from 'node:crypto';
import type { Logger } from '@shared/contracts/logging';
import type { Clock } from '@shared/contracts/time';
import { AdoError, errorMessage, mapNetworkError } from './errors';

export interface HttpRequest {
  method: 'GET' | 'POST' | 'PATCH';
  url: string;
  route: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  maxBytes: number;
}

export interface HttpResponse<T> {
  status: number;
  headers: Record<string, string>;
  body: T | null;
  bytes: number;
  requestId: string;
}

export interface HttpClient {
  request<T>(request: HttpRequest): Promise<HttpResponse<T>>;
}

export interface UndiciHttpClientOptions {
  logger: Logger;
  clock: Clock;
  slowThresholdMs?: number;
}

const DEFAULT_SLOW_THRESHOLD_MS = 2000;

export function authorizationHeader(pat: string): string {
  return `Basic ${Buffer.from(`:${pat}`, 'utf8').toString('base64')}`;
}

export class UndiciHttpClient implements HttpClient {
  private readonly slowThresholdMs: number;

  constructor(private readonly options: UndiciHttpClientOptions) {
    this.slowThresholdMs = options.slowThresholdMs ?? DEFAULT_SLOW_THRESHOLD_MS;
  }

  async request<T>(request: HttpRequest): Promise<HttpResponse<T>> {
    const requestId = randomUUID();
    const startedAt = this.options.clock.nowMonoMs();

    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: {
          Accept: 'application/json',
          ...request.headers,
        },
        body: request.body,
        redirect: 'error',
        signal: AbortSignal.timeout(request.timeoutMs),
      });

      const bytes = await readBody(response, request.maxBytes);
      const text = bytes.buffer.toString('utf8');
      const body = parseBody<T>(text, response.status);
      const headers = Object.fromEntries(response.headers.entries());
      const durationMs = this.options.clock.nowMonoMs() - startedAt;

      this.options.logger.debug('ado.http.completed', {
        method: request.method,
        route: request.route,
        status: response.status,
        durationMs,
        bytes: bytes.byteLength,
        requestId,
        ...(durationMs > this.slowThresholdMs ? { slow: true } : {}),
      });

      return {
        status: response.status,
        headers,
        body,
        bytes: bytes.byteLength,
        requestId,
      };
    } catch (error) {
      const adoError = error instanceof AdoError ? error : mapNetworkError(error);
      this.options.logger.warn('ado.http.failed', {
        method: request.method,
        route: request.route,
        code: adoError.code,
        status: adoError.status,
        durationMs: this.options.clock.nowMonoMs() - startedAt,
        requestId,
      });
      throw adoError;
    }
  }
}

async function readBody(
  response: Response,
  maxBytes: number,
): Promise<{ buffer: Buffer; byteLength: number }> {
  if (!response.body) {
    return { buffer: Buffer.alloc(0), byteLength: 0 };
  }

  const body = response.body as ReadableStream<Uint8Array>;
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  for (;;) {
    const result = await reader.read();
    if (result.done) {
      break;
    }
    const value = result.value;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new AdoError(
        'ADO_PAYLOAD_TOO_LARGE',
        errorMessage('ADO_PAYLOAD_TOO_LARGE'),
        false,
        response.status,
      );
    }
    chunks.push(Buffer.from(value));
  }

  return { buffer: Buffer.concat(chunks), byteLength: total };
}

function parseBody<T>(text: string, status: number): T | null {
  if (text.length === 0) {
    return null;
  }

  try {
    return JSON.parse(text) as T;
  } catch {
    if (status >= 200 && status < 300) {
      throw new AdoError(
        'ADO_INVALID_RESPONSE',
        errorMessage('ADO_INVALID_RESPONSE'),
        true,
        status,
      );
    }
    return null;
  }
}
