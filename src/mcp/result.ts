/** A single text content block, the shape every tool here returns. */
export type TextResult = { content: { type: 'text'; text: string }[] };

/** Wrap plain text in the MCP text-content envelope tools return. */
export function textResult(text: string): TextResult {
  return { content: [{ type: 'text', text }] };
}
