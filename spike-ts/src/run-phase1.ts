import fs from "node:fs";
import path from "node:path";
import { runPhase1Proof } from "./phase1-runner.js";

async function main() {
  const evidence = await runPhase1Proof();

  const evidenceDir = path.resolve(process.cwd(), "evidence");
  fs.mkdirSync(evidenceDir, { recursive: true });
  const outPath = path.join(evidenceDir, "phase1-evidence.json");
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2), "utf8");

  console.log("\n=== Phase 1 Evidence Saved ===");
  console.log("Path:", outPath);
  console.log(JSON.stringify(evidence, null, 2));
}

main().catch((err) => {
  console.error("Phase 1 failed:", err);
  process.exit(1);
});
