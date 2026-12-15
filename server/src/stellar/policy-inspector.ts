import {
  Account,
  Address,
  BASE_FEE,
  Operation,
  StrKey,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { stroopsToXlm } from "smart-account-kit";
import { getAllowlistDataOnChain } from "../../../spike-ts/src/allowlist-policy-client.js";
import { getGuardDataOnChain } from "../../../spike-ts/src/guard-policy-client.js";
import { ROOK_SERVER_CONFIG } from "../config.js";
import type { OnChainRecipientEntry, OnChainRuleSummary, PolicyCapabilities } from "../types/api.js";

const DUMMY_READ_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export interface RawContextRule {
  id: number;
  name: string;
  context_type: unknown;
  signers: unknown[];
  signer_ids: number[];
  policies: string[];
  policy_ids: number[];
  valid_until: number | null | undefined;
}

function buildDummyTx(contractId: string, fnName: string, args: xdr.ScVal[]) {
  const account = new Account(DUMMY_READ_ACCOUNT, "0");
  return new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: ROOK_SERVER_CONFIG.networkPassphrase,
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.hostFunctionTypeInvokeContract(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(contractId).toScAddress(),
            functionName: fnName,
            args,
          })
        ),
        auth: [],
      })
    )
    .setTimeout(30)
    .build();
}

export async function simulateReadRawScVal(
  server: rpc.Server,
  contractId: string,
  fnName: string,
  args: xdr.ScVal[]
): Promise<xdr.ScVal> {
  const tx = buildDummyTx(contractId, fnName, args);
  const sim = await server.simulateTransaction(tx);
  if ("error" in sim && sim.error) {
    throw new Error(`${fnName}() simulation failed on ${contractId}: ${sim.error}`);
  }
  const retval = (sim as { result?: { retval?: xdr.ScVal } }).result?.retval;
  if (!retval) {
    throw new Error(`${fnName}() returned no value from ${contractId}`);
  }
  return retval;
}

export async function simulateRead<T = unknown>(
  server: rpc.Server,
  contractId: string,
  fnName: string,
  args: xdr.ScVal[]
): Promise<T> {
  const retval = await simulateReadRawScVal(server, contractId, fnName, args);
  return scValToNative(retval) as T;
}

export async function readSacBalanceStroops(
  server: rpc.Server,
  holderAddress: string,
  tokenContract = ROOK_SERVER_CONFIG.contracts.nativeXlmSac
): Promise<bigint> {
  const tx = buildDummyTx(tokenContract, "balance", [
    new Address(holderAddress).toScVal(),
  ]);
  const sim = await server.simulateTransaction(tx);
  if ("error" in sim && sim.error) {
    if (String(sim.error).includes("Error(Contract, #6)")) {
      return 0n;
    }
    throw new Error(`balance() simulation failed for ${holderAddress}: ${sim.error}`);
  }
  const retval = (sim as { result?: { retval?: xdr.ScVal } }).result?.retval;
  return retval ? BigInt(scValToNative(retval) as string | number | bigint) : 0n;
}

export async function readSmartAccountRules(
  server: rpc.Server,
  smartAccountAddress: string
): Promise<RawContextRule[]> {
  if (!StrKey.isValidContract(smartAccountAddress)) {
    throw new Error(`Invalid Smart Account contract ID: ${smartAccountAddress}`);
  }
  const count = Number(
    await simulateRead<number | bigint>(server, smartAccountAddress, "get_context_rules_count", [])
  );
  const rules: RawContextRule[] = [];
  for (let id = 0; id < count; id += 1) {
    try {
      const rule = await simulateRead<RawContextRule>(
        server,
        smartAccountAddress,
        "get_context_rule",
        [xdr.ScVal.scvU32(id)]
      );
      rules.push({
        ...rule,
        id: Number(rule.id),
        policies: (rule.policies ?? []).map((p) => String(p)),
        policy_ids: (rule.policy_ids ?? []).map((n) => Number(n)),
        signer_ids: (rule.signer_ids ?? []).map((n) => Number(n)),
      });
    } catch {
      // Rule ID may have been removed; continue scanning remaining IDs.
    }
  }
  return rules;
}

export async function readSpendingLimitOnChain(
  server: rpc.Server,
  spendingLimitPolicyAddress: string,
  contextRuleId: number,
  smartAccountAddress: string
): Promise<{
  spending_limit: bigint;
  period_ledgers: number;
  cached_total_spent: bigint;
}> {
  const raw = await simulateRead<{
    spending_limit: bigint | number | string;
    period_ledgers: number | bigint;
    cached_total_spent: bigint | number | string;
  }>(server, spendingLimitPolicyAddress, "get_spending_limit_data", [
    xdr.ScVal.scvU32(contextRuleId),
    new Address(smartAccountAddress).toScVal(),
  ]);
  return {
    spending_limit: BigInt(raw.spending_limit),
    period_ledgers: Number(raw.period_ledgers),
    cached_total_spent: BigInt(raw.cached_total_spent),
  };
}

function describePolicyRole(addr: string): string {
  if (addr === ROOK_SERVER_CONFIG.contracts.agentGuardPolicy) {
    return "AgentGuardPolicy (M2: per-tx cap, pause, allowlist, transfer-only)";
  }
  if (addr === ROOK_SERVER_CONFIG.contracts.legacyPhase2AllowlistPolicy) {
    return "AgentAllowlistPolicy (Phase 2: allowlist, transfer-only)";
  }
  if (addr === ROOK_SERVER_CONFIG.contracts.spendingLimitPolicy) {
    return "SpendingLimitPolicy (OZ v0.8.0: rolling period cap)";
  }
  return "UnknownPolicy";
}

