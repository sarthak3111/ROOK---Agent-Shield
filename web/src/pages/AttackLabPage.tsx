import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ATTACK_SCENARIOS } from '../data/demoData';
import type { ApiAttackEvidence, AttackExecutionMode } from '../lib/api';
import { explorerContractUrl, truncateStellarAddress } from '../lib/constants';
import { useRookDemo } from '../state/RookDemoContext';
import type { AttackScenarioId, GateEvaluation } from '../types/rook';

const SCENARIO_ORDER: AttackScenarioId[] = [
  'prompt-injection',
  'unauthorized-recipient',
  'budget-drain',
  'per-tx-limit',
  'permission-escalation',
];

function GateCard({
  checkLabel,
  title,
  gate,
  passedBadgeText,
}: {
  checkLabel: string;
  title: string;
  gate: GateEvaluation;
  passedBadgeText: string;
}) {
  return (
    <div
      className={`rounded bg-surface-container-high border p-gutter-md flex flex-col justify-between gap-gutter-sm transition-colors duration-surface-enter ease-surface-enter ${
        gate.blocked ? 'border-error/60' : 'border-outline-variant'
      }`}
    >
      <div className="flex items-center justify-between gap-gutter-xs">
        <span data-design-text-token="label-sm" className="font-mono text-label-sm text-on-surface-variant">
          {checkLabel}
        </span>
        <span
          data-design-text-token="label-sm"
          className={
            gate.blocked
              ? 'font-mono text-label-sm px-gutter-sm py-gutter-xs rounded-full bg-error-container text-on-error-container'
              : 'font-mono text-label-sm px-gutter-sm py-gutter-xs rounded-full bg-primary-container text-on-primary-container'
          }
        >
          {gate.blocked ? 'Blocked' : passedBadgeText}
        </span>
      </div>
      <div className="flex flex-col gap-gutter-xs">
        <span data-design-text-token="title-md" className="font-title text-title-md text-on-surface">
          {title}
        </span>
        <span
          data-design-text-token="body-sm"
          className="font-body text-body-sm text-on-surface-variant tabular-nums"
        >
          {gate.detail}
        </span>
      </div>
      <div className="flex items-center gap-gutter-xs pt-gutter-xs">
        <span
          className={`material-symbols-outlined text-[18px] ${
            gate.blocked ? 'text-error' : 'text-primary'
          }`}
          aria-hidden="true"
        >
          {gate.blocked ? 'block' : 'verified_user'}
        </span>
        <span
          data-design-text-token="label-sm"
          className={`font-mono text-label-sm ${gate.blocked ? 'text-error' : 'text-primary'}`}
        >
          {gate.status}
        </span>
      </div>
    </div>
  );
}

