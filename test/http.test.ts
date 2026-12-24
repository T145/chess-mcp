import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createHttpClient } from '../src/shared/http.js';

const PROXY_VARIABLES = [
  'http_proxy',
  'https_proxy',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'no_proxy',
  'NO_PROXY'
] as const;

interface RecordedRequest {
  readonly method: string;
  readonly url: string;
  readonly userAgent: string | null;
}

/** The slice of Node's response the test servers write to. */
interface TestResponse {
  writeHead(status: number, headers?: Readonly<Record<string, string>>): TestResponse;
  end(body?: string): unknown;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Keep requests local: a proxy variable inherited from the developer's shell must not redirect them. */
function withoutProxyEnv(): void {
  for (const name of PROXY_VARIABLES) vi.stubEnv(name, '');
}

/** Fast retries: the policy is under test, not its wall-clock delay. */
function testClient(maxRetries = 2) {
  return createHttpClient({ maxRetries, minTimeout: 5, maxTimeout: 20 });
}

async function withServer(
  handler: (hit: number, res: TestResponse) => void,
  check: (base: string, requests: readonly RecordedRequest[]) => Promise<void>
): Promise<void> {
  const requests: RecordedRequest[] = [];
  const server = createServer((req, res) => {
    requests.push({
      method: req.method ?? '',
      url: req.url ?? '',
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null
    });
    handler(requests.length, res);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    await check(base, requests);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => {
      server.close(() => {
        resolve();
      });
    });
  }
}

describe('the shared HTTP client', { tags: ['integration'] }, () => {
  it('retries a transient failure and answers with the recovered attempt', async () => {
    withoutProxyEnv();
    await withServer(
      (hit, res) => {
        if (hit < 3) res.writeHead(503).end('unavailable');
        else res.writeHead(200).end('recovered');
      },
      async (base, requests) => {
        const response = await testClient()(`${base}/flaky`);

        expect(response.ok).toBe(true);
        expect(await response.text()).toBe('recovered');
        expect(requests).toHaveLength(3);
      }
    );
  });

  it('does not retry a permanent failure', async () => {
    withoutProxyEnv();
    await withServer(
      (_hit, res) => {
        res.writeHead(404).end('missing');
      },
      async (base, requests) => {
        const response = await testClient()(`${base}/missing`);

        expect(response.status).toBe(404);
        expect(requests).toHaveLength(1);
      }
    );
  });

  it('returns the last failing response once the retry budget is spent', async () => {
    withoutProxyEnv();
    await withServer(
      (_hit, res) => {
        res.writeHead(503).end('always unavailable');
      },
      async (base, requests) => {
        const response = await testClient()(`${base}/down`);

        // Two retries mean three attempts, and the caller still sees the status.
        expect(requests).toHaveLength(3);
        expect(response.ok).toBe(false);
        expect(response.status).toBe(503);
      }
    );
  });

  it('passes the method and headers through', async () => {
    withoutProxyEnv();
    await withServer(
      (_hit, res) => {
        res.writeHead(200).end('ok');
      },
      async (base, requests) => {
        const response = await testClient()(`${base}/probe`, {
          method: 'HEAD',
          headers: { 'user-agent': 'chess-mcp-test' }
        });

        expect(response.status).toBe(200);
        expect(requests[0]?.method).toBe('HEAD');
        expect(requests[0]?.userAgent).toBe('chess-mcp-test');
      }
    );
  });

  it('rejects when the host refuses the connection', async () => {
    withoutProxyEnv();
    const closed = createServer();
    await new Promise<void>((resolve) => {
      closed.listen(0, '127.0.0.1', resolve);
    });
    const port = (closed.address() as AddressInfo).port;
    await new Promise<void>((resolve) => {
      closed.close(() => {
        resolve();
      });
    });

    await expect(testClient(0)(`http://127.0.0.1:${port}/refused`)).rejects.toThrow(
      /fetch failed/u
    );
  });

  it('sends requests through the proxy named by http_proxy', async () => {
    withoutProxyEnv();
    await withServer(
      (_hit, res) => {
        res.writeHead(200).end('proxied');
      },
      async (base, requests) => {
        vi.stubEnv('http_proxy', base);
        const response = await testClient(0)('http://origin.invalid/hello');

        expect(await response.text()).toBe('proxied');
        // The proxy receives the absolute request target; the origin is never resolved.
        expect(requests.map((request) => request.url)).toEqual(['http://origin.invalid/hello']);
      }
    );
  });
});
