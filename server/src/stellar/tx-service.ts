import {
  Address,
  Operation,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { xlmToStroops } from "smart-account-kit";
import { Client as SmartAccountClient } from "smart-account-kit-bindings";
import { ROOK_SERVER_CONFIG, txExplorerUrl } from "../config.js";

const CONTEXT_RULE_SPEC_TYPE = xdr.ScSpecTypeDef.scSpecTypeUdt(
  new xdr.ScSpecTypeUdt({ name: "ContextRule" as any })
);
import {
  recordActivityEvent,
  listActivityEvents,
  formatShortDate,
  formatFullDate,
} from "../store/evidence-store.js";
import { inspectSmartAccountAgentPolicy } from "./policy-inspector.js";

export type PrepareAdminAction =
  | "add_recipient"
  | "remove_recipient"
  | "set_max_per_tx"
  | "set_paused"
  | "set_spending_limit";

export interface PrepareAdminXdrRequest {
  ownerAddress: string;
  smartAccountAddress: string;
  action: PrepareAdminAction;
  payload: {
    recipient?: string;
    maxPerTxXlm?: number;
    paused?: boolean;
    dailyBudgetXlm?: number;
  };
}

export interface PrepareAdminXdrResult {
  unsignedXdr: string;
  networkPassphrase: string;
  smartAccountAddress: string;
  ownerAddress: string;
  ruleId: number;
  targetContract: string;
  targetFn: string;
  simulationStatus: "READY_FOR_CLIENT_SIGNING" | "AUTH_REQUIRED_CLIENT_SIGNING";
  estimatedFeeStroops: string;
  authEntriesCount: number;
  summary: string;
  note: string;
}

export function assertValidStellarPublicKey(addr: string, fieldName = "address"): void {
  if (!StrKey.isValidEd25519PublicKey(addr)) {
    throw new Error(`Invalid Stellar G... public key for ${fieldName}`);
  }
}

export function assertValidRecipientAddress(addr: string): void {
  if (!StrKey.isValidEd25519PublicKey(addr) && !StrKey.isValidContract(addr)) {
    throw new Error("Invalid Stellar recipient address (must be valid G... or C... address)");
  }
}

export function assertValidContractId(addr: string, fieldName = "smartAccountAddress"): void {
  if (!StrKey.isValidContract(addr)) {
    throw new Error(`Invalid Stellar C... contract ID for ${fieldName}`);
  }
}

export async function prepareOwnerAdminXdr(
  req: PrepareAdminXdrRequest,
  rpcServer?: rpc.Server
): Promise<PrepareAdminXdrResult> {
  assertValidStellarPublicKey(req.ownerAddress, "ownerAddress");
  assertValidContractId(req.smartAccountAddress, "smartAccountAddress");

  const server = rpcServer ?? new rpc.Server(ROOK_SERVER_CONFIG.rpcUrl);
  const summary = await inspectSmartAccountAgentPolicy(req.smartAccountAddress, { rpcServer: server });

  const guardAddr = ROOK_SERVER_CONFIG.contracts.agentGuardPolicy;
  const legacyAllowlistAddr = ROOK_SERVER_CONFIG.contracts.legacyPhase2AllowlistPolicy;
  const spendingAddr = ROOK_SERVER_CONFIG.contracts.spendingLimitPolicy;

  const hasGuard = summary.capabilities.perTxCapOnChain;
  const allowlistTarget = hasGuard
    ? guardAddr
    : summary.capabilities.allowlist
      ? legacyAllowlistAddr
      : null;

  const wallet = new SmartAccountClient({
    contractId: req.smartAccountAddress,
    networkPassphrase: ROOK_SERVER_CONFIG.networkPassphrase,
    rpcUrl: ROOK_SERVER_CONFIG.rpcUrl,
    publicKey: req.ownerAddress,
  });

  const ruleRes = await wallet.get_context_rule({ context_rule_id: summary.ruleId });
  if (!ruleRes.result) {
    throw new Error(`Failed to load ContextRule ${summary.ruleId} from ${req.smartAccountAddress}`);
  }
  const encodedRule = wallet.spec.nativeToScVal(ruleRes.result, CONTEXT_RULE_SPEC_TYPE);
  const smartAcctScVal = new Address(req.smartAccountAddress).toScVal();

  let targetContract: string;
  let targetFn: string;
  let targetArgs: xdr.ScVal[];
  let humanSummary: string;

  switch (req.action) {
    case "add_recipient": {
      if (!allowlistTarget) {
        throw new Error("Target Smart Account does not have an allowlist policy installed.");
      }
      const recipient = req.payload.recipient?.trim() ?? "";
      assertValidRecipientAddress(recipient);
      targetContract = allowlistTarget;
      targetFn = "add_recipient";
      targetArgs = [new Address(recipient).toScVal(), encodedRule, smartAcctScVal];
      humanSummary = `Authorize ${recipient.slice(0, 6)}...${recipient.slice(-4)} on Rule ${summary.ruleId}`;
      break;
    }
    case "remove_recipient": {
      if (!allowlistTarget) {
        throw new Error("Target Smart Account does not have an allowlist policy installed.");
      }
      const recipient = req.payload.recipient?.trim() ?? "";
      assertValidRecipientAddress(recipient);
      targetContract = allowlistTarget;
      targetFn = "remove_recipient";
      targetArgs = [new Address(recipient).toScVal(), encodedRule, smartAcctScVal];
      humanSummary = `Remove ${recipient.slice(0, 6)}...${recipient.slice(-4)} from Rule ${summary.ruleId}`;
      break;
    }
    case "set_max_per_tx": {
      if (!hasGuard) {
        throw new Error(
          "Target Smart Account does not have AgentGuardPolicy (M2) installed; per-tx limit cannot be updated on-chain."
        );
      }
      const maxPerTx = req.payload.maxPerTxXlm;
      if (typeof maxPerTx !== "number" || !Number.isFinite(maxPerTx) || maxPerTx <= 0 || maxPerTx > 100000) {
        throw new Error("maxPerTxXlm must be a finite positive number (0 < x <= 100,000 XLM)");
      }
      targetContract = guardAddr;
      targetFn = "set_max_per_tx";
      targetArgs = [
        nativeToScVal(xlmToStroops(maxPerTx), { type: "i128" }),
        encodedRule,
        smartAcctScVal,
      ];
      humanSummary = `Update max_per_tx to ${maxPerTx} XLM on Rule ${summary.ruleId}`;
      break;
    }
    case "set_paused": {
      if (!hasGuard) {
        throw new Error(
          "Target Smart Account does not have AgentGuardPolicy (M2) installed; emergency pause cannot be toggled on-chain."
        );
      }
      if (typeof req.payload.paused !== "boolean") {
        throw new Error("paused must be a boolean");
      }
      targetContract = guardAddr;
      targetFn = "set_paused";
      targetArgs = [xdr.ScVal.scvBool(req.payload.paused), encodedRule, smartAcctScVal];
      humanSummary = `${req.payload.paused ? "Pause" : "Unpause"} delegated agent payments on Rule ${summary.ruleId}`;
      break;
    }
    case "set_spending_limit": {
      if (!summary.capabilities.rollingLimit) {
        throw new Error("Target Smart Account does not have SpendingLimitPolicy installed.");
      }
      const daily = req.payload.dailyBudgetXlm;
      if (typeof daily !== "number" || !Number.isFinite(daily) || daily <= 0 || daily > 1000000) {
        throw new Error("dailyBudgetXlm must be a finite positive number (0 < x <= 1,000,000 XLM)");
      }
      targetContract = spendingAddr;
      targetFn = "set_spending_limit";
      targetArgs = [
        nativeToScVal(xlmToStroops(daily), { type: "i128" }),
        encodedRule,
        smartAcctScVal,
      ];
      humanSummary = `Update rolling spending limit to ${daily} XLM on Rule ${summary.ruleId}`;
      break;
    }
    default:
      throw new Error(`Unsupported admin action: ${String(req.action)}`);
  }

  // Verify source account exists on Testnet before assembling XDR
  const sourceAccount = await server.getAccount(req.ownerAddress);
  const rawTx = new TransactionBuilder(sourceAccount, {
    fee: "10000",
    networkPassphrase: ROOK_SERVER_CONFIG.networkPassphrase,
  })
    .addOperation(
      Operation.invokeContractFunction({
        contract: req.smartAccountAddress,
        function: "execute",
        args: [
          new Address(targetContract).toScVal(),
          xdr.ScVal.scvSymbol(targetFn),
          xdr.ScVal.scvVec(targetArgs),
        ],
      })
    )
    .setTimeout(180)
    .build();

  const sim = await server.simulateTransaction(rawTx);
  const authEntries = ((sim as any).result?.auth ?? []) as xdr.SorobanAuthorizationEntry[];

  if ("error" in sim && sim.error) {
    // Unsigned owner invocation may fail __check_auth until the owner's Passkey / wallet signs the auth entry.
    return {
      unsignedXdr: rawTx.toXDR(),
      networkPassphrase: ROOK_SERVER_CONFIG.networkPassphrase,
      smartAccountAddress: req.smartAccountAddress,
      ownerAddress: req.ownerAddress,
      ruleId: summary.ruleId,
      targetContract,
      targetFn,
      simulationStatus: "AUTH_REQUIRED_CLIENT_SIGNING",
      estimatedFeeStroops: rawTx.fee,
      authEntriesCount: authEntries.length,
      summary: humanSummary,
      note: "Unsigned Testnet XDR prepared. Client wallet / Passkey authorization must be attached before submission.",
    };
  }

  const prepared = await server.prepareTransaction(rawTx);
  return {
    unsignedXdr: prepared.toXDR(),
    networkPassphrase: ROOK_SERVER_CONFIG.networkPassphrase,
    smartAccountAddress: req.smartAccountAddress,
    ownerAddress: req.ownerAddress,
    ruleId: summary.ruleId,
    targetContract,
    targetFn,
    simulationStatus: "READY_FOR_CLIENT_SIGNING",
    estimatedFeeStroops: prepared.fee,
    authEntriesCount: authEntries.length,
    summary: humanSummary,
    note: "Unsigned Testnet XDR prepared and simulated. Sign client-side via Passkey or Freighter; owner keys never touch the server.",
  };
}

export async function submitSignedTransaction(
  input: {
    signedXdr: string;
    metadata?: {
      title?: string;
      smartAccountAddress?: string;
      ruleLabel?: string;
    };
  },
  rpcServer?: rpc.Server
): Promise<{
  status: "confirmed" | "submitted" | "rejected";
  verificationStage:
    | "VERIFIED_ON_CHAIN_SUCCESS"
    | "SUBMITTED_TRANSACTION"
    | "SOROBAN_SIMULATION_REJECTION";
  txHash: string | null;
  explorerUrl: string | null;
  ledger: number | null;
  duplicate?: boolean;
  errorMessage?: string;
}> {
  const server = rpcServer ?? new rpc.Server(ROOK_SERVER_CONFIG.rpcUrl);
  let tx: ReturnType<typeof TransactionBuilder.fromXDR>;
  try {
    tx = TransactionBuilder.fromXDR(input.signedXdr, ROOK_SERVER_CONFIG.networkPassphrase);
  } catch (err: any) {
    throw new Error(`Invalid Testnet transaction XDR: ${err?.message ?? String(err)}`);
  }

  if (!("signatures" in tx) || tx.signatures.length === 0) {
    throw new Error(
      "Transaction XDR has no signatures. Sign the transaction client-side before calling /api/tx/submit."
    );
  }

  const preHash = Buffer.from(tx.hash()).toString("hex");
  const duplicateEvent = listActivityEvents().find(
    (ev) => ev.transactionHash === preHash && ev.status !== "blocked"
  );
  if (duplicateEvent) {
    return {
      status: duplicateEvent.status === "approved" ? "confirmed" : "submitted",
      verificationStage: duplicateEvent.verificationStage as
        | "VERIFIED_ON_CHAIN_SUCCESS"
        | "SUBMITTED_TRANSACTION"
        | "SOROBAN_SIMULATION_REJECTION",
      txHash: preHash,
      explorerUrl: duplicateEvent.explorerUrl ?? txExplorerUrl(preHash),
      ledger: duplicateEvent.ledger,
      duplicate: true,
      errorMessage: "Duplicate signed transaction detected; returning recorded Testnet outcome.",
    };
  }

  const sendRes = await server.sendTransaction(tx as any);
  if (sendRes.status === "ERROR") {
    return {
      status: "rejected",
      verificationStage: "SOROBAN_SIMULATION_REJECTION",
      txHash: null,
      explorerUrl: null,
      ledger: null,
      errorMessage: `RPC rejected submission: ${JSON.stringify(sendRes.errorResult ?? sendRes.status)}`,
    };
  }

  let ledger: number | null = null;
  let finalStatus: "confirmed" | "submitted" | "rejected" = "submitted";
  for (let i = 0; i < 18; i += 1) {
    const getRes = await server.getTransaction(sendRes.hash);
    if (getRes.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      ledger = getRes.ledger;
      finalStatus = "confirmed";
      break;
    }
    if (getRes.status === rpc.Api.GetTransactionStatus.FAILED) {
      ledger = getRes.ledger ?? null;
      finalStatus = "rejected";
      break;
    }
    await new Promise((r) => setTimeout(r, 1200));
  }

  const nowIso = new Date().toISOString();
  const txHash = sendRes.hash;
  const explorerUrl = txExplorerUrl(txHash);
  const stage =
    finalStatus === "confirmed"
      ? "VERIFIED_ON_CHAIN_SUCCESS"
      : finalStatus === "submitted"
        ? "SUBMITTED_TRANSACTION"
        : "SOROBAN_SIMULATION_REJECTION";

  recordActivityEvent({
    id: `TX-${txHash.slice(0, 8).toUpperCase()}`,
    kind: finalStatus === "confirmed" ? "ON-CHAIN ADMIN TX" : "SUBMITTED ADMIN TX",
    status: finalStatus === "rejected" ? "blocked" : finalStatus === "confirmed" ? "approved" : "pending",
    statusLabel:
      finalStatus === "confirmed" ? "Confirmed" : finalStatus === "submitted" ? "Pending" : "Failed",
    verificationStage: stage,
    title: input.metadata?.title ?? "Owner policy transaction",
    recipient: input.metadata?.smartAccountAddress ?? "Smart Account",
    amountXlm: 0,
    securityRule: input.metadata?.ruleLabel ?? "Owner Rule 0 Authorization",
    dateIso: nowIso,
    dateShort: formatShortDate(nowIso),
    dateFull: formatFullDate(nowIso),
    evidenceShort: `Tx ${txHash.slice(0, 8)}...`,
    isBlocked: finalStatus === "rejected",
    explanation:
      finalStatus === "confirmed"
        ? `Owner-signed transaction confirmed on Stellar Testnet ledger ${ledger}.`
        : finalStatus === "submitted"
          ? "Transaction submitted to Stellar Testnet and awaiting final confirmation."
          : "Submitted transaction failed during ledger execution.",
    contractErrorCode: null,
    contractErrorName: null,
    transactionHash: txHash,
    explorerUrl,
    ledger,
    accountUsed: input.metadata?.smartAccountAddress ?? "Unknown",
  });

  return {
    status: finalStatus,
    verificationStage: stage,
    txHash,
    explorerUrl,
    ledger,
  };
}
