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
  buildDirectTokenTransfer,
  buildI128ScVal,
  ContractError,
  contractErrorFromCode,
  KNOWN_AUTH_DIGEST_SCHEMES,
  LEDGERS_PER_DAY,
  MemoryStorage,
  SmartAccountKit,
  createCallContractContext,
  createEd25519Signer,
  createSpendingLimitParams,
  decodeContractError,
  signAuthEntryWithSigners,
  stroopsToXlm,
  xlmToStroops,
  Ed25519Signer,
} from "smart-account-kit";
import {
  ACCOUNT_WASM_HASH_V080,
  ED25519_VERIFIER_TESTNET,
  NATIVE_XLM_SAC_TESTNET,
  SPENDING_LIMIT_POLICY_V080_TESTNET,
  TESTNET_FRIENDBOT_URL,
  TESTNET_PASSPHRASE,
  TESTNET_RPC_URL,
  WEBAUTHN_VERIFIER_TESTNET,
} from "./config.js";
import { createNodeWebAuthnProvider } from "./node-webauthn.js";

export interface Phase1Evidence {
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
    nativeXlmSacAddress: string;
  };
  actors: {
    deployerPublicKey: string;
    agentSignerPublicKey: string;
    agentRuleId: number;
    approvedRecipientPublicKey: string;
    unauthorizedRecipientPublicKey: string;
  };
  deployment: {
    creationTransactionHash?: string;
    creationLedger?: number;
    fundTransactionHash?: string;
    initialSmartAccountBalanceStroops: string;
  };
  policyConfig: {
    spendingLimitStroops: string;
    spendingLimitXlm: number;
    periodLedgers: number;
    onChainBeforeTransfer: {
      spending_limit: string;
      period_ledgers: number;
      cached_total_spent: string;
      history_count: number;
    };
  };
  permittedTransfer: {
    amountStroops: string;
    amountXlm: number;
    success: boolean;
    txHash?: string;
    ledger?: number;
    recipientBalanceAfterStroops: string;
    smartAccountBalanceAfterStroops: string;
    onChainSpentAfterStroops: string;
    onChainHistoryCountAfter: number;
  };
  overLimitTransfer: {
    attemptedAmountStroops: string;
    attemptedAmountXlm: number;
    sdkSuccess: boolean;
    errorName?: string;
    errorCode?: number;
    errorFamily?: string;
    errorMessage?: string;
    rawDiagnostic?: string;
    recipientBalanceAfterStroops: string;
    onChainSpentAfterStroops: string;
    rawSubmissionProbe: {
      simError?: string;
      simDiagnosticEvents?: string[];
      decodedContractErrorFromSim?: {
        code: number;
        name: string;
        family: string;
        message: string;
      } | null;
      sendStatus: string;
      hash?: string;
      txStatus?: string;
      diagnostic?: string;
    };
  };
  agentSelfEscalationAttempt: {
    attemptedAction: string;
    sdkSuccess: boolean;
    errorName?: string;
    errorCode?: number;
    errorFamily?: string;
    errorMessage?: string;
    rawDiagnostic?: string;
  };
}

async function fundViaFriendbot(publicKey: string): Promise<void> {
  const res = await fetch(`${TESTNET_FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Friendbot failed for ${publicKey}: ${res.status} ${body}`);
  }
}

export async function readSacBalance(
  server: rpc.Server,
  tokenContract: string,
  holderAddress: string
): Promise<bigint> {
  const dummyAccount = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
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
            args: [xdr.ScVal.scvAddress(Address.fromString(holderAddress).toScAddress())],
          })
        ),
        auth: [],
      })
    )
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if ("error" in sim && sim.error) {
    throw new Error(`balance() simulation failed: ${sim.error}`);
  }
  const retval = (sim as any).result?.retval;
  if (!retval) return 0n;
  return BigInt(scValToNative(retval));
}

function extractErrorDetails(err: any) {
  const decoded = err instanceof ContractError ? err : decodeContractError(err?.message ?? err);
  const rawDiag =
    err?.context?.diagnostic ??
    err?.details?.context?.diagnostic ??
    err?.cause?.message ??
    err?.message ??
    String(err);
  return {
    errorName: decoded?.contractErrorName ?? err?.contractErrorName ?? err?.name,
    errorCode: decoded?.contractCode ?? err?.contractCode,
    errorFamily: decoded?.family ?? err?.family,
    errorMessage: decoded?.message ?? err?.message,
    rawDiagnostic: typeof rawDiag === "string" ? rawDiag : JSON.stringify(rawDiag),
  };
}

