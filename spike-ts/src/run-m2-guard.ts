import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deployAgentGuardPolicy } from "./deploy-guard-policy.js";
import { runM2GuardRegression } from "./m2-guard-runner.js";

async function main() {
  console.log("Deploying AgentGuardPolicy WASM to Stellar Testnet...");
  const deployed = await deployAgentGuardPolicy();
  console.log(
    `Deployed AgentGuardPolicy: ${deployed.contractId} (wasmHash=${deployed.wasmHash}, deployTx=${deployed.deployTxHash})`
  );

  const evidence = await runM2GuardRegression({
    guardPolicyAddress: deployed.contractId,
    guardWasmHash: deployed.wasmHash,
    uploadTxHash: deployed.uploadTxHash,
    deployTxHash: deployed.deployTxHash,
  });

  const evidenceDir = path.resolve(process.cwd(), "evidence");
  mkdirSync(evidenceDir, { recursive: true });
  const outPath = path.join(evidenceDir, "m2-guard-evidence.json");
  writeFileSync(outPath, JSON.stringify(evidence, null, 2), "utf8");
  console.log(`Saved M2 regression evidence to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
