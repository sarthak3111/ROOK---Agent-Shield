import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Keypair, StrKey, rpc, xdr } from "@stellar/stellar-sdk";
import {
  LEDGERS_PER_DAY,
  MemoryStorage,
  SmartAccountKit,
  createCallContractContext,
  createEd25519Signer,
  createSpendingLimitParams,
  xlmToStroops,
} from "smart-account-kit";
import { encodeGuardInstallParams } from "../../../spike-ts/src/guard-policy-client.js";
import { createNodeWebAuthnProvider } from "../../../spike-ts/src/node-webauthn.js";
import { ROOK_SERVER_CONFIG } from "../config.js";
import { readSmartAccountRules } from "./policy-inspector.js";

export interface PublicDemoAccountMeta {
  smartAccountAddress: string;
  agentRuleId: number;
  agentSignerPublicKey: string;
  approvedRecipients: Array<{ address: string; label: string }>;
  unapprovedTargetAddress: string;
  disposableUnprotectedPublicKey: string | null;
  createdAt: string;
}

interface PersistedRuntimeSecrets {
  smartAccountAddress: string;
  agentRuleId: number;
  agentSignerPublicKey: string;
  agentSignerSecret: string;
  approvedRecipients: Array<{ address: string; label: string }>;
  unapprovedTargetAddress: string;
  disposableUnprotectedPublicKey?: string;
  disposableUnprotectedSecret?: string;
  createdAt: string;
}

const RUNTIME_FILE = path.join(ROOK_SERVER_CONFIG.dataDir, "demo-runtime.json");

let memoryRuntimeCache: PersistedRuntimeSecrets | null = null;
let bootstrapInFlight: Promise<PersistedRuntimeSecrets> | null = null;

async function fundViaFriendbot(publicKey: string): Promise<void> {
  const res = await fetch(
    `${ROOK_SERVER_CONFIG.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`
  );
  if (!res.ok) {
    throw new Error(`Friendbot funding failed for ${publicKey}: ${res.status}`);
  }
}

function toPublicMeta(secretState: PersistedRuntimeSecrets): PublicDemoAccountMeta {
  return {
    smartAccountAddress: secretState.smartAccountAddress,
    agentRuleId: secretState.agentRuleId,
    agentSignerPublicKey: secretState.agentSignerPublicKey,
    approvedRecipients: secretState.approvedRecipients,
    unapprovedTargetAddress: secretState.unapprovedTargetAddress,
    disposableUnprotectedPublicKey: secretState.disposableUnprotectedPublicKey ?? null,
    createdAt: secretState.createdAt,
  };
}

export class RuntimeCustodyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuntimeCustodyError";
  }
}

export function validatePersistedRuntimeState(
  raw: unknown,
  filePath = RUNTIME_FILE
): PersistedRuntimeSecrets {
  if (!raw || typeof raw !== "object") {
    throw new RuntimeCustodyError(
      `Invalid ROOK runtime custody file at ${path.basename(filePath)}: expected JSON object.`
    );
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.smartAccountAddress !== "string" ||
    !StrKey.isValidContract(obj.smartAccountAddress)
  ) {
    throw new RuntimeCustodyError(
      "Invalid ROOK runtime custody state: smartAccountAddress is missing or not a valid C... contract ID."
    );
  }
  if (
    typeof obj.agentSignerSecret !== "string" ||
    !StrKey.isValidEd25519SecretSeed(obj.agentSignerSecret)
  ) {
    throw new RuntimeCustodyError(
      "Invalid ROOK runtime custody state: agentSignerSecret is missing or malformed."
    );
  }
  if (
    typeof obj.agentSignerPublicKey !== "string" ||
    !StrKey.isValidEd25519PublicKey(obj.agentSignerPublicKey)
  ) {
    throw new RuntimeCustodyError(
      "Invalid ROOK runtime custody state: agentSignerPublicKey is missing or invalid."
    );
  }
  const derivedPub = Keypair.fromSecret(obj.agentSignerSecret).publicKey();
  if (derivedPub !== obj.agentSignerPublicKey) {
    throw new RuntimeCustodyError(
      "Invalid ROOK runtime custody state: delegated agent secret key does not match public key."
    );
  }
  if (typeof obj.agentRuleId !== "number" || !Number.isInteger(obj.agentRuleId) || obj.agentRuleId < 0) {
    throw new RuntimeCustodyError("Invalid ROOK runtime custody state: invalid agentRuleId.");
  }
  if (!Array.isArray(obj.approvedRecipients) || typeof obj.unapprovedTargetAddress !== "string") {
    throw new RuntimeCustodyError("Invalid ROOK runtime custody state: recipient metadata invalid.");
  }
  if (
    typeof obj.disposableUnprotectedSecret === "string" &&
    !StrKey.isValidEd25519SecretSeed(obj.disposableUnprotectedSecret)
  ) {
    throw new RuntimeCustodyError(
      "Invalid ROOK runtime custody state: disposable account secret is malformed."
    );
  }
  return raw as PersistedRuntimeSecrets;
}