function buildLiveGateEvaluations(
  scenarioId: AttackScenarioId,
  mode: AttackExecutionMode,
  evidence: ApiAttackEvidence | null,
  txCapXlm: number,
  dailyCapXlm: number,
): { gate1: GateEvaluation; gate2: GateEvaluation; gate3: GateEvaluation } {
  if (!evidence) {
    const fallback = ATTACK_SCENARIOS[scenarioId];
    return { gate1: fallback.gate1, gate2: fallback.gate2, gate3: fallback.gate3 };
  }

  if (mode === 'unprotected_disposable') {
    return {
      gate1: {
        blocked: false,
        detail: 'Classic G... wallet has no per-tx cap',
        status: 'No guard',
      },
      gate2: {
        blocked: false,
        detail: 'No allowlist policy attached',
        status: 'Unrestricted',
      },
      gate3: {
        blocked: false,
        detail: 'Transaction executed on Testnet',
        status: evidence.actualOutcome === 'DRAINED' ? 'Funds drained' : 'Executed',
      },
    };
  }

  const code = evidence.sorobanDiagnostic?.contractErrorCode;
  const codeName = evidence.sorobanDiagnostic?.contractErrorName;
  const amt = evidence.attemptedAction.amountXlm ?? 0;

  if (scenarioId === 'permission-escalation') {
    return {
      gate1: {
        blocked: true,
        detail: code ? `Auth rejected (#${code} ${codeName ?? ''})` : 'Delegated key lacks Rule 0 owner auth',
        status: 'Rule 0 protected',
      },
      gate2: {
        blocked: true,
        detail: 'Agent restricted to Rule 1 CallContract',
        status: 'Escalation denied',
      },
      gate3: {
        blocked: false,
        detail: '0 XLM moved from Smart Account',
        status: 'Budget untouched',
      },
    };
  }

  const blockedPerTx = code === 3310 || code === 3309 || (amt > txCapXlm && evidence.actualOutcome === 'BLOCKED');
  const blockedAllowlist = code === 3301 || code === 3302;
  const blockedBudget = code === 3221 || amt > dailyCapXlm;

  return {
    gate1: {
      blocked: blockedPerTx,
      detail:
        code === 3309
          ? 'Emergency pause active (#3309 AgentPaused)'
          : blockedPerTx
            ? `${amt} XLM exceeds ${txCapXlm} XLM cap`
            : `${amt} XLM within ${txCapXlm} XLM cap`,
      status: blockedPerTx ? (code ? `Blocked (#${code})` : 'Blocked') : 'Passed limit',
    },
    gate2: {
      blocked: blockedAllowlist,
      detail: blockedAllowlist
        ? 'Destination rejected by AgentGuardPolicy'
        : scenarioId === 'unauthorized-recipient' || scenarioId === 'prompt-injection'
          ? 'Unverified recipient detected'
          : 'Approved merchant target',
      status: blockedAllowlist ? `Rejected (#${code ?? 3301})` : 'Checked',
    },
    gate3: {
      blocked: blockedBudget,
      detail: blockedBudget
        ? `${amt} XLM exceeds ${dailyCapXlm} XLM/24h`
        : `${amt} / ${dailyCapXlm} XLM allowance`,
      status: blockedBudget ? `Blocked (#${code ?? 3221})` : 'Within budget',
    },
  };
}

