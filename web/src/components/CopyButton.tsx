import type { ReactNode } from 'react';

import { CheckIcon, CopyIcon } from './Icons';

interface CopyButtonProps {
  /** True for a moment after a successful copy, swapping the glyph and label. */
  readonly copied: boolean;
  readonly onClick: () => void;
  /** The idle label; also the copied label unless `copiedLabel` is given. */
  readonly children: ReactNode;
  readonly copiedLabel?: ReactNode;
  readonly className?: string;
  /** Glyph size, which follows the button's density. */
  readonly iconClassName?: string;
  readonly disabled?: boolean;
  readonly title?: string;
}

/** A button that shows a check and a confirmation label after copying. */
export function CopyButton({
  copied,
  onClick,
  children,
  copiedLabel,
  className = 'btn btn-secondary',
  iconClassName = 'h-4 w-4',
  disabled = false,
  title
}: Readonly<CopyButtonProps>) {
  return (
    <button type="button" className={className} onClick={onClick} disabled={disabled} title={title}>
      {copied ? <CheckIcon className={iconClassName} /> : <CopyIcon className={iconClassName} />}
      {copied ? (copiedLabel ?? children) : children}
    </button>
  );
}
