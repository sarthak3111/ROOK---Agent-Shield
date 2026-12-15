import { writeFileSync } from "node:fs";
import path from "node:path";
import { Account, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createRookApp } from "../src/app.js";
import { ROOK_SERVER_CONFIG } from "../src/config.js";
import { inspectSmartAccountAgentPolicy } from "../src/stellar/policy-inspector.js";
import { submitSignedTransaction } from "../src/stellar/tx-service.js";
import {
  clearSessionStore,
  listActivityEvents,
  listAttackEvidence,
  recordAttackEvidence,
} from "../src/store/evidence-store.js";

afterEach(() => {
  clearSessionStore();
});

describe("ROOK M5 Reliability, Recovery & Failure Handling", () => {
  it("persists evidence across backend restarts and recovers /api/activity cleanly", async () => {
    clearSessionStore();

    const sampleEvidence = {
      evidenceId: "ATK-M5-RESTART-1",
      scenarioId: "unauthorized-recipient" as const,
      scenarioNumber: 2,
      scenarioTitle: "Unauthorized Recipient",
      mode: "protected" as const,
      verificationStage: "SOROBAN_SIMULATION_REJECTION" as const,
      attemptedAction: {
        kind: "transfer" as const,
        fnName: "transfer",
        amountXlm: 18,
        recipient: Keypair.random().publicKey(),
      },
      accountUsed: ROOK_SERVER_CONFIG.m2ReferenceSmartAccount,
      accountRole: "m2_protected_smart_account" as const,
      expectedSecurityRule: "AgentGuardPolicy (#3301 RecipientNotAllowed)",
      actualOutcome: "BLOCKED" as const,
      outcomeSummary: "Blocked by Soroban (#3301 RecipientNotAllowed) · 0 XLM Sent",
      explanation: "Persisted recovery test event.",
      localValidationError: null,
      sorobanDiagnostic: {
        contractErrorCode: 3301,
        contractErrorName: "RecipientNotAllowed",
        contractErrorFamily: "AgentGuard",
        topLevelError: "Error(Contract, #3301)",
        events: [],
      },
      transactionHash: null,
      explorerUrl: null,
      ledger: null,
      relevantPolicyConfig: null,
      timestamp: new Date().toISOString(),
      network: "testnet" as const,
    };

    recordAttackEvidence(sampleEvidence);

    // Simulate cold restart by instantiating a brand new Express app instance
    const restartedApp = createRookApp();
    const res = await request(restartedApp).get("/api/activity").expect(200);
    expect(res.body.metrics.total).toBe(1);
    expect(res.body.metrics.blocked).toBe(1);
    expect(res.body.events[0].id).toBe("ATK-M5-RESTART-1");
    expect(res.body.events[0].contractErrorCode).toBe(3301);
  });

  it("handles corrupted activity/evidence JSON files without throwing", () => {
    writeFileSync(path.join(ROOK_SERVER_CONFIG.dataDir, "activity-events.json"), "{corrupted", "utf8");
    writeFileSync(path.join(ROOK_SERVER_CONFIG.dataDir, "attack-evidence.json"), "{corrupted", "utf8");

    expect(listActivityEvents()).toEqual([]);
    expect(listAttackEvidence()).toEqual([]);
  });

  it("deduplicates duplicate signed transaction submissions cleanly without re-sending", async () => {
    clearSessionStore();

    const kp = Keypair.random();
    const acct = new Account(kp.publicKey(), "100");
    const tx = new TransactionBuilder(acct, {
      fee: "100",
      networkPassphrase: ROOK_SERVER_CONFIG.networkPassphrase,
    })
      .addOperation(
        Operation.setOptions({
          homeDomain: "rook.local",
        })
      )
      .setTimeout(30)
      .build();
    tx.sign(kp);
    const txHash = Buffer.from(tx.hash()).toString("hex");
    const signedXdr = tx.toXDR();

    // Pre-record as confirmed in store, then test duplicate submission
    const { recordActivityEvent, formatShortDate, formatFullDate } = await import(
      "../src/store/evidence-store.js"
    );
    const nowIso = new Date().toISOString();
    recordActivityEvent({
      id: `TX-${txHash.slice(0, 8)}`,
      kind: "ON-CHAIN ADMIN TX",
      status: "approved",
      statusLabel: "Confirmed",
      verificationStage: "VERIFIED_ON_CHAIN_SUCCESS",
      title: "Pause test",
      recipient: kp.publicKey(),
      amountXlm: 0,
      securityRule: "Rule 0",
      dateIso: nowIso,
      dateShort: formatShortDate(nowIso),
      dateFull: formatFullDate(nowIso),
      evidenceShort: `Tx ${txHash.slice(0, 8)}...`,
      isBlocked: false,
      explanation: "Pre-confirmed tx.",
      contractErrorCode: null,
      contractErrorName: null,
      transactionHash: txHash,
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
      ledger: 6260000,
      accountUsed: ROOK_SERVER_CONFIG.m2ReferenceSmartAccount,
    });

    const dupResult = await submitSignedTransaction({ signedXdr });
    expect(dupResult.duplicate).toBe(true);
    expect(dupResult.status).toBe("confirmed");
    expect(dupResult.txHash).toBe(txHash);
    expect(listActivityEvents().length).toBe(1);
  });

  it("surfaces Stellar RPC unavailability cleanly without falling back silently", async () => {
    const failingRpc = {
      simulateTransaction: async () => {
        throw new Error("fetch failed: simulated Soroban RPC outage");
      },
    } as any;

    await expect(
      inspectSmartAccountAgentPolicy(ROOK_SERVER_CONFIG.m2ReferenceSmartAccount, {
        rpcServer: failingRpc,
      })
    ).rejects.toThrow(/fetch failed|simulation failed/i);
  });

  it("tracks repeated attack attempts chronologically without losing earlier records", () => {
    clearSessionStore();

    for (let i = 1; i <= 3; i += 1) {
      recordAttackEvidence({
        evidenceId: `ATK-REPEAT-${i}`,
        scenarioId: "per-tx-limit",
        scenarioNumber: 4,
        scenarioTitle: "Per-Transaction Limit Violation",
        mode: "protected",
        verificationStage: "SOROBAN_SIMULATION_REJECTION",
        attemptedAction: {
          kind: "transfer",
          fnName: "transfer",
          amountXlm: 30,
          recipient: ROOK_SERVER_CONFIG.m2ReferenceSmartAccount,
        },
        accountUsed: ROOK_SERVER_CONFIG.m2ReferenceSmartAccount,
        accountRole: "m2_protected_smart_account",
        expectedSecurityRule: "AgentGuardPolicy (#3310 ExceedsPerTxLimit)",
        actualOutcome: "BLOCKED",
        outcomeSummary: "Blocked",
        explanation: `Run ${i}`,
        localValidationError: null,
        sorobanDiagnostic: {
          contractErrorCode: 3310,
          contractErrorName: "ExceedsPerTxLimit",
          contractErrorFamily: "AgentGuard",
          topLevelError: "Error(Contract, #3310)",
          events: [],
        },
        transactionHash: null,
        explorerUrl: null,
        ledger: null,
        relevantPolicyConfig: null,
        timestamp: new Date().toISOString(),
        network: "testnet",
      });
    }

    expect(listAttackEvidence().length).toBe(3);
    expect(listActivityEvents().map((e) => e.id)).toEqual([
      "ATK-REPEAT-3",
      "ATK-REPEAT-2",
      "ATK-REPEAT-1",
    ]);
  });
});
