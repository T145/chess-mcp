import { CopyButton } from '../CopyButton';

interface AuthorPromptCardProps {
  readonly prompt: string;
  readonly copied: boolean;
  readonly onCopy: () => void;
}

/** The copyable author prompt, shown to the course's creator while it is a draft. */
export function AuthorPromptCard({ prompt, copied, onCopy }: Readonly<AuthorPromptCardProps>) {
  return (
    <div className="rounded-lg border border-line bg-panel-2 p-3">
      <div className="flex items-center gap-2">
        <p className="text-xs font-bold uppercase tracking-wider">Author prompt</p>
        <CopyButton
          copied={copied}
          onClick={onCopy}
          className="btn btn-ghost ml-auto px-2 py-1 text-xs"
          iconClassName="h-3.5 w-3.5"
          copiedLabel="Copied"
        >
          Copy
        </CopyButton>
      </div>
      <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-muted">
        {prompt}
      </pre>
    </div>
  );
}