function loadPersistedRuntime(runtimeFilePath = RUNTIME_FILE): PersistedRuntimeSecrets | null {
  if (runtimeFilePath === RUNTIME_FILE && memoryRuntimeCache) return memoryRuntimeCache;
  if (!existsSync(runtimeFilePath)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(runtimeFilePath, "utf8"));
  } catch {
    throw new RuntimeCustodyError(
      `Corrupted ROOK runtime custody JSON in ${path.basename(runtimeFilePath)}; failing safely without overwriting.`
    );
  }

  const validated = validatePersistedRuntimeState(parsed, runtimeFilePath);
  if (runtimeFilePath === RUNTIME_FILE) {
    memoryRuntimeCache = validated;
  }
  return validated;
}

export function loadPersistedRuntimeForAudit(runtimeFilePath: string): PublicDemoAccountMeta | null {
  const res = loadPersistedRuntime(runtimeFilePath);
  return res ? toPublicMeta(res) : null;
}

function savePersistedRuntime(state: PersistedRuntimeSecrets): void {
  mkdirSync(ROOK_SERVER_CONFIG.dataDir, { recursive: true, mode: 0o700 });
  writeFileSync(RUNTIME_FILE, JSON.stringify(state, null, 2), { encoding: "utf8", mode: 0o600 });
  memoryRuntimeCache = state;
}

async function isAccountLiveOnTestnet(server: rpc.Server, contractId: string): Promise<boolean> {
  try {
    const rules = await readSmartAccountRules(server, contractId);
    return rules.length > 0;
  } catch {
    return false;
  }
}

async function provisionProtectedM2DemoAccount(): Promise<PersistedRuntimeSecrets> {
  const deployer = Keypair.random();
  const agentKeypair = Keypair.random();
  const merchant1 = Keypair.random();
  const merchant2 = Keypair.random();
  const merchant3 = Keypair.random();
  const attacker = Keypair.random();

  await Promise.all([
    fundViaFriendbot(deployer.publicKey()),
    fundViaFriendbot(merchant1.publicKey()),
    fundViaFriendbot(merchant2.publicKey()),
    fundViaFriendbot(merchant3.publicKey()),
    fundViaFriendbot(attacker.publicKey()),
  ]);

  const { webAuthn } = createNodeWebAuthnProvider(
    ROOK_SERVER_CONFIG.allowedOrigin,
    ROOK_SERVER_CONFIG.rpId
  );

  const kit = new SmartAccountKit({
    rpcUrl: ROOK_SERVER_CONFIG.rpcUrl,
    networkPassphrase: ROOK_SERVER_CONFIG.networkPassphrase,
    accountWasmHash: ROOK_SERVER_CONFIG.contracts.accountWasmHash,
    webauthnVerifierAddress: ROOK_SERVER_CONFIG.contracts.webauthnVerifier,
    ed25519VerifierAddress: ROOK_SERVER_CONFIG.contracts.ed25519Verifier,
    deployerSecret: deployer.secret(),
    storage: new MemoryStorage(),
    indexerUrl: false,
    rpId: ROOK_SERVER_CONFIG.rpId,
    allowedOrigins: [ROOK_SERVER_CONFIG.allowedOrigin],
    webAuthn,
    timeoutInSeconds: 60,
  });

  const createRes = await kit.createWallet("ROOK-M3-Demo-Agent", "demo@rook.local", {
    autoSubmit: true,
    autoFund: true,
    nativeTokenContract: ROOK_SERVER_CONFIG.contracts.nativeXlmSac,
    forceMethod: "rpc",
  });

  if (!createRes.submitResult?.success) {
    throw new Error(
      `Failed to deploy M2-guarded demo Smart Account: ${JSON.stringify(createRes.submitResult)}`
    );
  }

  const { publicKey: agentPubHex } = kit.externalSigners.addEd25519FromSecret(
    agentKeypair.secret()
  );
  const agentSigner = createEd25519Signer(
    ROOK_SERVER_CONFIG.contracts.ed25519Verifier,
    Buffer.from(agentPubHex, "hex")
  );

  const approvedRecipients = [
    { address: merchant1.publicKey(), label: "Cloud Compute Store" },
    { address: merchant2.publicKey(), label: "Travel Booking Desk" },
    { address: merchant3.publicKey(), label: "Office Supplies Co" },
  ];

  // Configure M2 AgentGuardPolicy (25 XLM/tx, 3 verified merchants, paused=false)
  // + OpenZeppelin SpendingLimitPolicy (100 XLM / 24h rolling window)
  const guardParams = xdr.ScVal.fromXDR(
    encodeGuardInstallParams({
      allowedRecipients: approvedRecipients.map((r) => r.address),
      maxPerTxStroops: xlmToStroops(25),
      paused: false,
    }).toXDR()
  );
  const spendingParams = kit.convertPolicyParams(
    "spending_limit",
    createSpendingLimitParams(xlmToStroops(100), LEDGERS_PER_DAY)
  );

  const policiesMap = new Map<string, unknown>([
    [ROOK_SERVER_CONFIG.contracts.agentGuardPolicy, guardParams],
    [ROOK_SERVER_CONFIG.contracts.spendingLimitPolicy, spendingParams],
  ]);

  const addRuleTx = await kit.rules.add(
    createCallContractContext(ROOK_SERVER_CONFIG.contracts.nativeXlmSac),
    "ROOK Guard Rule",
    [agentSigner],
    policiesMap
  );
  const addRuleRes = await kit.signAndSubmitAdmin(addRuleTx, { forceMethod: "rpc" });
  if (!addRuleRes.success) {
    throw new Error(`Failed to install M2 guard rule: ${addRuleRes.error.message}`);
  }

  const ruleCount = await kit.rules.count();
  const agentRuleId = ruleCount - 1;

  const state: PersistedRuntimeSecrets = {
    smartAccountAddress: createRes.contractId,
    agentRuleId,
    agentSignerPublicKey: agentKeypair.publicKey(),
    agentSignerSecret: agentKeypair.secret(),
    approvedRecipients,
    unapprovedTargetAddress: attacker.publicKey(),
    createdAt: new Date().toISOString(),
  };

  savePersistedRuntime(state);
  return state;
}

