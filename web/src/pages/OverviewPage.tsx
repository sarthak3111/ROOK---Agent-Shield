import { useNavigate } from 'react-router-dom';
import { SecurityPerimeterSvg } from '../components/overview/SecurityPerimeterSvg';
import { useRookDemo } from '../state/RookDemoContext';

export function OverviewPage() {
  const navigate = useNavigate();
  const {
    permissions,
    activityEvents,
    checksActive,
    isPaused,
    backendOnline,
    apiActivityRecords,
  } = useRookDemo();
  const recentThree = activityEvents.slice(0, 3);
  const statusText = isPaused ? 'Paused' : 'Protected';

  return (
    <>
      {/* Hero Section */}
      <section
        aria-labelledby="hero-heading"
        className="flex flex-col lg:flex-row lg:items-end justify-between gap-gutter-md pb-gutter-sm"
      >
        <div className="flex flex-col gap-gutter-sm max-w-2xl">
          <h1
            id="hero-heading"
            data-component-id="typography-display"
            data-component-type="typography"
            data-component-variant="display"
            data-design-text-token="display-lg"
            className="font-display text-display-lg-mobile lg:text-display-lg text-on-surface text-balance"
          >
            Your agent. Your rules.
          </h1>
          <p
            data-component-id="typography-body"
            data-component-type="typography"
            data-component-variant="body"
            data-design-text-token="body-md"
            className="font-body text-body-md text-on-surface-variant text-pretty"
          >
            Give AI the freedom to act, without giving it the freedom to overspend.
          </p>
        </div>
        <p
          data-design-text-token="body-sm"
          className="font-body text-body-sm text-on-surface-variant lg:text-right max-w-xs text-pretty"
        >
          Give agents freedom. Keep control.
        </p>
      </section>

      {/* Primary Workspace Grid: Visualization + Agent Status Panel */}
      <section
        aria-label="Security Boundaries and Agent Status"
        className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch"
      >
        {/* Left Column: Main Visualization */}
        <article
          data-component-id="card-elevated"
          data-component-type="card"
          data-component-variant="elevated"
          className="lg:col-span-7 rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-md"
        >
          <header className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <div className="flex flex-col gap-gutter-xs">
              <h2
                data-design-text-token="headline-md"
                className="font-headline text-headline-md text-on-surface"
              >
                Every payment passes 3 security checks
              </h2>
              <p
                data-design-text-token="body-sm"
                className="font-body text-body-sm text-on-surface-variant"
              >
                Each request from {permissions.agentName} is verified in sequence before settlement.
              </p>
            </div>
            <span
              id="perimeter-status-pill"
              data-component-id="badge-success"
              data-component-type="badge"
              data-component-variant={isPaused ? 'error' : 'success'}
              role="status"
              className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full font-mono ${
                isPaused
                  ? 'bg-error-container text-on-error-container'
                  : 'bg-primary-container text-on-primary-container'
              }`}
            >
              <span
                id="perimeter-status-dot"
                className={`w-1.5 h-1.5 rounded-full ${isPaused ? 'bg-error' : 'bg-primary'}`}
                aria-hidden="true"
              />
              <span id="perimeter-status-text" data-design-text-token="label-sm" className="text-label-sm">
                {isPaused ? 'Emergency Pause Active' : `${checksActive} Checks Active`}
              </span>
            </span>
          </header>

          <SecurityPerimeterSvg permissions={permissions} />
        </article>

        {/* Right Column: Agent Status Panel */}
        <article
          data-component-id="card-action"
          data-component-type="card"
          data-component-variant="action"
          className="lg:col-span-5 rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-lg"
        >
          <div className="flex flex-col gap-gutter-lg">
            <header className="flex items-start justify-between gap-gutter-md pb-gutter-md border-b border-outline-variant">
              <div className="flex flex-col gap-gutter-xs">
                <span
                  data-design-text-token="label-md"
                  className="font-label text-label-md text-on-surface-variant"
                >
                  Agent
                </span>
                <h2
                  data-design-text-token="headline-md"
                  className="font-headline text-headline-md text-on-surface"
                >
                  {permissions.agentName}
                </h2>
              </div>
              <span
                data-component-id={isPaused ? 'badge-error' : 'badge-success'}
                data-component-type="badge"
                data-component-variant={isPaused ? 'error' : 'success'}
                role="status"
                className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full font-mono shrink-0 ${
                  isPaused
                    ? 'bg-error-container text-on-error-container'
                    : 'bg-primary-container text-on-primary-container'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${isPaused ? 'bg-error' : 'bg-primary'}`}
                  aria-hidden="true"
                />
                <span data-design-text-token="label-sm" className="text-label-sm">
                  {statusText}
                </span>
              </span>
            </header>

            {/* Agent Metrics List */}
            <ul
              data-component-id="list-single"
              data-component-type="list"
              data-component-variant="single-line"
              className="divide-y divide-outline-variant"
            >
              <li className="py-gutter-md flex items-center justify-between gap-gutter-md">
                <div className="flex items-center gap-gutter-sm">
                  <span
                    className="material-symbols-outlined text-on-surface-variant text-[20px]"
                    aria-hidden="true"
                  >
                    verified_user
                  </span>
                  <span
                    data-design-text-token="body-md"
                    className="font-body text-body-md text-on-surface-variant"
                  >
                    Status
                  </span>
                </div>
                <span
                  data-design-text-token="mono-md"
                  className={`font-mono text-mono-md ${isPaused ? 'text-error' : 'text-primary'}`}
                >
                  {statusText}
                </span>
              </li>
              <li className="py-gutter-md flex items-center justify-between gap-gutter-md">
                <div className="flex items-center gap-gutter-sm">
                  <span
                    className="material-symbols-outlined text-on-surface-variant text-[20px]"
                    aria-hidden="true"
                  >
                    account_balance_wallet
                  </span>
                  <span
                    data-design-text-token="body-md"
                    className="font-body text-body-md text-on-surface-variant"
                  >
                    Daily budget
                  </span>
                </div>
                <span
                  data-design-text-token="mono-md"
                  className="font-mono text-mono-md text-on-surface tabular-nums"
                >
                  {permissions.dailyBudgetXlm} XLM
                </span>
              </li>
              <li className="py-gutter-md flex items-center justify-between gap-gutter-md">
                <div className="flex items-center gap-gutter-sm">
                  <span
                    className="material-symbols-outlined text-on-surface-variant text-[20px]"
                    aria-hidden="true"
                  >
                    speed
                  </span>
                  <span
                    data-design-text-token="body-md"
                    className="font-body text-body-md text-on-surface-variant"
                  >
                    Per-transaction limit
                  </span>
                </div>
                <span
                  data-design-text-token="mono-md"
                  className="font-mono text-mono-md text-on-surface tabular-nums"
                >
                  {permissions.txLimitXlm} XLM
                </span>
              </li>
              <li className="py-gutter-md flex items-center justify-between gap-gutter-md">
                <div className="flex items-center gap-gutter-sm">
                  <span
                    className="material-symbols-outlined text-on-surface-variant text-[20px]"
                    aria-hidden="true"
                  >
                    how_to_reg
                  </span>
                  <span
                    data-design-text-token="body-md"
                    className="font-body text-body-md text-on-surface-variant"
                  >
                    Approved recipients
                  </span>
                </div>
                <span
                  data-design-text-token="mono-md"
                  className="font-mono text-mono-md text-on-surface tabular-nums"
                >
                  {permissions.recipients.length}
                </span>
              </li>
            </ul>
          </div>

          {/* Primary Action Footer */}
          <footer className="pt-gutter-md border-t border-outline-variant flex flex-col gap-gutter-sm">
            <button
              id="run-security-test-btn"
              data-component-id="button-with-icon"
              data-component-type="button"
              data-component-variant="with-icon"
              type="button"
              onClick={() => navigate('/attack-lab')}
              className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-md min-h-[52px] rounded bg-primary text-on-primary font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-on-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:opacity-90"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                shield_lock
              </span>
              <span id="run-btn-label" data-design-text-token="label-lg">
                Open Attack Lab
              </span>
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                arrow_forward
              </span>
            </button>
            <p
              data-design-text-token="body-sm"
              className="font-body text-body-sm text-on-surface-variant text-center"
            >
              Challenge your agent with controlled attack scenarios.
            </p>
          </footer>
        </article>
      </section>

      {/* Recent Activity (Sample / Demo Data) */}
      <section aria-labelledby="recent-activity-heading">
        <article
          data-component-id="card-elevated"
          data-component-type="card"
          data-component-variant="elevated"
          className="rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col gap-gutter-md"
        >
          <header className="flex flex-wrap items-center justify-between gap-gutter-md pb-gutter-sm border-b border-outline-variant">
            <div className="flex flex-wrap items-center gap-gutter-md">
              <h2
                id="recent-activity-heading"
                data-design-text-token="headline-md"
                className="font-headline text-headline-md text-on-surface"
              >
                Recent Activity
              </h2>
              <span
                data-component-id="badge-status"
                data-component-type="badge"
                data-component-variant="status"
                role="status"
                className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono"
              >
                <span data-design-text-token="label-sm" className="text-label-sm">
                  {backendOnline && apiActivityRecords.length > 0 ? 'Live Testnet' : 'Sample Data'}
                </span>
              </span>
            </div>
            <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
              {backendOnline && apiActivityRecords.length > 0
                ? 'Live Stellar Testnet executions and Soroban policy rejections.'
                : 'Simulated demonstration events — run Attack Lab to record live Testnet evidence.'}
            </p>
          </header>

          <ul
            data-component-id="list-two-line"
            data-component-type="list"
            data-component-variant="two-line"
            className="divide-y divide-outline-variant"
          >
            {recentThree.map((evt) => {
              const titleText =
                evt.id === 'EVT-DEMO-1042'
                  ? 'Payment approved'
                  : evt.id === 'REJ-AUTH-4019'
                    ? 'Unauthorized recipient rejected'
                    : evt.id === 'SIM-BD-5520'
                      ? 'Spending limit exceeded'
                      : evt.title;
              const subtitleText =
                evt.overviewSubtitle ?? `${evt.kind} · ${evt.securityRule}`;
              const badgeLabel = evt.overviewBadgeLabel ?? evt.statusLabel;
              const iconName =
                evt.overviewIcon ?? (evt.isBlocked ? 'block' : 'check_circle');

              return (
                <li
                  key={evt.id}
                  className="py-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md"
                >
                  <div className="flex items-center gap-gutter-md">
                    <div
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                        evt.isBlocked
                          ? 'bg-error-container text-on-error-container'
                          : 'bg-primary-container text-on-primary-container'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                        {iconName}
                      </span>
                    </div>
                    <div className="flex flex-col gap-gutter-xs">
                      <span
                        data-design-text-token="title-md"
                        className="font-title text-title-md text-on-surface"
                      >
                        {titleText}
                      </span>
                      <span
                        data-design-text-token="body-sm"
                        className="font-body text-body-sm text-on-surface-variant"
                      >
                        {subtitleText}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-gutter-md">
                    <span
                      data-component-id={evt.isBlocked ? 'badge-error' : 'badge-success'}
                      data-component-type="badge"
                      data-component-variant={evt.isBlocked ? 'error' : 'success'}
                      role="status"
                      className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full font-mono ${
                        evt.isBlocked
                          ? 'bg-error-container text-on-error-container'
                          : 'bg-primary-container text-on-primary-container'
                      }`}
                    >
                      <span data-design-text-token="label-sm" className="text-label-sm">
                        {badgeLabel}
                      </span>
                    </span>
                    <span
                      data-design-text-token="mono-md"
                      className={`font-mono text-mono-md tabular-nums w-20 text-right ${
                        evt.isBlocked ? 'text-error' : 'text-primary'
                      }`}
                    >
                      {evt.amountXlm} XLM
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </article>
      </section>
    </>
  );
}
