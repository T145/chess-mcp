import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function base(props: IconProps): IconProps {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props
  };
}

export function PlusIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </svg>
  );
}

export function FlipIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M7 4v16M17 4v16M7 9l-3 3 3 3M17 9l3 3-3 3" />
    </svg>
  );
}

export function PaletteIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M12 3a9 9 0 0 0 0 18h1.4a2.3 2.3 0 0 0 .6-4.5 1.9 1.9 0 0 1 1.5-3.7H18a3.5 3.5 0 0 0 3.5-3.5C21.5 6 17.2 3 12 3Z" />
      <circle cx="7.5" cy="11" r="1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="7.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="7" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function SwapIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 8h13l-3-3M20 16H7l3 3" />
    </svg>
  );
}

export function FlagIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5 21V4M5 4h11l-1.5 4L16 12H5" />
    </svg>
  );
}

export function HandshakeIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m11 17 2 2a1 1 0 0 0 1.4 0l3.6-3.6a2 2 0 0 0 0-2.8L13 7l-3 3" />
      <path d="m2 12 4-4 3 3M22 12l-4-4-3 3" />
    </svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13M10 11v5M14 11v5" />
    </svg>
  );
}

export function WifiIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 9a15 15 0 0 1 18 0M6 13a10 10 0 0 1 12 0M9 17a5 5 0 0 1 6 0" />
      <circle cx="12" cy="20" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function WifiOffIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M3 9a15 15 0 0 1 5-2.6M14 6.2A15 15 0 0 1 21 9M6 13a10 10 0 0 1 4-1.7M14 11.2A10 10 0 0 1 18 13M9 17a5 5 0 0 1 5-.7M3 3l18 18" />
    </svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m5 12 4 4L19 6" />
    </svg>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}

export function SkipBackIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M6 5v14M18 6l-8 6 8 6" />
    </svg>
  );
}

export function SkipForwardIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M18 5v14M6 6l8 6-8 6" />
    </svg>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function HomeIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m4 10 8-6 8 6" />
      <path d="M6 9.5V20h12V9.5" />
      <path d="M10 20v-5h4v5" />
    </svg>
  );
}

export function BookIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H20v16H7.5A2.5 2.5 0 0 0 5 21.5Z" />
      <path d="M5 5.5v16M9 7h7M9 11h7" />
    </svg>
  );
}

export function GraduationCapIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M2.5 8.5 12 4l9.5 4.5L12 13 2.5 8.5Z" />
      <path d="M6 10.7V15c0 1.5 2.7 2.6 6 2.6s6-1.1 6-2.6v-4.3" />
      <path d="M21.5 8.5v5" />
    </svg>
  );
}

/** Lightbulb: the Learn page's reference material. */
export function LearnIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M9 18h6M10 21h4" />
      <path d="M12 3a6 6 0 0 0-3.7 10.7c.7.6 1.2 1.4 1.4 2.3h4.6c.2-.9.7-1.7 1.4-2.3A6 6 0 0 0 12 3Z" />
    </svg>
  );
}

/** Bullseye: the personalized training plan. */
export function TargetIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function HistoryIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M4 12a8 8 0 1 0 2.3-5.6" />
      <path d="M4 4v5h5" />
      <path d="M12 8v4l3 2" />
    </svg>
  );
}

/** Bulleted list: the table-of-contents toggle. */
export function ListIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M8 6h12M8 12h12M8 18h12" />
      <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Circled "i": an informational lesson. */
export function InfoIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Padlock: material that is still locked behind its prerequisites. */
export function LockIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </svg>
  );
}

/** Checkered square: an interactive lesson practised on the board. */
export function BoardIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M4 12h16M12 4v16" />
      <path d="M8 8h.01M16 8h.01M8 16h.01M16 16h.01" strokeWidth={3} />
    </svg>
  );
}

/**
 * Pawn beside a board: the `board-simple-pawn` glyph Chess.com uses for its
 * trainable lessons, filled like its icon font.
 */