async function ensureInternalRuntimeState(): Promise<PersistedRuntimeSecrets> {
  const existing = loadPersistedRuntime();
  if (existing) {
    const server = new rpc.Server(ROOK_SERVER_CONFIG.rpcUrl);
    if (await isAccountLiveOnTestnet(server, existing.smartAccountAddress)) {
      return existing;
    }
  }

  if (!bootstrapInFlight) {
    bootstrapInFlight = provisionProtectedM2DemoAccount().finally(() => {
      bootstrapInFlight = null;
    });
  }
  return bootstrapInFlight;
}

export async function getPublicDemoRuntimeMeta(): Promise<PublicDemoAccountMeta> {
  const existing = loadPersistedRuntime();
  if (existing) {
    return toPublicMeta(existing);
  }
  const ensured = await ensureInternalRuntimeState();
  return toPublicMeta(ensured);
}

export function getCachedPublicDemoMeta(): PublicDemoAccountMeta | null {
  const existing = loadPersistedRuntime();
  return existing ? toPublicMeta(existing) : null;
}

export function getRecipientLabelMap(): Record<string, string> {
  const existing = loadPersistedRuntime();
  const map: Record<string, string> = {};
  if (existing) {
    for (const r of existing.approvedRecipients) {
      map[r.address] = r.label;
    }
    map[existing.unapprovedTargetAddress] = "Unverified Attacker Wallet";
  }
  return map;
}

/**
 * Internal custody helper for Attack Lab execution ONLY.
 * Never exported to HTTP responses or logged.
 */
export async function getIsolatedAgentCredentials(requestedAccount?: string): Promise<{
  smartAccountAddress: string;
  agentRuleId: number;
  agentSignerPublicKey: string;
  agentSignerSecret: string;
  approvedRecipients: Array<{ address: string; label: string }>;
  unapprovedTargetAddress: string;
}> {
  const state = await ensureInternalRuntimeState();
  if (requestedAccount && requestedAccount !== state.smartAccountAddress) {
    throw new Error(
      `No isolated delegated agent key stored for ${requestedAccount}. Backend only holds delegated credentials for protected demo Smart Account ${state.smartAccountAddress}.`
    );
  }
  return {
    smartAccountAddress: state.smartAccountAddress,
    agentRuleId: state.agentRuleId,
    agentSignerPublicKey: state.agentSignerPublicKey,
    agentSignerSecret: state.agentSignerSecret,
    approvedRecipients: state.approvedRecipients,
    unapprovedTargetAddress: state.unapprovedTargetAddress,
  };
}

/**
 * Provisions or reuses a funded disposable single-signature Testnet account for
 * "Unprotected Wallet Comparison" tests in Attack Lab (never owner's wallet).
 */
export async function getOrFundDisposableUnprotectedKeypair(): Promise<Keypair> {
  const state = await ensureInternalRuntimeState();
  const horizonUrl = ROOK_SERVER_CONFIG.horizonUrl;

  if (state.disposableUnprotectedSecret) {
    const kp = Keypair.fromSecret(state.disposableUnprotectedSecret);
    try {
      const acctRes = await fetch(`${horizonUrl}/accounts/${kp.publicKey()}`);
      if (acctRes.ok) {
        const acctJson = (await acctRes.json()) as {
          balances?: Array<{ asset_type: string; balance: string }>;
        };
        const xlmBal = Number.parseFloat(
          acctJson.balances?.find((b) => b.asset_type === "native")?.balance ?? "0"
        );
        if (xlmBal >= 200) {
          return kp;
        }
      }
    } catch {
      // Fall through to provisioning a fresh funded disposable Testnet account
    }
  }

  const disposable = Keypair.random();
  await fundViaFriendbot(disposable.publicKey());

  const updated: PersistedRuntimeSecrets = {
    ...state,
    disposableUnprotectedPublicKey: disposable.publicKey(),
    disposableUnprotectedSecret: disposable.secret(),
  };
  savePersistedRuntime(updated);
  return disposable;
}
