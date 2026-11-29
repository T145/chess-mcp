export interface ToolContentBlock {
  readonly type: string;
  readonly text?: string;
}

export interface ToolResultView {
  readonly content: readonly ToolContentBlock[];
}

/** Minimal structural view of an MCP client for result-reading helpers. */
export interface ToolCaller {
  callTool(params: {
    readonly name: string;
    readonly arguments?: Readonly<Record<string, unknown>>;
  }): Promise<ToolResultView>;
}

export function textOf(result: ToolResultView): string {
  return result.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('\n');
}
