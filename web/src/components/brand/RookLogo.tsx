interface RookMarkProps {
  className?: string;
  variant?: 'dark' | 'light';
  crispGate?: boolean;
  decorative?: boolean;
}

/**
 * Verbatim ROOK geometric castle + authorization gate SVG extracted from design/brand/code.html.
 */
export function RookMarkSvg({
  className = 'w-8 h-8 shrink-0',
  variant = 'dark',
  crispGate = false,
  decorative = true,
}: RookMarkProps) {
  const wallFill = variant === 'light' ? '#111310' : '#F1F1EB';

  return (
    <svg
      className={className}
      viewBox="0 0 48 48"
      fill="none"
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'ROOK geometric rook and authorization gate symbol'}
      aria-hidden={decorative ? true : undefined}
    >
      <path d="M9 8H16V15H19V33H20V40H9V35H12V19L9 16V8Z" fill={wallFill} />
      <path d="M39 8H32V15H29V33H28V40H39V35H36V19L39 16V8Z" fill={wallFill} />
      <rect x="20.5" y="8" width="7" height="6" fill={wallFill} />
      <rect
        x="20.5"
        y="21.5"
        width="7"
        height="5"
        rx={crispGate ? undefined : '0.5'}
        fill="#C8F135"
        stroke={variant === 'light' ? '#111310' : undefined}
        strokeWidth={variant === 'light' ? '1.25' : undefined}
      />
    </svg>
  );
}

export function RookHeaderLockup() {
  return (
    <>
      <RookMarkSvg className="w-8 h-8 shrink-0" variant="dark" decorative />
      <span
        data-design-text-token="headline-md"
        className="font-headline text-headline-md text-on-surface tracking-widest"
      >
        ROOK
      </span>
    </>
  );
}
