import {
  Account,
  Address,
  BASE_FEE,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { type ContextRule } from "smart-account-kit";
import { TESTNET_PASSPHRASE } from "./config.js";
import { decodeGuardPolicyError } from "./guard-policy-client.js";

const CONTEXT_RULE_TYPE = xdr.ScSpecTypeDef.scSpecTypeUdt(
  new xdr.ScSpecTypeUdt({ name: "ContextRule" as any })
);

export const ALLOWLIST_ERROR_REGISTRY: Record<
  number,
  { name: string; family: "AgentAllowlist"; message: string }
> = {
  3300: {
    name: "SmartAccountNotInstalled",
    family: "AgentAllowlist",
    message: "The allowlist policy is not installed for this smart account context rule.",
  },
  3301: {
    name: "RecipientNotAllowed",
    family: "AgentAllowlist",
    message: "The transfer recipient is not on the smart account's approved allowlist.",
  },
  3302: {
    name: "NotAllowed",
    family: "AgentAllowlist",
    message: "Operation rejected by AgentAllowlistPolicy (only token transfer from smart account is permitted).",
  },
  3303: {
    name: "AlreadyInstalled",
    family: "AgentAllowlist",
    message: "The allowlist policy is already installed for this smart account context rule.",
  },
  3304: {
    name: "EmptyAllowlist",
    family: "AgentAllowlist",
    message: "The allowlist must contain at least one recipient during installation.",
  },
  3305: {
    name: "OnlyCallContractAllowed",
    family: "AgentAllowlist",
    message: "AgentAllowlistPolicy can only be installed on CallContract context rules.",
  },
  3306: {
    name: "RecipientAlreadyAllowed",
    family: "AgentAllowlist",
    message: "The recipient address is already in the allowlist.",
  },
  3307: {
    name: "RecipientNotFound",
    family: "AgentAllowlist",
    message: "The recipient address was not found in the allowlist.",
  },
  3308: {
    name: "TooManyRecipients",
    family: "AgentAllowlist",
    message: "Allowlist exceeds maximum capacity (50 recipients).",
  },
};

export function decodeRookPolicyError(code: number): {
  code: number;
  name: string;
  family: string;
  message: string;
} | null {
  const custom = ALLOWLIST_ERROR_REGISTRY[code];
  if (custom) {
    return { code, ...custom };
  }
  return decodeGuardPolicyError(code);
}

/** @deprecated Use {@link decodeRookPolicyError}. Preserved for Phase 2 spike compatibility. */
export const decodeAgentShieldPolicyError = decodeRookPolicyError;

/**
 * Encodes `AllowlistAccountParams { allowed_recipients: Vec<Address> }` as an xdr.ScVal.
 */
export function encodeAllowlistInstallParams(allowedRecipients: string[]): xdr.ScVal {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({
      key: xdr.ScVal.scvSymbol("allowed_recipients"),
      val: xdr.ScVal.scvVec(allowedRecipients.map((addr) => new Address(addr).toScVal())),
    }),
  ]);
}

/**
 * Encodes a `ContextRule` struct to `xdr.ScVal` using smart-account-kit's spec helper.
 */
export function encodeContextRuleScVal(
  wallet: { spec: { nativeToScVal: (val: unknown, def: xdr.ScSpecTypeDef) => xdr.ScVal } },
  rule: ContextRule
): xdr.ScVal {
  return wallet.spec.nativeToScVal(rule, CONTEXT_RULE_TYPE);
}

/**
 * Reads `AllowlistData { allowed_recipients }` from `AgentAllowlistPolicyContract` via RPC simulation.
 */
export async function getAllowlistDataOnChain(
  server: rpc.Server,
  policyAddress: string,
  contextRuleId: number,
  smartAccountId: string
): Promise<{ allowed_recipients: string[] }> {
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
            functionName: "get_allowlist_data",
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
    throw new Error(`get_allowlist_data() simulation failed: ${sim.error}`);
  }
  const retval = (sim as any).result?.retval;
  if (!retval) {
    throw new Error("get_allowlist_data() returned no value");
  }
  const native = scValToNative(retval) as { allowed_recipients: string[] };
  return {
    allowed_recipients: (native.allowed_recipients ?? []).map((a) => String(a)),
  };
}
