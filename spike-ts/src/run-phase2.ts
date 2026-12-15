import fs from "node:fs";
import path from "node:path";
import { runPhase2Proof } from "./phase2-runner.js";

async function main() {
  const evidence = await runPhase2Proof();

  const evidenceDir = path.resolve(process.cwd(), "evidence");
  fs.mkdirSync(evidenceDir, { recursive: true });
  const outPath = path.join(evidenceDir, "phase2-evidence.json");
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2), "utf8");

  console.log("\n=== Phase 2 Evidence Saved ===");
  console.log("Path:", outPath);
}

main().catch((err) => {
  console.error("Phase 2 failed:", err);
  process.exit(1);
});
