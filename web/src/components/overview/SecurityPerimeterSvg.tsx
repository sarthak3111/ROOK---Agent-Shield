import type { AgentPermissions } from '../../types/rook';

interface SecurityPerimeterSvgProps {
  permissions: AgentPermissions;
  perimeterAlert?: 'idle' | 'recipients' | 'tx-limit';
}

export function SecurityPerimeterSvg({
  permissions,
  perimeterAlert = 'idle',
}: SecurityPerimeterSvgProps) {
  const recipientsStroke =
    perimeterAlert === 'recipients' ? 'stroke-error' : 'stroke-on-surface/55';
  const txLimitStroke =
    perimeterAlert === 'tx-limit' ? 'stroke-error' : 'stroke-primary/80';

  return (
    <>
      <div className="relative w-full flex items-center justify-center py-gutter-md">
        <div className="relative w-full max-w-[560px] aspect-[560/440] sm:aspect-[560/390] flex items-center justify-center">
          <svg
            viewBox="0 0 560 390"
            className="w-full h-full overflow-visible"
            role="img"
            aria-label={`Diagram showing ${permissions.agentName} AI agent surrounded by three distinct security boundaries: 1. Transaction Limit, 2. Approved Recipients, and 3. Daily Budget, with a payment request passing through all three checks.`}
          >
            {/* Outer Ring 3: Daily Budget (fine dotted architectural boundary) */}
            <circle
              id="ring-daily-budget"
              cx="260"
              cy="195"
              r="170"
              fill="none"
              className="stroke-outline transition-colors duration-surface-enter ease-surface-enter"
              strokeWidth="1.75"
              strokeDasharray="3 5"
            />
            <circle
              cx="260"
              cy="195"
              r="170"
              fill="none"
              className="stroke-primary/20 ring-pulse"
              strokeWidth="1"
            />

            {/* Middle Ring 2: Approved Recipients (medium dashed boundary) */}
            <circle
              id="ring-approved-recipients"
              cx="260"
              cy="195"
              r="124"
              fill="none"
              className={`${recipientsStroke} transition-colors duration-surface-enter ease-surface-enter`}
              strokeWidth="1.75"
              strokeDasharray="10 5"
            />

            {/* Inner Ring 1: Transaction Limit (solid lime boundary) */}
            <circle
              id="ring-transaction-limit"
              cx="260"
              cy="195"
              r="78"
              fill="none"
              className={`${txLimitStroke} transition-colors duration-surface-enter ease-surface-enter`}
              strokeWidth="2.25"
            />

            {/* Vertical axis for subtle structure */}
            <line
              x1="260"
              y1="25"
              x2="260"
              y2="365"
              className="stroke-outline-variant/50"
              strokeWidth="1"
            />
            <line
              x1="90"
              y1="195"
              x2="216"
              y2="195"
              className="stroke-outline-variant/50"
              strokeWidth="1"
            />

            {/* Payment Request Flow Track */}
            <line
              x1="304"
              y1="195"
              x2="462"
              y2="195"
              className="stroke-primary/60"
              strokeWidth="1.75"
            />
            <polygon points="462,191 470,195 462,199" className="fill-primary" />

            {/* Checkpoint Markers along Payment Flow */}
            <circle
              cx="338"
              cy="195"
              r="4.5"
              className="fill-surface-container stroke-primary"
              strokeWidth="2"
            />
            <circle
              cx="384"
              cy="195"
              r="4.5"
              className="fill-surface-container stroke-on-surface"
              strokeWidth="2"
            />
            <circle
              cx="430"
              cy="195"
              r="4.5"
              className="fill-surface-container stroke-on-surface-variant"
              strokeWidth="2"
            />

            {/* Animated payment request dot */}
            <circle cx="312" cy="195" r="4" className="fill-primary payment-travel" />

            {/* Leader line 1: Transaction Limit */}
            <path
              d="M 204 140 L 154 88 L 128 88"
              fill="none"
              className="stroke-primary/80"
              strokeWidth="1.25"
            />
            <circle cx="204" cy="140" r="3.5" className="fill-primary" />

            {/* Leader line 2: Approved Recipients */}
            <path
              d="M 346 106 L 382 72 L 408 72"
              fill="none"
              className="stroke-on-surface/75"
              strokeWidth="1.25"
            />
            <circle cx="346" cy="106" r="3.5" className="fill-on-surface" />

            {/* Leader line 3: Daily Budget */}
            <path
              d="M 142 316 L 114 338 L 90 338"
              fill="none"
              className="stroke-on-surface-variant/80"
              strokeWidth="1.25"
            />
            <circle cx="142" cy="316" r="3.5" className="fill-on-surface-variant" />

            {/* Central AI Agent Core */}
            <circle
              cx="260"
              cy="195"
              r="48"
              className="fill-surface-container-high stroke-primary"
              strokeWidth="2"
            />
            <circle cx="260" cy="195" r="40" className="fill-surface-container-high" />
          </svg>

          {/* Central Agent Label Overlay */}
          <div
            className="absolute top-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-none"
            style={{ left: '46.43%', transform: 'translate(-50%, -50%)' }}
          >
            <div className="flex flex-col items-center text-center gap-gutter-xs">
              <span
                className="material-symbols-outlined text-primary text-[20px] sm:text-[22px]"
                aria-hidden="true"
              >
                smart_toy
              </span>
              <span
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-on-surface leading-tight"
              >
                Shopping
                <br />
                Assistant
              </span>
            </div>
          </div>

          {/* Boundary Callout 1: Transaction Limit (desktop/tablet) */}
          <div className="hidden sm:flex absolute top-[8%] left-0 bg-surface-container-high border border-primary/40 rounded px-gutter-sm py-gutter-xs flex-col gap-gutter-xs">
            <div className="flex items-center gap-gutter-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-primary" aria-hidden="true" />
              <span
                data-design-text-token="label-md"
                className="font-label text-label-md text-on-surface"
              >
                1. Transaction Limit
              </span>
            </div>
            <span
              data-design-text-token="label-sm"
              className="font-mono text-label-sm text-primary tabular-nums"
            >
              Max {permissions.txLimitXlm} XLM
            </span>
          </div>

          {/* Boundary Callout 2: Approved Recipients (desktop/tablet) */}
          <div className="hidden sm:flex absolute top-[6%] right-0 bg-surface-container-high border border-outline rounded px-gutter-sm py-gutter-xs flex-col gap-gutter-xs">
            <div className="flex items-center gap-gutter-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-on-surface" aria-hidden="true" />
              <span
                data-design-text-token="label-md"
                className="font-label text-label-md text-on-surface"
              >
                2. Approved Recipients
              </span>
            </div>
            <span
              data-design-text-token="label-sm"
              className="font-mono text-label-sm text-on-surface-variant tabular-nums"
            >
              {permissions.recipients.length} verified only
            </span>
          </div>

          {/* Payment Request Flow Label (Right Axis) */}
          <div className="hidden sm:flex absolute top-[50%] -translate-y-1/2 right-0 bg-surface-container-highest border border-primary/40 rounded-full px-gutter-sm py-gutter-xs items-center gap-gutter-xs">
            <span className="material-symbols-outlined text-primary text-[16px]" aria-hidden="true">
              arrow_forward
            </span>
            <span data-design-text-token="label-sm" className="font-mono text-label-sm text-on-surface">
              Payment check
            </span>
          </div>

          {/* Boundary Callout 3: Daily Budget (desktop/tablet) */}
          <div className="hidden sm:flex absolute bottom-[4%] left-0 bg-surface-container-high border border-outline-variant rounded px-gutter-sm py-gutter-xs flex-col gap-gutter-xs">
            <div className="flex items-center gap-gutter-xs">
              <span
                className="w-1.5 h-1.5 rounded-full bg-on-surface-variant"
                aria-hidden="true"
              />
              <span
                data-design-text-token="label-md"
                className="font-label text-label-md text-on-surface"
              >
                3. Daily Budget
              </span>
            </div>
            <span
              data-design-text-token="label-sm"
              className="font-mono text-label-sm text-on-surface-variant tabular-nums"
            >
              {permissions.dailyBudgetXlm} XLM / 24h
            </span>
          </div>
        </div>
      </div>

      {/* Mobile-only clean 3-check legend */}
      <div className="grid grid-cols-1 gap-gutter-xs sm:hidden">
        <div className="bg-surface-container-high border border-primary/40 rounded px-gutter-sm py-gutter-xs flex items-center justify-between gap-gutter-sm">
          <span data-design-text-token="label-md" className="font-label text-label-md text-on-surface">
            1. Transaction Limit
          </span>
          <span
            data-design-text-token="label-sm"
            className="font-mono text-label-sm text-primary tabular-nums"
          >
            Max {permissions.txLimitXlm} XLM
          </span>
        </div>
        <div className="bg-surface-container-high border border-outline rounded px-gutter-sm py-gutter-xs flex items-center justify-between gap-gutter-sm">
          <span data-design-text-token="label-md" className="font-label text-label-md text-on-surface">
            2. Approved Recipients
          </span>
          <span
            data-design-text-token="label-sm"
            className="font-mono text-label-sm text-on-surface-variant tabular-nums"
          >
            {permissions.recipients.length} verified only
          </span>
        </div>
        <div className="bg-surface-container-high border border-outline-variant rounded px-gutter-sm py-gutter-xs flex items-center justify-between gap-gutter-sm">
          <span data-design-text-token="label-md" className="font-label text-label-md text-on-surface">
            3. Daily Budget
          </span>
          <span
            data-design-text-token="label-sm"
            className="font-mono text-label-sm text-on-surface-variant tabular-nums"
          >
            {permissions.dailyBudgetXlm} XLM / 24h
          </span>
        </div>
      </div>
    </>
  );
}
