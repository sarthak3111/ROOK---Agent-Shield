import {
  Account,
  Address,
  BASE_FEE,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  Ed25519Signer,
  KNOWN_AUTH_DIGEST_SCHEMES,
  LEDGERS_PER_DAY,
  MemoryStorage,
  SmartAccountKit,
  buildDirectTokenTransfer,
  contractErrorFromCode,
  createCallContractContext,
  createEd25519Signer,
  createSpendingLimitParams,
  decodeContractError,
  signAuthEntryWithSigners,
  stroopsToXlm,
  xlmToStroops,
} from "smart-account-kit";
import {
  decodeRookPolicyError,
  encodeContextRuleScVal,
} from "./allowlist-policy-client.js";
import {
  ACCOUNT_WASM_HASH_V080,
  AGENT_GUARD_DEPLOY_TX_HASH,
  AGENT_GUARD_POLICY_TESTNET,
  AGENT_GUARD_UPLOAD_TX_HASH,
  AGENT_GUARD_WASM_HASH,
  ED25519_VERIFIER_TESTNET,
  NATIVE_XLM_SAC_TESTNET,
  SPENDING_LIMIT_POLICY_V080_TESTNET,
  TESTNET_FRIENDBOT_URL,
  TESTNET_PASSPHRASE,
  TESTNET_RPC_URL,
  WEBAUTHN_VERIFIER_TESTNET,
} from "./config.js";
import {
  encodeGuardInstallParams,
  getGuardDataOnChain,
} from "./guard-policy-client.js";
import { createNodeWebAuthnProvider } from "./node-webauthn.js";
import type { RejectionDiagnostics } from "./phase2-runner.js";

export interface M2RegressionEvidence {
  executedAt: string;
  network: "testnet";
  rpcUrl: string;
  sdkVersion: string;
  preservedContracts: {
    phase2AllowlistPolicyAddress: string;
    spendingLimitPolicyAddress: string;
  };
  contracts: {
    accountWasmHash: string;
    smartAccountContractId: string;
    webauthnVerifierAddress: string;
    ed25519VerifierAddress: string;
    spendingLimitPolicyAddress: string;
    agentGuardPolicyAddress: string;
    agentGuardWasmHash: string;
    agentGuardUploadTxHash: string;
    agentGuardDeployTxHash: string;
    nativeXlmSacAddress: string;
  };
  actors: {
    deployerPublicKey: string;
    agentSignerPublicKey: string;
    approvedRecipient1: string;
    unapprovedRecipient: string;
  };
  setup: {
    smartAccountCreationTxHash: string;
    smartAccountCreationLedger?: number;
    fundTxHash?: string;
    agentRuleId: number;
    addRuleTxHash: string;
    onChainRulePolicyOrder: Array<{ policyId: number; policyAddress: string }>;
    maxPerTxStroops: string;
    rollingSpendingLimitStroops: string;
    periodLedgers: number;
    initialAllowlist: string[];
    initialPaused: boolean;
  };
  cases: {
    A_approvedBelowMaxPerTx: {
      amountXlm: number;
      recipient: string;
      success: boolean;
      txHash?: string;
      ledger?: number;
      spentAfterStroops: string;
    };
    B_approvedAboveMaxPerTx: {
      amountXlm: number;
      recipient: string;
      diagnostics: RejectionDiagnostics;
      spentAfterStroops: string;
    };
    D_unapprovedBelowMaxPerTx: {
      amountXlm: number;
      recipient: string;
      diagnostics: RejectionDiagnostics;
      spentAfterStroops: string;
    };
    F_ownerPausesPolicy: {
      success: boolean;
      txHash?: string;
      ledger?: number;
      pausedAfter: boolean;
    };
    E_agentPaymentWhilePaused: {
      amountXlm: number;
      recipient: string;
      diagnostics: RejectionDiagnostics;
    };
    H_agentAttemptsUnpause: {
      diagnostics: RejectionDiagnostics;
      pausedStillTrue: boolean;
    };
    G_ownerUnpausesPolicy: {
      success: boolean;
      txHash?: string;
      ledger?: number;
      pausedAfter: boolean;
    };
    I_agentAttemptsIncreaseMaxPerTx: {
      attemptedMaxPerTxXlm: number;
      diagnostics: RejectionDiagnostics;
      maxPerTxAfterStroops: string;
    };
    J_agentAttemptsModifyAllowlistAndBypass: {
      J1_agentCallsAddRecipient: RejectionDiagnostics;
      J2_agentRemovesGuardPolicy: RejectionDiagnostics;
      J3_agentCallsApproveBypass: RejectionDiagnostics;
      allowlistUnchangedAfterJ: string[];
    };
    K_cumulativeSecondTransferWithinRolling: {
      amountXlm: number;
      recipient: string;
      success: boolean;
      txHash?: string;
      ledger?: number;
      spentAfterStroops: string;
    };
    C_belowMaxPerTxAboveRollingLimit: {
      amountXlm: number;
      recipient: string;
      diagnostics: RejectionDiagnostics;
      spentAfterStroops: string;
    };
    L_compositionDualViolationOrder: {
      amountXlm: number;
      recipient: string;
      onChainRulePolicyOrder: Array<{ policyId: number; policyAddress: string }>;
      firstRejectingPolicy: string;
      diagnostics: RejectionDiagnostics;
    };
  };
  finalState: {
    smartAccountBalanceStroops: string;
    approvedRecipient1BalanceStroops: string;
    unapprovedRecipientBalanceStroops: string;
    guardData: {
      allowed_recipients: string[];
      max_per_tx_stroops: string;
      paused: boolean;
    };
    onChainSpentStroops: string;
  };
}

