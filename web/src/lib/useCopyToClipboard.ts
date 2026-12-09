import { useCallback, useState } from 'react';

interface ClipboardCopy {
  /** Key of the most recent successful copy, or null after a failure or reset. */
  readonly copiedKey: string | null;
  /**
   * Copy `text` and remember it under `key` (default `"default"`) for a moment,
   * so a button can show a "copied" check. Empty text is ignored.
   */
  readonly copy: (text: string | null | undefined, key?: string) => Promise<void>;
}

/**
 * Copies text to the clipboard and reports which action just copied, clearing
 * the flag after `resetMs` so the button returns to its normal label.
 */
export function useCopyToClipboard(resetMs = 1_600): ClipboardCopy {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copy = useCallback(
    async (text: string | null | undefined, key = 'default'): Promise<void> => {
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        window.setTimeout(() => {
          setCopiedKey((current) => (current === key ? null : current));
        }, resetMs);
      } catch {
        setCopiedKey(null);
      }
    },
    [resetMs]
  );

  return { copiedKey, copy };
}
