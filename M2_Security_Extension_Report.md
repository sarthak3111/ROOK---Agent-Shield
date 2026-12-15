# ROOK — Milestone 2 Report: Extended On-Chain Security Policy (`AgentGuardPolicy`)

> **Status:** Complete & Verified on Stellar Testnet  
> **Scope:** Independent Soroban policy contract (`AgentGuardPolicy`) providing per-transaction maximum (`max_per_tx`), owner-controlled emergency pause (`paused`), recipient allowlist, and `transfer`-only invocation checks, composed with OpenZeppelin `SpendingLimitPolicy` v0.8.0.  
> **Isolation Guarantee:** Existing Phase 1/2 deployments (`AgentAllowlistPolicy` `CBQRCYLFQANLBVXYELFYNUF7HUNLFADVRIRBYKHBP7Q2Z4Y5J4OSGUR2` and `SpendingLimitPolicy` `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5`), existing Phase 1/2 Smart Accounts, and `phase1-evidence.json` / `phase2-evidence.json` were preserved untouched.

---

## 1. Deployed Contracts & WASM Artifacts

| Component | Identifier / Hash | Role |
|---|---|---|
| **New `AgentGuardPolicy` Contract ID (Testnet)** | `CDYY5ZA3YX6BSSSV6EEDRTUH4DQUIINRUW3JKXK5XTQ2HJGWCUMENIRZ` | Enforces `paused`, `max_per_tx`, recipient allowlist, and `transfer`-only SAC calls |
| **`AgentGuardPolicy` WASM Hash** | `6f90039eab95d3cce6ce52cb29692abab3fc902a6b43be3336525ff19777220a` | Optimized `wasm32v1-none` binary (`15,242 bytes`) |
| **WASM Upload Transaction Hash** | `1bfcb5bff66459376479357d26d571f67ccd732b154de03a7a00763010ba06de` | Testnet `Operation.uploadContractWasm` |
| **Contract Deployment Transaction Hash** | `a2eed57f2629ef7220e798cd9581cab9dd17bcb3bdde147ce507fade689e9d7d` | Testnet `Operation.createCustomContract` |
| **Preserved `SpendingLimitPolicy` (OZ v0.8.0)** | `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5` | Unmodified OpenZeppelin rolling spend cap policy |
| **Preserved Phase 2 `AgentAllowlistPolicy`** | `CBQRCYLFQANLBVXYELFYNUF7HUNLFADVRIRBYKHBP7Q2Z4Y5J4OSGUR2` | Unmodified Phase 2 policy contract |
| **Native XLM SAC (Testnet)** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | Wrapped native XLM token contract |

---

## 2. Disposable Integration Test Smart Account & Rule Configuration

Captured from `D:\CODING_COMPLETE\AgentShield\spike-ts\evidence\m2-guard-evidence.json` (plus an additional full-suite pass inside `vitest run` on Smart Account `CBUWFEHDPCCWPABSV74JKQWS62ULIUEF3FB5HDMTSGUNPLCLZJLDQVK4`):

- **Primary Evidence Smart Account (v0.8.0):** `CAPISBAUQH26BBIUDDMO35IPRVNL3DD7ZIP2A33EBQVTULTC2HS75NU5`
  - **Deploy Tx:** `0c76a08d6fba99e6ca060b511429bf609f57c42618117876c07dd4e4769f0d8c` (Ledger `6252737`)
  - **Funding Tx:** `40c9fba1f5e9dd12556f5ab371d21ea6ac0e8b9765c8d069050f492fa0c536d1`
- **Owner Signer (Rule `0`, `Default`):** WebAuthn Passkey (`CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F`)
- **Delegated Agent Signer (Rule `1`, `CallContract(NATIVE_XLM_SAC)`):** Ed25519 (`CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4`), public key `GBW5ONDMS76KDORVA26PVH4E3X33SHXPAKUBXCTOP5AJVBQ4GI5HARHG`
- **Agent Context Rule ID:** `1` (`"ROOK M2 Guarded Rule"`)
  - **Rule Creation Tx:** `0d7d77c2a6001a5a0b1e4a84c91aca7d16dfa2018feff3267ede6a8a85b7eff8`
- **Policy Configuration on Rule `1`:**
  - `policyId: 0` → `CC3CEYQAP6NPNFIYSWL5MVZRCPJZGWX4XO7WDEJOUVGO2FZX5OONYPA5` (`SpendingLimitPolicy`: `40,000,000` stroops = **4 XLM** per `17,280` ledgers)
  - `policyId: 1` → `CDYY5ZA3YX6BSSSV6EEDRTUH4DQUIINRUW3JKXK5XTQ2HJGWCUMENIRZ` (`AgentGuardPolicy`: `max_per_tx = 20,000,000` stroops = **2 XLM**, `paused = false`, `allowed_recipients = [GDLQINXMXIFYICGPTGUOGEVYX7NFHMMCQ2MP4BT3VLTABTUXZE7DZNVC]`)

---

## 3. Contract Storage, Authorization & Enforcement Design

