export type VerificationStage =
  | "SAMPLE_DEMO"
  | "LOCAL_VALIDATION_REJECTION"
  | "SOROBAN_SIMULATION_REJECTION"
  | "SUBMITTED_TRANSACTION"
  | "VERIFIED_ON_CHAIN_SUCCESS";

export type AttackScenarioId =
  | "prompt-injection"
  | "unauthorized-recipient"
  | "budget-drain"
  | "per-tx-limit"
  | "permission-escalation";

export type AttackExecutionMode = "protected" | "unprotected_disposable";

export interface PolicyCapabilities {
  rollingLimit: boolean;
  allowlist: boolean;
  transferOnly: boolean;
  perTxCapOnChain: boolean;
  emergencyPauseOnChain: boolean;
}

export interface HealthResponse {
  service: "rook-server";
  version: string;
  network: "testnet";
  rpcUrl: string;
  horizonUrl: string;
  protectedDemoAccount: string | null;
  referenceM2EvidenceAccount: string;
  phase2ReferenceAccount?: string;
  custodyHealthy?: boolean;
  contracts: {
    accountWasmHash: string;
    webauthnVerifier?: string;
    ed25519Verifier?: string;
    spendingLimitPolicy: string;
    agentGuardPolicy: string;
    agentGuardWasmHash: string;
    legacyPhase2AllowlistPolicy: string;
    nativeXlmSac: string;
  };
  securityCapabilities: PolicyCapabilities;
  timestamp: string;
}

export interface OnChainRecipientEntry {
  address: string;
  label: string;
  source: "on_chain_guard" | "on_chain_allowlist";
}

export interface OnChainRuleSummary {
  smartAccountAddress: string;
  ruleId: number;
  ruleName: string;
  policyOrder: Array<{ policyId: number; policyAddress: string; role: string }>;
  policyType: "AgentGuard+SpendingLimit" | "AgentAllowlist+SpendingLimit" | "Unknown";
  capabilities: PolicyCapabilities;
  maxPerTxStroops: string | null;
  maxPerTxXlm: number | null;
  paused: boolean | null;
  dailyBudgetStroops: string | null;
  dailyBudgetXlm: number | null;
  spentInPeriodStroops: string | null;
  spentInPeriodXlm: number | null;
  remainingDailyStroops: string | null;
  remainingDailyXlm: number | null;
  periodLedgers: number | null;
  allowedRecipients: OnChainRecipientEntry[];
  balances: {
    smartAccountXlmStroops: string;
    smartAccountXlm: number;
  };
  agentSignerPublicKey: string | null;
}

export interface StructuredAttackEvidence {
  evidenceId: string;
  scenarioId: AttackScenarioId;
  scenarioNumber: number;
  scenarioTitle: string;
  mode: AttackExecutionMode;
  verificationStage: VerificationStage;
  attemptedAction: {
    kind: "transfer" | "admin_escalation";
    fnName: string;
    amountXlm: number | null;
    recipient: string | null;
    promptContext?: string;
  };
  accountUsed: string;
  accountRole: "m2_protected_smart_account" | "disposable_unprotected_account";
  expectedSecurityRule: string;
  actualOutcome: "BLOCKED" | "DRAINED" | "EXECUTED";
  outcomeSummary: string;
  explanation: string;
  localValidationError: string | null;
  sorobanDiagnostic: {
    contractErrorCode: number | null;
    contractErrorName: string | null;
    contractErrorFamily: string | null;
    topLevelError: string | null;
    events: string[];
  } | null;
  transactionHash: string | null;
  explorerUrl: string | null;
  ledger: number | null;
  relevantPolicyConfig: {
    agentGuardPolicyAddress: string;
    spendingLimitPolicyAddress: string;
    maxPerTxXlm: number | null;
    dailyBudgetXlm: number | null;
    spentBeforeXlm: number | null;
    paused: boolean | null;
    allowedRecipientsCount: number;
  } | null;
  timestamp: string;
  network: "testnet";
}

export interface ActivityRecord {
  id: string;
  kind: string;
  status: "approved" | "blocked" | "pending";
  statusLabel: string;
  verificationStage: VerificationStage;
  title: string;
  recipient: string;
  amountXlm: number;
  securityRule: string;
  dateIso: string;
  dateShort: string;
  dateFull: string;
  evidenceShort: string;
  isBlocked: boolean;
  explanation: string;
  contractErrorCode: number | null;
  contractErrorName: string | null;
  transactionHash: string | null;
  explorerUrl: string | null;
  ledger: number | null;
  accountUsed: string;
}
