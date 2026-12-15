import { describe, expect, it } from "vitest";
import { StrKey } from "@stellar/stellar-sdk";
import { runPhase1Proof } from "../src/phase1-runner.js";

describe("AgentShield Phase 1: Smart Account + Delegated Signer + SpendingLimitPolicy (Testnet)", () => {
  it(
    "deploys a real smart account, allows within-limit transfer, and blocks over-limit & self-escalation attempts",
    async () => {
      const evidence = await runPhase1Proof((msg) => console.log(`[test] ${msg}`));

      // 1. Real Smart Account contract (C...), not an EOA (G...)
      expect(StrKey.isValidContract(evidence.contracts.smartAccountContractId)).toBe(true);
      expect(evidence.deployment.creationTransactionHash).toMatch(/^[0-9a-f]{64}$/i);

      // 2. Policy installed & verified on-chain
      expect(evidence.policyConfig.onChainBeforeTransfer.spending_limit).toBe("50000000"); // 5 XLM
      expect(evidence.policyConfig.onChainBeforeTransfer.cached_total_spent).toBe("0");

      // 3. Permitted transfer succeeded on Testnet
      expect(evidence.permittedTransfer.success).toBe(true);
      expect(evidence.permittedTransfer.txHash).toMatch(/^[0-9a-f]{64}$/i);
      expect(evidence.permittedTransfer.recipientBalanceAfterStroops).toBe("10000000"); // 1 XLM
      expect(evidence.permittedTransfer.onChainSpentAfterStroops).toBe("10000000");

      // 4. Over-limit transfer genuinely rejected during Soroban authorization check
      expect(evidence.overLimitTransfer.sdkSuccess).toBe(false);
      expect(evidence.overLimitTransfer.rawDiagnostic).toContain("Error(Auth, InvalidAction)");
      expect(evidence.overLimitTransfer.rawSubmissionProbe.decodedContractErrorFromSim?.code).toBe(3221);
      expect(evidence.overLimitTransfer.rawSubmissionProbe.decodedContractErrorFromSim?.name).toBe(
        "SpendingLimitExceeded"
      );
      expect(evidence.overLimitTransfer.recipientBalanceAfterStroops).toBe("10000000"); // Unchanged!
      expect(evidence.overLimitTransfer.onChainSpentAfterStroops).toBe("10000000"); // Unchanged!

      // 5. Delegated agent cannot escalate its own limit
      expect(evidence.agentSelfEscalationAttempt.sdkSuccess).toBe(false);
      expect(evidence.agentSelfEscalationAttempt.rawDiagnostic).toContain("Error(Auth, InvalidAction)");
    },
    180_000
  );
});