Implemented in `D:\CODING_COMPLETE\AgentShield\contracts\agent-guard-policy\src\lib.rs`:

1. **Storage Schema:** Persistent ledger entries keyed by `GuardStorageKey::AccountContext(smart_account: Address, context_rule_id: u32)` with automatic 30-day (`30 * 17,280` ledgers) TTL extension on read/write, storing:
   - `allowed_recipients: Vec<Address>` (deduplicated at install; capped at `50`)
   - `max_per_tx: i128` (strictly `> 0`)
   - `paused: bool`
2. **Error Codes (`GuardError`):**
   - `#3300 SmartAccountNotInstalled`, `#3301 RecipientNotAllowed`, `#3302 NotAllowed`, `#3303 AlreadyInstalled`, `#3304 EmptyAllowlist`, `#3305 OnlyCallContractAllowed`, `#3306 RecipientAlreadyAllowed`, `#3307 RecipientNotFound`, `#3308 TooManyRecipients`
   - **New M2 Codes:** `#3309 AgentPaused`, `#3310 ExceedsPerTxLimit`, `#3311 InvalidMaxPerTx`
3. **`enforce()` Pipeline Inside `__check_auth`:**
   1. Calls `smart_account.require_auth()` and verifies `!authenticated_signers.is_empty()`.
   2. Loads per-`(smart_account, context_rule_id)` `GuardPolicyData`.
   3. **Emergency Pause Check First:** If `data.paused == true`, traps immediately with `#3309 AgentPaused`.
   4. **Invocation & Transfer Validation:** Requires `Context::Contract` with `fn_name == symbol_short!("transfer")` and `args[0] == smart_account` (`from`). Rejects `approve` and any other function with `#3302 NotAllowed`.
   5. **Per-Transaction Cap (`max_per_tx`):** Parses `args[2]` (`amount: i128`) and traps with `#3310 ExceedsPerTxLimit` if `amount <= 0 || amount > data.max_per_tx`.
   6. **Recipient Allowlist Check:** Parses `args[1]` (`to: Address`) and traps with `#3301 RecipientNotAllowed` if not in `data.allowed_recipients`.
4. **Owner-Only Administration (`set_paused`, `set_max_per_tx`, `add_recipient`, `remove_recipient`):**
   - Every admin mutator calls `smart_account.require_auth()`.
   - Because the delegated agent signer is scoped strictly to Rule `1` (`CallContract(NATIVE_XLM_SAC)`) and is not present on Rule `0` (`Default`), calls via `smart_account.execute(...)` signed by the agent fail `__check_auth` with `Error(Auth, InvalidAction)` (`scecInvalidAction`).

---

## 4. Regression Test Matrix (A–L) on Stellar Testnet

| Case | Scenario Tested | Expected | Actual Result & Evidence | Tx Hash / Rejection Proof |
|---|---|---|---|---|
| **A** | Approved recipient + `1 XLM` (`<= 2 XLM max_per_tx`, `<= 4 XLM` rolling) | Succeeds | **SUCCEEDED** (`spent = 10,000,000` stroops) | `9882f42463282f30733f1fee1009d30b3a1a309637b2a9c8cf0398640cb690d2` (Ledger `6252742`) |
| **B** | Approved recipient + `2.5 XLM` (`> 2 XLM max_per_tx`, while `1 + 2.5 = 3.5 <= 4 XLM` rolling) | Rejected by new policy | **REJECTED** by `AgentGuardPolicy` (`#3310 ExceedsPerTxLimit`) after `SpendingLimitPolicy` enforced | *None (rejected during Soroban simulation)* |
| **D** | Unapproved recipient + `1 XLM` (`<= 2 XLM max_per_tx`) | Rejected by allowlist | **REJECTED** by `AgentGuardPolicy` (`#3301 RecipientNotAllowed`) | *None (rejected during Soroban simulation)* |
| **F** | Owner pauses policy via Rule `0` Passkey (`set_paused(true)`) | Succeeds | **SUCCEEDED** (`pausedAfter = true` on-chain) | `1aa11ff8a94494d55b27c6bc81938d35927b4d7fb565879e9082dd109ec2c15c` (Ledger `6252744`) |
| **E** | Agent attempts `0.5 XLM` to approved recipient while paused | Rejected | **REJECTED** by `AgentGuardPolicy` (`#3309 AgentPaused`) | *None (rejected during Soroban simulation)* |
| **H** | Agent attempts to unpause (`set_paused(false)`) | Rejected | **REJECTED** by `__check_auth` (`Error(Auth, InvalidAction)` / `scecInvalidAction`); `paused` remained `true` | *None (rejected during Soroban simulation)* |
| **G** | Owner unpauses policy via Rule `0` Passkey (`set_paused(false)`) | Succeeds | **SUCCEEDED** (`pausedAfter = false` on-chain) | `9db1fbe78306b69fc09e8927b2493fcb7f65147b8ffccf9003dd0f8c5f747a3c` (Ledger `6252746`) |
| **I** | Agent attempts `set_max_per_tx(100 XLM)` | Rejected | **REJECTED** by `__check_auth` (`scecInvalidAction`); `max_per_tx` remained `20,000,000` stroops | *None (rejected during Soroban simulation)* |
| **J** | Agent attempts allowlist add (`J1`), guard policy removal (`J2`), and SAC `approve()` bypass (`J3`) | Rejected | **ALL REJECTED**: `J1`/`J2` failed `__check_auth` (`scecInvalidAction`); `J3` rejected by policy `#3223 NotAllowed`; allowlist unchanged | *None (rejected during Soroban simulation)* |
| **K** | Cumulative valid transfer (`+2 XLM` after `1 XLM`; `<= 2 XLM max_per_tx`, total `3 <= 4 XLM`) | Succeeds | **SUCCEEDED** (`spent = 30,000,000` stroops = `3 XLM`) | `d039239c421f0cc40657068fbb5929e94df48f2068b88789d444d1509e1ee27e` (Ledger `6252750`) |
| **C** | Approved recipient + `1.5 XLM` (`<= 2 XLM max_per_tx`, cumulative `3 + 1.5 = 4.5 > 4 XLM` rolling) | Rejected by `SpendingLimitPolicy` | **REJECTED** by `SpendingLimitPolicy` (`#3221 SpendingLimitExceeded`); `spent` remained `30,000,000` stroops | *None (rejected during Soroban simulation)* |
| **L** | Dual violation (`5 XLM` > both caps, unapproved recipient) checking `__check_auth` order | Policy order verified | Smart Account stores policies sorted by contract ID (`policyId 0: CC3CEY... SpendingLimitPolicy`, `policyId 1: CDYY5Z... AgentGuardPolicy`). `SpendingLimitPolicy` ran first and trapped with `#3221 SpendingLimitExceeded`; in Cases **B**, **D**, and **E**, `SpendingLimitPolicy` passed and `AgentGuardPolicy` trapped with `#3310`, `#3301`, `#3309`. | *None (rejected during Soroban simulation)* |

