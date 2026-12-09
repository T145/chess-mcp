import { TrashIcon } from './Icons';

interface DeleteButtonProps {
  /** What is being deleted, for the tooltip and screen-reader label. */
  readonly label: string;
  readonly onClick: () => void;
  readonly disabled?: boolean;
}

/** The ghost trash control each detail header uses for its destructive action. */
export function DeleteButton({ label, onClick, disabled = false }: Readonly<DeleteButtonProps>) {
  return (
    <button
      type="button"
      className="btn btn-ghost px-2 py-1 text-xs text-muted hover:text-red-300"
      onClick={onClick}
      disabled={disabled}
      title={`Delete ${label}`}
      aria-label={`Delete ${label}`}
    >
      <TrashIcon className="h-3.5 w-3.5" />
    </button>
  );
}
