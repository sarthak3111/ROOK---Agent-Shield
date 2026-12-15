import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  ACCOUNT_WASM_HASH_V080,
  AGENT_ALLOWLIST_POLICY_TESTNET,
  AGENT_ALLOWLIST_WASM_HASH,
  AGENT_GUARD_POLICY_TESTNET,
  AGENT_GUARD_WASM_HASH,
  ED25519_VERIFIER_TESTNET,
  NATIVE_XLM_SAC_TESTNET,
  SPENDING_LIMIT_POLICY_V080_TESTNET,
  TESTNET_FRIENDBOT_URL,
  TESTNET_HORIZON_URL,
  TESTNET_PASSPHRASE,
  TESTNET_RPC_URL,
  WEBAUTHN_VERIFIER_TESTNET,
} from "../../spike-ts/src/config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function findServerRoot(startDir: string): string {
  let current = startDir;
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(path.join(current, "package.json"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return path.resolve(startDir, "..");
}
export const SERVER_ROOT = findServerRoot(__dirname);
export const REPO_ROOT = path.resolve(SERVER_ROOT, "..");

dotenv.config({ path: path.join(REPO_ROOT, ".env") });

const configuredNetwork = (process.env.ROOK_STELLAR_NETWORK ?? "testnet").toLowerCase();
const configuredPassphrase = process.env.ROOK_NETWORK_PASSPHRASE || TESTNET_PASSPHRASE;
const configuredRpcUrl = process.env.ROOK_RPC_URL || TESTNET_RPC_URL;
if (
  configuredNetwork !== "testnet" ||
  configuredPassphrase !== TESTNET_PASSPHRASE ||
  /mainnet|pubnet/i.test(configuredRpcUrl)
) {
  throw new Error(
    `ROOK M3 server strictly requires Stellar Testnet; refusing mainnet/non-testnet configuration`
  );
}

export const ROOK_SERVER_CONFIG = {
  serviceName: "rook-server" as const,
  version: "0.3.0",
  network: "testnet" as const,
  networkPassphrase: configuredPassphrase,
  rpcUrl: configuredRpcUrl,
  horizonUrl: process.env.ROOK_HORIZON_URL || TESTNET_HORIZON_URL,
  friendbotUrl: process.env.ROOK_FRIENDBOT_URL || TESTNET_FRIENDBOT_URL,
  port: Number.parseInt(process.env.ROOK_PORT ?? "4000", 10) || 4000,
  rpId: process.env.ROOK_RP_ID || "rook.local",
  allowedOrigin: process.env.ROOK_ALLOWED_ORIGIN || "https://rook.local",
  dataDir: process.env.ROOK_DATA_DIR
    ? path.resolve(process.env.ROOK_DATA_DIR)
    : path.join(SERVER_ROOT, ".data"),
  contracts: {
    accountWasmHash: process.env.ROOK_ACCOUNT_WASM_HASH || ACCOUNT_WASM_HASH_V080,
    webauthnVerifier: process.env.ROOK_WEBAUTHN_VERIFIER_ADDRESS || WEBAUTHN_VERIFIER_TESTNET,
    ed25519Verifier: process.env.ROOK_ED25519_VERIFIER_ADDRESS || ED25519_VERIFIER_TESTNET,
    spendingLimitPolicy:
      process.env.ROOK_SPENDING_LIMIT_POLICY_ADDRESS || SPENDING_LIMIT_POLICY_V080_TESTNET,
    agentGuardPolicy: process.env.ROOK_GUARD_POLICY_ADDRESS || AGENT_GUARD_POLICY_TESTNET,
    agentGuardWasmHash: process.env.ROOK_GUARD_WASM_HASH || AGENT_GUARD_WASM_HASH,
    legacyPhase2AllowlistPolicy:
      process.env.ROOK_ALLOWLIST_POLICY_ADDRESS || AGENT_ALLOWLIST_POLICY_TESTNET,
    legacyPhase2AllowlistWasmHash:
      process.env.ROOK_ALLOWLIST_WASM_HASH || AGENT_ALLOWLIST_WASM_HASH,
    nativeXlmSac: process.env.ROOK_NATIVE_XLM_SAC_ADDRESS || NATIVE_XLM_SAC_TESTNET,
  },
  m2ReferenceSmartAccount:
    process.env.ROOK_M2_REFERENCE_ACCOUNT ||
    "CAPISBAUQH26BBIUDDMO35IPRVNL3DD7ZIP2A33EBQVTULTC2HS75NU5",
};

export function txExplorerUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}
