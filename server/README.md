# ROOK Backend (`server/`) — Testnet Custody & Security Model

> **STRICT TESTNET-ONLY SERVICE:** `server/` enforces `ROOK_STELLAR_NETWORK=testnet` and rejects Stellar Mainnet passphrases or endpoints at startup.

## Delegated-Key Custody Architecture

1. **Delegated Agent Signer Isolation (`server/.data/demo-runtime.json`):**
   - Holds ONLY an isolated Testnet Ed25519 signer scoped to `Rule 1` (`CallContract(NATIVE_XLM_SAC)`) of the backend M2 Protected Demo Smart Account (`CCM7N7SENGZ3Q727A5FPVMY6H2VC6GVY4LXEFA6LK4ZJU3DPVPN7RPKN`).
   - `server/.data/` is explicitly excluded in `.gitignore`. Runtime JSON is written with restrictive `0o700` directory / `0o600` file permissions where supported by the OS.
   - `getIsolatedAgentCredentials(requestedAccount)` validates key consistency (`Keypair.fromSecret(agentSignerSecret).publicKey() === agentSignerPublicKey`) and refuses to use or expose the key for any other Smart Account.
   - Malformed JSON or invalid StrKey fields fail safely with `RuntimeCustodyError` without silently overwriting runtime state.
   - API responses and logs NEVER include secret keys (`S...`).

2. **Owner Authentication Separation:**
   - ROOK `server/` NEVER requests, accepts, or stores owner private keys, recovery phrases, or Freighter secrets (`rejectSensitiveKeysMiddleware` enforces `400 LOCAL_VALIDATION_REJECTION`).
   - Owner administrative mutations (`set_paused`, `set_max_per_tx`, `add_recipient`, `remove_recipient`, `set_spending_limit`) are prepared as **unsigned XDRs** via `POST /api/agent/admin/prepare-xdr`, signed strictly client-side in Freighter or the browser Passkey Sandbox, and submitted via `POST /api/tx/submit`.

3. **Unprotected Wallet Comparison Isolation:**
   - Unprotected attack comparisons in Attack Lab use an isolated Friendbot-funded disposable single-signature Testnet keypair stored separately from owner and Smart Account wallets.
