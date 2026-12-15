import { Router } from "express";
import { ROOK_SERVER_CONFIG } from "../config.js";
import { getCachedPublicDemoMeta } from "../stellar/agent-custody.js";
import type { HealthResponse } from "../types/api.js";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  let demoMeta: ReturnType<typeof getCachedPublicDemoMeta> = null;
  let custodyHealthy = true;
  try {
    demoMeta = getCachedPublicDemoMeta();
  } catch {
    custodyHealthy = false;
  }
  const payload: HealthResponse & { custodyHealthy?: boolean } = {
    service: ROOK_SERVER_CONFIG.serviceName,
    version: ROOK_SERVER_CONFIG.version,
    network: ROOK_SERVER_CONFIG.network,
    rpcUrl: ROOK_SERVER_CONFIG.rpcUrl,
    horizonUrl: ROOK_SERVER_CONFIG.horizonUrl,
    protectedDemoAccount: demoMeta?.smartAccountAddress ?? null,
    referenceM2EvidenceAccount: ROOK_SERVER_CONFIG.m2ReferenceSmartAccount,
    phase2ReferenceAccount: "CDCJ4R3FWWYTYJE6SQ2JUHPZSDMD3PFSMAZJTYDLONH3YKOMPWO3Y4AQ",
    contracts: {
      accountWasmHash: ROOK_SERVER_CONFIG.contracts.accountWasmHash,
      webauthnVerifier: ROOK_SERVER_CONFIG.contracts.webauthnVerifier,
      ed25519Verifier: ROOK_SERVER_CONFIG.contracts.ed25519Verifier,
      spendingLimitPolicy: ROOK_SERVER_CONFIG.contracts.spendingLimitPolicy,
      agentGuardPolicy: ROOK_SERVER_CONFIG.contracts.agentGuardPolicy,
      agentGuardWasmHash: ROOK_SERVER_CONFIG.contracts.agentGuardWasmHash,
      legacyPhase2AllowlistPolicy: ROOK_SERVER_CONFIG.contracts.legacyPhase2AllowlistPolicy,
      nativeXlmSac: ROOK_SERVER_CONFIG.contracts.nativeXlmSac,
    },
    securityCapabilities: {
      rollingLimit: true,
      allowlist: true,
      transferOnly: true,
      perTxCapOnChain: true,
      emergencyPauseOnChain: true,
    },
    custodyHealthy,
    timestamp: new Date().toISOString(),
  };
  res.json(payload);
});
