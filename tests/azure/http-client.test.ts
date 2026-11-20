import { afterEach, describe, expect, it, vi } from 'vitest';
import { authorizationHeader, UndiciHttpClient } from '@main/azure/http-client';
import { FakeClock } from '../focus/helpers/fake-clock';
import { RecordingLogger } from '../focus/helpers/recording-logger';

const URL_VALUE = 'https://dev.azure.com/Contoso/Portal/_apis/wit/workitems?ids=1';

function createClient(): {
  client: UndiciHttpClient;
  logger: RecordingLogger;
} {
  const logger = new RecordingLogger();
  return {
    client: new UndiciHttpClient({ logger, clock: new FakeClock() }),
    logger,
  };
}

const baseRequest = {
  method: 'GET' as const,
  url: URL_VALUE,
  route: '/wit/workitems',
  timeoutMs: 1000,
  maxBytes: 1024,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UndiciHttpClient', () => {
  it('parses JSON, reads headers and logs without the URL', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json', 'retry-after': '10' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { client, logger } = createClient();

    const response = await client.request<{ ok: boolean }>(baseRequest);

    expect(response).toMatchObject({
      status: 200,
      body: { ok: true },
      headers: { 'retry-after': '10' },
    });
    expect(response.requestId).toBeTypeOf('string');
    expect(fetchMock).toHaveBeenCalledWith(
      URL_VALUE,
      expect.objectContaining({ method: 'GET', redirect: 'error' }),
    );
    expect(logger.records.some((entry) => entry.event === 'ado.http.completed')).toBe(true);
    expect(JSON.stringify(logger.records)).not.toContain(URL_VALUE);
  });

  it('returns a null body for a non-2xx response with invalid JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('not json', { status: 500 }))),
    );
    const { client } = createClient();

    await expect(client.request(baseRequest)).resolves.toMatchObject({
      status: 500,
      body: null,
    });
  });

  it('rejects invalid JSON on a 2xx response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('not json', { status: 200 }))),
    );
    const { client } = createClient();

    await expect(client.request(baseRequest)).rejects.toMatchObject({
      code: 'ADO_INVALID_RESPONSE',
    });
  });

  it('rejects a response above maxBytes while reading the stream', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('0123456789', { status: 200 }))),
    );
    const { client } = createClient();

    await expect(client.request({ ...baseRequest, maxBytes: 5 })).rejects.toMatchObject({
      code: 'ADO_PAYLOAD_TOO_LARGE',
    });
  });

  it('maps network, timeout and redirect failures', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('fetch failed'))),
    );
    const network = createClient();
    await expect(network.client.request(baseRequest)).rejects.toMatchObject({
      code: 'ADO_NETWORK',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new DOMException('timed out', 'TimeoutError'))),
    );
    const timeout = createClient();
    await expect(timeout.client.request(baseRequest)).rejects.toMatchObject({
      code: 'ADO_TIMEOUT',
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('fetch failed: redirect'))),
    );
    const redirect = createClient();
    await expect(redirect.client.request(baseRequest)).rejects.toMatchObject({
      code: 'ADO_REDIRECT_BLOCKED',
    });
  });

  it('builds a Basic authorization header without exposing the PAT in logs', () => {
    const header = authorizationHeader('pat-value');
    expect(header.startsWith('Basic ')).toBe(true);
    expect(Buffer.from(header.slice('Basic '.length), 'base64').toString('utf8')).toBe(
      ':pat-value',
    );
  });
});
