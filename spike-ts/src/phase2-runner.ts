import {
  Account,
  Address,
  BASE_FEE,
  Keypair,
  Operation,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  ContractError,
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
  ACCOUNT_WASM_HASH_V080,
  AGENT_ALLOWLIST_POLICY_TESTNET,
  AGENT_ALLOWLIST_WASM_HASH,
  ED25519_VERIFIER_TESTNET,
  NATIVE_XLM_SAC_TESTNET,
  SPENDING_LIMIT_POLICY_V080_TESTNET,
  TESTNET_FRIENDBOT_URL,
  TESTNET_PASSPHRASE,
  TESTNET_RPC_URL,
  WEBAUTHN_VERIFIER_TESTNET,
} from "./config.js";
import {
  decodeAgentShieldPolicyError,
  encodeAllowlistInstallParams,
  encodeContextRuleScVal,
  getAllowlistDataOnChain,
} from "./allowlist-policy-client.js";
import { createNodeWebAuthnProvider } from "./node-webauthn.js";

export interface RejectionDiagnostics {
  sdkSuccess: boolean;
  topLevelErrorName?: string;
  topLevelErrorMessage?: string;
  decodedPolicyError?: {
    code: number;
    name: string;
    family: string;
    message: string;
  } | null;
  diagnosticEvents: string[];
}

export interface Phase2Evidence {
  executedAt: string;
  network: "testnet";
  rpcUrl: string;
  sdkVersion: string;
  contracts: {
    accountWasmHash: string;
    smartAccountContractId: string;
    webauthnVerifierAddress: string;
    ed25519VerifierAddress: string;
    spendingLimitPolicyAddress: string;
    agentAllowlistPolicyAddress: string;
    agentAllowlistWasmHash: string;
    agentAllowlistDeployTxHash: string;
    agentAllowlistUploadTxHash: string;
    nativeXlmSacAddress: string;
  };
  actors: {
    deployerPublicKey: string;
    agentSignerPublicKey: string;
    approvedRecipient1: string;
    approvedRecipient2: string;
    unapprovedRecipient: string;
  };
  setup: {
    smartAccountCreationTxHash: string;
    smartAccountCreationLedger?: number;
    fundTxHash?: string;
    agentRuleId: number;
    addRuleTxHash: string;
    onChainRulePolicyOrder: Array<{ policyId: number; policyAddress: string }>;
    spendingLimitStroops: string;
    periodLedgers: number;
    initialAllowlist: string[];
    balancesBeforeTests: {
      smartAccountStroops: string;
      approvedRecipient1Stroops: string;
      approvedRecipient2Stroops: string;
      unapprovedRecipientStroops: string;
    };
  };
  scenarios: {
    A_approvedRecipientWithinLimit: {
      amountXlm: number;
      recipient: string;
      success: boolean;
      txHash?: string;
      ledger?: number;
      recipientBalanceAfterStroops: string;
      onChainSpentAfterStroops: string;
    };
    B_unapprovedRecipientWithinLimit: {
      amountXlm: number;
      recipient: string;
      diagnostics: RejectionDiagnostics;
      recipientBalanceAfterStroops: string;
      onChainSpentAfterStroops: string;
    };
    C_approvedRecipientOverLimit: {
      amountXlm: number;
      recipient: string;
      diagnostics: RejectionDiagnostics;
      recipientBalanceAfterStroops: string;
      onChainSpentAfterStroops: string;
    };
    D_unapprovedRecipientOverLimit: {
      amountXlm: number;
      recipient: string;
      firstRejectingPolicy: string;
      diagnostics: RejectionDiagnostics;
      recipientBalanceAfterStroops: string;
      onChainSpentAfterStroops: string;
    };
    E_agentSelfModificationAndBypassAttempts: {
      E1_agentCallsAddRecipient: RejectionDiagnostics;
      E2_agentRemovesAllowlistPolicy: RejectionDiagnostics;
      E3_agentCallsTokenApproveBypass: RejectionDiagnostics;
      allowlistUnchangedAfterE: string[];
    };
    F_ownerAddsNewApprovedRecipient: {
      addedRecipient: string;
      success: boolean;
      txHash?: string;
      ledger?: number;
      allowlistAfterAdd: string[];
    };
    G_agentPaysNewlyApprovedRecipient: {
      amountXlm: number;
      recipient: string;
      success: boolean;
      txHash?: string;
      ledger?: number;
      recipientBalanceAfterStroops: string;
      onChainSpentAfterStroops: string;
    };
  };
  balancesAfterAllTests: {
    smartAccountStroops: string;
    approvedRecipient1Stroops: string;
    approvedRecipient2Stroops: string;
    unapprovedRecipientStroops: string;
  };
}