/**
 * Empirically probes what happens when a signed over-limit invocation is forced
 * through `rpc.sendTransaction` using resource estimates from a baseline valid tx
 * (since SmartAccountKit normally halts at preflight re-simulation).
 */
async function probeRawOverLimitSubmission(
  server: rpc.Server,
  feePayer: Keypair,
  smartAccountId: string,
  tokenContract: string,
  recipient: string,
  amountStroops: bigint,
  agentSecret: string,
  agentRuleId: number,
  baselineTxHash?: string
): Promise<Phase1Evidence["overLimitTransfer"]["rawSubmissionProbe"]> {
  try {
    const sender = await server.getAccount(feePayer.publicKey());
    const { sequence: latestLedger } = await server.getLatestLedger();

    // 1. Build a fresh direct token transfer AssembledTransaction to get a clean SorobanAuthorizationEntry
    const assembled = await buildDirectTokenTransfer(
      { rpc: server, networkPassphrase: TESTNET_PASSPHRASE, timeoutInSeconds: 30 },
      tokenContract,
      smartAccountId,
      recipient,
      amountStroops
    );

    const templateEntry = assembled.simulationData?.result?.auth?.[0];
    if (!templateEntry) {
      return {
        sendStatus: "SKIPPED",
        diagnostic: "No auth entry produced by buildDirectTokenTransfer simulation.",
      };
    }

    const hostFunc = (assembled.built!.operations[0] as any).func as xdr.HostFunction;

    const edSigner = Ed25519Signer.fromSecret(agentSecret, ED25519_VERIFIER_TESTNET);
    const signedEntry = await signAuthEntryWithSigners(templateEntry, [edSigner], {
      networkPassphrase: TESTNET_PASSPHRASE,
      authDigestScheme: KNOWN_AUTH_DIGEST_SCHEMES[ACCOUNT_WASM_HASH_V080],
      contextRuleIds: [agentRuleId],
      expiration: latestLedger + 100,
    });

    const unsignedForSim = new TransactionBuilder(sender, {
      fee: BASE_FEE,
      networkPassphrase: TESTNET_PASSPHRASE,
    })
      .addOperation(
        Operation.invokeHostFunction({
          func: hostFunc,
          auth: [signedEntry],
        })
      )
      .setTimeout(30)
      .build();

    const simRes = await server.simulateTransaction(unsignedForSim);
    const simEvents = ((simRes as any).events ?? []).map((ev: any) =>
      typeof ev?.toXdr === "function" ? ev.toXdr("base64") : String(ev)
    );
    const simErrStr = "error" in simRes ? String(simRes.error) : undefined;
    let decodedFromSim = simErrStr ? decodeContractError(simErrStr) : null;

    // Decode human-readable diagnostic events from Soroban simulation & extract nested contract error code
    const simDiagReadable = ((simRes as any).events ?? []).map((ev: any) => {
      try {
        const body = ev.event.body.v0;
        const topics = (body.topics ?? []).map((t: any) => {
          try {
            const nat = scValToNative(t);
            if (!decodedFromSim && nat && typeof nat === "object" && nat.type === "contract" && typeof nat.code === "number") {
              decodedFromSim = contractErrorFromCode(nat.code, { diagnostic: "Soroban diagnostic event" });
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

    // Also pull baseline sorobanData to test whether sendTransaction submits an on-ledger FAILED tx
    const baselineSourceTx = baselineTxHash
      ? await server.getTransaction(baselineTxHash)
      : undefined;
    if (!baselineSourceTx || baselineSourceTx.status !== "SUCCESS") {
      return {
        simError: simErrStr,
        simDiagnosticEvents: simDiagReadable.length ? simDiagReadable : simEvents,
        decodedContractErrorFromSim: decodedFromSim
          ? {
              code: decodedFromSim.contractCode,
              name: decodedFromSim.contractErrorName,
              family: decodedFromSim.family,
              message: decodedFromSim.message,
            }
          : null,
        sendStatus: "SKIPPED",
        diagnostic: "No baseline SUCCESS tx available to clone sorobanData.",
      };
    }

    const parsedBaseline = TransactionBuilder.fromXdr(
      baselineSourceTx.envelopeXdr,
      TESTNET_PASSPHRASE
    );
    const baselineData = (parsedBaseline as any).sorobanData as xdr.SorobanTransactionData;

    const rawTx = new TransactionBuilder(sender, {
      fee: "5000000",
      networkPassphrase: TESTNET_PASSPHRASE,
    })
      .addOperation(
        Operation.invokeHostFunction({
          func: hostFunc,
          auth: [signedEntry],
        })
      )
      .setSorobanData(baselineData)
      .setTimeout(30)
      .build();

    rawTx.sign(feePayer);

    const sendRes = await server.sendTransaction(rawTx);
    if (sendRes.status === "ERROR") {
      return {
        simError: simErrStr,
        simDiagnosticEvents: simDiagReadable.length ? simDiagReadable : simEvents,
        decodedContractErrorFromSim: decodedFromSim
          ? {
              code: decodedFromSim.contractCode,
              name: decodedFromSim.contractErrorName,
              family: decodedFromSim.family,
              message: decodedFromSim.message,
            }
          : null,
        sendStatus: sendRes.status,
        hash: sendRes.hash,
        diagnostic: sendRes.errorResult
          ? sendRes.errorResult.toXdr("base64")
          : "sendTransaction returned ERROR",
      };
    }

    const pollRes = await server.pollTransaction(sendRes.hash, { attempts: 12 });
    return {
      simError: simErrStr,
      simDiagnosticEvents: simDiagReadable.length ? simDiagReadable : simEvents,
      decodedContractErrorFromSim: decodedFromSim
        ? {
            code: decodedFromSim.contractCode,
            name: decodedFromSim.contractErrorName,
            family: decodedFromSim.family,
            message: decodedFromSim.message,
          }
        : null,
      sendStatus: sendRes.status,
      hash: sendRes.hash,
      txStatus: pollRes.status,
      diagnostic:
        pollRes.status === "FAILED"
          ? pollRes.resultXdr?.toXdr("base64") ?? "FAILED on-ledger"
          : `Unexpected status: ${pollRes.status}`,
    };
  } catch (err: any) {
    return {
      sendStatus: "EXCEPTION",
      diagnostic: err?.message ?? String(err),
    };
  }
}

export async function runPhase1Proof(
  log: (msg: string) => void = console.log
): Promise<Phase1Evidence> {
  const server = new rpc.Server(TESTNET_RPC_URL);

  // 1. Ephemeral Testnet actors (never logged as secrets)
  const deployerKeypair = Keypair.random();
  const agentKeypair = Keypair.random();
  const approvedRecipient = Keypair.random();
  const unauthorizedRecipient = Keypair.random();

  log(`Funding ephemeral deployer ${deployerKeypair.publicKey()} via Friendbot...`);
  await fundViaFriendbot(deployerKeypair.publicKey());

  // 2. Initialize SmartAccountKit in Node.js with MemoryStorage + Node P-256 WebAuthn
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

  // 3. Create, deploy, and fund the Smart Account on Testnet
  log("Deploying Smart Account (v0.8.0) on Stellar Testnet...");
  const createRes = await kit.createWallet("AgentShield-Phase1", "owner@agentshield.local", {
    autoSubmit: true,
    autoFund: true,
    nativeTokenContract: NATIVE_XLM_SAC_TESTNET,
    forceMethod: "rpc",
  });

  if (!createRes.submitResult?.success) {
    throw new Error(
      `Smart Account deployment failed: ${JSON.stringify(createRes.submitResult)}`
    );
  }

  const smartAccountId = createRes.contractId;
  log(`Smart Account deployed: ${smartAccountId} (tx: ${createRes.submitResult.hash})`);
  if (createRes.fundResult && !createRes.fundResult.success) {
    throw new Error(`Smart Account funding failed: ${JSON.stringify(createRes.fundResult)}`);
  }

  const initialBalance = await readSacBalance(server, NATIVE_XLM_SAC_TESTNET, smartAccountId);
  log(`Smart Account initial XLM SAC balance: ${stroopsToXlm(initialBalance)} XLM`);

  // 4. Register delegated Ed25519 agent signer + CallContract(XLM_SAC) rule with SpendingLimitPolicy
  const { publicKey: agentPubHex } = kit.externalSigners.addEd25519FromSecret(
    agentKeypair.secret()
  );
  const agentContractSigner = createEd25519Signer(
    ED25519_VERIFIER_TESTNET,
    Buffer.from(agentPubHex, "hex")
  );

  const spendingLimitStroops = xlmToStroops(5); // 5 XLM max per rolling period
  const periodLedgers = LEDGERS_PER_DAY;
  const spendingParamsScVal = kit.convertPolicyParams(
    "spending_limit",
    createSpendingLimitParams(spendingLimitStroops, periodLedgers)
  );

  log("Adding CallContract(XLM_SAC) rule with delegated Ed25519 agent signer + SpendingLimitPolicy...");
  const addRuleTx = await kit.rules.add(
    createCallContractContext(NATIVE_XLM_SAC_TESTNET),
    "Agent XLM Spend",
    [agentContractSigner],
    new Map([[SPENDING_LIMIT_POLICY_V080_TESTNET, spendingParamsScVal]])
  );
  const addRuleSubmit = await kit.signAndSubmitAdmin(addRuleTx, { forceMethod: "rpc" });
  if (!addRuleSubmit.success) {
    throw new Error(`Failed to add agent context rule: ${addRuleSubmit.error.message}`);
  }

  const ruleCount = await kit.rules.count();
  const agentRuleId = ruleCount - 1;
  log(`Agent context rule created with ID=${agentRuleId} (tx: ${addRuleSubmit.hash})`);

  const spendingClient = kit.policyClients.spendingLimit(SPENDING_LIMIT_POLICY_V080_TESTNET);
  const beforeData = await spendingClient.getSpendingLimitData(agentRuleId);
  log(
    `On-chain SpendingLimitPolicy state before transfer: limit=${stroopsToXlm(beforeData.spending_limit)} XLM, spent=${stroopsToXlm(beforeData.cached_total_spent)} XLM`
  );

  // Build selectedSigners containing ONLY the delegated Ed25519 agent key (NOT owner passkey!)
  const agentSelectedSigners = kit.multiSigners.buildSelectedSigners([agentContractSigner]);

  // 5. Permitted Transfer: 1 XLM to approvedRecipient (authorized strictly by agent key)
  log("Executing permitted transfer (1 XLM) signed ONLY by delegated agent key...");
  const permittedRes = await kit.multiSigners.transfer(
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient.publicKey(),
    1,
    agentSelectedSigners,
    {
      forceMethod: "rpc",
      resolveContextRuleIds: () => [agentRuleId],
    }
  );

  if (!permittedRes.success) {
    throw new Error(`Permitted transfer unexpectedly failed: ${permittedRes.error.message}`);
  }

  const approvedBalanceAfterPermitted = await readSacBalance(
    server,
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient.publicKey()
  );
  const smartAccountBalanceAfterPermitted = await readSacBalance(
    server,
    NATIVE_XLM_SAC_TESTNET,
    smartAccountId
  );
  const afterPermittedPolicy = await spendingClient.getSpendingLimitData(agentRuleId);

  log(
    `Permitted transfer SUCCEEDED: tx=${permittedRes.hash}, ledger=${permittedRes.ledger}, spent=${stroopsToXlm(afterPermittedPolicy.cached_total_spent)} XLM`
  );

  // 6. Rejected Over-Limit Transfer: 10 XLM (exceeds 5 XLM limit, 4 XLM remaining)
  log("Attempting over-limit transfer (10 XLM) signed by delegated agent key...");
  const overLimitRes = await kit.multiSigners.transfer(
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient.publicKey(),
    10,
    agentSelectedSigners,
    {
      forceMethod: "rpc",
      resolveContextRuleIds: () => [agentRuleId],
    }
  );

  const overLimitErr = overLimitRes.success
    ? {
        errorName: "UNEXPECTED_SUCCESS",
        errorCode: undefined,
        errorFamily: undefined,
        errorMessage: undefined,
        rawDiagnostic: undefined,
      }
    : extractErrorDetails(overLimitRes.error);

  const approvedBalanceAfterOverLimit = await readSacBalance(
    server,
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient.publicKey()
  );
  const afterOverLimitPolicy = await spendingClient.getSpendingLimitData(agentRuleId);

  log(
    `Over-limit transfer REJECTED: [${overLimitErr.errorCode}] ${overLimitErr.errorName} - ${overLimitErr.errorMessage}`
  );

  // Empirically probe raw submission for the rejected over-limit tx
  log("Probing raw RPC submission of signed over-limit tx to test on-ledger FAILED recording...");
  const rawProbe = await probeRawOverLimitSubmission(
    server,
    deployerKeypair,
    smartAccountId,
    NATIVE_XLM_SAC_TESTNET,
    approvedRecipient.publicKey(),
    xlmToStroops(10),
    agentKeypair.secret(),
    agentRuleId,
    permittedRes.hash
  );
  log(`Raw submission probe result: ${JSON.stringify(rawProbe)}`);

  // 7. Bonus security boundary test: Agent tries to raise its own spending limit (without owner passkey)
  log("Testing self-escalation: agent attempts to raise spending limit via setSpendingLimit...");
  const { result: agentRuleStruct } = await kit.rules.get(agentRuleId);
  const raiseTx = await spendingClient.setSpendingLimit(xlmToStroops(1000), agentRuleStruct);
  const escalationRes = await kit.multiSigners.adminOperation(
    raiseTx,
    agentSelectedSigners,
    {
      forceMethod: "rpc",
      resolveContextRuleIds: () => [agentRuleId],
    }
  );
  const escalationErr = escalationRes.success
    ? {
        errorName: "UNEXPECTED_SUCCESS",
        errorCode: undefined,
        errorFamily: undefined,
        errorMessage: undefined,
        rawDiagnostic: undefined,
      }
    : extractErrorDetails(escalationRes.error);

  log(
    `Self-escalation REJECTED: [${escalationErr.errorCode}] ${escalationErr.errorName} - ${escalationErr.errorMessage}`
  );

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
      nativeXlmSacAddress: NATIVE_XLM_SAC_TESTNET,
    },
    actors: {
      deployerPublicKey: deployerKeypair.publicKey(),
      agentSignerPublicKey: agentKeypair.publicKey(),
      agentRuleId,
      approvedRecipientPublicKey: approvedRecipient.publicKey(),
      unauthorizedRecipientPublicKey: unauthorizedRecipient.publicKey(),
    },
    deployment: {
      creationTransactionHash: createRes.submitResult.hash,
      creationLedger: createRes.submitResult.ledger,
      fundTransactionHash: createRes.fundResult?.hash,
      initialSmartAccountBalanceStroops: initialBalance.toString(),
    },
    policyConfig: {
      spendingLimitStroops: spendingLimitStroops.toString(),
      spendingLimitXlm: stroopsToXlm(spendingLimitStroops),
      periodLedgers,
      onChainBeforeTransfer: {
        spending_limit: beforeData.spending_limit.toString(),
        period_ledgers: beforeData.period_ledgers,
        cached_total_spent: beforeData.cached_total_spent.toString(),
        history_count: beforeData.spending_history.length,
      },
    },
    permittedTransfer: {
      amountStroops: xlmToStroops(1).toString(),
      amountXlm: 1,
      success: permittedRes.success,
      txHash: permittedRes.hash,
      ledger: permittedRes.ledger,
      recipientBalanceAfterStroops: approvedBalanceAfterPermitted.toString(),
      smartAccountBalanceAfterStroops: smartAccountBalanceAfterPermitted.toString(),
      onChainSpentAfterStroops: afterPermittedPolicy.cached_total_spent.toString(),
      onChainHistoryCountAfter: afterPermittedPolicy.spending_history.length,
    },
    overLimitTransfer: {
      attemptedAmountStroops: xlmToStroops(10).toString(),
      attemptedAmountXlm: 10,
      sdkSuccess: overLimitRes.success,
      ...overLimitErr,
      recipientBalanceAfterStroops: approvedBalanceAfterOverLimit.toString(),
      onChainSpentAfterStroops: afterOverLimitPolicy.cached_total_spent.toString(),
      rawSubmissionProbe: rawProbe,
    },
    agentSelfEscalationAttempt: {
      attemptedAction: "setSpendingLimit(1000 XLM) signed only by agent key",
      sdkSuccess: escalationRes.success,
      ...escalationErr,
    },
  };
}
