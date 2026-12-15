# ROOK

**Give agents freedom. Keep control.**

ROOK is a user-facing security firewall and adversarial red-team verification platform for autonomous AI payment agents on **Stellar / Soroban Testnet**. Instead of trusting fragile LLM system prompts or off-chain API checks, ROOK enforces financial permissions inside **OpenZeppelin Stellar Smart Accounts (`__check_auth`)** using composed Soroban authorization policies — and lets owners prove those defenses hold under controlled adversarial attacks.

> **Testnet-Only Warning:** ROOK is configured strictly for **Stellar Testnet**. Both [server/src/config.ts](server/src/config.ts) and [web/src/lib/freighter.ts](web/src/lib/freighter.ts) explicitly refuse non-Testnet networks, Mainnet passphrases, or Mainnet RPC URLs. Do not use real funds or production secret keys.

---

## Problem Statement

Giving an autonomous AI agent access to a standard single-signature wallet exposes full account authority to:
- **Prompt injection** (malicious text inside invoices or webhooks hijacking payment instructions)
- **Unauthorized recipients** (diverting funds outside approved merchant wallets)
- **Budget exhaustion** (draining an entire wallet balance over multiple small payments or one oversized transfer)
- **Privilege escalation** (the agent modifying its own spending limits or allowlists)

ROOK solves this at the **account authorization layer** on Stellar, while providing a visual security console and **Attack Lab** so non-developer users can test their agent before trusting it.

---

## Architecture & Security Model

```text
  Owner Browser (WebAuthn Passkey / Freighter G...)
     │  Signs admin ops strictly client-side (never sends secrets to server)
     ▼
  Stellar Smart Account (stellar-accounts v0.8.0)
     ├── Rule 0 (Default): Owner Authority (Passkey secp256r1 / Delegated G...)
     └── Rule 1 (CallContract: Native XLM SAC CDLZFC3...)
           ├── Delegated Agent Signer (Ed25519 external signer — scoped to Rule 1)
           └── Composed __check_auth Policies:
                 [0] OpenZeppelin SpendingLimitPolicy (rolling 24h budget)
                 [1] ROOK AgentGuardPolicy (max_per_tx, emergency pause,
                                            recipient allowlist, transfer-only)
```

### Key Security Invariants
1. **Strict Key Isolation:** Owner private keys never leave the browser. Owner admin transactions (`set_max_per_tx`, `set_paused`, `add_recipient`, `remove_recipient`, `set_spending_limit`) are prepared as unsigned XDRs via `POST /api/agent/admin/prepare-xdr`, signed client-side via WebAuthn Passkey or Freighter, and submitted via `POST /api/tx/submit`.
2. **Backend Delegated Key Custody:** The backend isolates a single Testnet demo agent key inside `server/.data/demo-runtime.json` (`0o600`), refuses secret keys/mnemonics in API payloads, fails safely without overwriting on corrupted state, and restricts agent execution to the protected demo Smart Account.
3. **Privilege Separation:** The delegated agent key cannot invoke Rule 0 owner admin calls (`#3002 UnvalidatedContext` / `Error(Auth, InvalidAction)`) and cannot execute non-`transfer` token methods such as `approve()` (`#3302 NotAllowed`).
4. **Honest Verification Stages:** Every result explicitly separates:
   - `SAMPLE_DEMO` (offline / fallback preview only — never labeled Live Testnet)
   - `LOCAL_VALIDATION_REJECTION` (pre-chain input guard)
   - `SOROBAN_SIMULATION_REJECTION` (rejected in Soroban `__check_auth` — **zero tx hash**)
   - `SUBMITTED_TRANSACTION` / `VERIFIED_ON_CHAIN_SUCCESS` (real Stellar Testnet hash + Explorer link)

---

## Preserved Stellar Testnet Contracts & Accounts

| Component | Network | Address / Hash |
|---|---|---|
| **Smart Account WASM (`stellar-accounts v0.8.0`)** | Testnet | `c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1` |
| **WebAuthn Verifier** | Testnet | `CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F` |
| **Ed25519 Verifier** | Testnet | `CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4` |
| **OpenZeppelin `SpendingLimitPolicy` (`v0.8.0`)** | Testnet | `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5` |
| **ROOK M2 `AgentGuardPolicy` (per-tx cap + pause + allowlist)** | Testnet | `CDYY5ZA3YX6BSSSV6EEDRTUH4DQUIINRUW3JKXK5XTQ2HJGWCUMENIRZ` |
| **`AgentGuardPolicy` WASM Hash** | Testnet | `6f90039eab95d3cce6ce52cb29692abab3fc902a6b43be3336525ff19777220a` |
| **Preserved Phase 2 `AgentAllowlistPolicy`** | Testnet | `CBQRCYLFQANLBVXYELFYNUF7HUNLFADVRIRBYKHBP7Q2Z4Y5J4OSGUR2` |
| **Native XLM SAC** | Testnet | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| **M2 Protected Demo Smart Account (`server/`)** | Testnet | `CCM7N7SENGZ3Q727A5FPVMY6H2VC6GVY4LXEFA6LK4ZJU3DPVPN7RPKN` |
| **M2 Reference Verification Account** | Testnet | `CAPISBAUQH26BBIUDDMO35IPRVNL3DD7ZIP2A33EBQVTULTC2HS75NU5` |
| **Canonical Phase 2 Historical Account (`phase2-evidence.json`)** | Testnet | `CDCJ4R3FWWYTYJE6SQ2JUHPZSDMD3PFSMAZJTYDLONH3YKOMPWO3Y4AQ` |