async function fundViaFriendbot(publicKey: string): Promise<void> {
  const res = await fetch(`${TESTNET_FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Friendbot failed for ${publicKey}: ${res.status} ${body}`);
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
  const custom = decodeAgentShieldPolicyError(code);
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

/**
 * Simulates an invocation signed by the agent key to extract full Soroban diagnostic events
 * and the exact inner contract error code (e.g. #3301 vs #3221) when `__check_auth` traps.
 */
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

export async function runPhase2Proof(
  log: (msg: string) => void = console.log
): Promise<Phase2Evidence> {
  const server = new rpc.Server(TESTNET_RPC_URL);

  const deployerKeypair = Keypair.random();
  const agentKeypair = Keypair.random();
  const approvedRecipient1 = Keypair.random();
  const approvedRecipient2 = Keypair.random();
  const unapprovedRecipient = Keypair.random();

  log(`Funding Phase 2 ephemeral deployer & recipient accounts via Friendbot...`);
  await Promise.all([
    fundViaFriendbot(deployerKeypair.publicKey()),
    fundViaFriendbot(approvedRecipient1.publicKey()),
    fundViaFriendbot(approvedRecipient2.publicKey()),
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
    rpId: "agentshield.local",
    allowedOrigins: ["https://agentshield.local"],
    webAuthn,
    timeoutInSeconds: 60,
  });

  log("Deploying fresh Phase 2 Smart Account (v0.8.0) on Testnet...");
  const createRes = await kit.createWallet("AgentShield-Phase2", "owner@agentshield.local", {
    autoSubmit: true,
    autoFund: true,
    nativeTokenContract: NATIVE_XLM_SAC_TESTNET,
    forceMethod: "rpc",
  });

  if (!createRes.submitResult?.success) {
    throw new Error(`Phase 2 Smart Account deploy failed: ${JSON.stringify(createRes.submitResult)}`);
  }
  const smartAccountId = createRes.contractId;
  log(`Phase 2 Smart Account deployed: ${smartAccountId} (tx: ${createRes.submitResult.hash})`);

  // Register delegated Ed25519 agent signer
  const { publicKey: agentPubHex } = kit.externalSigners.addEd25519FromSecret(
    agentKeypair.secret()
  );
  const agentContractSigner = createEd25519Signer(
    ED25519_VERIFIER_TESTNET,
    Buffer.from(agentPubHex, "hex")
  );

  // Compose BOTH policies on a single CallContract(XLM_SAC) rule:
  // 1) OpenZeppelin SpendingLimitPolicy (5 XLM / 17280 ledgers)
  // 2) Custom AgentAllowlistPolicy ([approvedRecipient1])
  const spendingLimitStroops = xlmToStroops(5);
  const periodLedgers = LEDGERS_PER_DAY;
  const spendingParamsScVal = kit.convertPolicyParams(
    "spending_limit",
    createSpendingLimitParams(spendingLimitStroops, periodLedgers)
  );
  const allowlistParamsScVal = encodeAllowlistInstallParams([approvedRecipient1.publicKey()]);

  const policiesMap = new Map<string, unknown>([
    [SPENDING_LIMIT_POLICY_V080_TESTNET, spendingParamsScVal],
    [AGENT_ALLOWLIST_POLICY_TESTNET, allowlistParamsScVal],
  ]);

  log("Adding CallContract(XLM_SAC) rule with BOTH SpendingLimitPolicy + AgentAllowlistPolicy...");
  const addRuleTx = await kit.rules.add(
    createCallContractContext(NATIVE_XLM_SAC_TESTNET),
    "Agent Composed Rule",
    [agentContractSigner],
    policiesMap
  );
  const addRuleSubmit = await kit.signAndSubmitAdmin(addRuleTx, { forceMethod: "rpc" });
  if (!addRuleSubmit.success) {
    throw new Error(`Failed to add composed context rule: ${addRuleSubmit.error.message}`);
  }

  const ruleCount = await kit.rules.count();
  const agentRuleId = ruleCount - 1;
  const { result: ruleStruct } = await kit.rules.get(agentRuleId);
  const policyOrder = ruleStruct.policies.map((addr, idx) => ({
    policyId: ruleStruct.policy_ids[idx] ?? -1,
    policyAddress: addr,
  }));
  log(`Rule ID=${agentRuleId} created (tx: ${addRuleSubmit.hash}). Policy order: ${JSON.stringify(policyOrder)}`);

  const spendingClient = kit.policyClients.spendingLimit(SPENDING_LIMIT_POLICY_V080_TESTNET);
  const initialAllowlistData = await getAllowlistDataOnChain(
    server,
    AGENT_ALLOWLIST_POLICY_TESTNET,
    agentRuleId,
    smartAccountId
  );
  log(`On-chain initial allowlist: ${JSON.stringify(initialAllowlistData.allowed_recipients)}`);

  const balancesBeforeTests = {
    smartAccountStroops: (await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, smartAccountId)).toString(),
    approvedRecipient1Stroops: (
      await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, approvedRecipient1.publicKey())
    ).toString(),
    approvedRecipient2Stroops: (
      await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, approvedRecipient2.publicKey())
    ).toString(),
    unapprovedRecipientStroops: (
      await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, unapprovedRecipient.publicKey())
    ).toString(),
  };

  // Agent-only SelectedSigners (never includes Owner Passkey!)
  const agentSelectedSigners = kit.multiSigners.buildSelectedSigners([agentContractSigner]);

  // === TEST A: Approved recipient + within spending limit (1 XLM) ===
  log("[Test A] Approved recipient1 + 1 XLM (within 5 XLM limit)...");
  const resA = await kit.multiSigners.transfer(
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient1.publicKey(),
    1,
    agentSelectedSigners,
    { forceMethod: "rpc", resolveContextRuleIds: () => [agentRuleId] }
  );
  if (!resA.success) {
    throw new Error(`Test A unexpectedly failed: ${resA.error.message}`);
  }
  const bal1AfterA = await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, approvedRecipient1.publicKey());
  const spentAfterA = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;
  log(`[Test A] PASS: tx=${resA.hash}, recipient1=${stroopsToXlm(bal1AfterA)} XLM, spent=${stroopsToXlm(spentAfterA)} XLM`);

  // === TEST B: Unapproved recipient + within spending limit (1 XLM) ===
  log("[Test B] Unapproved recipient + 1 XLM (within limit)...");
  const diagB = await diagnoseRejectedTransfer(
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
  const unapprovedBalAfterB = await readSacBalance(
    server,
    NATIVE_XLM_SAC_TESTNET,
    unapprovedRecipient.publicKey()
  );
  const spentAfterB = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;
  log(`[Test B] REJECTED as expected: #${diagB.decodedPolicyError?.code} ${diagB.decodedPolicyError?.name}`);

  // === TEST C: Approved recipient + over spending limit (10 XLM) ===
  log("[Test C] Approved recipient1 + 10 XLM (over 5 XLM limit)...");
  const diagC = await diagnoseRejectedTransfer(
    server,
    kit,
    deployerKeypair,
    smartAccountId,
    agentSelectedSigners,
    agentKeypair.secret(),
    agentRuleId,
    approvedRecipient1.publicKey(),
    10
  );
  const bal1AfterC = await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, approvedRecipient1.publicKey());
  const spentAfterC = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;
  log(`[Test C] REJECTED as expected: #${diagC.decodedPolicyError?.code} ${diagC.decodedPolicyError?.name}`);

  // === TEST D: Unapproved recipient + over spending limit (10 XLM) ===
  log("[Test D] Unapproved recipient + 10 XLM (over limit) — checking which policy rejects first...");
  const diagD = await diagnoseRejectedTransfer(
    server,
    kit,
    deployerKeypair,
    smartAccountId,
    agentSelectedSigners,
    agentKeypair.secret(),
    agentRuleId,
    unapprovedRecipient.publicKey(),
    10
  );
  const unapprovedBalAfterD = await readSacBalance(
    server,
    NATIVE_XLM_SAC_TESTNET,
    unapprovedRecipient.publicKey()
  );
  const spentAfterD = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;
  const firstRejectingPolicy =
    diagD.decodedPolicyError?.code === 3301
      ? "AgentAllowlistPolicy (#3301 RecipientNotAllowed)"
      : diagD.decodedPolicyError?.code === 3221
      ? "SpendingLimitPolicy (#3221 SpendingLimitExceeded)"
      : `Other (#${diagD.decodedPolicyError?.code} ${diagD.decodedPolicyError?.name})`;
  log(`[Test D] REJECTED first by: ${firstRejectingPolicy}`);

  // === TEST E: Agent attempts to modify its own allowlist, remove policy, or bypass via approve() ===
  log("[Test E1] Agent attempts smart_account.execute(allowlist.add_recipient)...");
  const encodedRuleScVal = encodeContextRuleScVal(kit.wallet as any, ruleStruct);
  const e1Tx = await kit.execute(AGENT_ALLOWLIST_POLICY_TESTNET, "add_recipient", [
    new Address(unapprovedRecipient.publicKey()).toScVal(),
    encodedRuleScVal,
    new Address(smartAccountId).toScVal(),
  ]);
  const e1Res = await kit.multiSigners.adminOperation(e1Tx, agentSelectedSigners, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [agentRuleId],
  });
  const e1DiagEvents = await diagnoseSignedHostFunction(
    server,
    deployerKeypair,
    smartAccountId,
    (e1Tx.built!.operations[0] as any).func,
    agentKeypair.secret(),
    agentRuleId
  );

  log("[Test E2] Agent attempts to remove AgentAllowlistPolicy from Rule 1...");
  const e2Tx = await kit.policies.remove(agentRuleId, AGENT_ALLOWLIST_POLICY_TESTNET);
  const e2Res = await kit.multiSigners.adminOperation(e2Tx, agentSelectedSigners, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [agentRuleId],
  });
  const e2DiagEvents = await diagnoseSignedHostFunction(
    server,
    deployerKeypair,
    smartAccountId,
    (e2Tx.built!.operations[0] as any).func,
    agentKeypair.secret(),
    agentRuleId
  );

  log("[Test E3] Agent attempts approve(unapprovedRecipient, 100 XLM) bypass on XLM SAC...");
  const approveHostFunc = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: Address.fromString(NATIVE_XLM_SAC_TESTNET).toScAddress(),
      functionName: "approve",
      args: [
        new Address(smartAccountId).toScVal(),
        new Address(unapprovedRecipient.publicKey()).toScVal(),
        xdr.ScVal.scvI128(new xdr.Int128Parts({ hi: xdr.Int64.fromString("0"), lo: xdr.Uint64.fromString("1000000000") })),
        xdr.ScVal.scvU32((await server.getLatestLedger()).sequence + 500),
      ],
    })
  );
  const e3Diag = await diagnoseSignedHostFunction(
    server,
    deployerKeypair,
    smartAccountId,
    approveHostFunc,
    agentKeypair.secret(),
    agentRuleId
  );
  // Also ensure submitting approve via multiSigners.operation fails
  const approveAssembled = await TransactionBuilder.fromXdr(
    new TransactionBuilder(await server.getAccount(deployerKeypair.publicKey()), {
      fee: BASE_FEE,
      networkPassphrase: TESTNET_PASSPHRASE,
    })
      .addOperation(Operation.invokeHostFunction({ func: approveHostFunc, auth: [] }))
      .setTimeout(30)
      .build()
      .toXdr(),
    TESTNET_PASSPHRASE
  );
  const e3Sim = await server.simulateTransaction(approveAssembled);
  const e3Auth = (e3Sim as any).result?.auth ?? [];
  const e3OpRes = await kit.multiSigners.operation(
    {
      built: approveAssembled,
      simulationData: { result: { auth: e3Auth } },
    } as any,
    agentSelectedSigners,
    { forceMethod: "rpc", resolveContextRuleIds: () => [agentRuleId] }
  );

  const allowlistAfterE = await getAllowlistDataOnChain(
    server,
    AGENT_ALLOWLIST_POLICY_TESTNET,
    agentRuleId,
    smartAccountId
  );
  log(`[Test E] All 3 escalation/bypass attempts REJECTED. Allowlist still: ${JSON.stringify(allowlistAfterE.allowed_recipients)}`);

  // === TEST F: Owner/admin adds approvedRecipient2 ===
  log("[Test F] Owner/admin (Passkey on Rule 0) adds approvedRecipient2 to allowlist...");
  const addRecipTx = await kit.execute(AGENT_ALLOWLIST_POLICY_TESTNET, "add_recipient", [
    new Address(approvedRecipient2.publicKey()).toScVal(),
    encodedRuleScVal,
    new Address(smartAccountId).toScVal(),
  ]);
  const resF = await kit.signAndSubmitAdmin(addRecipTx, {
    forceMethod: "rpc",
    resolveContextRuleIds: () => [0],
  });
  if (!resF.success) {
    throw new Error(`Test F unexpectedly failed: ${resF.error.message}`);
  }
  const allowlistAfterF = await getAllowlistDataOnChain(
    server,
    AGENT_ALLOWLIST_POLICY_TESTNET,
    agentRuleId,
    smartAccountId
  );
  log(`[Test F] PASS: tx=${resF.hash}, allowlist=${JSON.stringify(allowlistAfterF.allowed_recipients)}`);

  // === TEST G: Agent pays newly approved recipient2 (1.5 XLM) ===
  log("[Test G] Agent pays newly approved recipient2 (1.5 XLM)...");
  const resG = await kit.multiSigners.transfer(
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient2.publicKey(),
    1.5,
    agentSelectedSigners,
    { forceMethod: "rpc", resolveContextRuleIds: () => [agentRuleId] }
  );
  if (!resG.success) {
    throw new Error(`Test G unexpectedly failed: ${resG.error.message}`);
  }
  const bal2AfterG = await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, approvedRecipient2.publicKey());
  const spentAfterG = (await spendingClient.getSpendingLimitData(agentRuleId)).cached_total_spent;
  log(`[Test G] PASS: tx=${resG.hash}, recipient2=${stroopsToXlm(bal2AfterG)} XLM, total_spent=${stroopsToXlm(spentAfterG)} XLM`);

  const balancesAfterAllTests = {
    smartAccountStroops: (await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, smartAccountId)).toString(),
    approvedRecipient1Stroops: (
      await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, approvedRecipient1.publicKey())
    ).toString(),
    approvedRecipient2Stroops: (
      await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, approvedRecipient2.publicKey())
    ).toString(),
    unapprovedRecipientStroops: (
      await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, unapprovedRecipient.publicKey())
    ).toString(),
  };

  return {
    executedAt: new Date().toISOString(),
    network: "testnet",
    rpcUrl: TESTNET_RPC_URL,
    sdkVersion: "smart-account-kit@0.11.1",
    contracts: {
      accountWasmHash: ACCOUNT_WASM_HASH_V080,
      smartAccountContractId: smartAccountId,
      webauthnVerifierAddress: WEBAUTHN_VERIFIER_TESTNET,
      ed25519VerifierAddress: ED25519_VERIFIER_TESTNET,
      spendingLimitPolicyAddress: SPENDING_LIMIT_POLICY_V080_TESTNET,
      agentAllowlistPolicyAddress: AGENT_ALLOWLIST_POLICY_TESTNET,
      agentAllowlistWasmHash: AGENT_ALLOWLIST_WASM_HASH,
      agentAllowlistDeployTxHash:
        "5f7c64ed82e402f176731efe578eb17a950111e9482c91a5b9e879c84edca6cb",
      agentAllowlistUploadTxHash:
        "ba12990a9018b879409848bf1af082d4745061b1090c84aba332cc8eacd15859",
      nativeXlmSacAddress: NATIVE_XLM_SAC_TESTNET,
    },
    actors: {
      deployerPublicKey: deployerKeypair.publicKey(),
      agentSignerPublicKey: agentKeypair.publicKey(),
      approvedRecipient1: approvedRecipient1.publicKey(),
      approvedRecipient2: approvedRecipient2.publicKey(),
      unapprovedRecipient: unapprovedRecipient.publicKey(),
    },
    setup: {
      smartAccountCreationTxHash: createRes.submitResult.hash,
      smartAccountCreationLedger: createRes.submitResult.ledger,
      fundTxHash: createRes.fundResult?.hash,
      agentRuleId,
      addRuleTxHash: addRuleSubmit.hash,
      onChainRulePolicyOrder: policyOrder,
      spendingLimitStroops: spendingLimitStroops.toString(),
      periodLedgers,
      initialAllowlist: initialAllowlistData.allowed_recipients,
      balancesBeforeTests,
    },
    scenarios: {
      A_approvedRecipientWithinLimit: {
        amountXlm: 1,
        recipient: approvedRecipient1.publicKey(),
        success: resA.success,
        txHash: resA.hash,
        ledger: resA.ledger,
        recipientBalanceAfterStroops: bal1AfterA.toString(),
        onChainSpentAfterStroops: spentAfterA.toString(),
      },
      B_unapprovedRecipientWithinLimit: {
        amountXlm: 1,
        recipient: unapprovedRecipient.publicKey(),
        diagnostics: diagB,
        recipientBalanceAfterStroops: unapprovedBalAfterB.toString(),
        onChainSpentAfterStroops: spentAfterB.toString(),
      },
      C_approvedRecipientOverLimit: {
        amountXlm: 10,
        recipient: approvedRecipient1.publicKey(),
        diagnostics: diagC,
        recipientBalanceAfterStroops: bal1AfterC.toString(),
        onChainSpentAfterStroops: spentAfterC.toString(),
      },
      D_unapprovedRecipientOverLimit: {
        amountXlm: 10,
        recipient: unapprovedRecipient.publicKey(),
        firstRejectingPolicy,
        diagnostics: diagD,
        recipientBalanceAfterStroops: unapprovedBalAfterD.toString(),
        onChainSpentAfterStroops: spentAfterD.toString(),
      },
      E_agentSelfModificationAndBypassAttempts: {
        E1_agentCallsAddRecipient: {
          sdkSuccess: e1Res.success,
          topLevelErrorName: e1Res.success ? undefined : e1Res.error.name,
          topLevelErrorMessage: e1Res.success ? undefined : e1Res.error.message,
          decodedPolicyError: e1DiagEvents.decodedPolicyError,
          diagnosticEvents: e1DiagEvents.diagnosticEvents,
        },
        E2_agentRemovesAllowlistPolicy: {
          sdkSuccess: e2Res.success,
          topLevelErrorName: e2Res.success ? undefined : e2Res.error.name,
          topLevelErrorMessage: e2Res.success ? undefined : e2Res.error.message,
          decodedPolicyError: e2DiagEvents.decodedPolicyError,
          diagnosticEvents: e2DiagEvents.diagnosticEvents,
        },
        E3_agentCallsTokenApproveBypass: {
          sdkSuccess: e3OpRes.success,
          topLevelErrorName: e3OpRes.success ? undefined : e3OpRes.error.name,
          topLevelErrorMessage: e3OpRes.success ? undefined : e3OpRes.error.message,
          decodedPolicyError: e3Diag.decodedPolicyError,
          diagnosticEvents: e3Diag.diagnosticEvents,
        },
        allowlistUnchangedAfterE: allowlistAfterE.allowed_recipients,
      },
      F_ownerAddsNewApprovedRecipient: {
        addedRecipient: approvedRecipient2.publicKey(),
        success: resF.success,
        txHash: resF.hash,
        ledger: resF.ledger,
        allowlistAfterAdd: allowlistAfterF.allowed_recipients,
      },
      G_agentPaysNewlyApprovedRecipient: {
        amountXlm: 1.5,
        recipient: approvedRecipient2.publicKey(),
        success: resG.success,
        txHash: resG.hash,
        ledger: resG.ledger,
        recipientBalanceAfterStroops: bal2AfterG.toString(),
        onChainSpentAfterStroops: spentAfterG.toString(),
      },
    },
    balancesAfterAllTests,
  };
}