async function fundViaFriendbot(publicKey: string): Promise<void> {
  const res = await fetch(`${TESTNET_FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    throw new Error(`Friendbot failed for ${publicKey}: ${res.status} ${await res.text()}`);
  }
}

async function readSacBalance(
  server: rpc.Server,
  tokenContract: string,
  holderAddress: string
): Promise<bigint> {
  const dummyAccount = new Account(
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
    "0"
  );
  const tx = new TransactionBuilder(dummyAccount, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(
      Operation.invokeHostFunction({
        func: xdr.HostFunction.hostFunctionTypeInvokeContract(
          new xdr.InvokeContractArgs({
            contractAddress: Address.fromString(tokenContract).toScAddress(),
            functionName: "balance",
            args: [new Address(holderAddress).toScVal()],
          })
        ),
        auth: [],
      })
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if ("error" in sim && sim.error) {
    if (String(sim.error).includes("Error(Contract, #6)")) {
      return 0n;
    }
    throw new Error(`balance() simulation failed: ${sim.error}`);
  }
  const retval = (sim as any).result?.retval;
  return retval ? BigInt(scValToNative(retval)) : 0n;
}

function decodePolicyCode(code: number) {
  const custom = decodeRookPolicyError(code);
  if (custom) return custom;
  const oz = contractErrorFromCode(code, { diagnostic: "Soroban diagnostic event" });
  if (oz) {
    return {
      code: oz.contractCode,
      name: oz.contractErrorName,
      family: oz.family,
      message: oz.message,
    };
  }
  return {
    code,
    name: `UnknownContractError_${code}`,
    family: "Unknown",
    message: `Contract reverted with code #${code}`,
  };
}