function isCallContractSacRule(rule: RawContextRule, sacAddress: string): boolean {
  const ct = rule.context_type as any;
  if (Array.isArray(ct)) {
    return ct[0] === "CallContract" && String(ct[1]) === sacAddress;
  }
  if (ct && typeof ct === "object") {
    if (ct.tag === "CallContract") {
      return Array.isArray(ct.values) ? String(ct.values[0]) === sacAddress : false;
    }
    if ("CallContract" in ct) {
      return String(ct.CallContract) === sacAddress;
    }
  }
  return false;
}

export async function inspectSmartAccountAgentPolicy(
  smartAccountAddress: string,
  options: {
    labelLookup?: Record<string, string>;
    agentSignerPublicKey?: string | null;
    rpcServer?: rpc.Server;
  } = {}
): Promise<OnChainRuleSummary> {
  const server = options.rpcServer ?? new rpc.Server(ROOK_SERVER_CONFIG.rpcUrl);
  const sac = ROOK_SERVER_CONFIG.contracts.nativeXlmSac;

  const [rules, sacBalance] = await Promise.all([
    readSmartAccountRules(server, smartAccountAddress),
    readSacBalanceStroops(server, smartAccountAddress, sac),
  ]);

  const sacRule =
    rules.find((r) => isCallContractSacRule(r, sac)) ??
    rules.find((r) => r.policies.length > 0) ??
    rules[0];

  if (!sacRule) {
    throw new Error(`No context rules found on Smart Account ${smartAccountAddress}`);
  }

  const guardAddr = ROOK_SERVER_CONFIG.contracts.agentGuardPolicy;
  const legacyAllowlistAddr = ROOK_SERVER_CONFIG.contracts.legacyPhase2AllowlistPolicy;
  const spendingAddr = ROOK_SERVER_CONFIG.contracts.spendingLimitPolicy;

  const hasGuard = sacRule.policies.includes(guardAddr);
  const hasLegacyAllowlist = sacRule.policies.includes(legacyAllowlistAddr);
  const hasSpendingLimit = sacRule.policies.includes(spendingAddr);

  const capabilities: PolicyCapabilities = {
    rollingLimit: hasSpendingLimit,
    allowlist: hasGuard || hasLegacyAllowlist,
    transferOnly: hasGuard || hasLegacyAllowlist,
    perTxCapOnChain: hasGuard,
    emergencyPauseOnChain: hasGuard,
  };

  let maxPerTxStroops: string | null = null;
  let maxPerTxXlm: number | null = null;
  let paused: boolean | null = null;
  let allowedRecipients: OnChainRecipientEntry[] = [];

  const labelFor = (addr: string) =>
    options.labelLookup?.[addr] ?? `${addr.slice(0, 4)}...${addr.slice(-4)}`;

  if (hasGuard) {
    const guardData = await getGuardDataOnChain(server, guardAddr, sacRule.id, smartAccountAddress);
    maxPerTxStroops = guardData.max_per_tx.toString();
    maxPerTxXlm = Number(stroopsToXlm(guardData.max_per_tx));
    paused = guardData.paused;
    allowedRecipients = guardData.allowed_recipients.map((address) => ({
      address,
      label: labelFor(address),
      source: "on_chain_guard",
    }));
  } else if (hasLegacyAllowlist) {
    const allowlistData = await getAllowlistDataOnChain(
      server,
      legacyAllowlistAddr,
      sacRule.id,
      smartAccountAddress
    );
    allowedRecipients = allowlistData.allowed_recipients.map((address) => ({
      address,
      label: labelFor(address),
      source: "on_chain_allowlist",
    }));
  }

  let dailyBudgetStroops: string | null = null;
  let dailyBudgetXlm: number | null = null;
  let spentInPeriodStroops: string | null = null;
  let spentInPeriodXlm: number | null = null;
  let remainingDailyStroops: string | null = null;
  let remainingDailyXlm: number | null = null;
  let periodLedgers: number | null = null;

  if (hasSpendingLimit) {
    const sl = await readSpendingLimitOnChain(server, spendingAddr, sacRule.id, smartAccountAddress);
    dailyBudgetStroops = sl.spending_limit.toString();
    dailyBudgetXlm = Number(stroopsToXlm(sl.spending_limit));
    spentInPeriodStroops = sl.cached_total_spent.toString();
    spentInPeriodXlm = Number(stroopsToXlm(sl.cached_total_spent));
    const remaining = sl.spending_limit > sl.cached_total_spent ? sl.spending_limit - sl.cached_total_spent : 0n;
    remainingDailyStroops = remaining.toString();
    remainingDailyXlm = Number(stroopsToXlm(remaining));
    periodLedgers = sl.period_ledgers;
  }

  const policyType = hasGuard
    ? "AgentGuard+SpendingLimit"
    : hasLegacyAllowlist
      ? "AgentAllowlist+SpendingLimit"
      : "Unknown";

  return {
    smartAccountAddress,
    ruleId: sacRule.id,
    ruleName: sacRule.name,
    policyOrder: sacRule.policies.map((addr, idx) => ({
      policyId: sacRule.policy_ids[idx] ?? idx,
      policyAddress: addr,
      role: describePolicyRole(addr),
    })),
    policyType,
    capabilities,
    maxPerTxStroops,
    maxPerTxXlm,
    paused,
    dailyBudgetStroops,
    dailyBudgetXlm,
    spentInPeriodStroops,
    spentInPeriodXlm,
    remainingDailyStroops,
    remainingDailyXlm,
    periodLedgers,
    allowedRecipients,
    balances: {
      smartAccountXlmStroops: sacBalance.toString(),
      smartAccountXlm: Number(stroopsToXlm(sacBalance)),
    },
    agentSignerPublicKey: options.agentSignerPublicKey ?? null,
  };
}
