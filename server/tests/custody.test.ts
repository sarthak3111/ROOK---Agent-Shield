import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it } from "vitest";
import {
  RuntimeCustodyError,
  loadPersistedRuntimeForAudit,
} from "../src/stellar/agent-custody.js";

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "rook-custody-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("ROOK Task B: Delegated agent custody fail-safe validation", () => {
  it("returns null when runtime custody file does not exist", () => {
    const dir = createTempDir();
    const res = loadPersistedRuntimeForAudit(path.join(dir, "missing-runtime.json"));
    expect(res).toBeNull();
  });

  it("fails safely on corrupted JSON without overwriting or leaking keys", () => {
    const dir = createTempDir();
    const file = path.join(dir, "demo-runtime.json");
    writeFileSync(file, "{ corrupted json", "utf8");

    expect(() => loadPersistedRuntimeForAudit(file)).toThrowError(RuntimeCustodyError);
    expect(() => loadPersistedRuntimeForAudit(file)).toThrow(/failing safely without overwriting/i);
  });

  it("rejects malformed smart account or secret StrKey format", () => {
    const dir = createTempDir();
    const file = path.join(dir, "demo-runtime.json");
    const kp = Keypair.random();
    writeFileSync(
      file,
      JSON.stringify({
        smartAccountAddress: "G_NOT_A_CONTRACT",
        agentRuleId: 1,
        agentSignerPublicKey: kp.publicKey(),
        agentSignerSecret: kp.secret(),
        approvedRecipients: [],
        unapprovedTargetAddress: Keypair.random().publicKey(),
        createdAt: new Date().toISOString(),
      }),
      "utf8"
    );

    expect(() => loadPersistedRuntimeForAudit(file)).toThrowError(RuntimeCustodyError);
    expect(() => loadPersistedRuntimeForAudit(file)).toThrow(/smartAccountAddress/i);
  });

  it("rejects mismatched delegated agent secret vs public key without echoing the secret", () => {
    const dir = createTempDir();
    const file = path.join(dir, "demo-runtime.json");
    const kp1 = Keypair.random();
    const kp2 = Keypair.random();
    const badPayload = {
      smartAccountAddress: "CAPISBAUQH26BBIUDDMO35IPRVNL3DD7ZIP2A33EBQVTULTC2HS75NU5",
      agentRuleId: 1,
      agentSignerPublicKey: kp1.publicKey(),
      agentSignerSecret: kp2.secret(),
      approvedRecipients: [{ address: Keypair.random().publicKey(), label: "Merchant" }],
      unapprovedTargetAddress: Keypair.random().publicKey(),
      createdAt: new Date().toISOString(),
    };
    writeFileSync(file, JSON.stringify(badPayload), "utf8");

    try {
      loadPersistedRuntimeForAudit(file);
      throw new Error("Expected RuntimeCustodyError");
    } catch (err) {
      expect(err).toBeInstanceOf(RuntimeCustodyError);
      const msg = (err as Error).message;
      expect(msg).toMatch(/does not match public key/i);
      expect(msg).not.toContain(kp2.secret());
    }
  });

  it("rejects invalid negative agentRuleId and strips secrets when valid", () => {
    const dir = createTempDir();
    const file = path.join(dir, "demo-runtime.json");
    const kp = Keypair.random();
    const recipient = Keypair.random().publicKey();
    const unapproved = Keypair.random().publicKey();

    writeFileSync(
      file,
      JSON.stringify({
        smartAccountAddress: "CAPISBAUQH26BBIUDDMO35IPRVNL3DD7ZIP2A33EBQVTULTC2HS75NU5",
        agentRuleId: -1,
        agentSignerPublicKey: kp.publicKey(),
        agentSignerSecret: kp.secret(),
        approvedRecipients: [{ address: recipient, label: "Cloud" }],
        unapprovedTargetAddress: unapproved,
        createdAt: new Date().toISOString(),
      }),
      "utf8"
    );

    expect(() => loadPersistedRuntimeForAudit(file)).toThrowError(RuntimeCustodyError);

    writeFileSync(
      file,
      JSON.stringify({
        smartAccountAddress: "CAPISBAUQH26BBIUDDMO35IPRVNL3DD7ZIP2A33EBQVTULTC2HS75NU5",
        agentRuleId: 1,
        agentSignerPublicKey: kp.publicKey(),
        agentSignerSecret: kp.secret(),
        approvedRecipients: [{ address: recipient, label: "Cloud" }],
        unapprovedTargetAddress: unapproved,
        createdAt: new Date().toISOString(),
      }),
      "utf8"
    );

    const sanitized = loadPersistedRuntimeForAudit(file);
    expect(sanitized).not.toBeNull();
    expect(JSON.stringify(sanitized)).not.toContain(kp.secret());
    expect(sanitized?.agentSignerPublicKey).toBe(kp.publicKey());
  });
});
