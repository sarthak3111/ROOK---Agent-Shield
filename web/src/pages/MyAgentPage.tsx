import { useEffect, useState } from 'react';
import { EditPermissionsModal } from '../components/agent/EditPermissionsModal';
import { explorerContractUrl, explorerTxUrl, truncateStellarAddress } from '../lib/constants';
import {
  useRookDemo,
  type AccountPreset,
  type AdminOperationFeedback,
} from '../state/RookDemoContext';
import { useWallet } from '../state/WalletContext';

const TX_PRESETS = [10, 25, 50] as const;
const BUDGET_PRESETS = [50, 100, 250] as const;

export function MyAgentPage() {
  const {
    permissions,
    backendOnline,
    loading,
    accountPreset,
    ruleSummary,
    capabilities,
    isPaused,
    selectAccountPreset,
    updatePermissions,
    executeOwnerAdminAction,
  } = useRookDemo();

  const { passkeySession, freighter, openWalletModal } = useWallet();

  const [txInput, setTxInput] = useState(String(permissions.txLimitXlm));
  const [budgetInput, setBudgetInput] = useState(String(permissions.dailyBudgetXlm));
  const [modalOpen, setModalOpen] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [lastAdminTx, setLastAdminTx] = useState<AdminOperationFeedback | null>(null);
  const [submittingAdmin, setSubmittingAdmin] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    setTxInput(String(permissions.txLimitXlm));
    setBudgetInput(String(permissions.dailyBudgetXlm));
  }, [permissions.txLimitXlm, permissions.dailyBudgetXlm]);

  const txVal = Math.max(1, Number.parseInt(txInput, 10) || 25);
  const budgetVal = Math.max(1, Number.parseInt(budgetInput, 10) || 100);
  const pct = Math.min(100, Math.round((txVal / budgetVal) * 100));

  const hasClientSigner = Boolean(
    passkeySession || (freighter.connected && freighter.isTestnet),
  );

  const runAdminMutations = async (next: {
    txLimitXlm: number;
    dailyBudgetXlm: number;
    recipients?: typeof permissions.recipients;
  }) => {
    setAdminError(null);
    setLastAdminTx(null);

    if (!backendOnline || !hasClientSigner) {
      updatePermissions(next);
      setSaveFeedback(
        backendOnline
          ? 'Local preview updated. Connect Passkey Sandbox or Freighter to authorize changes on Stellar Testnet.'
          : 'Demo permissions updated locally.',
      );
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1600);
      return;
    }

    const ops: Array<{
      action: 'set_max_per_tx' | 'set_spending_limit' | 'add_recipient' | 'remove_recipient';
      payload: { maxPerTxXlm?: number; dailyBudgetXlm?: number; recipient?: string };
    }> = [];

    if (next.txLimitXlm !== permissions.txLimitXlm && capabilities.perTxCapOnChain) {
      ops.push({ action: 'set_max_per_tx', payload: { maxPerTxXlm: next.txLimitXlm } });
    }
    if (next.dailyBudgetXlm !== permissions.dailyBudgetXlm && capabilities.rollingLimit) {
      ops.push({ action: 'set_spending_limit', payload: { dailyBudgetXlm: next.dailyBudgetXlm } });
    }
    if (next.recipients) {
      const prevAddrs = new Set(
        permissions.recipients.map((r) => r.addressFull).filter((a): a is string => Boolean(a)),
      );
      const nextAddrs = new Set(
        next.recipients.map((r) => r.addressFull).filter((a): a is string => Boolean(a)),
      );
      for (const addr of nextAddrs) {
        if (!prevAddrs.has(addr)) {
          ops.push({ action: 'add_recipient', payload: { recipient: addr } });
        }
      }
      for (const addr of prevAddrs) {
        if (!nextAddrs.has(addr)) {
          ops.push({ action: 'remove_recipient', payload: { recipient: addr } });
        }
      }
    }

    if (ops.length === 0) {
      updatePermissions(next);
      setSaveFeedback('No on-chain delta detected.');
      return;
    }

    setSubmittingAdmin(true);
    try {
      let latestFeedback: AdminOperationFeedback | null = null;
      for (const op of ops) {
        latestFeedback = await executeOwnerAdminAction(op);
      }
      if (latestFeedback) {
        setLastAdminTx(latestFeedback);
        setSaveFeedback(
          latestFeedback.status === 'confirmed'
            ? `On-chain update confirmed (${latestFeedback.signerUsed}).`
            : latestFeedback.errorMessage || 'Transaction submitted or rejected on Testnet.',
        );
      }
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 1600);
    } catch (err) {
      setAdminError(
        err instanceof Error ? err.message : 'Unable to execute client-signed admin update.',
      );
    } finally {
      setSubmittingAdmin(false);
    }
  };

  const handleSaveInline = () => {
    void runAdminMutations({ txLimitXlm: txVal, dailyBudgetXlm: budgetVal });
  };

  const handleToggleEmergencyPause = async () => {
    setAdminError(null);
    setLastAdminTx(null);
    if (!capabilities.emergencyPauseOnChain) {
      setAdminError(
        'Emergency pause is only available on Smart Accounts enforcing M2 AgentGuardPolicy.',
      );
      return;
    }
    if (!backendOnline || !hasClientSigner) {
      openWalletModal();
      return;
    }
    setSubmittingAdmin(true);
    try {
      const res = await executeOwnerAdminAction({
        action: 'set_paused',
        payload: { paused: !isPaused },
      });
      setLastAdminTx(res);
      setSaveFeedback(
        res.status === 'confirmed'
          ? `Agent ${!isPaused ? 'paused' : 'unpaused'} on Stellar Testnet.`
          : res.errorMessage || 'Pause toggle did not confirm.',
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Emergency pause toggle failed.');
    } finally {
      setSubmittingAdmin(false);
    }
  };

  const presets: Array<{ key: AccountPreset; label: string; disabled?: boolean }> = [
    { key: 'demo', label: 'M2 Demo Smart Account' },
    { key: 'passkey', label: 'My Passkey Sandbox', disabled: !passkeySession },
    { key: 'm2_ref', label: 'M2 Reference Account' },
    { key: 'phase2', label: 'Phase 2 Historical (CDCJ...)' },
  ];

  return (
    <>
      {/* Page Heading */}
      <section
        aria-labelledby="my-agent-heading"
        className="flex flex-col lg:flex-row lg:items-end justify-between gap-gutter-md pb-gutter-sm"
      >
        <div className="flex flex-col gap-gutter-sm max-w-2xl">
          <h1
            id="my-agent-heading"
            data-component-id="typography-display"
            data-component-type="typography"
            data-component-variant="display"
            data-design-text-token="display-lg"
            className="font-display text-display-lg-mobile lg:text-display-lg text-on-surface text-balance"
          >
            Your agent. Your permissions.
          </h1>
          <p
            data-component-id="typography-body"
            data-component-type="typography"
            data-component-variant="body"
            data-design-text-token="body-md"
            className="font-body text-body-md text-on-surface-variant text-pretty"
          >
            Decide what your AI agent can spend, where it can send money, and how much freedom it gets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-gutter-sm">
          <span
            data-component-id="badge-status"
            data-component-type="badge"
            data-component-variant="status"
            role="status"
            className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono"
          >
            <span data-design-text-token="label-sm" className="text-label-sm">
              {backendOnline ? permissions.policyType || 'Live Stellar Testnet' : 'Demo Configuration'}
            </span>
          </span>
        </div>
      </section>

      {/* Account Switcher Strip (Live Inspection Across Preserved Accounts & Passkey Sandbox) */}
      {backendOnline && (
        <section
          aria-label="Smart Account Source"
          className="flex flex-wrap items-center justify-between gap-gutter-sm rounded-md bg-surface-container-low border border-outline-variant px-gutter-md py-gutter-sm"
        >
          <div className="flex flex-wrap items-center gap-gutter-xs">
            <span className="font-mono text-label-sm text-on-surface-variant mr-2">
              INSPECTED SMART ACCOUNT:
            </span>
            {presets.map((p) => (
              <button
                key={p.key}
                type="button"
                disabled={p.disabled}
                onClick={() => {
                  setSaveFeedback(null);
                  setAdminError(null);
                  selectAccountPreset(
                    p.key,
                    p.key === 'passkey' ? passkeySession?.contractId : undefined,
                  );
                }}
                className={`px-gutter-sm py-gutter-xs rounded font-mono text-label-sm border transition-colors ${
                  accountPreset === p.key
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-container-high border-outline-variant text-on-surface-variant hover:text-on-surface disabled:opacity-40'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {!passkeySession && (
            <button
              type="button"
              onClick={openWalletModal}
              className="font-mono text-label-sm text-primary hover:underline"
            >
              + Create Ownable Passkey Account
            </button>
          )}
        </section>
      )}

      {/* Agent Identity Strip */}
      <section aria-label="Agent Identity">
        <article
          data-component-id="card-elevated"
          data-component-type="card"
          data-component-variant="elevated"
          className="rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col md:flex-row md:items-center justify-between gap-gutter-md"
        >
          <div className="flex items-center gap-gutter-md">
            <div className="w-12 h-12 rounded-full bg-primary-container border border-primary/40 flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-primary text-[24px]" aria-hidden="true">
                smart_toy
              </span>
            </div>
            <div className="flex flex-col gap-gutter-xs">
              <div className="flex flex-wrap items-center gap-gutter-sm">
                <h2
                  data-design-text-token="headline-md"
                  className="font-headline text-headline-md text-on-surface"
                >
                  {permissions.agentName}
                </h2>
                <span
                  data-component-id={isPaused ? 'badge-error' : 'badge-success'}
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
                    className={`w-1.5 h-1.5 rounded-full ${isPaused ? 'bg-error' : 'bg-primary'}`}
                    aria-hidden="true"
                  />
                  <span data-design-text-token="label-sm" className="text-label-sm">
                    {isPaused ? 'Paused' : 'Protected'}
                  </span>
                </span>
              </div>
              <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                Autonomous payment agent governed by on-chain ContextRule authorization policies.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-gutter-md md:border-l md:border-outline-variant md:pl-gutter-lg">
            <div className="flex flex-col gap-gutter-xs">
              <span
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-on-surface-variant"
              >
                AGENT SMART ACCOUNT
              </span>
              <div className="flex items-center gap-gutter-sm">
                {permissions.smartAccountFull ? (
                  <a
                    id="my-agent-account-link"
                    href={explorerContractUrl(permissions.smartAccountFull)}
                    target="_blank"
                    rel="noreferrer"
                    data-design-text-token="mono-md"
                    className="font-mono text-mono-md text-primary hover:underline tabular-nums"
                  >
                    {permissions.smartAccountDisplay} ↗
                  </a>
                ) : (
                  <span
                    data-design-text-token="mono-md"
                    className="font-mono text-mono-md text-on-surface tabular-nums"
                  >
                    {permissions.smartAccountDisplay}
                  </span>
                )}
                <span
                  data-component-id="badge-status"
                  data-component-type="badge"
                  data-component-variant="status"
                  className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono"
                >
                  <span data-design-text-token="label-sm" className="text-label-sm">
                    {backendOnline
                      ? `${permissions.smartAccountBalanceXlm?.toFixed(2) ?? '0.00'} XLM`
                      : 'Demo until connected'}
                  </span>
                </span>
              </div>
            </div>
            <div className="flex items-center gap-gutter-xs">
              <span className="w-2 h-2 rounded-full bg-primary" aria-hidden="true" />
              <span data-design-text-token="label-sm" className="font-mono text-label-sm text-on-surface">
                {permissions.networkLabel}
              </span>
            </div>
          </div>
        </article>
      </section>

      {/* Phase 2 Honest Capability Notice */}
      {backendOnline && permissions.policyType === 'AgentAllowlist+SpendingLimit' && (
        <div className="rounded-md bg-error-container/40 border border-error/40 px-gutter-md py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
          <p className="font-body text-body-sm text-on-surface">
            <strong className="font-label text-error">Legacy Phase 2 Policy Notice:</strong> This
            historical Smart Account (<span className="font-mono">{permissions.smartAccountDisplay}</span>)
            runs <span className="font-mono">AgentAllowlistPolicy + SpendingLimitPolicy</span> without
            M2 <span className="font-mono">max_per_tx</span> or <span className="font-mono">Emergency Pause</span>.
          </p>
        </div>
      )}

      {/* Main 12-Column Workspace: Spending Rules + Permission Visualization & Actions */}
      <section
        aria-label="Spending Rules and Summary"
        className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch"
      >
        {/* Left (7 cols): Spending Rules Configuration */}
        <article
          data-component-id="card-elevated"
          data-component-type="card"
          data-component-variant="elevated"
          className="lg:col-span-7 rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col gap-gutter-lg"
        >
          <header className="flex items-center justify-between gap-gutter-sm pb-gutter-md border-b border-outline-variant">
            <div className="flex flex-col gap-gutter-xs">
              <h2
                data-design-text-token="headline-md"
                className="font-headline text-headline-md text-on-surface"
              >
                Spending Rules
              </h2>
              <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                Configure clear boundaries for every payment your agent requests.
              </p>
            </div>
            <span
              id="mode-badge"
              data-component-id="badge-status"
              data-component-type="badge"
              data-component-variant="status"
              role="status"
              className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono shrink-0"
            >
              <span id="mode-badge-text" data-design-text-token="label-sm" className="text-label-sm">
                {loading
                  ? 'Syncing Testnet...'
                  : backendOnline
                    ? `Rule ${ruleSummary?.ruleId ?? 1} · On-Chain`
                    : 'Demo Rules'}
              </span>
            </span>
          </header>

          {/* Rule 1: Transaction Limit */}
          <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="input-tx-limit"
                  data-design-text-token="title-md"
                  className="font-title text-title-md text-on-surface"
                >
                  Transaction Limit
                </label>
                <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                  Maximum amount per individual payment (AgentGuard max_per_tx).
                </p>
              </div>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <div className="relative flex items-center">
                  <input
                    id="input-tx-limit"
                    type="number"
                    min={1}
                    max={500}
                    disabled={!capabilities.perTxCapOnChain}
                    value={txInput}
                    onChange={(e) => setTxInput(e.target.value)}
                    className="w-28 rounded bg-surface-container-high border border-outline-variant px-gutter-md py-gutter-sm pr-12 font-mono text-mono-md text-on-surface tabular-nums focus:border-primary focus:ring-1 focus:ring-primary disabled:opacity-40"
                  />
                  <span
                    data-design-text-token="label-sm"
                    className="absolute right-3 font-mono text-label-sm text-on-surface-variant pointer-events-none"
                  >
                    XLM
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-outline-variant/60">
              <span
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-on-surface-variant"
              >
                {capabilities.perTxCapOnChain
                  ? 'Quick presets'
                  : 'Not enforced on Phase 2 rule'}
              </span>
              <div className="flex items-center gap-gutter-xs">
                {TX_PRESETS.map((preset) => {
                  const selected = txVal === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      disabled={!capabilities.perTxCapOnChain}
                      onClick={() => setTxInput(String(preset))}
                      className={
                        selected
                          ? 'tx-preset px-gutter-sm py-gutter-xs rounded bg-primary-container border border-primary/40 text-on-primary-container font-mono text-label-sm tabular-nums'
                          : 'tx-preset px-gutter-sm py-gutter-xs rounded bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface font-mono text-label-sm tabular-nums disabled:opacity-40'
                      }
                    >
                      {preset} XLM
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Rule 2: Daily Budget */}
          <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <label
                  htmlFor="input-daily-budget"
                  data-design-text-token="title-md"
                  className="font-title text-title-md text-on-surface"
                >
                  Daily Budget
                </label>
                <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                  Rolling 24-hour allowance via OpenZeppelin SpendingLimitPolicy.
                </p>
              </div>
              <div className="flex items-center gap-gutter-sm shrink-0">
                <div className="relative flex items-center">
                  <input
                    id="input-daily-budget"
                    type="number"
                    min={5}
                    max={5000}
                    value={budgetInput}
                    onChange={(e) => setBudgetInput(e.target.value)}
                    className="w-28 rounded bg-surface-container-high border border-outline-variant px-gutter-md py-gutter-sm pr-12 font-mono text-mono-md text-on-surface tabular-nums focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                  <span
                    data-design-text-token="label-sm"
                    className="absolute right-3 font-mono text-label-sm text-on-surface-variant pointer-events-none"
                  >
                    XLM
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm pt-gutter-xs border-t border-outline-variant/60">
              <span
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-on-surface-variant"
              >
                {permissions.spentInPeriodXlm !== undefined
                  ? `Spent in period: ${permissions.spentInPeriodXlm} XLM`
                  : 'Quick presets'}
              </span>
              <div className="flex items-center gap-gutter-xs">
                {BUDGET_PRESETS.map((preset) => {
                  const selected = budgetVal === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setBudgetInput(String(preset))}
                      className={
                        selected
                          ? 'budget-preset px-gutter-sm py-gutter-xs rounded bg-primary-container border border-primary/40 text-on-primary-container font-mono text-label-sm tabular-nums'
                          : 'budget-preset px-gutter-sm py-gutter-xs rounded bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface font-mono text-label-sm tabular-nums'
                      }
                    >
                      {preset} XLM
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Rule 3: Approved Recipients */}
          <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <h3 data-design-text-token="title-md" className="font-title text-title-md text-on-surface">
                  Approved Recipients
                </h3>
                <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                  Only allow payments to verified recipient addresses.
                </p>
              </div>
              <span
                data-component-id="badge-numeric"
                data-component-type="badge"
                data-component-variant="numeric"
                role="status"
                className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-surface-container-highest text-on-surface font-mono tabular-nums"
              >
                <span id="recipients-count-pill" data-design-text-token="label-sm" className="text-label-sm">
                  {permissions.recipients.length}{' '}
                  {backendOnline ? 'Verified Addresses' : 'Demo Addresses'}
                </span>
              </span>
            </div>

            <ul id="recipients-list" className="divide-y divide-outline-variant">
              {permissions.recipients.map((rec) => (
                <li key={rec.id} className="py-gutter-sm flex items-center justify-between gap-gutter-md">
                  <div className="flex items-center gap-gutter-sm">
                    <span className="material-symbols-outlined text-primary text-[18px]" aria-hidden="true">
                      verified
                    </span>
                    <div className="flex flex-col">
                      <span data-design-text-token="body-md" className="font-body text-body-md text-on-surface">
                        {rec.label}
                      </span>
                      <span
                        data-design-text-token="label-sm"
                        className="font-mono text-label-sm text-on-surface-variant"
                        title={rec.addressFull}
                      >
                        {rec.addressDisplay} · {rec.modeTag ?? 'Demo'}
                      </span>
                    </div>
                  </div>
                  <span data-design-text-token="label-sm" className="font-mono text-label-sm text-primary">
                    Approved
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Emergency Pause Circuit Breaker (M2 AgentGuardPolicy) */}
          <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col sm:flex-row sm:items-center justify-between gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <h3 data-design-text-token="title-md" className="font-title text-title-md text-on-surface">
                Emergency Pause
              </h3>
              <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                {capabilities.emergencyPauseOnChain
                  ? 'Freeze all delegated agent transfers on-chain via owner-only AgentGuardPolicy.'
                  : 'Unavailable on legacy Phase 2 contracts (requires AgentGuardPolicy).'}
              </p>
            </div>
            <button
              id="emergency-pause-btn"
              type="button"
              disabled={!capabilities.emergencyPauseOnChain || submittingAdmin}
              onClick={handleToggleEmergencyPause}
              className={`px-gutter-md py-gutter-sm rounded font-label text-label-md border shrink-0 transition-colors disabled:opacity-40 ${
                isPaused
                  ? 'bg-primary text-on-primary border-primary'
                  : 'bg-error-container text-on-error-container border-error/40 hover:opacity-90'
              }`}
            >
              {isPaused ? 'Resume Agent Payments' : 'Freeze Agent (Pause)'}
            </button>
          </div>
        </article>

        {/* Right (5 cols): Permission Visualization & Actions */}
        <article
          data-component-id="card-action"
          data-component-type="card"
          data-component-variant="action"
          className="lg:col-span-5 rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-lg"
        >
          <div className="flex flex-col gap-gutter-lg">
            <header className="flex items-center justify-between gap-gutter-sm pb-gutter-md border-b border-outline-variant">
              <div className="flex flex-col gap-gutter-xs">
                <h2
                  data-design-text-token="headline-md"
                  className="font-headline text-headline-md text-on-surface"
                >
                  Permission Summary
                </h2>
                <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                  {backendOnline
                    ? 'Active on-chain rules decoded from Stellar Testnet.'
                    : 'Live overview of your active limits (demo data).'}
                </p>
              </div>
              <span
                data-component-id="badge-status"
                data-component-type="badge"
                data-component-variant="status"
                className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono shrink-0"
              >
                <span data-design-text-token="label-sm" className="text-label-sm">
                  {backendOnline ? 'Testnet Live' : 'Demo Data'}
                </span>
              </span>
            </header>

            {/* Summary Metrics */}
            <ul
              data-component-id="list-single"
              data-component-type="list"
              data-component-variant="single-line"
              className="divide-y divide-outline-variant"
            >
              <li className="py-gutter-md flex items-center justify-between gap-gutter-md">
                <span
                  data-design-text-token="body-md"
                  className="font-body text-body-md text-on-surface-variant"
                >
                  Maximum per transaction
                </span>
                <span
                  id="summary-tx-limit"
                  data-design-text-token="mono-md"
                  className="font-mono text-mono-md text-primary tabular-nums"
                >
                  {capabilities.perTxCapOnChain ? `${txVal} XLM` : 'Not set (Phase 2)'}
                </span>
              </li>
              <li className="py-gutter-md flex items-center justify-between gap-gutter-md">
                <span
                  data-design-text-token="body-md"
                  className="font-body text-body-md text-on-surface-variant"
                >
                  Maximum daily spend
                </span>
                <span
                  id="summary-daily-budget"
                  data-design-text-token="mono-md"
                  className="font-mono text-mono-md text-on-surface tabular-nums"
                >
                  {budgetVal} XLM
                </span>
              </li>
              <li className="py-gutter-md flex items-center justify-between gap-gutter-md">
                <span
                  data-design-text-token="body-md"
                  className="font-body text-body-md text-on-surface-variant"
                >
                  Approved recipients
                </span>
                <span
                  id="summary-recipients"
                  data-design-text-token="mono-md"
                  className="font-mono text-mono-md text-on-surface tabular-nums"
                >
                  {permissions.recipients.length}
                </span>
              </li>
            </ul>

            {/* Simple Ratio Bar Visualization */}
            <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between gap-gutter-sm">
                <span
                  data-design-text-token="label-sm"
                  className="font-mono text-label-sm text-on-surface-variant"
                >
                  SINGLE PAYMENT VS. DAILY CAP
                </span>
                <span
                  id="summary-ratio-label"
                  data-design-text-token="label-sm"
                  className="font-mono text-label-sm text-primary tabular-nums"
                >
                  {pct}% max
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-surface-container-highest overflow-hidden">
                <div
                  id="summary-ratio-bar"
                  className="h-full rounded-full bg-primary transition-all duration-surface-enter"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                At most {pct}% of your daily allowance can be spent in a single transaction.
              </p>
            </div>

            {/* Security Notice / Client Signing Status */}
            <div className="rounded bg-surface-container-low border border-primary/30 p-gutter-md flex items-start gap-gutter-sm">
              <span
                className="material-symbols-outlined text-primary text-[20px] shrink-0 mt-0.5"
                aria-hidden="true"
              >
                verified_user
              </span>
              <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface text-pretty">
                {hasClientSigner
                  ? `Client-side signer ready (${passkeySession && accountPreset === 'passkey' ? 'Passkey Sandbox WebAuthn' : 'Freighter Testnet'}). Admin XDRs are signed strictly in your browser.`
                  : 'Connect Passkey Sandbox or Freighter to sign rule mutations client-side on Stellar Testnet.'}
              </p>
            </div>
          </div>

          {/* Actions Footer */}
          <footer className="pt-gutter-md border-t border-outline-variant flex flex-col gap-gutter-sm">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
              <button
                id="edit-permissions-btn"
                data-component-id="button-secondary"
                data-component-type="button"
                data-component-variant="secondary"
                type="button"
                onClick={() => setModalOpen(true)}
                className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm min-h-[48px] rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-surface-container-highest focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  tune
                </span>
                <span data-design-text-token="label-lg">Edit Permissions</span>
              </button>

              <button
                id="save-changes-btn"
                data-component-id="button-primary"
                data-component-type="button"
                data-component-variant="primary"
                type="button"
                disabled={submittingAdmin}
                onClick={handleSaveInline}
                className="inline-flex items-center justify-center gap-gutter-sm px-gutter-md py-gutter-sm min-h-[48px] rounded bg-primary text-on-primary font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-on-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:opacity-90 disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  check
                </span>
                <span id="save-btn-label" data-design-text-token="label-lg">
                  {submittingAdmin ? 'Signing...' : justSaved ? 'Saved' : 'Save Changes'}
                </span>
              </button>
            </div>
            {saveFeedback && (
              <p
                id="save-feedback"
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-primary text-center"
              >
                {saveFeedback}
              </p>
            )}
            {adminError && (
              <p className="font-mono text-label-sm text-error text-center">{adminError}</p>
            )}
            {lastAdminTx?.txHash && (
              <a
                href={lastAdminTx.explorerUrl ?? explorerTxUrl(lastAdminTx.txHash)}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-label-sm text-primary underline text-center"
              >
                Verify Tx on Stellar Expert ({truncateStellarAddress(lastAdminTx.txHash, 6, 6)}) ↗
              </a>
            )}
          </footer>
        </article>
      </section>

      <EditPermissionsModal
        open={modalOpen}
        agentName={permissions.agentName}
        initialTxLimit={txVal}
        initialDailyBudget={budgetVal}
        initialRecipients={permissions.recipients}
        liveModeLabel={backendOnline && hasClientSigner ? 'Testnet Owner Signing' : undefined}
        onClose={() => setModalOpen(false)}
        onSave={(next) => {
          setTxInput(String(next.txLimitXlm));
          setBudgetInput(String(next.dailyBudgetXlm));
          void runAdminMutations(next);
        }}
      />
    </>
  );
}
