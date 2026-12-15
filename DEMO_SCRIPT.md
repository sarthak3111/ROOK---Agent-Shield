# ROOK — Judge Demo Script (3 Minutes)

**Tagline:** Give agents freedom. Keep control.
**URL:** `http://localhost:5173` (with `server/` running on port `4000`, strictly Stellar Testnet)

---

### 0:00 – 0:30 · Problem & Live Overview (`/`)
- **Action:** Show the **Overview** screen.
- **Narrative:**
  > "AI agents are starting to pay for cloud compute, travel, and APIs — but giving an agent a normal private key means one prompt injection can drain the entire wallet. ROOK doesn't rely on LLM prompt rules or off-chain API checks. Every payment passes three Soroban `__check_auth` gates enforced inside an OpenZeppelin Stellar Smart Account."
- **Visual proof:** Point to the 3 concentric security rings (`25 XLM / tx`, `3 Approved Recipients`, `100 XLM / 24h`) and `Protected` badge read live from Stellar Testnet (`CCM7N7SE...RPKN`).

---

### 0:30 – 1:15 · Client-Side Owner Onboarding & Policy Control (`Connect Wallet` + `/agent`)
- **Action:**
  1. Click **Connect Wallet** -> **Passkey Sandbox** -> **CREATE PASSKEY SMART ACCOUNT** (or inspect existing Passkey session / Freighter Testnet connection).
  2. Navigate to **My Agent** (`/agent`) and switch between presets (briefly showing **Phase 2 Historical `CDCJ4R3F...`** with its honest warning badge that it predates M2 `max_per_tx` & Emergency Pause, then returning to **M2 Demo Smart Account** / **My Passkey Sandbox**).
  3. Toggle **Freeze Agent (Pause)** client-side via WebAuthn Passkey / Freighter XDR signing (`POST /api/agent/admin/prepare-xdr` -> client sign -> `POST /api/tx/submit`), then unpause cleanly.
- **Narrative:**
  > "Owner keys never leave the browser. With Passkeys or Freighter, the owner sets per-transaction limits, allowlisted vendors, or triggers an on-chain Emergency Pause — and the delegated agent signer cannot touch Rule 0."

---

### 1:15 – 2:25 · Live Adversarial Red-Teaming (`/attack-lab`)
- **Action:**
  1. Select **Scenario 2: Unauthorized Recipient (`18 XLM`)** in **Protected Smart Account** mode -> click **Run Live Testnet Attack**.
     - Point out **Result**: `BLOCKED`, stage `SOROBAN_SIMULATION_REJECTION`, Soroban contract error **`#3301 RecipientNotAllowed`**, and **0 XLM moved / no fabricated tx hash**.
  2. Switch to **Scenario 4: Per-Transaction Limit (`30 XLM` to an approved vendor)** -> **Run**.
     - Point out **`#3310 ExceedsPerTxLimit`**: even for a trusted merchant within the 100 XLM daily budget, `AgentGuardPolicy` rejects overspending per tx.
  3. Toggle target mode to **Unprotected Disposable Wallet** on **Unauthorized Recipient (`18 XLM`)** -> **Run**.
     - Point out **Result**: `DRAINED` (`VERIFIED_ON_CHAIN_SUCCESS`), showing a real Stellar Expert Testnet transaction hash where funds actually left the disposable wallet.
- **Narrative:**
  > "Same agent request, same Testnet network. With a normal keypair, 18 XLM drains on-chain immediately. With ROOK's Smart Account policies, Soroban `__check_auth` rejects the transaction before it can settle."

---

### 2:25 – 3:00 · Auditable Evidence & Export (`/activity` + `/security-report`)
- **Action:**
  1. Open **Activity** (`/activity`) -> click a blocked event (showing Soroban error code + `NO ON-CHAIN TX HASH — SOROBAN_SIMULATION_REJECTION`) and the unprotected drain event (showing real clickable **View on Stellar Expert ↗** link).
  2. Open **Security Report** (`/security-report`) -> highlight the active composed policies (`SpendingLimitPolicy` + `AgentGuardPolicy`), recorded scenario outcomes, and click **JSON** to download verifiable audit evidence.
- **Closing:**
  > "ROOK gives users both on-chain Soroban protection and verifiable proof of how their agent behaves under attack. Give agents freedom. Keep control."
