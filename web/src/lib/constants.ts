export const TESTNET_RPC_URL = 'https://soroban-testnet.stellar.org';
export const TESTNET_HORIZON_URL = 'https://horizon-testnet.stellar.org';
export const TESTNET_FRIENDBOT_URL = 'https://friendbot.stellar.org';
export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';

export const DEFAULT_TESTNET_CONTRACTS = {
  accountWasmHash: 'c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1',
  webauthnVerifier: 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F',
  ed25519Verifier: 'CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4',
  spendingLimitPolicy: 'CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5',
  agentGuardPolicy: 'CDYY5ZA3YX6BSSSV6EEDRTUH4DQUIINRUW3JKXK5XTQ2HJGWCUMENIRZ',
  agentGuardWasmHash: '6f90039eab95d3cce6ce52cb29692abab3fc902a6b43be3336525ff19777220a',
  legacyPhase2AllowlistPolicy: 'CBQRCYLFQANLBVXYELFYNUF7HUNLFADVRIRBYKHBP7Q2Z4Y5J4OSGUR2',
  nativeXlmSac: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
};

export const PHASE2_CANONICAL_ACCOUNT =
  'CDCJ4R3FWWYTYJE6SQ2JUHPZSDMD3PFSMAZJTYDLONH3YKOMPWO3Y4AQ';

export const M2_REFERENCE_ACCOUNT =
  'CAPISBAUQH26BBIUDDMO35IPRVNL3DD7ZIP2A33EBQVTULTC2HS75NU5';

export function explorerTxUrl(txHash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${txHash}`;
}

export function explorerContractUrl(contractId: string): string {
  return `https://stellar.expert/explorer/testnet/contract/${contractId}`;
}

export function truncateStellarAddress(address: string, lead = 5, tail = 4): string {
  if (!address || address.length <= lead + tail + 3) return address;
  return `${address.slice(0, lead)}...${address.slice(-tail)}`;
}