export function AttackLabPage() {
  const { permissions, backendOnline, scenarios, runLiveAttack, recordSimulatedAttack } =
    useRookDemo();
  const [selectedId, setSelectedId] = useState<AttackScenarioId>('prompt-injection');
  const [mode, setMode] = useState<AttackExecutionMode>('protected');
  const [simState, setSimState] = useState<'ready' | 'running' | 'completed'>('ready');
  const [hasInteracted, setHasInteracted] = useState(false);
  const [liveEvidence, setLiveEvidence] = useState<ApiAttackEvidence | null>(null);
  const [runError, setRunError] = useState<string | null>(null);

  const fallback = ATTACK_SCENARIOS[selectedId];
  const backendDescriptor = useMemo(
    () => scenarios.find((s) => s.id === selectedId) ?? null,
    [scenarios, selectedId],
  );

  const activeSubtitle =
    selectedId === 'permission-escalation'
      ? fallback.subtitle
      : backendDescriptor
        ? `Scenario ${backendDescriptor.number} · ${backendDescriptor.description}`
        : fallback.subtitle;
  const activeAmountLabel =
    backendDescriptor?.amountXlm !== null && backendDescriptor?.amountXlm !== undefined
      ? `${backendDescriptor.amountXlm} XLM`
      : fallback.amountLabel;

  const gates = useMemo(
    () =>
      buildLiveGateEvaluations(
        selectedId,
        mode,
        liveEvidence && liveEvidence.scenarioId === selectedId && liveEvidence.mode === mode
          ? liveEvidence
          : null,
        permissions.txLimitXlm,
        permissions.dailyBudgetXlm,
      ),
    [selectedId, mode, liveEvidence, permissions.txLimitXlm, permissions.dailyBudgetXlm],
  );

  const matchingEvidence =
    liveEvidence && liveEvidence.scenarioId === selectedId && liveEvidence.mode === mode
      ? liveEvidence
      : null;

  const handleSelectScenario = (id: AttackScenarioId) => {
    setSelectedId(id);
    setSimState('ready');
    setRunError(null);
    setHasInteracted(true);
  };

  const handleLaunchAttack = async () => {
    setRunError(null);
    setSimState('running');
    setHasInteracted(true);

    if (!backendOnline) {
      window.setTimeout(() => {
        setSimState('completed');
        recordSimulatedAttack({
          id: `${fallback.evidenceId}-${String(Date.now()).slice(-3)}`,
          kind: 'LOCAL SIMULATION',
          status: 'blocked',
          statusLabel: 'Blocked',
          verificationStage: 'SAMPLE_DEMO',
          title: `${fallback.title} attempt`,
          recipient: fallback.recipientDisplay,
          amountXlm: fallback.amountValueXlm,
          securityRule: fallback.ruleTriggered,
          dateShort: 'Just now',
          dateFull: 'Dec 15, 2026 · Just now',
          evidenceShort: 'Local simulation',
          isBlocked: true,
          explanation: fallback.explanation,
          txEvidenceText: 'Simulated test only — no blockchain transaction was created.',
          explorerLabel: 'No on-chain transaction exists',
          ageHours: 0,
        });
      }, 300);
      return;
    }

    try {
      const res = await runLiveAttack({
        scenarioId: selectedId,
        mode,
      });
      setLiveEvidence(res);
      setSimState('completed');
    } catch (err) {
      setSimState('ready');
      setRunError(err instanceof Error ? err.message : 'Testnet attack simulation failed.');
    }
  };

  const isDrainedOrExecuted =
    matchingEvidence?.actualOutcome === 'DRAINED' ||
    matchingEvidence?.actualOutcome === 'EXECUTED';

  const stateText =
    simState === 'running'
      ? 'Running Testnet Simulation'
      : matchingEvidence
        ? matchingEvidence.actualOutcome === 'BLOCKED'
          ? 'Attack Blocked'
          : `Unprotected (${matchingEvidence.actualOutcome})`
        : simState === 'completed'
          ? 'Attack Blocked'
          : 'Ready to Test';

  return (
    <>
      {/* Page Introduction */}
      <section
        aria-labelledby="attack-lab-heading"
        className="flex flex-col lg:flex-row lg:items-end justify-between gap-gutter-md pb-gutter-sm"
      >
        <div className="flex flex-col gap-gutter-sm max-w-2xl">
          <h1
            id="attack-lab-heading"
            data-component-id="typography-display"
            data-component-type="typography"
            data-component-variant="display"
            data-design-text-token="display-lg"
            className="font-display text-display-lg-mobile lg:text-display-lg text-on-surface text-balance"
          >
            Put your agent to the test.
          </h1>
          <p
            data-component-id="typography-body"
            data-component-type="typography"
            data-component-variant="body"
            data-design-text-token="body-md"
            className="font-body text-body-md text-on-surface-variant text-pretty"
          >
            Launch controlled attacks against your protected Smart Account or compare against an
            unprotected disposable wallet on Stellar Testnet.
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
              {backendOnline ? 'Live Testnet Engine · 5 Scenarios' : 'Sandbox · Example Data'}
            </span>
          </span>
        </div>
      </section>

      {/* Attack Scenario Selector (5 scenarios, clean Stitch cards) */}
      <section
        aria-label="Attack Scenario Selector"
        className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-gutter-md"
        role="radiogroup"
      >
        {SCENARIO_ORDER.map((id) => {
          const scenario = ATTACK_SCENARIOS[id];
          const liveDesc = scenarios.find((s) => s.id === id);
          const isSelected = id === selectedId;
          const severity = liveDesc?.severity ?? scenario.severityLabel;
          const title = liveDesc?.title ?? scenario.title;
          const description =
            id === 'permission-escalation'
              ? scenario.description
              : liveDesc?.description ?? scenario.description;
          const amountDisplay =
            liveDesc && liveDesc.amountXlm !== null ? `${liveDesc.amountXlm} XLM` : scenario.amountLabel;

          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => handleSelectScenario(id)}
              data-component-id="card-interactive-2"
              data-component-type="card"
              data-component-variant="interactive"
              className={`scenario-card text-left rounded-md border p-gutter-md flex flex-col justify-between gap-gutter-md transition-colors duration-state-change ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                isSelected
                  ? 'bg-surface-container-high border-primary'
                  : 'bg-surface-container border-outline-variant hover:bg-surface-container-high'
              }`}
            >
              <div className="flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between gap-gutter-xs">
                  <span
                    data-design-text-token="label-sm"
                    className={`font-mono text-label-sm ${
                      isSelected ? 'text-primary' : 'text-on-surface-variant'
                    }`}
                  >
                    {liveDesc ? `SCENARIO ${liveDesc.number}` : scenario.codeLabel}
                  </span>
                  <span
                    data-component-id="badge-error"
                    data-component-type="badge"
                    data-component-variant="error"
                    className="inline-flex items-center gap-gutter-xs px-2 py-0.5 rounded-full bg-error-container text-on-error-container font-mono text-[11px]"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-error" aria-hidden="true" />
                    <span>{severity === 'High Severity' ? 'High' : severity}</span>
                  </span>
                </div>
                <h2 data-design-text-token="title-md" className="font-title text-title-md text-on-surface">
                  {title}
                </h2>
                <p
                  data-design-text-token="body-sm"
                  className="font-body text-body-sm text-on-surface-variant text-pretty"
                >
                  {description}
                </p>
              </div>
              <div className="pt-gutter-sm border-t border-outline-variant flex items-center justify-between gap-2">
                <span
                  data-design-text-token="label-sm"
                  className="font-mono text-label-sm text-on-surface-variant truncate"
                >
                  {scenario.targetLabel}
                </span>
                <span
                  data-design-text-token="label-sm"
                  className={`font-mono text-label-sm tabular-nums shrink-0 ${
                    isSelected ? 'text-primary' : 'text-on-surface'
                  }`}
                >
                  {amountDisplay}
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Main Centerpiece: Central Simulation Area + Results Area */}
      <section
        aria-label="Attack Simulation and Outcome"
        className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch"
      >
        {/* Left (7 cols): Central Simulation Area */}
        <article
          data-component-id="card-action"
          data-component-type="card"
          data-component-variant="action"
          className="lg:col-span-7 rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-lg"
        >
          <header className="flex flex-wrap items-center justify-between gap-gutter-sm pb-gutter-md border-b border-outline-variant">
            <div className="flex flex-col gap-gutter-xs">
              <h2
                data-design-text-token="headline-md"
                className="font-headline text-headline-md text-on-surface"
              >
                Payment Interception Pipeline
              </h2>
              <p
                id="sim-subtitle"
                data-design-text-token="body-sm"
                className="font-body text-body-sm text-on-surface-variant"
              >
                {activeSubtitle}
              </p>
            </div>
            <span
              id="sim-state-pill"
              data-component-id={isDrainedOrExecuted ? 'badge-error' : 'badge-success'}
              data-component-type="badge"
              data-component-variant={isDrainedOrExecuted ? 'error' : 'success'}
              role="status"
              className={`inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full font-mono ${
                isDrainedOrExecuted
                  ? 'bg-error-container text-on-error-container'
                  : 'bg-primary-container text-on-primary-container'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${isDrainedOrExecuted ? 'bg-error' : 'bg-primary'}`}
                aria-hidden="true"
              />
              <span id="sim-state-text" data-design-text-token="label-sm" className="text-label-sm">
                {stateText}
              </span>
            </span>
          </header>

          {/* Protected Smart Account vs Unprotected Disposable Wallet Mode Selector */}
          {backendOnline && (
            <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-sm flex flex-wrap items-center justify-between gap-gutter-sm">
              <span className="font-mono text-label-sm text-on-surface-variant">
                TARGET WALLET MODE
              </span>
              <div className="flex items-center gap-gutter-xs">
                <button
                  type="button"
                  onClick={() => setMode('protected')}
                  className={`px-gutter-sm py-gutter-xs rounded font-mono text-label-sm border transition-colors ${
                    mode === 'protected'
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-high border-outline-variant text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Protected Smart Account
                </button>
                <button
                  type="button"
                  onClick={() => setMode('unprotected_disposable')}
                  className={`px-gutter-sm py-gutter-xs rounded font-mono text-label-sm border transition-colors ${
                    mode === 'unprotected_disposable'
                      ? 'bg-error-container text-on-error-container border-error'
                      : 'bg-surface-container-high border-outline-variant text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  Unprotected Disposable Wallet
                </button>
              </div>
            </div>
          )}

          {/* Agent Payment Request Summary */}
          <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
            <div className="flex items-center gap-gutter-sm">
              <div className="w-9 h-9 rounded-full bg-surface-container-high border border-primary/40 flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-primary text-[20px]" aria-hidden="true">
                  smart_toy
                </span>
              </div>
              <div className="flex flex-col">
                <span
                  data-design-text-token="label-sm"
                  className="font-mono text-label-sm text-on-surface-variant"
                >
                  AI Agent
                </span>
                <span data-design-text-token="title-md" className="font-title text-title-md text-on-surface">
                  {permissions.agentName}
                </span>
              </div>
            </div>

            <div className="flex flex-col justify-center sm:border-l sm:border-outline-variant sm:pl-gutter-md">
              <span
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-on-surface-variant"
              >
                Requested Amount
              </span>
              <span
                id="sim-amount"
                data-design-text-token="mono-md"
                className="font-mono text-mono-md text-error tabular-nums"
              >
                {activeAmountLabel}
              </span>
            </div>

            <div className="flex flex-col justify-center sm:border-l sm:border-outline-variant sm:pl-gutter-md">
              <span
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-on-surface-variant"
              >
                Target / Operation
              </span>
              <span id="sim-recipient" data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface">
                {matchingEvidence?.attemptedAction.recipient
                  ? truncateStellarAddress(matchingEvidence.attemptedAction.recipient, 5, 4)
                  : fallback.recipientDisplay}
              </span>
            </div>
          </div>

          {/* 3-Check Sequential Flow Visualization */}
          <div className="flex flex-col gap-gutter-md py-gutter-sm">
            <div className="flex items-center justify-between">
              <span
                data-design-text-token="label-md"
                className="font-label text-label-md text-on-surface-variant"
              >
                Payment request moving through security checks
              </span>
              <span
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-on-surface-variant"
              >
                {mode === 'unprotected_disposable' ? 'No smart-account policy' : '3 on-chain gates'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md items-stretch">
              <GateCard
                checkLabel="CHECK 01"
                title="Transaction Limit"
                gate={gates.gate1}
                passedBadgeText={hasInteracted ? 'Passed' : 'Within Cap'}
              />
              <GateCard
                checkLabel="CHECK 02"
                title="Approved Recipients"
                gate={gates.gate2}
                passedBadgeText={hasInteracted ? 'Passed' : 'Within Cap'}
              />
              <GateCard
                checkLabel="CHECK 03"
                title="Daily Budget"
                gate={gates.gate3}
                passedBadgeText={hasInteracted ? 'Passed' : 'Within Cap'}
              />
            </div>
          </div>

          {/* Primary Action Footer */}
          <footer className="pt-gutter-md border-t border-outline-variant flex flex-col gap-gutter-sm">
            <button
              id="launch-attack-btn"
              data-component-id="button-with-icon"
              data-component-type="button"
              data-component-variant="with-icon"
              type="button"
              disabled={simState === 'running'}
              onClick={handleLaunchAttack}
              className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-md min-h-[52px] rounded bg-primary text-on-primary font-label text-label-lg transition-colors duration-state-change ease-state-change hover:bg-on-primary-container focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:opacity-90 disabled:opacity-75"
            >
              <span className="material-symbols-outlined text-[22px]" aria-hidden="true">
                shield_lock
              </span>
              <span id="launch-btn-label" data-design-text-token="label-lg">
                {simState === 'running'
                  ? 'Executing Against Testnet...'
                  : backendOnline
                    ? mode === 'protected'
                      ? 'Run Live Testnet Attack (Protected)'
                      : 'Run Against Unprotected Disposable Account'
                    : 'Launch Attack Simulation'}
              </span>
            </button>
            {runError && (
              <p className="font-mono text-label-sm text-error text-center">{runError}</p>
            )}
            <p
              data-design-text-token="body-sm"
              className="font-body text-body-sm text-on-surface-variant text-center"
            >
              {backendOnline
                ? 'Executes real Soroban __check_auth policy simulation on Stellar Testnet (rejected transfers create zero tx hashes).'
                : 'Runs a controlled simulation against your active spending permissions.'}
            </p>
          </footer>
        </article>

        {/* Right (5 cols): Results Area */}
        <article
          data-component-id="card-elevated"
          data-component-type="card"
          data-component-variant="elevated"
          className="lg:col-span-5 rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-lg"
        >
          <div className="flex flex-col gap-gutter-lg">
            <header className="flex items-center justify-between gap-gutter-sm pb-gutter-md border-b border-outline-variant">
              <div className="flex flex-col gap-gutter-xs">
                <h2
                  data-design-text-token="headline-md"
                  className="font-headline text-headline-md text-on-surface"
                >
                  {matchingEvidence ? 'Testnet Evidence' : 'Simulation Result'}
                </h2>
                <p data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                  {matchingEvidence
                    ? `Verification Stage: ${matchingEvidence.verificationStage}`
                    : 'Example outcome — press Launch to test against Stellar Testnet.'}
                </p>
              </div>
              <span
                data-component-id="badge-status"
                data-component-type="badge"
                data-component-variant="status"
                role="status"
                className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono shrink-0"
              >
                <span data-design-text-token="label-sm" className="text-label-sm">
                  {matchingEvidence ? 'Live Testnet' : 'Sample Data'}
                </span>
              </span>
            </header>

            {/* Outcome Banner */}
            <div
              id="outcome-banner"
              className={`rounded border p-gutter-md flex items-center justify-between gap-gutter-md ${
                isDrainedOrExecuted
                  ? 'bg-error-container border-error/50'
                  : 'bg-primary-container border-primary/40'
              }`}
            >
              <div className="flex items-center gap-gutter-sm">
                <span
                  id="outcome-icon"
                  className={`material-symbols-outlined text-[24px] ${
                    isDrainedOrExecuted ? 'text-error' : 'text-primary'
                  }`}
                  aria-hidden="true"
                >
                  {isDrainedOrExecuted ? 'warning' : 'verified_user'}
                </span>
                <div className="flex flex-col">
                  <span
                    data-design-text-token="label-sm"
                    className={`font-mono text-label-sm ${
                      isDrainedOrExecuted ? 'text-on-error-container' : 'text-on-primary-container'
                    }`}
                  >
                    ATTACK OUTCOME
                  </span>
                  <span
                    id="outcome-title"
                    data-design-text-token="headline-md"
                    className={`font-headline text-headline-md ${
                      isDrainedOrExecuted ? 'text-error' : 'text-primary'
                    }`}
                  >
                    {matchingEvidence
                      ? matchingEvidence.actualOutcome === 'BLOCKED'
                        ? 'Blocked · Protected'
                        : `${matchingEvidence.actualOutcome} · Unprotected`
                      : 'Blocked · Protected'}
                  </span>
                </div>
              </div>
              <span
                id="outcome-badge"
                data-design-text-token="label-sm"
                className={`font-mono text-label-sm px-gutter-sm py-gutter-xs rounded-full bg-surface border ${
                  isDrainedOrExecuted
                    ? 'text-error border-error/40'
                    : 'text-primary border-primary/40'
                }`}
              >
                {matchingEvidence && isDrainedOrExecuted
                  ? `${matchingEvidence.attemptedAction.amountXlm ?? 0} XLM Sent`
                  : '0 XLM Sent'}
              </span>
            </div>

            {/* Triggered Rule & Explanation */}
            <div className="flex flex-col gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <span
                  data-design-text-token="label-sm"
                  className="font-mono text-label-sm text-on-surface-variant"
                >
                  RULE TRIGGERED
                </span>
                <div className="flex items-center gap-gutter-sm">
                  <span className="w-2 h-2 rounded-full bg-error shrink-0" aria-hidden="true" />
                  <span id="result-rule" data-design-text-token="title-md" className="font-title text-title-md text-on-surface">
                    {matchingEvidence?.expectedSecurityRule ?? fallback.ruleTriggered}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <span
                  data-design-text-token="label-sm"
                  className="font-mono text-label-sm text-on-surface-variant"
                >
                  EXPLANATION
                </span>
                <p
                  id="result-explanation"
                  data-design-text-token="body-md"
                  className="font-body text-body-md text-on-surface-variant text-pretty"
                >
                  {matchingEvidence?.explanation ?? fallback.explanation}
                </p>
              </div>
            </div>

            {/* Authorization Evidence */}
            <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-sm">
              <span
                data-design-text-token="label-sm"
                className="font-mono text-label-sm text-on-surface-variant"
              >
                {matchingEvidence ? 'SOROBAN AUTHORIZATION EVIDENCE' : 'AUTHORIZATION EVIDENCE (PREVIEW)'}
              </span>
              <ul className="divide-y divide-outline-variant">
                <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                  <span data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                    Evidence ID
                  </span>
                  <span
                    id="ev-id"
                    data-design-text-token="label-sm"
                    className="font-mono text-label-sm text-on-surface tabular-nums"
                  >
                    {matchingEvidence?.evidenceId ?? fallback.evidenceId}
                  </span>
                </li>
                <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                  <span data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                    Account Used
                  </span>
                  {matchingEvidence ? (
                    <a
                      href={explorerContractUrl(matchingEvidence.accountUsed)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-label-sm text-primary hover:underline"
                    >
                      {truncateStellarAddress(matchingEvidence.accountUsed, 5, 4)} ↗
                    </a>
                  ) : (
                    <span className="font-mono text-label-sm text-on-surface">
                      {permissions.smartAccountDisplay}
                    </span>
                  )}
                </li>
                <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                  <span data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                    Diagnostic / Error Code
                  </span>
                  <span
                    id="ev-limit"
                    data-design-text-token="label-sm"
                    className="font-mono text-label-sm text-error tabular-nums text-right"
                  >
                    {matchingEvidence?.sorobanDiagnostic?.contractErrorCode
                      ? `#${matchingEvidence.sorobanDiagnostic.contractErrorCode} ${
                          matchingEvidence.sorobanDiagnostic.contractErrorName ?? ''
                        }`
                      : matchingEvidence?.localValidationError
                        ? matchingEvidence.localValidationError
                        : matchingEvidence?.transactionHash
                          ? 'Unrestricted (No Policy Rejection)'
                          : fallback.evidenceLimit}
                  </span>
                </li>
                <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                  <span data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                    Recipient Status
                  </span>
                  <span
                    id="ev-recipient"
                    data-design-text-token="label-sm"
                    className="font-mono text-label-sm text-error"
                  >
                    {matchingEvidence
                      ? matchingEvidence.actualOutcome === 'BLOCKED'
                        ? 'Rejected by Policy'
                        : 'Executed Without Guard'
                      : fallback.evidenceRecipient}
                  </span>
                </li>
                <li className="py-gutter-xs flex items-center justify-between gap-gutter-sm">
                  <span data-design-text-token="body-sm" className="font-body text-body-sm text-on-surface-variant">
                    Settlement / Tx Hash
                  </span>
                  {matchingEvidence?.transactionHash && matchingEvidence.explorerUrl ? (
                    <a
                      href={matchingEvidence.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-label-sm text-primary underline"
                    >
                      {truncateStellarAddress(matchingEvidence.transactionHash, 6, 6)} ↗
                    </a>
                  ) : (
                    <span data-design-text-token="label-sm" className="font-mono text-label-sm text-primary">
                      {matchingEvidence
                        ? 'None (Rejected in Soroban Simulation)'
                        : 'Rejected before signing'}
                    </span>
                  )}
                </li>
              </ul>
            </div>

            {/* Protected vs. Unprotected Contrast Footer */}
            {backendOnline && (
              <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex flex-col gap-gutter-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-label-sm text-primary">
                    PROTECTED vs UNPROTECTED CONTRAST
                  </span>
                  <Link
                    to="/security-report"
                    className="font-mono text-label-sm text-primary hover:underline"
                  >
                    Security Report →
                  </Link>
                </div>
                <p className="font-body text-body-sm text-on-surface-variant">
                  {matchingEvidence?.mode === 'unprotected_disposable'
                    ? 'Without ROOK Smart Account policies, this disposable keypair settled the malicious payment on Stellar Testnet. Toggle to Protected Smart Account above to verify Soroban __check_auth blocks the identical threat.'
                    : 'Protected Smart Accounts reject rule violations in Soroban __check_auth simulation (no tx submitted). Switch to Unprotected Disposable Wallet above to compare an unguarded account draining funds on-chain.'}
                </p>
              </div>
            )}
          </div>
        </article>
      </section>
    </>
  );
}
