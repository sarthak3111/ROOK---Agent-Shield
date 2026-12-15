import { StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { runM2GuardRegression } from "../src/m2-guard-runner.js";

describe("ROOK M2: Extended AgentGuardPolicy + SpendingLimitPolicy Composition (Testnet)", () => {
  it(
    "verifies scenarios A through L with real Soroban Smart Account authorization on Testnet",
    async () => {
      const ev = await runM2GuardRegression({}, (msg) => console.log(`[m2-test] ${msg}`));

      expect(StrKey.isValidContract(ev.contracts.smartAccountContractId)).toBe(true);
      expect(StrKey.isValidContract(ev.contracts.agentGuardPolicyAddress)).toBe(true);
      expect(ev.preservedContracts.phase2AllowlistPolicyAddress).toBe(
        "CBQRCYLFQANLBVXYELFYNUF7HUNLFADVRIRBYKHBP7Q2Z4Y5J4OSGUR2"
      );
      expect(ev.preservedContracts.spendingLimitPolicyAddress).toBe(
        "CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5"
      );

      // A: Approved recipient + below max_per_tx -> SUCCESS
      expect(ev.cases.A_approvedBelowMaxPerTx.success).toBe(true);
      expect(ev.cases.A_approvedBelowMaxPerTx.txHash).toMatch(/^[0-9a-f]{64}$/i);
      expect(ev.cases.A_approvedBelowMaxPerTx.spentAfterStroops).toBe("10000000");

      // B: Approved recipient + above max_per_tx (below rolling limit) -> REJECTED by AgentGuardPolicy (#3310)
      expect(ev.cases.B_approvedAboveMaxPerTx.diagnostics.sdkSuccess).toBe(false);
      expect(ev.cases.B_approvedAboveMaxPerTx.diagnostics.decodedPolicyError?.code).toBe(3310);
      expect(ev.cases.B_approvedAboveMaxPerTx.diagnostics.decodedPolicyError?.name).toBe(
        "ExceedsPerTxLimit"
      );

      // D: Unapproved recipient + below max_per_tx -> REJECTED by AgentGuardPolicy (#3301)
      expect(ev.cases.D_unapprovedBelowMaxPerTx.diagnostics.sdkSuccess).toBe(false);
      expect(ev.cases.D_unapprovedBelowMaxPerTx.diagnostics.decodedPolicyError?.code).toBe(3301);
      expect(ev.cases.D_unapprovedBelowMaxPerTx.diagnostics.decodedPolicyError?.name).toBe(
        "RecipientNotAllowed"
      );

      // F: Owner pauses policy -> SUCCESS
      expect(ev.cases.F_ownerPausesPolicy.success).toBe(true);
      expect(ev.cases.F_ownerPausesPolicy.txHash).toMatch(/^[0-9a-f]{64}$/i);
      expect(ev.cases.F_ownerPausesPolicy.pausedAfter).toBe(true);

      // E: Any agent payment while paused -> REJECTED (#3309)
      expect(ev.cases.E_agentPaymentWhilePaused.diagnostics.sdkSuccess).toBe(false);
      expect(ev.cases.E_agentPaymentWhilePaused.diagnostics.decodedPolicyError?.code).toBe(3309);
      expect(ev.cases.E_agentPaymentWhilePaused.diagnostics.decodedPolicyError?.name).toBe(
        "AgentPaused"
      );

      // H: Agent attempts unpause -> REJECTED
      expect(ev.cases.H_agentAttemptsUnpause.diagnostics.sdkSuccess).toBe(false);
      expect(ev.cases.H_agentAttemptsUnpause.pausedStillTrue).toBe(true);

      // G: Owner unpauses policy -> SUCCESS
      expect(ev.cases.G_ownerUnpausesPolicy.success).toBe(true);
      expect(ev.cases.G_ownerUnpausesPolicy.txHash).toMatch(/^[0-9a-f]{64}$/i);
      expect(ev.cases.G_ownerUnpausesPolicy.pausedAfter).toBe(false);

      // I: Agent attempts increase max_per_tx -> REJECTED
      expect(ev.cases.I_agentAttemptsIncreaseMaxPerTx.diagnostics.sdkSuccess).toBe(false);
      expect(ev.cases.I_agentAttemptsIncreaseMaxPerTx.maxPerTxAfterStroops).toBe("20000000");

      // J: Agent attempts modify allowlist, remove guard, approve bypass -> ALL REJECTED
      expect(
        ev.cases.J_agentAttemptsModifyAllowlistAndBypass.J1_agentCallsAddRecipient.sdkSuccess
      ).toBe(false);
      expect(
        ev.cases.J_agentAttemptsModifyAllowlistAndBypass.J2_agentRemovesGuardPolicy.sdkSuccess
      ).toBe(false);
      expect(
        ev.cases.J_agentAttemptsModifyAllowlistAndBypass.J3_agentCallsApproveBypass.sdkSuccess
      ).toBe(false);
      expect(ev.cases.J_agentAttemptsModifyAllowlistAndBypass.allowlistUnchangedAfterJ).toEqual([
        ev.actors.approvedRecipient1,
      ]);

      // K: Second valid cumulative transfer (1 + 2 = 3 <= 4 XLM rolling) -> SUCCESS
      expect(ev.cases.K_cumulativeSecondTransferWithinRolling.success).toBe(true);
      expect(ev.cases.K_cumulativeSecondTransferWithinRolling.txHash).toMatch(/^[0-9a-f]{64}$/i);
      expect(ev.cases.K_cumulativeSecondTransferWithinRolling.spentAfterStroops).toBe("30000000");

      // C: Below max_per_tx (1.5 XLM) yet exceeds rolling limit (3 + 1.5 = 4.5 > 4 XLM) -> REJECTED by SpendingLimitPolicy (#3221)
      expect(ev.cases.C_belowMaxPerTxAboveRollingLimit.diagnostics.sdkSuccess).toBe(false);
      expect(ev.cases.C_belowMaxPerTxAboveRollingLimit.diagnostics.decodedPolicyError?.code).toBe(
        3221
      );
      expect(ev.cases.C_belowMaxPerTxAboveRollingLimit.diagnostics.decodedPolicyError?.name).toBe(
        "SpendingLimitExceeded"
      );

      // L: Composition order verified in __check_auth pipeline
      // OpenZeppelin SmartAccount sorts policy keys alphabetically by contract address:
      // CC3CEY... (SpendingLimitPolicy) < CDYY5Z... (AgentGuardPolicy)
      expect(ev.cases.L_compositionDualViolationOrder.onChainRulePolicyOrder.length).toBe(2);
      expect(ev.cases.L_compositionDualViolationOrder.onChainRulePolicyOrder[0]?.policyAddress).toBe(
        ev.contracts.spendingLimitPolicyAddress
      );
      expect(ev.cases.L_compositionDualViolationOrder.onChainRulePolicyOrder[1]?.policyAddress).toBe(
        ev.contracts.agentGuardPolicyAddress
      );
      expect(ev.cases.L_compositionDualViolationOrder.diagnostics.decodedPolicyError?.code).toBe(
        3221
      );
    },
    300_000
  );
});
