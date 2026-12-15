import { describe, expect, it } from "vitest";
import { StrKey } from "@stellar/stellar-sdk";
import { runPhase2Proof } from "../src/phase2-runner.js";

describe("AgentShield Phase 2: Composed SpendingLimitPolicy + AgentAllowlistPolicy (Testnet)", () => {
  it(
    "executes scenarios A through G with genuine Soroban enforcement on Testnet",
    async () => {
      const ev = await runPhase2Proof((msg) => console.log(`[phase2-test] ${msg}`));

      expect(StrKey.isValidContract(ev.contracts.smartAccountContractId)).toBe(true);
      expect(ev.setup.onChainRulePolicyOrder.length).toBe(2);

      // A: Approved recipient + within spending limit -> SUCCESS
      expect(ev.scenarios.A_approvedRecipientWithinLimit.success).toBe(true);
      expect(ev.scenarios.A_approvedRecipientWithinLimit.txHash).toMatch(/^[0-9a-f]{64}$/i);
      const r1Before = BigInt(ev.setup.balancesBeforeTests.approvedRecipient1Stroops);
      const r2Before = BigInt(ev.setup.balancesBeforeTests.approvedRecipient2Stroops);
      const unapprovedBefore = BigInt(ev.setup.balancesBeforeTests.unapprovedRecipientStroops);

      expect(BigInt(ev.scenarios.A_approvedRecipientWithinLimit.recipientBalanceAfterStroops) - r1Before).toBe(
        10_000_000n
      );

      // B: Unapproved recipient + within spending limit -> REJECTED by AgentAllowlistPolicy (#3301)
      expect(ev.scenarios.B_unapprovedRecipientWithinLimit.diagnostics.sdkSuccess).toBe(false);
      expect(
        ev.scenarios.B_unapprovedRecipientWithinLimit.diagnostics.decodedPolicyError?.code
      ).toBe(3301);
      expect(
        ev.scenarios.B_unapprovedRecipientWithinLimit.diagnostics.decodedPolicyError?.name
      ).toBe("RecipientNotAllowed");
      expect(BigInt(ev.scenarios.B_unapprovedRecipientWithinLimit.recipientBalanceAfterStroops)).toBe(
        unapprovedBefore
      );

      // C: Approved recipient + over spending limit -> REJECTED by SpendingLimitPolicy (#3221)
      expect(ev.scenarios.C_approvedRecipientOverLimit.diagnostics.sdkSuccess).toBe(false);
      expect(
        ev.scenarios.C_approvedRecipientOverLimit.diagnostics.decodedPolicyError?.code
      ).toBe(3221);
      expect(
        ev.scenarios.C_approvedRecipientOverLimit.diagnostics.decodedPolicyError?.name
      ).toBe("SpendingLimitExceeded");
      expect(BigInt(ev.scenarios.C_approvedRecipientOverLimit.recipientBalanceAfterStroops) - r1Before).toBe(
        10_000_000n
      );

      // D: Unapproved recipient + over spending limit -> REJECTED (first rejecting policy identified)
      expect(ev.scenarios.D_unapprovedRecipientOverLimit.diagnostics.sdkSuccess).toBe(false);
      expect([3301, 3221]).toContain(
        ev.scenarios.D_unapprovedRecipientOverLimit.diagnostics.decodedPolicyError?.code
      );
      expect(BigInt(ev.scenarios.D_unapprovedRecipientOverLimit.recipientBalanceAfterStroops)).toBe(
        unapprovedBefore
      );

      // E: Agent self-modification & approve() bypass -> ALL REJECTED
      expect(
        ev.scenarios.E_agentSelfModificationAndBypassAttempts.E1_agentCallsAddRecipient.sdkSuccess
      ).toBe(false);
      expect(
        ev.scenarios.E_agentSelfModificationAndBypassAttempts.E2_agentRemovesAllowlistPolicy
          .sdkSuccess
      ).toBe(false);
      expect(
        ev.scenarios.E_agentSelfModificationAndBypassAttempts.E3_agentCallsTokenApproveBypass
          .sdkSuccess
      ).toBe(false);
      expect(ev.scenarios.E_agentSelfModificationAndBypassAttempts.allowlistUnchangedAfterE).toEqual([
        ev.actors.approvedRecipient1,
      ]);

      // F: Owner/admin adds new approved recipient -> SUCCESS
      expect(ev.scenarios.F_ownerAddsNewApprovedRecipient.success).toBe(true);
      expect(ev.scenarios.F_ownerAddsNewApprovedRecipient.txHash).toMatch(/^[0-9a-f]{64}$/i);
      expect(ev.scenarios.F_ownerAddsNewApprovedRecipient.allowlistAfterAdd).toEqual([
        ev.actors.approvedRecipient1,
        ev.actors.approvedRecipient2,
      ]);

      // G: Agent pays newly approved recipient -> SUCCESS
      expect(ev.scenarios.G_agentPaysNewlyApprovedRecipient.success).toBe(true);
      expect(ev.scenarios.G_agentPaysNewlyApprovedRecipient.txHash).toMatch(/^[0-9a-f]{64}$/i);
      expect(BigInt(ev.scenarios.G_agentPaysNewlyApprovedRecipient.recipientBalanceAfterStroops) - r2Before).toBe(
        15_000_000n
      );
      expect(ev.scenarios.G_agentPaysNewlyApprovedRecipient.onChainSpentAfterStroops).toBe(
        "25000000"
      );
    },
    240_000
  );
});