### Why Rejected Transactions Have No On-Chain Transaction Hash
In Soroban smart-account authorization, `smart-account-kit` invokes `simulateTransaction` (RPC preflight + signed auth simulation) before signing or submitting a ledger transaction. Whenever `__check_auth` traps inside `SpendingLimitPolicy` (`#3221` / `#3223`), `AgentGuardPolicy` (`#3301` / `#3309` / `#3310`), or the Smart Account signer check (`HostError: Error(Auth, InvalidAction)` / `scecInvalidAction`), Soroban simulation fails cleanly and the transaction is **never submitted to Horizon/Stellar Core**—so no on-chain transaction hash exists and **0 stroops move** (verified by post-test balances: `approvedRecipient1` received exactly `30,000,000` stroops from A + K; `unapprovedRecipient` received `0`).

---

## 5. Automated Verification Results & Preservation Checks

### Rust Unit Tests (`cargo test`)
- `contracts/agent-allowlist-policy`: **5 passed; 0 failed** (`install_enforce_admin_and_uninstall_work`, `rejects_unauthorized_recipient`, `rejects_non_transfer_entrypoint_like_approve`, `rejects_non_call_contract_rule`, `admin_modification_requires_smart_account_auth`).
- `contracts/agent-guard-policy`: **9 passed; 0 failed** (including per-tx limit `#3310`, pause `#3309`, invalid `max_per_tx` `#3311`, non-transfer `approve` `#3302`, non-`CallContract` `#3305`, unapproved recipient `#3301`, and missing-auth admin traps on `set_paused` & `set_max_per_tx`).

### TypeScript Typecheck & Vitest Live Testnet Suites (`spike-ts/`)
- `npx tsc -p spike-ts/tsconfig.json --noEmit`: **0 errors**
- `npm --prefix D:\CODING_COMPLETE\AgentShield\spike-ts test` (`vitest run`): **3 test files passed / 3 tests passed** (`87.35s`, all executing live on Stellar Testnet):
  - `tests/phase1.test.ts`: passed
  - `tests/phase2.test.ts`: passed (preserving `CBQRCY...`)
  - `tests/m2-guard.test.ts`: passed (`CBUWFEHDPCCWPABSV74JKQWS62ULIUEF3FB5HDMTSGUNPLCLZJLDQVK4`, scenarios A–L verified)

### Phase 1 & Phase 2 Evidence Integrity (`Get-FileHash`)
- `spike-ts/evidence/phase1-evidence.json` SHA-256: `16FF0D9592B0769EE12E30CABFD13E21DAC63EAE20EF224961CFAC7572129D0F` (**unchanged**)
- `spike-ts/evidence/phase2-evidence.json` SHA-256: `61421E1394525EC2291E75E7551A0BC4BB851F7E525DCFEFE4DF3A0B9827DA7C` (**unchanged**)
- `spike-ts/evidence/m2-guard-evidence.json` SHA-256: `659949FFC23E4E300F168CFA138B7DCF278B2584923653973008EF92F5FEA359`
