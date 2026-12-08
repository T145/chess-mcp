/** Minimal read-only HTTP boundary so download code does not depend on DOM types. */
export interface FetchResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly body: ReadableStream<Uint8Array> | null;
  /**
   * Response headers. Optional because a transport may not expose them, and a
   * download then simply cannot probe size or validators.
   */
  readonly headers?: { get(name: string): string | null } | undefined;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

export interface FetchInit {
  readonly method?: 'GET' | 'HEAD';
  readonly headers?: Readonly<Record<string, string>>;
  readonly redirect?: 'follow' | 'error' | 'manual';
  readonly signal?: AbortSignal;
}

export type FetchLike = (url: string, init?: FetchInit) => Promise<FetchResponse>;
