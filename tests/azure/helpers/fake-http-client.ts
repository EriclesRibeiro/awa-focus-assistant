import type { HttpClient, HttpRequest, HttpResponse } from '@main/azure/http-client';

export interface FakeResponse {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export type FakeHandler =
  FakeResponse | ((request: HttpRequest) => FakeResponse | Promise<FakeResponse>);

export class FakeHttpClient implements HttpClient {
  readonly requests: HttpRequest[] = [];
  private readonly defaults = new Map<string, FakeHandler>();
  private readonly queues = new Map<string, FakeHandler[]>();

  on(route: string, handler: FakeHandler): this {
    this.defaults.set(route, handler);
    return this;
  }

  once(route: string, handler: FakeHandler): this {
    const queue = this.queues.get(route) ?? [];
    queue.push(handler);
    this.queues.set(route, queue);
    return this;
  }

  requestsFor(route: string): HttpRequest[] {
    return this.requests.filter((request) => request.route === route);
  }

  async request<T>(request: HttpRequest): Promise<HttpResponse<T>> {
    this.requests.push(request);
    const queue = this.queues.get(request.route);
    const handler = queue?.shift() ?? this.defaults.get(request.route);
    if (!handler) {
      throw new Error(`No fake response configured for ${request.route}`);
    }

    const response = typeof handler === 'function' ? await handler(request) : handler;
    const body = response.body ?? null;
    const bytes = body === null ? 0 : Buffer.byteLength(JSON.stringify(body), 'utf8');

    return {
      status: response.status ?? 200,
      headers: response.headers ?? {},
      body: body as T,
      bytes,
      requestId: 'fake-request',
    };
  }
}
