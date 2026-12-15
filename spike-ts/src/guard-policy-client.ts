import {
  Account,
  Address,
  BASE_FEE,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { TESTNET_PASSPHRASE } from "./config.js";

export const GUARD_ERROR_REGISTRY: Record<
  number,
  { name: string; family: "AgentGuard"; message: string }
> = {
  3300: {
    name: "SmartAccountNotInstalled",
    family: "AgentGuard",
    message: "The extended guard policy is not installed for this smart account context rule.",
  },
  3301: {
    name: "RecipientNotAllowed",
    family: "AgentGuard",
    message: "The transfer recipient is not on the smart account's approved allowlist.",
  },
  3302: {
    name: "NotAllowed",
    family: "AgentGuard",
    message: "Operation rejected by AgentGuardPolicy (only token transfer from smart account is permitted).",
  },
  3303: {
    name: "AlreadyInstalled",
    family: "AgentGuard",
    message: "AgentGuardPolicy is already installed for this smart account context rule.",
  },
  3304: {
    name: "EmptyAllowlist",
    family: "AgentGuard",
    message: "The allowlist must contain at least one recipient during installation.",
  },
  3305: {
    name: "OnlyCallContractAllowed",
    family: "AgentGuard",
    message: "AgentGuardPolicy can only be installed on CallContract context rules.",
  },
  3306: {
    name: "RecipientAlreadyAllowed",
    family: "AgentGuard",
    message: "The recipient address is already in the allowlist.",
  },
  3307: {
    name: "RecipientNotFound",
    family: "AgentGuard",
    message: "The recipient address was not found in the allowlist.",
  },
  3308: {
    name: "TooManyRecipients",
    family: "AgentGuard",
    message: "Allowlist exceeds maximum capacity (50 recipients).",
  },
  3309: {
    name: "AgentPaused",
    family: "AgentGuard",
    message: "Agent payments are frozen by owner-controlled emergency pause.",
  },
  3310: {
    name: "ExceedsPerTxLimit",
    family: "AgentGuard",
    message: "Transfer amount exceeds the per-transaction maximum (max_per_tx) or is non-positive.",
  },
  3311: {
    name: "InvalidMaxPerTx",
    family: "AgentGuard",
    message: "Per-transaction maximum (max_per_tx) must be strictly positive.",
  },
};

export function decodeGuardPolicyError(code: number): {
  code: number;
  name: string;
  family: string;
  message: string;
} | null {
  const custom = GUARD_ERROR_REGISTRY[code];
  return custom ? { code, ...custom } : null;
}

/**
 * Encodes `GuardAccountParams { allowed_recipients, max_per_tx, paused }` as Soroban ScVal.
 * Soroban struct map entries are encoded with keys in alphabetical order:
 * allowed_recipients -> max_per_tx -> paused.
 */
export function encodeGuardInstallParams(params: {
  allowedRecipients: string[];
  maxPerTxStroops: bigint;
  paused?: boolean;
}): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("allowed_recipients"),
      val: xdr.ScVal.scvVec(params.allowedRecipients.map((addr) => new Address(addr).toScVal())),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("max_per_tx"),
      val: nativeToScVal(params.maxPerTxStroops, { type: "i128" }),
    }),
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("paused"),
      val: xdr.ScVal.scvBool(Boolean(params.paused ?? false)),
    }),
  ]);
}

/**
 * Reads `GuardPolicyData { allowed_recipients, max_per_tx, paused }` from AgentGuardPolicyContract via RPC simulation.
 */
export async function getGuardDataOnChain(
  server: rpc.Server,
  policyAddress: string,
  contextRuleId: number,
  smartAccountId: string
): Promise<{
  allowed_recipients: string[];
  max_per_tx: bigint;
  paused: boolean;
}> {
  const dummyAccount = new Account(
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    "0"
  );
  const tx = new TransactionBuilder(dummyAccount, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.hostFunctionTypeInvokeContract(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(policyAddress).toScAddress(),
            functionName: "get_guard_data",
            args: [
              xdr.ScVal.scvU32(contextRuleId),
              new Address(smartAccountId).toScVal(),
            ],
          })
        ),
        auth: [],
      })
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if ("error" in sim && sim.error) {
    throw new Error(`get_guard_data() simulation failed: ${sim.error}`);
  }
  const retval = (sim as any).result?.retval;
  if (!retval) {
    throw new Error("get_guard_data() returned no value");
  }
  const native = scValToNative(retval) as {
    allowed_recipients: string[];
    max_per_tx: bigint | number | string;
    paused: boolean;
  };
  return {
    allowed_recipients: (native.allowed_recipients ?? []).map((a) => String(a)),
    max_per_tx: BigInt(native.max_per_tx),
    paused: Boolean(native.paused),
  };
}