---

## Verified Stellar Testnet Evidence

- **`AgentGuardPolicy` Upload & Deploy:**
  - Upload tx: `1bfcb5bff66459376479357d26d571f67ccd732b154de03a7a00763010ba06de`
  - Deploy tx: `a2eed57f2629ef7220e798cd9581cab9dd17bcb3bdde147ce507fade689e9d7d`
- **M2 Approved Agent Transfer (`CAPISBAU...`, `1 XLM` below `2 XLM` max_per_tx):**
  - Confirmed tx: `9882f42463282f30733f1fee1009d30b3a1a309637b2a9c8cf0398640cb690d2` (ledger `6252742`)
- **M4 Passkey Sandbox Deployment + Client-Side WebAuthn Emergency Pause:**
  - Deployment (`CDFH2M...ELWY` with Rule 1 `AgentGuardPolicy + SpendingLimitPolicy`): `67370b1990d265069414090c65cfdec78bbc63b896c3b1a22d145ddb6ab01f24`
  - Owner Passkey `set_paused(true)` tx: `f48a33402988e97aaa49a2208231ae5cae1549509c66d525e46e6e951a7610ae`
- **M4 Unprotected Disposable Wallet Comparison (`unauthorized-recipient`, 18 XLM):**
  - Pre-funded disposable sender `GCDCF23...WFT3` drained `9963.9999800` -> `9945.9999700 XLM` to unapproved target `GCT66CS...L34G`: tx `ee6ab20689e5752795166cdc9024ca44a30c2056d55d0de4c1d7aa0c77b148c9` (ledger `6262408`)
- **Preserved Historical Evidence Snapshots:**
  - [spike-ts/evidence/phase1-evidence.json](spike-ts/evidence/phase1-evidence.json)
  - [spike-ts/evidence/phase2-evidence.json](spike-ts/evidence/phase2-evidence.json)
  - [spike-ts/evidence/m2-guard-evidence.json](spike-ts/evidence/m2-guard-evidence.json)

---

## Setup & Running Locally

### Prerequisites
- Node.js `>= 22.12.0`
- Rust + `wasm32v1-none` (only needed to re-run contract `cargo test`)

### 1. Environment Configuration
```bash
cp .env.example .env
```
Do not commit `.env`, `server/.data/`, or `*.secret*`.

### 2. Start Backend API (`server/`)
```bash
cd server
npm install
npm run typecheck
npm run build
npm start
# Serves Stellar Testnet APIs at http://localhost:4000
```

### 3. Start Frontend (`web/`)
```bash
cd web
npm install
npm run typecheck
npm run dev -- --host localhost --port 5173
```
Open **`http://localhost:5173`** (use `localhost` rather than `127.0.0.1` so WebAuthn Passkeys have a valid Relying Party domain).

### 4. Run Verification Suites
- **Contracts:** `cd contracts/agent-guard-policy && cargo test` and `cd contracts/agent-allowlist-policy && cargo test`
- **Backend Unit, Custody, Reliability & Live Testnet API Tests:** `cd server && npm test`
- **Frontend Typecheck & Unit Tests:** `cd web && npm run typecheck && npm test`

---

## Demo Walkthrough

1. **Overview (`/`):** Inspect the live 3-gate payment perimeter (`max_per_tx`, approved recipients, rolling 24h budget) and current `Protected` / `Paused` agent status.
2. **Wallet & Passkey Sandbox (`Connect Wallet`):** Deploy a WebAuthn Passkey Smart Account (`SmartAccountKit`) on Testnet or connect **Freighter** (Testnet).
3. **My Agent (`/agent`):** Switch between the M2 Demo Smart Account, your Passkey Sandbox account, or historical Phase 2 (`CDCJ4R3F...` — visibly flagged as lacking `max_per_tx` / Emergency Pause). Toggle **Emergency Pause** or edit permissions client-side.
4. **Attack Lab (`/attack-lab`):** Execute all 5 deterministic threats against the Protected Smart Account (`#3310`, `#3301`, `#3221`, `#3002`), then switch to **Unprotected Disposable Wallet** to prove an unguarded wallet drains funds on Testnet.
5. **Activity (`/activity`) & Security Report (`/security-report`):** Inspect full Soroban error codes, real Testnet Explorer links (never fabricated for simulated rejections), active policy contracts, and export JSON / printable audit reports.

---

## Known Limitations

- **Testnet Only:** Contracts, Friendbot onboarding, and SDK configs target Stellar Testnet exclusively.
- **Interactive Freighter Extension Popup:** Client-side `@stellar/freighter-api` XDR signing is wired for standalone `Delegated(G...)` Default rules, while final interactive popup approval requires a live browser session with the Freighter extension unlocked on Testnet.
- **Passkey Sandbox Scope:** Sandbox Passkeys use browser `localStorage` plus a tab-scoped `sessionStorage` Friendbot fee sponsor for frictionless hackathon testing.
- **Artifact Storage:** File-backed JSON persistence (`server/.data/activity-events.json`, `attack-evidence.json`) holds up to 200 recent events per store for local/demo deployments.
