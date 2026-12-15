import { Asset, Networks } from "@stellar/stellar-sdk";

export const TESTNET_RPC_URL = "https://soroban-testnet.stellar.org";
export const TESTNET_HORIZON_URL = "https://horizon-testnet.stellar.org";
export const TESTNET_FRIENDBOT_URL = "https://friendbot.stellar.org";
export const TESTNET_PASSPHRASE = Networks.TESTNET;

// From smart-account-kit@0.11.1 README & auth-digest-scheme.js (stellar-accounts v0.8.0)
export const ACCOUNT_WASM_HASH_V080 =
  "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";

// From smart-account-kit docs/deployments-protocol-27-2026-07-09.md (kept for v0.8.0)
export const WEBAUTHN_VERIFIER_TESTNET =
  "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
export const ED25519_VERIFIER_TESTNET =
  "CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4";

// From smart-account-kit demo/.env.example (stellar-accounts v0.8.0)
export const SPENDING_LIMIT_POLICY_V080_TESTNET =
  "CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5";

// Custom AgentAllowlistPolicy deployed in Phase 2 (compiled against stellar-accounts v0.8.0)
export const AGENT_ALLOWLIST_POLICY_TESTNET =
  "CBQRCYLFQANLBVXYELFYNUF7HUNLFADVRIRBYKHBP7Q2Z4Y5J4OSGUR2";
export const AGENT_ALLOWLIST_WASM_HASH =
  "4fa54a76921737323a322724dd3b2b36801127fa09ead26f9320a4c156e8247f";

// Extended AgentGuardPolicy (max_per_tx + emergency pause + allowlist + transfer-only) deployed in M2
export const AGENT_GUARD_POLICY_TESTNET =
  "CDYY5ZA3YX6BSSSV6EEDRTUH4DQUIINRUW3JKXK5XTQ2HJGWCUMENIRZ";
export const AGENT_GUARD_WASM_HASH =
  "6f90039eab95d3cce6ce52cb29692abab3fc902a6b43be3336525ff19777220a";
export const AGENT_GUARD_UPLOAD_TX_HASH =
  "1bfcb5bff66459376479357d26d571f67ccd732b154de03a7a00763010ba06de";
export const AGENT_GUARD_DEPLOY_TX_HASH =
  "a2eed57f2629ef7220e798cd9581cab9dd17bcb3bdde147ce507fade689e9d7d";

// Native XLM Stellar Asset Contract (SAC) on Testnet
export const NATIVE_XLM_SAC_TESTNET = Asset.native().contractId(TESTNET_PASSPHRASE);