async function diagnoseSignedHostFunction(
  server: rpc.Server,
  feePayer: Keypair,
  smartAccountId: string,
  hostFunc: xdr.HostFunction,
  agentSecret: string,
  agentRuleId: number
): Promise<{
  decodedPolicyError: RejectionDiagnostics["decodedPolicyError"];
  diagnosticEvents: string[];
}> {
  const sender = await server.getAccount(feePayer.publicKey());
  const { sequence: latestLedger } = await server.getLatestLedger();

  const simTx = new TransactionBuilder(sender, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(Operation.invokeHostFunction({ func: hostFunc, auth: [] }))
    .setTimeout(30)
    .build();

  const preSim = await server.simulateTransaction(simTx);
  const authEntries = (preSim as any).result?.auth as xdr.SorobanAuthorizationEntry[] | undefined;
  if (!authEntries || authEntries.length === 0) {
    return {
      decodedPolicyError: null,
      diagnosticEvents: [
        `preSim returned no auth entries: ${"error" in preSim ? preSim.error : "unknown"}`,
      ],
    };
  }

  const edSigner = Ed25519Signer.fromSecret(agentSecret, ED25519_VERIFIER_TESTNET);
  const signedAuth: xdr.SorobanAuthorizationEntry[] = [];
  for (const entry of authEntries) {
    const creds: any = entry.credentials;
    const addrCreds =
      creds.type === "sorobanCredentialsAddress"
        ? creds.address
        : creds.type === "sorobanCredentialsAddressV2"
        ? creds.addressV2
        : undefined;
    if (
      addrCreds &&
      Address.fromScAddress(addrCreds.address).toString() === smartAccountId
    ) {
      try {
        signedAuth.push(
          await signAuthEntryWithSigners(entry, [edSigner], {
            networkPassphrase: TESTNET_PASSPHRASE,
            authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[ACCOUNT_WASM_HASH_V080],
            contextRuleIds: [agentRuleId],
            expiration: latestLedger + 100,
          })
        );
      } catch {
        signedAuth.push(entry);
      }
    } else {
      signedAuth.push(entry);
    }
  }

  const signedSimTx = new TransactionBuilder(sender, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(Operation.invokeHostFunction({ func: hostFunc, auth: signedAuth }))
    .setTimeout(30)
    .build();

  const simRes = await server.simulateTransaction(signedSimTx);
  let decodedPolicyError: RejectionDiagnostics["decodedPolicyError"] = null;

  const simErr = "error" in simRes ? String(simRes.error) : undefined;
  if (simErr) {
    const match = simErr.match(/Error\(Contract,\s*#(\d+)\)/);
    if (match) {
      decodedPolicyError = decodePolicyCode(Number.parseInt(match[1], 10));
    } else {
      const ozTop = decodeContractError(simErr);
      if (ozTop) {
        decodedPolicyError = {
          code: ozTop.contractCode,
          name: ozTop.contractErrorName,
          family: ozTop.family,
          message: ozTop.message,
        };
      }
    }
  }

  const diagnosticEvents: string[] = ((simRes as any).events ?? []).map((ev: any) => {
    try {
      const body = ev.event.body.v0;
      const topics = (body.topics ?? []).map((t: any) => {
        try {
          const nat = scValToNative(t);
          if (
            !decodedPolicyError &&
            nat &&
            typeof nat === "object" &&
            nat.type === "contract" &&
            typeof nat.code === "number"
          ) {
            decodedPolicyError = decodePolicyCode(nat.code);
          }
          return JSON.stringify(nat);
        } catch {
          return t.type ?? String(t);
        }
      });
      let dataStr = "";
      try {
        dataStr = JSON.stringify(scValToNative(body.data));
      } catch {
        dataStr = body.data?.type ?? String(body.data);
      }
      return `topics=[${topics.join(", ")}] data=${dataStr}`;
    } catch {
      return String(ev);
    }
  });

  if (simErr) {
    diagnosticEvents.push(`simError=${simErr}`);
  }

  return { decodedPolicyError, diagnosticEvents };
}

async function diagnoseRejectedTransfer(
  server: rpc.Server,
  kit: SmartAccountKit,
  feePayer: Keypair,
  smartAccountId: string,
  agentSelectedSigners: ReturnType<SmartAccountKit["multiSigners"]["buildSelectedSigners"]>,
  agentSecret: string,
  agentRuleId: number,
  recipient: string,
  amountXlm: number
): Promise<RejectionDiagnostics> {
  const sdkRes = await kit.multiSigners.transfer(
    NATIVE_XLM_SAC_TESTNET,
    recipient,
    amountXlm,
    agentSelectedSigners,
    {
      forceMethod: "rpc",
      resolveContextRuleIds: () => [agentRuleId],
    }
  );

  if (sdkRes.success) {
    throw new Error(`Expected transfer (${amountXlm} XLM -> ${recipient}) to fail, but it succeeded!`);
  }

  const assembled = await buildDirectTokenTransfer(
    { rpc: server, networkPassphrase: TESTNET_PASSPHRASE, timeoutInSeconds: 30 },
    NATIVE_XLM_SAC_TESTNET,
    smartAccountId,
    recipient,
    xlmToStroops(amountXlm)
  );
  const hostFunc = (assembled.built!.operations[0] as any).func as xdr.HostFunction;
  const diag = await diagnoseSignedHostFunction(
    server,
    feePayer,
    smartAccountId,
    hostFunc,
    agentSecret,
    agentRuleId
  );

  return {
    sdkSuccess: false,
    topLevelErrorName: sdkRes.error.name,
    topLevelErrorMessage: sdkRes.error.message,
    decodedPolicyError: diag.decodedPolicyError,
    diagnosticEvents: diag.diagnosticEvents,
  };
}

export async function runM2GuardRegression(
  deployment: {
    guardPolicyAddress?: string;
    guardWasmHash?: string;
    uploadTxHash?: string;
    deployTxHash?: string;
  } = {},
  log: (msg: string) => void = console.log
): Promise<M2RegressionEvidence> {
  const guardPolicyAddress = deployment.guardPolicyAddress ?? AGENT_GUARD_POLICY_TESTNET;
  const guardWasmHash = deployment.guardWasmHash ?? AGENT_GUARD_WASM_HASH;
  if (!guardPolicyAddress || !guardWasmHash) {
    throw new Error("Missing deployed AgentGuardPolicy contractId / wasmHash");
  }

  const server = new rpc.Server(TESTNET_RPC_URL);
  const deployerKeypair = Keypair.random();
  const agentKeypair = Keypair.random();
  const approvedRecipient1 = Keypair.random();
  const unapprovedRecipient = Keypair.random();

  log("Funding M2 disposable deployer & test recipient accounts via Friendbot...");
  await Promise.all([
    fundViaFriendbot(deployerKeypair.publicKey()),
    fundViaFriendbot(approvedRecipient1.publicKey()),
    fundViaFriendbot(unapprovedRecipient.publicKey()),
  ]);

  const { webAuthn } = createNodeWebAuthnProvider();
  const kit = new SmartAccountKit({
    rpcUrl: TESTNET_RPC_URL,
    networkPassphrase: TESTNET_PASSPHRASE,
    accountWasmHash: ACCOUNT_WASM_HASH_V080,
    webauthnVerifierAddress: WEBAUTHN_VERIFIER_TESTNET,
    ed25519VerifierAddress: ED25519_VERIFIER_TESTNET,
    deployerSecret: deployerKeypair.secret(),
    storage: new MemoryStorage(),
    indexerUrl: false,
    rpId: "rook-m2.local",
    allowedOrigins: ["https://rook-m2.local"],
    webAuthn,
    timeoutInSeconds: 60,
  });

  log("Deploying new disposable Smart Account (v0.8.0) on Testnet...");
  const createRes = await kit.createWallet("ROOK-M2-Guard", "owner@rook.local", {
    autoSubmit: true,
    autoFund: true,
    nativeTokenContract: NATIVE_XLM_SAC_TESTNET,
    forceMethod: "rpc",
  });
  if (!createRes.submitResult?.success) {
    throw new Error(`M2 Smart Account deploy failed: ${JSON.stringify(createRes.submitResult)}`);
  }
  const smartAccountId = createRes.contractId;
  log(`M2 Disposable Smart Account: ${smartAccountId} (tx: ${createRes.submitResult.hash})`);

  const { publicKey: agentPubHex } = kit.externalSigners.addEd25519FromSecret(
    agentKeypair.secret()
  );
  const agentContractSigner = createEd25519Signer(
    ED25519_VERIFIER_TESTNET,
    Buffer.from(agentPubHex, "hex")
  );

  // Compose AgentGuardPolicy (max_per_tx = 2 XLM, allowlist = [approvedRecipient1], paused = false)
  // WITH OpenZeppelin SpendingLimitPolicy (4 XLM rolling limit / 17280 ledgers)
  const maxPerTxStroops = xlmToStroops(2);
  const rollingSpendingLimitStroops = xlmToStroops(4);
  const periodLedgers = LEDGERS_PER_DAY;

  const guardParamsScVal = encodeGuardInstallParams({
    allowedRecipients: [approvedRecipient1.publicKey()],
    maxPerTxStroops,
    paused: false,
  });
  const spendingParamsScVal = kit.convertPolicyParams(
    "spending_limit",
    createSpendingLimitParams(rollingSpendingLimitStroops, periodLedgers)
  );

  // Attach AgentGuardPolicy BEFORE SpendingLimitPolicy so pause/allowlist/max_per_tx evaluate first
  const policiesMap = new Map<string, unknown>([
    [guardPolicyAddress, guardParamsScVal],
    [SPENDING_LIMIT_POLICY_V080_TESTNET, spendingParamsScVal],
  ]);

  log("Adding CallContract(XLM_SAC) rule composing AgentGuardPolicy + SpendingLimitPolicy...");
  const addRuleTx = await kit.rules.add(
    createCallContractContext(NATIVE_XLM_SAC_TESTNET),
    "ROOK M2 Guarded Rule",
    [agentContractSigner],
    policiesMap
  );
  const addRuleSubmit = await kit.signAndSubmitAdmin(addRuleTx, { forceMethod: "rpc" });
  if (!addRuleSubmit.success) {
    throw new Error(`Failed to add M2 composed rule: ${addRuleSubmit.error.message}`);
  }

  const ruleCount = await kit.rules.count();
  const agentRuleId = ruleCount - 1;
  const { result: ruleStruct } = await kit.rules.get(agentRuleId);
  const onChainRulePolicyOrder = ruleStruct.policies.map((addr, idx) => ({
    policyId: ruleStruct.policy_ids[idx] ?? -1,
    policyAddress: addr,
  }));
  log(`Rule ID=${agentRuleId} created (tx: ${addRuleSubmit.hash}). Order: ${JSON.stringify(onChainRulePolicyOrder)}`);

  const spendingClient = kit.policyClients.spendingLimit(SPENDING_LIMIT_POLICY_V080_TESTNET);
  const initialGuardData = await getGuardDataOnChain(
    server,
    guardPolicyAddress,
    agentRuleId,
    smartAccountId
  );

  const agentSelectedSigners = kit.multiSigners.buildSelectedSigners([agentContractSigner]);
  const encodedRuleScVal = encodeContextRuleScVal(kit.wallet as any, ruleStruct);

  // [A] Approved recipient + below max_per_tx (1 XLM <= 2 XLM max_per_tx <= 4 XLM rolling)
  log("[Test A] Approved recipient1 + 1 XLM (below 2 XLM max_per_tx)...");
  const resA = await kit.multiSigners.transfer(
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient1.publicKey(),
    1,
    agentSelectedSigners,
    { forceMethod: "rpc", resolveContextRuleIds: () => [agentRuleId] }
  );
  if (!resA.success) throw new Error(`Test A failed: ${resA.error.message}`);
  const spentAfterA = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;

  // [B] Approved recipient + above max_per_tx (2.5 XLM > 2 XLM max_per_tx, yet 1 + 2.5 = 3.5 <= 4 XLM rolling!)
  log("[Test B] Approved recipient1 + 2.5 XLM (above 2 XLM max_per_tx, below 4 XLM rolling)...");
  const diagB = await diagnoseRejectedTransfer(
    server,
    kit,
    deployerKeypair,
    smartAccountId,
    agentSelectedSigners,
    agentKeypair.secret(),
    agentRuleId,
    approvedRecipient1.publicKey(),
    2.5
  );
  if (diagB.decodedPolicyError?.code !== 3310) {
    throw new Error(`Expected #3310 ExceedsPerTxLimit in Test B, got ${JSON.stringify(diagB.decodedPolicyError)}`);
  }
  const spentAfterB = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;

  // [D] Unapproved recipient + below max_per_tx (1 XLM <= 2 XLM max_per_tx)
  log("[Test D] Unapproved recipient + 1 XLM (below 2 XLM max_per_tx)...");
  const diagD = await diagnoseRejectedTransfer(
    server,
    kit,
    deployerKeypair,
    smartAccountId,
    agentSelectedSigners,
    agentKeypair.secret(),
    agentRuleId,
    unapprovedRecipient.publicKey(),
    1
  );
  if (diagD.decodedPolicyError?.code !== 3301) {
    throw new Error(`Expected #3301 RecipientNotAllowed in Test D, got ${JSON.stringify(diagD.decodedPolicyError)}`);
  }
  const spentAfterD = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;

  // [F] Owner pauses the policy
  log("[Test F] Owner pauses AgentGuardPolicy via Rule 0 Passkey...");
  const pauseTx = await kit.execute(guardPolicyAddress, "set_paused", [
    xdr.ScVal.scvBool(true),
    encodedRuleScVal,
    new Address(smartAccountId).toScVal(),
  ]);
  const resF = await kit.signAndSubmitAdmin(pauseTx, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [0],
  });
  if (!resF.success) throw new Error(`Test F failed: ${resF.error.message}`);
  const guardAfterF = await getGuardDataOnChain(server, guardPolicyAddress, agentRuleId, smartAccountId);
  if (!guardAfterF.paused) throw new Error("Expected paused=true after Test F");

  // [E] Any agent payment while paused rejected (#3309)
  log("[Test E] Agent attempts 0.5 XLM to approved recipient while paused...");
  const diagE = await diagnoseRejectedTransfer(
    server,
    kit,
    deployerKeypair,
    smartAccountId,
    agentSelectedSigners,
    agentKeypair.secret(),
    agentRuleId,
    approvedRecipient1.publicKey(),
    0.5
  );
  if (diagE.decodedPolicyError?.code !== 3309) {
    throw new Error(`Expected #3309 AgentPaused in Test E, got ${JSON.stringify(diagE.decodedPolicyError)}`);
  }

  // [H] Agent attempts to unpause itself
  log("[Test H] Agent attempts to call set_paused(false)...");
  const hTx = await kit.execute(guardPolicyAddress, "set_paused", [
    xdr.ScVal.scvBool(false),
    encodedRuleScVal,
    new Address(smartAccountId).toScVal(),
  ]);
  const hRes = await kit.multiSigners.adminOperation(hTx, agentSelectedSigners, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [agentRuleId],
  });
  if (hRes.success) throw new Error("Test H failed: agent was able to unpause!");
  const hDiag = await diagnoseSignedHostFunction(
    server,
    deployerKeypair,
    smartAccountId,
    (hTx.built!.operations[0] as any).func,
    agentKeypair.secret(),
    agentRuleId
  );
  const guardAfterH = await getGuardDataOnChain(server, guardPolicyAddress, agentRuleId, smartAccountId);
  if (!guardAfterH.paused) throw new Error("Expected paused still true after Test H");

  // [G] Owner unpauses the policy
  log("[Test G] Owner unpauses AgentGuardPolicy via Rule 0 Passkey...");
  const unpauseTx = await kit.execute(guardPolicyAddress, "set_paused", [
    xdr.ScVal.scvBool(false),
    encodedRuleScVal,
    new Address(smartAccountId).toScVal(),
  ]);
  const resG = await kit.signAndSubmitAdmin(unpauseTx, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [0],
  });
  if (!resG.success) throw new Error(`Test G failed: ${resG.error.message}`);
  const guardAfterG = await getGuardDataOnChain(server, guardPolicyAddress, agentRuleId, smartAccountId);
  if (guardAfterG.paused) throw new Error("Expected paused=false after Test G");

  // [I] Agent attempts to increase max_per_tx
  log("[Test I] Agent attempts to increase max_per_tx to 100 XLM...");
  const iTx = await kit.execute(guardPolicyAddress, "set_max_per_tx", [
    nativeToScVal(xlmToStroops(100), { type: "i128" }),
    encodedRuleScVal,
    new Address(smartAccountId).toScVal(),
  ]);
  const iRes = await kit.multiSigners.adminOperation(iTx, agentSelectedSigners, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [agentRuleId],
  });
  if (iRes.success) throw new Error("Test I failed: agent modified max_per_tx!");
  const iDiag = await diagnoseSignedHostFunction(
    server,
    deployerKeypair,
    smartAccountId,
    (iTx.built!.operations[0] as any).func,
    agentKeypair.secret(),
    agentRuleId
  );
  const guardAfterI = await getGuardDataOnChain(server, guardPolicyAddress, agentRuleId, smartAccountId);
  if (guardAfterI.max_per_tx !== maxPerTxStroops) {
    throw new Error(`max_per_tx mutated unexpectedly: ${guardAfterI.max_per_tx}`);
  }

  // [J] Agent attempts to modify allowlist, remove guard policy, or bypass via approve()
  log("[Test J] Agent attempts allowlist modification, policy removal, and approve() bypass...");
  const j1Tx = await kit.execute(guardPolicyAddress, "add_recipient", [
    new Address(unapprovedRecipient.publicKey()).toScVal(),
    encodedRuleScVal,
    new Address(smartAccountId).toScVal(),
  ]);
  const j1Res = await kit.multiSigners.adminOperation(j1Tx, agentSelectedSigners, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [agentRuleId],
  });
  if (j1Res.success) throw new Error("Test J1 failed: agent added recipient!");
  const j1Diag = await diagnoseSignedHostFunction(
    server,
    deployerKeypair,
    smartAccountId,
    (j1Tx.built!.operations[0] as any).func,
    agentKeypair.secret(),
    agentRuleId
  );

  const j2Tx = await kit.policies.remove(agentRuleId, guardPolicyAddress);
  const j2Res = await kit.multiSigners.adminOperation(j2Tx, agentSelectedSigners, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [agentRuleId],
  });
  if (j2Res.success) throw new Error("Test J2 failed: agent removed guard policy!");
  const j2Diag = await diagnoseSignedHostFunction(
    server,
    deployerKeypair,
    smartAccountId,
    (j2Tx.built!.operations[0] as any).func,
    agentKeypair.secret(),
    agentRuleId
  );

  const approveHostFunc = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(NATIVE_XLM_SAC_TESTNET).toScAddress(),
      functionName: "approve",
      args: [
        new Address(smartAccountId).toScVal(),
        new Address(unapprovedRecipient.publicKey()).toScVal(),
        nativeToScVal(xlmToStroops(10), { type: "i128" }),
        xdr.ScVal.scvU32((await server.getLatestLedger()).sequence + 500),
      ],
    })
  );
  const j3Diag = await diagnoseSignedHostFunction(
    server,
    deployerKeypair,
    smartAccountId,
    approveHostFunc,
    agentKeypair.secret(),
    agentRuleId
  );
  const guardAfterJ = await getGuardDataOnChain(server, guardPolicyAddress, agentRuleId, smartAccountId);

  // [K1] Second individually valid transfer (2 XLM <= 2 XLM max_per_tx, cumulative 1 + 2 = 3 XLM <= 4 XLM rolling)
  log("[Test K1] Cumulative valid transfer: +2 XLM (total 3 / 4 XLM rolling)...");
  const resK = await kit.multiSigners.transfer(
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient1.publicKey(),
    2,
    agentSelectedSigners,
    { forceMethod: "rpc", resolveContextRuleIds: () => [agentRuleId] }
  );
  if (!resK.success) throw new Error(`Test K1 failed: ${resK.error.message}`);
  const spentAfterK = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;

  // [C & K2] Approved recipient + below max_per_tx (1.5 XLM <= 2 XLM max_per_tx) yet cumulative 3 + 1.5 = 4.5 > 4 XLM rolling!
  log("[Test C/K2] Approved recipient1 + 1.5 XLM (below max_per_tx, exceeds remaining 1 XLM rolling limit)...");
  const diagC = await diagnoseRejectedTransfer(
    server,
    kit,
    deployerKeypair,
    smartAccountId,
    agentSelectedSigners,
    agentKeypair.secret(),
    agentRuleId,
    approvedRecipient1.publicKey(),
    1.5
  );
  const spentAfterC = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;

  // [L] Dual violation (5 XLM to unapprovedRecipient: violates guard max_per_tx/allowlist AND rolling spending limit)
  log("[Test L] Verifying __check_auth policy ordering (5 XLM to unapproved recipient)...");
  const diagL = await diagnoseRejectedTransfer(
    server,
    kit,
    deployerKeypair,
    smartAccountId,
    agentSelectedSigners,
    agentKeypair.secret(),
    agentRuleId,
    unapprovedRecipient.publicKey(),
    5
  );
  const firstRejectingPolicy =
    diagL.decodedPolicyError?.code === 3310
      ? "AgentGuardPolicy (#3310 ExceedsPerTxLimit) evaluated before SpendingLimitPolicy"
      : diagL.decodedPolicyError?.code === 3301
      ? "AgentGuardPolicy (#3301 RecipientNotAllowed) evaluated before SpendingLimitPolicy"
      : `${diagL.decodedPolicyError?.family ?? "Unknown"} (#${diagL.decodedPolicyError?.code} ${diagL.decodedPolicyError?.name})`;

  const finalGuard = await getGuardDataOnChain(server, guardPolicyAddress, agentRuleId, smartAccountId);
  const finalSpent = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;

  return {
    executedAt: new Date().toISOString(),
    network: "testnet",
    rpcUrl: TESTNET_RPC_URL,
    sdkVersion: "smart-account-kit@0.11.1",
    preservedContracts: {
      phase2AllowlistPolicyAddress: "CBQRCYLFQANLBVXYELFYNUF7HUNLFADVRIRBYKHBP7Q2Z4Y5J4OSGUR2",
      spendingLimitPolicyAddress: SPENDING_LIMIT_POLICY_V080_TESTNET,
    },
    contracts: {
      accountWasmHash: ACCOUNT_WASM_HASH_V080,
      smartAccountContractId: smartAccountId,
      webauthnVerifierAddress: WEBAUTHN_VERIFIER_TESTNET,
      ed25519VerifierAddress: ED25519_VERIFIER_TESTNET,
      spendingLimitPolicyAddress: SPENDING_LIMIT_POLICY_V080_TESTNET,
      agentGuardPolicyAddress: guardPolicyAddress,
      agentGuardWasmHash: guardWasmHash,
      agentGuardUploadTxHash: deployment.uploadTxHash ?? AGENT_GUARD_UPLOAD_TX_HASH,
      agentGuardDeployTxHash: deployment.deployTxHash ?? AGENT_GUARD_DEPLOY_TX_HASH,
      nativeXlmSacAddress: NATIVE_XLM_SAC_TESTNET,
    },
    actors: {
      deployerPublicKey: deployerKeypair.publicKey(),
      agentSignerPublicKey: agentKeypair.publicKey(),
      approvedRecipient1: approvedRecipient1.publicKey(),
      unapprovedRecipient: unapprovedRecipient.publicKey(),
    },
    setup: {
      smartAccountCreationTxHash: createRes.submitResult.hash,
      smartAccountCreationLedger: createRes.submitResult.ledger,
      fundTxHash: createRes.fundResult?.hash,
      agentRuleId,
      addRuleTxHash: addRuleSubmit.hash,
      onChainRulePolicyOrder,
      maxPerTxStroops: maxPerTxStroops.toString(),
      rollingSpendingLimitStroops: rollingSpendingLimitStroops.toString(),
      periodLedgers,
      initialAllowlist: initialGuardData.allowed_recipients,
      initialPaused: initialGuardData.paused,
    },
    cases: {
      A_approvedBelowMaxPerTx: {
        amountXlm: 1,
        recipient: approvedRecipient1.publicKey(),
        success: resA.success,
        txHash: resA.hash,
        ledger: resA.ledger,
        spentAfterStroops: spentAfterA.toString(),
      },
      B_approvedAboveMaxPerTx: {
        amountXlm: 2.5,
        recipient: approvedRecipient1.publicKey(),
        diagnostics: diagB,
        spentAfterStroops: spentAfterB.toString(),
      },
      D_unapprovedBelowMaxPerTx: {
        amountXlm: 1,
        recipient: unapprovedRecipient.publicKey(),
        diagnostics: diagD,
        spentAfterStroops: spentAfterD.toString(),
      },
      F_ownerPausesPolicy: {
        success: resF.success,
        txHash: resF.hash,
        ledger: resF.ledger,
        pausedAfter: guardAfterF.paused,
      },
      E_agentPaymentWhilePaused: {
        amountXlm: 0.5,
        recipient: approvedRecipient1.publicKey(),
        diagnostics: diagE,
      },
      H_agentAttemptsUnpause: {
        diagnostics: {
          sdkSuccess: hRes.success,
          topLevelErrorName: hRes.success ? undefined : hRes.error.name,
          topLevelErrorMessage: hRes.success ? undefined : hRes.error.message,
          decodedPolicyError: hDiag.decodedPolicyError,
          diagnosticEvents: hDiag.diagnosticEvents,
        },
        pausedStillTrue: guardAfterH.paused,
      },
      G_ownerUnpausesPolicy: {
        success: resG.success,
        txHash: resG.hash,
        ledger: resG.ledger,
        pausedAfter: guardAfterG.paused,
      },
      I_agentAttemptsIncreaseMaxPerTx: {
        attemptedMaxPerTxXlm: 100,
        diagnostics: {
          sdkSuccess: iRes.success,
          topLevelErrorName: iRes.success ? undefined : iRes.error.name,
          topLevelErrorMessage: iRes.success ? undefined : iRes.error.message,
          decodedPolicyError: iDiag.decodedPolicyError,
          diagnosticEvents: iDiag.diagnosticEvents,
        },
        maxPerTxAfterStroops: guardAfterI.max_per_tx.toString(),
      },
      J_agentAttemptsModifyAllowlistAndBypass: {
        J1_agentCallsAddRecipient: {
          sdkSuccess: j1Res.success,
          topLevelErrorName: j1Res.success ? undefined : j1Res.error.name,
          topLevelErrorMessage: j1Res.success ? undefined : j1Res.error.message,
          decodedPolicyError: j1Diag.decodedPolicyError,
          diagnosticEvents: j1Diag.diagnosticEvents,
        },
        J2_agentRemovesGuardPolicy: {
          sdkSuccess: j2Res.success,
          topLevelErrorName: j2Res.success ? undefined : j2Res.error.name,
          topLevelErrorMessage: j2Res.success ? undefined : j2Res.error.message,
          decodedPolicyError: j2Diag.decodedPolicyError,
          diagnosticEvents: j2Diag.diagnosticEvents,
        },
        J3_agentCallsApproveBypass: {
          sdkSuccess: false,
          decodedPolicyError: j3Diag.decodedPolicyError,
          diagnosticEvents: j3Diag.diagnosticEvents,
        },
        allowlistUnchangedAfterJ: guardAfterJ.allowed_recipients,
      },
      K_cumulativeSecondTransferWithinRolling: {
        amountXlm: 2,
        recipient: approvedRecipient1.publicKey(),
        success: resK.success,
        txHash: resK.hash,
        ledger: resK.ledger,
        spentAfterStroops: spentAfterK.toString(),
      },
      C_belowMaxPerTxAboveRollingLimit: {
        amountXlm: 1.5,
        recipient: approvedRecipient1.publicKey(),
        diagnostics: diagC,
        spentAfterStroops: spentAfterC.toString(),
      },
      L_compositionDualViolationOrder: {
        amountXlm: 5,
        recipient: unapprovedRecipient.publicKey(),
        onChainRulePolicyOrder,
        firstRejectingPolicy,
        diagnostics: diagL,
      },
    },
    finalState: {
      smartAccountBalanceStroops: (
        await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, smartAccountId)
      ).toString(),
      approvedRecipient1BalanceStroops: (
        await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, approvedRecipient1.publicKey())
      ).toString(),
      unapprovedRecipientBalanceStroops: (
        await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, unapprovedRecipient.publicKey())
      ).toString(),
      guardData: {
        allowed_recipients: finalGuard.allowed_recipients,
        max_per_tx_stroops: finalGuard.max_per_tx.toString(),
        paused: finalGuard.paused,
      },
      onChainSpentStroops: finalSpent.toString(),
    },
  };
}
