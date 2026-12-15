import { rpc, xdr } from "@stellar/stellar-sdk";
import * as sak from "smart-account-kit";
import {
  ACCOUNT_WASM_HASH_V080,
  ED25519_VERIFIER_TESTNET,
  NATIVE_XLM_SAC_TESTNET,
  SPENDING_LIMIT_POLICY_V080_TESTNET,
  TESTNET_PASSPHRASE,
  TESTNET_RPC_URL,
  WEBAUTHN_VERIFIER_TESTNET,
} from "./config.js";
import { createNodeWebAuthnProvider } from "./node-webauthn.js";

const SPENDING_LIMIT_POLICY_P27_TESTNET =
  "CABXBYJNZ7IUW4G3D6BND5YCAQF3ASSDMDAOKQQ63UYFSO7WUU2TIP5G";

async function checkContractExists(server: rpc.Server, label: string, contractId: string) {
  try {
    const data = await server.getContractData(
      contractId,
      xdr.ScVal.scvLedgerKeyContractInstance(),
      rpc.Durability.Persistent
    );
    const val = (data.val as any).contractData.val;
    const exec = val.instance.executable;
    const execInfo =
      exec.type === "contractExecutableWasm"
        ? `wasm=${Buffer.from(exec.wasmHash.toBytes()).toString("hex")}`
        : exec.type;
    console.log(`  [OK] ${label}: ${contractId} (${execInfo})`);
    return true;
  } catch (err: any) {
    console.log(`  [FAIL] ${label}: ${contractId} -> ${err?.message ?? String(err)}`);
    return false;
  }
}

async function checkWasmUploaded(server: rpc.Server, label: string, wasmHashHex: string) {
  const hashBytes = Buffer.from(wasmHashHex, "hex");
  try {
    const wasm = await server.getContractWasmByHash(hashBytes);
    console.log(`  [OK] ${label} WASM: ${wasmHashHex} (${wasm.length} bytes)`);
    return true;
  } catch (err: any) {
    console.log(`  [FAIL] ${label} WASM: ${wasmHashHex} -> ${err?.message ?? String(err)}`);
    return false;
  }
}

async function main() {
  console.log("=== Phase 1.1: Inspect smart-account-kit SDK & Node.js Compatibility ===");
  console.log("Node version:", process.version);
  console.log("Exported symbols count:", Object.keys(sak).length);
  console.log("Key exports present:", {
    SmartAccountKit: typeof sak.SmartAccountKit,
    MemoryStorage: typeof sak.MemoryStorage,
    Ed25519Signer: typeof sak.Ed25519Signer,
    SpendingLimitPolicyClient: typeof sak.SpendingLimitPolicyClient,
    createCallContractContext: typeof sak.createCallContractContext,
    createEd25519Signer: typeof sak.createEd25519Signer,
    createSpendingLimitParams: typeof sak.createSpendingLimitParams,
    KNOWN_AUTH_DIGEST_SCHEMES: Object.keys(sak.KNOWN_AUTH_DIGEST_SCHEMES),
  });

  const server = new rpc.Server(TESTNET_RPC_URL);
  const latestLedger = await server.getLatestLedger();
  console.log("Connected to Stellar Testnet RPC. Latest ledger:", latestLedger.sequence);

  console.log("\n=== Checking Canonical Testnet Contracts & WASM ===");
  await checkWasmUploaded(server, "SmartAccount v0.8.0", ACCOUNT_WASM_HASH_V080);
  await checkWasmUploaded(server, "SmartAccount v0.7.3", "203e2970d9fed24fb5fca2e0aeebb3c1e4648b76dd6601567178e6474c9fec6f");
  await checkContractExists(server, "WebAuthn Verifier", WEBAUTHN_VERIFIER_TESTNET);
  await checkContractExists(server, "Ed25519 Verifier", ED25519_VERIFIER_TESTNET);
  await checkContractExists(server, "SpendingLimit Policy v0.8.0", SPENDING_LIMIT_POLICY_V080_TESTNET);
  await checkContractExists(server, "SpendingLimit Policy P27", SPENDING_LIMIT_POLICY_P27_TESTNET);
  await checkContractExists(server, "Native XLM SAC", NATIVE_XLM_SAC_TESTNET);

  console.log("\n=== Checking SmartAccountKit Initialization in Node.js ===");
  const { webAuthn } = createNodeWebAuthnProvider();
  const kit = new sak.SmartAccountKit({
    rpcUrl: TESTNET_RPC_URL,
    networkPassphrase: TESTNET_PASSPHRASE,
    accountWasmHash: ACCOUNT_WASM_HASH_V080,
    webauthnVerifierAddress: WEBAUTHN_VERIFIER_TESTNET,
    ed25519VerifierAddress: ED25519_VERIFIER_TESTNET,
    storage: new sak.MemoryStorage(),
    indexerUrl: false,
    rpId: "agentshield.local",
    allowedOrigins: ["https://agentshield.local"],
    webAuthn,
  });

  console.log("SmartAccountKit instantiated cleanly in Node.js!");
  console.log("Default deployer public key:", kit.deployerPublicKey);
}

main().catch((err) => {
  console.error("Inspect failed:", err);
  process.exit(1);
});
