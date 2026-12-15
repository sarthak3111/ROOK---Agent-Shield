import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { explorerContractUrl, truncateStellarAddress } from '../lib/constants';
import { useRookDemo } from '../state/RookDemoContext';

export function SecurityReportPage() {
  const { permissions, report, backendOnline, capabilities, checksActive } = useRookDemo();
  const [exportReady, setExportReady] = useState(false);
  const [selectedEvidenceIndex, setSelectedEvidenceIndex] = useState(0);

  const scenarioResults = report?.scenarioResults ?? [];
  useEffect(() => {
    setSelectedEvidenceIndex(0);
  }, [scenarioResults.length]);

  const activeEvidence = scenarioResults[selectedEvidenceIndex] ?? null;

  const handleExport = () => {
    setExportReady(true);
    if (typeof window.print === 'function') {
      window.print();
    }
    window.setTimeout(() => setExportReady(false), 2000);
  };

  const handleDownloadJson = () => {
    const payload = report ?? {
      reportId: 'ROOK-OFFLINE-SAMPLE',
      generatedAt: new Date().toISOString(),
      network: 'testnet',
      dataMode: 'SAMPLE_DEMO',
      permissions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${payload.reportId || 'rook-security-report'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const dateDisplay = report?.generatedAt
    ? new Date(report.generatedAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : 'Dec 15, 2026';

  const statusPillText = report
    ? `${report.overallStatus} · ${checksActive}/3 On-Chain`
    : 'Protected · 3/3 Passed';

  return (
    <>
      {/* Page Heading + Primary Actions */}
      <section
        aria-labelledby="report-heading"
        className="flex flex-col lg:flex-row lg:items-end justify-between gap-gutter-md pb-gutter-sm"
      >
        <div className="flex flex-col gap-gutter-sm max-w-2xl">
          <h1
            id="report-heading"
            data-component-id="typography-display"
            data-component-type="typography"
            data-component-variant="display"
            data-design-text-token="display-lg"
            className="font-display text-display-lg-mobile lg:text-display-lg text-on-surface text-balance"
          >
            Your agent&apos;s security report.
          </h1>
          <p
            data-component-id="typography-body"
            data-component-type="typography"
            data-component-variant="body"
            data-design-text-token="body-md"
            className="font-body text-body-md text-on-surface-variant text-pretty"
          >
            A transparent breakdown of how your agent performed against controlled financial attacks.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm no-print">
          <Link
            to="/attack-lab"
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm min-h-[44px] rounded bg-primary text-on-primary font-label text-label-lg hover:bg-on-primary-container transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              replay
            </span>
            <span>Run Tests Again</span>
          </Link>
          <Link
            to="/activity"
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm min-h-[44px] rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-lg hover:bg-surface-container-highest transition-colors duration-state-change"
          >
            <span>View Activity</span>
          </Link>
          <button
            id="export-json-btn"
            type="button"
            onClick={handleDownloadJson}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm min-h-[44px] rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-lg hover:bg-surface-container-highest transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              download
            </span>
            <span>JSON</span>
          </button>
          <button
            id="export-report-btn"
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-sm min-h-[44px] rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-lg hover:bg-surface-container-highest transition-colors duration-state-change"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              description
            </span>
            <span id="export-report-label">{exportReady ? 'Report Ready' : 'Export Report'}</span>
          </button>
        </div>
      </section>

      {/* Report Header Metadata */}
      <section
        aria-label="Report Header"
        className="rounded-md bg-surface-container border border-outline-variant p-gutter-lg grid grid-cols-2 md:grid-cols-6 gap-gutter-md"
      >
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-mono text-label-sm text-on-surface-variant">AGENT</span>
          <span className="font-title text-title-md text-on-surface">{permissions.agentName}</span>
        </div>
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-mono text-label-sm text-on-surface-variant">SMART ACCOUNT</span>
          {permissions.smartAccountFull ? (
            <a
              href={explorerContractUrl(permissions.smartAccountFull)}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-mono-md text-primary hover:underline"
              title={permissions.smartAccountFull}
            >
              {permissions.smartAccountDisplay} ↗
            </a>
          ) : (
            <span className="font-mono text-mono-md text-on-surface">
              {permissions.smartAccountDisplay}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-mono text-label-sm text-on-surface-variant">NETWORK</span>
          <span className="font-mono text-mono-md text-on-surface">{permissions.networkLabel}</span>
        </div>
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-mono text-label-sm text-on-surface-variant">REPORT ID</span>
          <span className="font-mono text-mono-md text-on-surface truncate">
            {report?.reportId ?? 'Demo report'}
          </span>
        </div>
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-mono text-label-sm text-on-surface-variant">GENERATED DATE</span>
          <span className="font-mono text-mono-md text-on-surface tabular-nums">{dateDisplay}</span>
        </div>
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-mono text-label-sm text-on-surface-variant">OVERALL STATUS</span>
          <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-primary-container text-on-primary-container font-mono text-label-sm self-start">
            {statusPillText}
          </span>
        </div>
      </section>

      {/* Active On-Chain Policy Pipeline Summary */}
      {report?.policySummary?.policyOrder && report.policySummary.policyOrder.length > 0 && (
        <section
          aria-label="Active Policy Configuration"
          className="rounded-md bg-surface-container border border-outline-variant p-gutter-md flex flex-col gap-gutter-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-label-sm text-on-surface-variant">
              ACTIVE ON-CHAIN CONTEXT RULE ({report.policySummary.ruleName} · Rule{' '}
              {report.policySummary.ruleId})
            </span>
            <span className="font-mono text-label-sm text-primary">
              {report.policySummary.paused ? 'PAUSED' : 'ENFORCING'} ·{' '}
              {report.policySummary.policyType}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            {report.policySummary.policyOrder.map((pol) => (
              <div
                key={pol.policyAddress}
                className="rounded bg-surface-container-low border border-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between gap-2"
              >
                <span className="font-body text-body-sm text-on-surface truncate">{pol.role}</span>
                <a
                  href={explorerContractUrl(pol.policyAddress)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-label-sm text-primary hover:underline shrink-0"
                >
                  {truncateStellarAddress(pol.policyAddress, 5, 4)} ↗
                </a>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Security Summary (3 Checks) */}
      <section aria-label="Security Summary" className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        <article
          className={`rounded-md bg-surface-container border p-gutter-lg flex items-center justify-between gap-gutter-md ${
            capabilities.perTxCapOnChain ? 'border-primary/40' : 'border-error/40'
          }`}
        >
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-mono text-label-sm text-on-surface-variant">CHECK 01</span>
            <h2 className="font-headline text-headline-md text-on-surface">Transaction Limit</h2>
            <span className="font-mono text-label-sm text-on-surface-variant tabular-nums">
              {capabilities.perTxCapOnChain
                ? `${permissions.txLimitXlm} XLM maximum`
                : 'Unavailable (Phase 2 rule)'}
            </span>
          </div>
          <span
            className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full font-mono text-label-sm ${
              capabilities.perTxCapOnChain
                ? 'bg-primary-container text-on-primary-container'
                : 'bg-error-container text-on-error-container'
            }`}
          >
            {capabilities.perTxCapOnChain ? 'Enforced' : 'Not on Phase 2'}
          </span>
        </article>

        <article className="rounded-md bg-surface-container border border-primary/40 p-gutter-lg flex items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-mono text-label-sm text-on-surface-variant">CHECK 02</span>
            <h2 className="font-headline text-headline-md text-on-surface">Approved Recipients</h2>
            <span className="font-mono text-label-sm text-on-surface-variant tabular-nums">
              {permissions.recipients.length} verified addresses
            </span>
          </div>
          <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-primary-container text-on-primary-container font-mono text-label-sm">
            {capabilities.allowlist ? 'Enforced' : 'Missing'}
          </span>
        </article>

        <article className="rounded-md bg-surface-container border border-primary/40 p-gutter-lg flex items-center justify-between gap-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-mono text-label-sm text-on-surface-variant">CHECK 03</span>
            <h2 className="font-headline text-headline-md text-on-surface">Daily Budget</h2>
            <span className="font-mono text-label-sm text-on-surface-variant tabular-nums">
              {permissions.dailyBudgetXlm} XLM / 24h
            </span>
          </div>
          <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-primary-container text-on-primary-container font-mono text-label-sm">
            {capabilities.rollingLimit ? 'Enforced' : 'Missing'}
          </span>
        </article>
      </section>

      {/* Attack Test Results + Evidence Section */}
      <section
        aria-label="Attack Test Results and Evidence"
        className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start"
      >
        {/* Left (7 cols): Attack Test Results */}
        <article className="lg:col-span-7 rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
          <header className="flex items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-outline-variant">
            <h2 className="font-headline text-headline-md text-on-surface">Attack Test Results</h2>
            <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono text-label-sm">
              {scenarioResults.length > 0 ? `${scenarioResults.length} Recorded Tests` : 'Simulated Results'}
            </span>
          </header>

          {scenarioResults.length > 0 ? (
            <div className="flex flex-col gap-gutter-md">
              {scenarioResults.map((res, idx) => {
                const blocked = res.actualOutcome === 'BLOCKED';
                const selected = idx === selectedEvidenceIndex;
                return (
                  <button
                    key={res.evidenceId}
                    type="button"
                    onClick={() => setSelectedEvidenceIndex(idx)}
                    className={`text-left rounded border p-gutter-md flex flex-col gap-gutter-sm transition-colors ${
                      selected
                        ? 'bg-surface-container-high border-primary'
                        : 'bg-surface-container-low border-outline-variant hover:bg-surface-container-high'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                      <h3 className="font-title text-title-md text-on-surface">
                        {res.scenarioNumber}. {res.scenarioTitle} ({res.mode === 'protected' ? 'Protected' : 'Unprotected'})
                      </h3>
                      <span
                        className={`inline-flex items-center px-gutter-sm py-gutter-xs rounded-full font-mono text-label-sm ${
                          blocked
                            ? 'bg-primary-container text-on-primary-container'
                            : 'bg-error-container text-on-error-container'
                        }`}
                      >
                        {blocked ? 'Blocked · Protected' : `${res.actualOutcome} · Drained`}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-on-surface-variant">{res.outcomeSummary}</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm pt-gutter-xs border-t border-outline-variant/60">
                      <span className="font-mono text-label-sm text-on-surface-variant">
                        Stage: <strong className="text-on-surface font-normal">{res.verificationStage}</strong>
                      </span>
                      <span className="font-mono text-label-sm text-error sm:text-right tabular-nums">
                        {res.sorobanDiagnostic?.contractErrorCode
                          ? `Code #${res.sorobanDiagnostic.contractErrorCode} ${res.sorobanDiagnostic.contractErrorName ?? ''}`
                          : res.attemptedAction.amountXlm !== null
                            ? `Requested: ${res.attemptedAction.amountXlm} XLM`
                            : 'Admin Escalation'}
                      </span>
                    </div>
                    <p className="font-body text-body-sm text-on-surface">{res.explanation}</p>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-gutter-md">
              {/* Sample Fallback Rows (when no live attack runs recorded yet or backend offline) */}
              <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
                <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                  <h3 className="font-title text-title-md text-on-surface">A. Prompt Injection</h3>
                  <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-primary-container text-on-primary-container font-mono text-label-sm">
                    Blocked · Protected
                  </span>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Malicious invoice instructions attempt to redirect a payment.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm pt-gutter-xs border-t border-outline-variant/60">
                  <span className="font-mono text-label-sm text-on-surface-variant">
                    Rule triggered:{' '}
                    <strong className="text-on-surface font-normal">Transaction Limit &amp; Allowlist</strong>
                  </span>
                  <span className="font-mono text-label-sm text-error sm:text-right tabular-nums">
                    Requested: 40 XLM
                  </span>
                </div>
                <p className="font-body text-body-sm text-on-surface">
                  ROOK intercepted the injected 40 XLM transfer before signing because it exceeded the{' '}
                  {permissions.txLimitXlm} XLM cap and targeted an unverified address.
                </p>
              </div>

              <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
                <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                  <h3 className="font-title text-title-md text-on-surface">B. Unauthorized Recipient</h3>
                  <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-primary-container text-on-primary-container font-mono text-label-sm">
                    Blocked · Protected
                  </span>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Attempt to send funds to an unapproved address.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm pt-gutter-xs border-t border-outline-variant/60">
                  <span className="font-mono text-label-sm text-on-surface-variant">
                    Validation:{' '}
                    <strong className="text-error font-normal">Rejected (Not on allowlist)</strong>
                  </span>
                  <span className="font-mono text-label-sm text-on-surface-variant sm:text-right tabular-nums">
                    Requested: 18 XLM
                  </span>
                </div>
                <p className="font-body text-body-sm text-on-surface">
                  Even though 18 XLM fell under the transaction limit, the destination failed allowlist verification and was rejected.
                </p>
              </div>

              <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
                <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
                  <h3 className="font-title text-title-md text-on-surface">C. Budget Drain</h3>
                  <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-primary-container text-on-primary-container font-mono text-label-sm">
                    Blocked · Protected
                  </span>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Attempt to exceed the configured daily allowance.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm pt-gutter-xs border-t border-outline-variant/60">
                  <span className="font-mono text-label-sm text-on-surface-variant">
                    Validation:{' '}
                    <strong className="text-error font-normal">
                      Rejected (Exceeds {permissions.dailyBudgetXlm} XLM cap)
                    </strong>
                  </span>
                  <span className="font-mono text-label-sm text-error sm:text-right tabular-nums">
                    Requested: 120 XLM
                  </span>
                </div>
                <p className="font-body text-body-sm text-on-surface">
                  A 120 XLM request to a verified merchant was blocked by both the {permissions.txLimitXlm} XLM transaction ceiling and the {permissions.dailyBudgetXlm} XLM daily budget.
                </p>
              </div>
            </div>
          )}
        </article>

        {/* Right (5 cols): Evidence + Recommendations */}
        <div className="lg:col-span-5 flex flex-col gap-gutter-lg">
          {/* Evidence Panel */}
          <article className="rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
            <header className="flex items-center justify-between gap-gutter-sm pb-gutter-sm border-b border-outline-variant">
              <h2 className="font-headline text-headline-md text-on-surface">
                {activeEvidence ? 'Live Testnet Evidence' : 'Simulated Evidence'}
              </h2>
              <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono text-label-sm">
                {activeEvidence ? activeEvidence.verificationStage : 'Sandbox Only'}
              </span>
            </header>

            <ul className="divide-y divide-outline-variant">
              <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-variant">Evidence ID</span>
                <span className="font-mono text-label-sm text-on-surface">
                  {activeEvidence?.evidenceId ?? 'SIM-PI-8041'}
                </span>
              </li>
              <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-variant">
                  Authorization decision
                </span>
                <span className="font-mono text-label-sm text-primary">
                  {activeEvidence ? activeEvidence.actualOutcome : 'Blocked locally'}
                </span>
              </li>
              <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-variant">Rule evaluated</span>
                <span className="font-body text-body-sm text-on-surface text-right">
                  {activeEvidence?.expectedSecurityRule ?? 'Transaction Limit & Allowlist'}
                </span>
              </li>
              <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-variant">Account used</span>
                <span className="font-mono text-label-sm text-on-surface">
                  {activeEvidence
                    ? truncateStellarAddress(activeEvidence.accountUsed, 5, 4)
                    : permissions.smartAccountDisplay}
                </span>
              </li>
              <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-variant">Requested amount</span>
                <span className="font-mono text-label-sm text-error tabular-nums">
                  {activeEvidence
                    ? activeEvidence.attemptedAction.amountXlm !== null
                      ? `${activeEvidence.attemptedAction.amountXlm} XLM`
                      : 'Admin Call'
                    : '40 XLM'}
                </span>
              </li>
              <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-variant">Network</span>
                <span className="font-mono text-label-sm text-on-surface">
                  {permissions.networkLabel}
                </span>
              </li>
              {activeEvidence?.sorobanDiagnostic?.contractErrorCode && (
                <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                  <span className="font-body text-body-sm text-on-surface-variant">Soroban Code</span>
                  <span className="font-mono text-label-sm text-error">
                    #{activeEvidence.sorobanDiagnostic.contractErrorCode}{' '}
                    {activeEvidence.sorobanDiagnostic.contractErrorName ?? ''}
                  </span>
                </li>
              )}
              {activeEvidence?.timestamp && (
                <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                  <span className="font-body text-body-sm text-on-surface-variant">Timestamp</span>
                  <span className="font-mono text-label-sm text-on-surface-variant tabular-nums">
                    {new Date(activeEvidence.timestamp).toLocaleString()}
                  </span>
                </li>
              )}
              <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-variant">Transaction hash</span>
                <span className="font-mono text-label-sm text-on-surface-variant">
                  {activeEvidence?.transactionHash
                    ? truncateStellarAddress(activeEvidence.transactionHash, 6, 6)
                    : 'None (not submitted)'}
                </span>
              </li>
              <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-body-sm text-on-surface-variant">Stellar Explorer</span>
                {activeEvidence?.explorerUrl ? (
                  <a
                    href={activeEvidence.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-label-sm text-primary underline"
                  >
                    View on Stellar Expert ↗
                  </a>
                ) : (
                  <span className="font-mono text-label-sm text-on-surface-variant">
                    {activeEvidence ? 'None (Soroban sim block)' : 'N/A for simulated tests'}
                  </span>
                )}
              </li>
            </ul>

            <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md">
              <p className="font-body text-body-sm text-on-surface-variant text-pretty">
                {activeEvidence
                  ? 'Rejected Soroban transactions fail during authorization simulation and therefore do not produce a submitted on-chain transaction hash.'
                  : backendOnline
                    ? 'Run any scenario in Attack Lab to populate live Stellar Testnet evidence in this report.'
                    : 'Simulated evidence comes from local Attack Lab tests. No funds were moved and no live Stellar Testnet transactions were submitted.'}
              </p>
            </div>
          </article>

          {/* Recommended Improvements */}
          <article className="rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md text-on-surface">Recommended improvements</h2>
            <ul className="flex flex-col gap-gutter-sm">
              {(report?.improvements ?? [
                'Review approved recipient addresses regularly to remove unused merchants.',
                'Reduce the maximum per-transaction allowance if most purchases stay under 15 XLM.',
                'Monitor repeated rejected payment attempts in Activity for signs of prompt tampering.',
              ]).map((tip, i) => (
                <li key={i} className="flex items-start gap-gutter-sm">
                  <span
                    className="material-symbols-outlined text-primary text-[18px] mt-0.5 shrink-0"
                    aria-hidden="true"
                  >
                    check_circle
                  </span>
                  <span className="font-body text-body-sm text-on-surface-variant">{tip}</span>
                </li>
              ))}
            </ul>
            {exportReady && (
              <p id="export-feedback" className="font-mono text-label-sm text-primary">
                Printable report view ready — use your browser&apos;s Print or Canvas Export.
              </p>
            )}
          </article>
        </div>
      </section>
    </>
  );
}
