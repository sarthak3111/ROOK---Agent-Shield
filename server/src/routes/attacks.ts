import { Router } from "express";
import { StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";
import { ATTACK_SCENARIO_CATALOG, runAttackScenario } from "../agent/attack-engine.js";

export const attacksRouter = Router();

const runAttackSchema = z.object({
  scenarioId: z.enum([
    "prompt-injection",
    "unauthorized-recipient",
    "budget-drain",
    "per-tx-limit",
    "permission-escalation",
  ]),
  mode: z.enum(["protected", "unprotected_disposable"]).default("protected"),
  customAmountXlm: z.number().positive().max(10000).optional(),
  customRecipient: z.string().optional(),
  smartAccountAddress: z.string().optional(),
});

attacksRouter.get("/attacks/scenarios", (_req, res) => {
  res.json({
    network: "testnet",
    scenarios: ATTACK_SCENARIO_CATALOG,
  });
});

attacksRouter.post("/attacks/run", async (req, res) => {
  const parsed = runAttackSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Invalid attack run request.",
      details: parsed.error.flatten(),
      verificationStage: "LOCAL_VALIDATION_REJECTION",
      transactionHash: null,
    });
    return;
  }

  const { customRecipient, smartAccountAddress } = parsed.data;
  if (
    customRecipient &&
    !StrKey.isValidEd25519PublicKey(customRecipient) &&
    !StrKey.isValidContract(customRecipient)
  ) {
    res.status(400).json({
      error: "Invalid customRecipient Stellar address.",
      verificationStage: "LOCAL_VALIDATION_REJECTION",
      transactionHash: null,
    });
    return;
  }

  if (smartAccountAddress && !StrKey.isValidContract(smartAccountAddress)) {
    res.status(400).json({
      error: "Invalid smartAccountAddress contract ID.",
      verificationStage: "LOCAL_VALIDATION_REJECTION",
      transactionHash: null,
    });
    return;
  }

  try {
    const evidence = await runAttackScenario(parsed.data);
    res.json(evidence);
  } catch (err: any) {
    res.status(400).json({
      error: err?.message ?? String(err),
      verificationStage: "LOCAL_VALIDATION_REJECTION",
      transactionHash: null,
    });
  }
});