export function PracticeIcon(props: IconProps) {
  return (
    <svg {...base(props)} fill="currentColor" stroke="none">
      <path d="m17.33 22h-5.23c0-4.73 4.3-2.77 4.43-8.3h-1.63c-.2-.37-.27-.77-.27-1.17l.82-.53h2.55v-6h.03c.76 0 1.45.28 1.97.75v4.23c-.14.12-.29.23-.47.31l.47.3v2.1h-.47c.03 1.04.2 1.82.47 2.43v3.21c0 2-.67 2.67-2.67 2.67zm-15.33-2h8v-8h-8zm16.03-16c-.01 0-.02 0-.03 0h-8v8h2.65c.07 1.38.39 2.45 1.07 3.7h.2c-1.22 1.68-3.82 1.71-3.82 6.3h-7.43c-2 0-2.67-.67-2.67-2.67v-14.67c0-2 .67-2.67 2.67-2.67h14.67c1.92 0 2.61.62 2.66 2.44-.61-.28-1.28-.44-1.96-.44zm5.97 18h-11.9c0-4.73 4.3-2.77 4.43-8.3h-1.63c-.2-.37-.27-.77-.27-1.17l1.9-1.23c-.97-.5-1.4-1.53-1.4-2.47 0-1.57 1.3-2.83 2.9-2.83s2.9 1.27 2.9 2.83c0 .93-.43 1.97-1.4 2.47l1.9 1.23c0 .4-.07.8-.27 1.17h-1.63c.13 5.53 4.47 3.57 4.47 8.3zm0 0" />
    </svg>
  );
}

/** Play triangle in a frame: a video lesson. */
export function VideoIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <rect x="3" y="5" width="18" height="14" rx="2.5" />
      <path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </svg>
  );
}

/** Magnifier with a sparkle: the analysis board. */
export function AnalysisIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 4.5 4.5" />
      <path
        d="M10.5 7.2 11.3 9.7 13.8 10.5 11.3 11.3 10.5 13.8 9.7 11.3 7.2 10.5 9.7 9.7Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

/** Stopwatch: the time-control column in the import game list. */
export function StopwatchIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="13.5" r="7" />
      <path d="M12 9.5v4l2.5 1.5M9.5 3h5M12 3v3.5M18.6 7.4l1.4-1.4" />
    </svg>
  );
}

/** Outlined heart that fills in for a favorite game. */
export function HeartIcon({ filled = false, ...props }: IconProps & { readonly filled?: boolean }) {
  return (
    <svg {...base(props)} fill={filled ? 'currentColor' : 'none'}>
      <path d="M12 20.5 4.9 13.4a4.8 4.8 0 0 1 0-6.8 4.8 4.8 0 0 1 6.8 0l.3.3.3-.3a4.8 4.8 0 0 1 6.8 0 4.8 4.8 0 0 1 0 6.8Z" />
    </svg>
  );
}

export function UserIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </svg>
  );
}

export function LogOutIcon(props: IconProps) {
  return (
    <svg {...base(props)}>
      <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" />
      <path d="M10 8l-4 4 4 4M6 12h9" />
    </svg>
  );
}

/** Filled crown, used to mark the winner beside their name. */
export function CrownIcon(props: IconProps) {
  return (
    <svg {...base(props)} fill="currentColor" stroke="none">
      <path d="M3 8.2 7.6 11 12 5l4.4 6L21 8.2 19.2 19H4.8L3 8.2Z" />
    </svg>
  );
}

/** Outlined jigsaw piece with a knob and socket, used for the puzzle trainer. */
export function PuzzleIcon(props: IconProps) {
  return (
    <svg {...base(props)} strokeWidth={2}>
      <path d="M3 4h6a2 2 0 1 1 4 0h6v6a2 2 0 1 0 0 4v6h-6a2 2 0 1 1-4 0H3v-6a2 2 0 1 0 0-4V4Z" />
    </svg>
  );
}
