/**
 * The one outbound HTTP client. Every download and lookup that leaves this
 * process dispatches through it, so keep-alive pooling, timeouts, retries, and
 * proxy settings are decided once instead of per service.
 */
import {
  Agent,
  EnvHttpProxyAgent,
  fetch as undiciFetch,
  interceptors,
  type Dispatcher
} from 'undici';

import type { FetchLike } from './fetch.js';

/**
 * Inactivity limits in milliseconds: a slow but still-flowing download is not
 * cut off by a total-transfer timer. Retries cover transient failures only —
 * 5xx, 429, and dropped sockets — so a permanent 403 or 404 is answered on the
 * first attempt and the caller sees its real status.
 */
export interface HttpClientOptions {
  readonly connectTimeout?: number;
  readonly headersTimeout?: number;
  readonly bodyTimeout?: number;
  readonly maxRetries?: number;
  readonly minTimeout?: number;
  readonly maxTimeout?: number;
}

const DEFAULTS: Required<HttpClientOptions> = {
  connectTimeout: 15_000,
  headersTimeout: 30_000,
  bodyTimeout: 120_000,
  maxRetries: 2,
  minTimeout: 300,
  maxTimeout: 1_200
};

/** Environment variables that enable a proxy for outbound traffic. */
const PROXY_VARIABLES = ['http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY'] as const;

function proxyConfigured(): boolean {
  return PROXY_VARIABLES.some((name) => (process.env[name] ?? '').trim().length > 0);
}

/**
 * Build a client with its own pool and policy. Tests point it at a local
 * server; the app uses the shared instance below.
 */
export function createHttpClient(options: Readonly<HttpClientOptions> = {}): FetchLike {
  const settings = { ...DEFAULTS, ...options };
  const limits = {
    connectTimeout: settings.connectTimeout,
    headersTimeout: settings.headersTimeout,
    bodyTimeout: settings.bodyTimeout
  };
  // `EnvHttpProxyAgent` reads http_proxy / https_proxy / no_proxy itself and
  // forwards everything else to the direct agent it uses for unproxied hosts.
  const base: Dispatcher = proxyConfigured() ? new EnvHttpProxyAgent(limits) : new Agent(limits);
  const dispatcher = base.compose([
    interceptors.retry({
      maxRetries: settings.maxRetries,
      minTimeout: settings.minTimeout,
      maxTimeout: settings.maxTimeout,
      timeoutFactor: 2,
      // Hand the last failing response back instead of throwing, so callers
      // keep reporting "HTTP 503 for <url>" rather than an opaque "fetch failed".
      throwOnError: false
    })
  ]);

  return async (url, init) => {
    const response = await undiciFetch(url, {
      ...(init?.method === undefined ? {} : { method: init.method }),
      ...(init?.headers === undefined ? {} : { headers: { ...init.headers } }),
      ...(init?.redirect === undefined ? {} : { redirect: init.redirect }),
      ...(init?.signal === undefined ? {} : { signal: init.signal }),
      dispatcher
    });
    return {
      ok: response.ok,
      status: response.status,
      // undici types its body stream with undici's own web-stream declarations;
      // at runtime it is the stream Node's `ReadableStream` describes.
      body: response.body as ReadableStream<Uint8Array> | null,
      headers: response.headers,
      arrayBuffer: () => response.arrayBuffer(),
      text: () => response.text()
    };
  };
}

let shared: FetchLike | null = null;

/** The process-wide client: one pool, one retry policy, one proxy configuration. */
export const httpFetch: FetchLike = (url, init) => {
  shared ??= createHttpClient();
  return shared(url, init);
};
