import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  Address,
  BASE_FEE,
  Keypair,
  Operation,
  StrKey,
  TransactionBuilder,
  hash,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { TESTNET_FRIENDBOT_URL, TESTNET_PASSPHRASE, TESTNET_RPC_URL } from "./config.js";

export interface GuardDeployResult {
  contractId: string;
  wasmHash: string;
  uploadTxHash: string;
  deployTxHash: string;
  deployerPublicKey: string;
}

async function fundViaFriendbot(publicKey: string): Promise<void> {
  const res = await fetch(`${TESTNET_FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    throw new Error(`Friendbot failed for ${publicKey}: ${res.status} ${await res.text()}`);
  }
}

async function submitAndWait(
  server: rpc.Server,
  tx: ReturnType<TransactionBuilder["build"]>,
  signer: Keypair
): Promise<rpc.Api.GetSuccessfulTransactionResponse> {
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(signer);
  const sendRes = await server.sendTransaction(prepared);
  if (sendRes.status === "ERROR") {
    throw new Error(`sendTransaction ERROR: ${JSON.stringify(sendRes)}`);
  }

  for (let i = 0; i < 30; i += 1) {
    const getRes = await server.getTransaction(sendRes.hash);
    if (getRes.status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return getRes;
    }
    if (getRes.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`Transaction failed (${sendRes.hash})`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out waiting for tx ${sendRes.hash}`);
}

export async function deployAgentGuardPolicy(wasmPath?: string): Promise<GuardDeployResult> {
  const resolvedWasm =
    wasmPath ??
    path.resolve(
      process.cwd(),
      "..",
      "contracts",
      "agent-guard-policy",
      "target",
      "wasm32v1-none",
      "release",
      "agent_guard_policy.wasm"
    );

  const wasmBytes = await readFile(resolvedWasm);
  const wasmHashBuf = createHash("sha256").update(wasmBytes).digest();
  const wasmHashHex = wasmHashBuf.toString("hex");

  const deployer = Keypair.random();
  await fundViaFriendbot(deployer.publicKey());

  const server = new rpc.Server(TESTNET_RPC_URL);
  const acct1 = await server.getAccount(deployer.publicKey());

  const uploadTx = new TransactionBuilder(acct1, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(Operation.uploadContractWasm({ wasm: wasmBytes }))
    .setTimeout(30)
    .build();

  const uploadRes = await submitAndWait(server, uploadTx, deployer);

  const salt = randomBytes(32);
  const acct2 = await server.getAccount(deployer.publicKey());
  const deployTx = new TransactionBuilder(acct2, {
    fee: BASE_FEE,
    networkPassphrase: TESTNET_PASSPHRASE,
  })
    .addOperation(
      Operation.createCustomContract({
        address: Address.fromString(deployer.publicKey()),
        wasmHash: wasmHashBuf,
        salt,
      })
    )
    .setTimeout(30)
    .build();

  const deployRes = await submitAndWait(server, deployTx, deployer);

  // Compute deterministic contract ID from preimage
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(TESTNET_PASSPHRASE)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployer.publicKey()).toScAddress(),
          salt,
        })
      ),
    })
  );
  const expectedContractId = StrKey.encodeContract(hash(preimage.toXDR()));
  const returnedId = deployRes.returnValue ? String(scValToNative(deployRes.returnValue)) : expectedContractId;

  return {
    contractId: returnedId || expectedContractId,
    wasmHash: wasmHashHex,
    uploadTxHash: uploadRes.txHash,
    deployTxHash: deployRes.txHash,
    deployerPublicKey: deployer.publicKey(),
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("deploy-guard-policy.ts")) {
  deployAgentGuardPolicy()
    .then((res) => {
      console.log(JSON.stringify(res, null, 2));
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
