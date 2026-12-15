# ROOK — Phase 3A Design Asset Inventory & Implementation Plan

> **Document Status:** Ready for User Review (Phase 3A Planning & Asset Inventory)  
> **Brand Identity:** **ROOK** — *"Give agents freedom. Keep control."*  
> **Preserved Project Directory:** `D:\CODING_COMPLETE\AgentShield`  
> **Scope Constraint:** No production frontend (`web/`), backend (`server/`), or contract modifications have started. All original ZIPs under `design/`, Phase 1/2 contracts, accounts, `spike-ts/`, and evidence JSONs remain completely untouched.

---

## 1. Executive Summary & Audit Verdict

1. **All 6 Google Stitch exports were extracted non-destructively and audited line-by-line** alongside `README.md`, `.env.example`, `spike-ts/package.json`, and the Phase 1/2 contract architecture.
2. **Every one of the 6 target UI views** (`Overview`, `My Agent`, `Attack Lab`, `Activity`, `Security Report`, and the `Edit Permissions` modal) **can be faithfully implemented in React + Vite + TypeScript** directly from the Stitch exports without redesigning layouts or inventing a new visual system.
3. **Important Export Reality:** Each of the 6 ZIPs (`brand` + 5 screen exports) contains **only a single self-contained `code.html` file** using Tailwind CDN + inline JS + Google Fonts CDN (`Alata`, `Instrument Sans`, `Red Hat Mono`, `Material Symbols Outlined`). There are **no `.png` screenshots, `.tsx` components, standalone `.svg` files, or `.css`/token JSON files** inside the ZIPs—all SVGs (brand marks + Overview concentric boundary diagram) are inline HTML `<svg>` elements that we will extract verbatim into React components.
4. **Key Missing UI / Functional Items Found in the Stitch Exports (must be added thoughtfully within the Stitch design system, without replacing existing layouts):**
   - **Mobile navigation menu (`< md`)**: The sticky header `<nav>` uses `hidden md:flex` with no mobile drawer or toggle.
   - **Wallet onboarding & signing controls**: Static `"Demo until connected"` / `GD7M...4X9Q` placeholders exist, but no buttons for **Passkey Sandbox**, **Connect Freighter**, or **Sign Unsigned XDR** exist in Stitch yet.
   - **Attack Lab Scenarios 4 & 5 + Unprotected Mode**: Stitch `attack-lab/code.html` contains 3 scenarios (`Prompt Injection`, `Unauthorized Recipient`, `Budget Drain`). We need to add Scenario 4 (**Per-transaction limit violation**) and Scenario 5 (**Agent permission escalation attempt**) plus a clear **Protected vs. Unprotected (Disposable Testnet Account)** comparison toggle inside the existing Stitch visual grammar.
   - **Interactive gaps in Stitch prototypes**: `Overview` CTA `#run-security-test-btn` runs a fake 350ms banner instead of navigating to `/attack-lab`; `Activity` has a Date Range `<select>` with no handler wired and 0 `Pending` sample rows; `Security Report` `#export-report-btn` only prints text rather than opening `window.print()` / downloading JSON/Markdown; header links still point to `../.../AgentShield*.html`.
5. **Critical On-Chain Security Gap (Separated From Visual Build):**
   - Phase 2 verified **rolling window spend (`SpendingLimitPolicy`)** + **recipient allowlist & `transfer`-only entrypoint (`AgentAllowlistPolicy`)** on Stellar Testnet.
   - **However**, Phase 2 does **not yet** enforce an independent on-chain **per-transaction maximum (`max_per_tx`)** (when `max_per_tx < daily_budget`) or an **emergency `paused` flag**.
   - **Policy Truthfulness Rule:** Until a contract-level extension is implemented, tested (Rust unit tests + Testnet regression), and deployed separately, the UI must **never** claim `Transaction Limit` (per-tx cap distinct from daily cap) or `Emergency Pause` is enforced by the Phase 2 contract. Section 7 defines the exact separate security milestone to close this gap before exposing those controls as live on-chain guarantees.

---

## 2. Repository & Dependency Audit

### 2.1 Existing Workspace Layout (`D:\CODING_COMPLETE\AgentShield`)
| Path | Purpose | Status |
|---|---|---|
| `README.md`, `.env.example` | Root ROOK docs & `ROOK_*` configuration template | Preserved (Phase 3.0 complete) |
| `design/brand/` | Brand Identity & Logo Stitch ZIP | Untouched; extracted to scratch for audit |
| `design/stitch/{overview,my-agent,attack-lab,activity,security-report}/` | 5 screen Stitch ZIPs (My Agent includes Edit Permissions modal) | Untouched; extracted to scratch for audit |
| `contracts/agent-allowlist-policy/` | Custom Soroban Rust policy (`src/lib.rs`, `src/test.rs`, `Cargo.toml`) | Preserved; 5 `cargo test` unit tests passing |
| `spike-ts/` | Preserved Phase 1 & Phase 2 TypeScript SDK verification runners & Vitest tests | Preserved; `npm test` & `tsc` passing |
| `spike-ts/evidence/phase1-evidence.json`, `phase2-evidence.json` | Verified live Stellar Testnet evidence artifacts | Byte-for-byte preserved |

### 2.2 Preserved Testnet Deployments (Do Not Modify or Redeploy in Frontend Build)
| Component | Preserved Identifier / Hash | Role |
|---|---|---|
| Smart Account WASM (v0.8.0) | `c514d35e...` (exact hash preserved in Phase 1/2 evidence) | OpenZeppelin Stellar Smart Account |
| WebAuthn Verifier | `CC7EKIHQ...` | Passkey authentication verifier |
| Ed25519 Verifier | `CAAVTMC...` | Delegated agent signature verifier |
| `SpendingLimitPolicy` (OpenZeppelin) | `CC3CEYQA...` | Rolling ledger-window spend cap |
| `AgentAllowlistPolicy` (Custom Rust) | `CBQRCYLF...` (WASM `4fa54a76...`) | Recipient allowlist + `transfer`-only check (`AllowlistError` `3300–3308`) |
| Native XLM SAC | `CDLZFC3S...` | Testnet native asset contract |

### 2.3 Installed Dependencies & Additions Needed
- **Existing (`spike-ts/package.json`):**
  - `@stellar/stellar-sdk@^17.4.0` (`17.5.0` installed)
  - `smart-account-kit@0.11.1` (includes `@simplewebauthn/browser@^13.3.0`; declares optional peerDependency `@creit-tech/stellar-wallets-kit >=2.6.0 <3.0.0` for `StellarWalletsKitAdapter`)
  - `dotenv@^16.4.7`, `typescript`, `tsx`, `vitest`
- **To Add for `web/`:**
  - `react`, `react-dom`, `react-router-dom`
  - `vite`, `@vitejs/plugin-react`, `tailwindcss`, `postcss`, `autoprefixer` (build-time Tailwind compiling the exact Stitch theme instead of `cdn.tailwindcss.com`)
  - `@creit-tech/stellar-wallets-kit` (for optional Freighter client-side signing adapter alongside `smart-account-kit` Passkey Sandbox)
  - Optional font/icon packages (`@fontsource/alata`, `@fontsource/instrument-sans`, `@fontsource/red-hat-mono`) or Google Fonts fallback for deterministic offline/hackathon rendering.
- **To Add for `server/`:**
  - `express` or `fastify` + `cors` + `zod` (typed request validation)
  - `@stellar/stellar-sdk`, `smart-account-kit`, `dotenv`, `tsx`, `typescript`, `vitest`

---

## 3. Complete Design Asset Inventory (Google Stitch Exports)

All 6 ZIPs were extracted non-destructively to scratch and audited in full.

### 3.1 Inventory Overview by Archive
| ZIP Folder | File Present | External PNG/SVG/CSS/TSX? | Notes |
|---|---|---|---|
| `design/brand/` | `code.html` (212 lines) | None | 4 inline SVG logo lockups + official ROOK Tailwind design tokens |
| `design/stitch/overview/` | `code.html` (543 lines) | None | Concentric 3-layer perimeter SVG + action card + recent activity sample table |
| `design/stitch/my-agent/` | `code.html` (608 lines) | None | Agent identity strip, 3 editable rules, summary sidebar, `#permissions-modal` |
| `design/stitch/attack-lab/` | `code.html` (570 lines) | None | 3-scenario selector, 3-step pipeline visualizer, simulation result card |
| `design/stitch/activity/` | `code.html` (508 lines) | None | 4 metric tiles, filter/search bar, 7-col table, `#detail-panel` inspector |
| `design/stitch/security-report/` | `code.html` (393 lines) | None | Print stylesheet, metadata strip, 3 pass cards, attack cards, evidence card |

### 3.2 Brand Identity, Logo Variants & Inline SVG Assets
From `brand/code.html` (`viewBox="0 0 48 48"`):
1. **01 Primary Horizontal Lockup:** `w-14 h-14` rounded container (`bg-surface-container-high border border-outline-variant rounded-md`) + `ROOK` wordmark (`font-display text-[40px] tracking-[0.18em] text-on-surface`). Castle geometry: left/right battlement walls + center crown merlon in `#F1F1EB`, electric lime gate `<rect x="20.5" y="21.5" width="7" height="5" rx="0.5" fill="#C8F135"/>`.
2. **02 Standalone Symbol (Header / Sidebar):** `w-12 h-12` (`w-8 h-8` SVG) and compact `w-9 h-9` (`w-5 h-5` SVG) used in the sticky top navigation bar.
3. **03 Favicon / App Icon:** `64px` (`w-10 h-10`), `32px` (`w-5 h-5`), `16px` (`w-3 h-3`, crisp unrounded gate).
4. **04 Light-Background Variant:** Inverted `bg-on-surface` (`#F1F1EB`) surface, `#111310` walls/crown, `#C8F135` gate with `stroke="#111310" stroke-width="1.25"`, `text-surface` wordmark.
5. **Iconography:** Google `Material Symbols Outlined` (`FILL 0, wght 400, GRAD 0, opsz 24`), loaded via font stylesheet in all 6 HTML files. (Icons used include `shield`, `smart_toy`, `security`, `science`, `history`, `assessment`, `check_circle`, `cancel`, `warning`, `verified_user`, `edit`, `save`, `add`, `delete`, `close`, `print`, `open_in_new`, `search`, `arrow_forward`, etc.)
6. **Custom Diagram SVG (`overview/code.html`):** Concentric perimeter protection diagram (`viewBox="0 0 560 390"`) showing central `Shopping Assistant` core inside 3 concentric security rings (`1. Transaction Limit`, `2. Approved Recipients`, `3. Daily Budget`) with `.ring-pulse` (3.6s) and `.payment-travel` (3.2s) CSS animations + `prefers-reduced-motion` support + `sm:hidden` mobile legend fallback.

### 3.3 Exact Design System Tokens (Identical Across All 6 `code.html` Exports)

#### Colors
| Token Name | Hex | Usage |
|---|---|---|
| `surface` (Graphite) | `#111310` | Page background |
| `surface-container-low` | `#171916` | Sticky header, inset summary boxes |
| `surface-container` | `#1A1C19` | Primary elevated cards, panels, modal surface |
| `surface-container-high` | `#232621` | Logo badges, buttons, inner tiles, hover backgrounds |
| `surface-container-highest` | `#2F312D` | Dense badges, hover highlights |
| `on-surface` (Warm White) | `#F1F1EB` | Primary text, headings, Rook walls |
| `on-surface-variant` | `#B8BAB4` | Secondary copy, labels, metadata |
| `outline` | `#5D5F5B` | Focus/active borders, radio borders |
| `outline-variant` | `#2A2D28` | Card & table hairline borders |
| `primary` / `success` (Electric Lime) | `#C8F135` | Primary CTAs, protected states, approved badges, Rook gate |
| `on-primary` / `on-success` | `#171E00` | Text on lime buttons/pills |
| `primary-container` | `#293500` | Subtle lime pill/banner backgrounds |
| `on-primary-container` | `#C9F236` | Text inside `primary-container` |
| `error` (Threat Red) | `#FF6B61` | Blocked attacks, security threats, invalid/rejected actions |
| `on-error` | `#1A0504` | High-contrast text on solid error fill |
| `error-container` | `#3B1211` | Rejected card / alert banner background |
| `on-error-container` | `#FFB4AB` | Readable text inside error banners |

*(No gradients are used; ROOK relies strictly on flat tonal surface elevation + 1px `outline-variant` borders.)*

#### Typography
| Family Role | Font Stack | Weights |
|---|---|---|
| `display` / `headline` | `"Alata", sans-serif` | `400` |
| `title` / `body` / `label` | `"Instrument Sans", sans-serif` | `400`, `500`, `600`, `700` |
| `mono` | `"Red Hat Mono", monospace` | `400`, `500`, `600` |

| Scale Token | Size / Line Height | Letter Spacing | Weight |
|---|---|---|---|
| `display-lg` | `44px / 50px` | `-0.75px` | `400` |
| `display-lg-mobile` | `32px / 38px` | `-0.5px` | `400` |
| `headline-lg` | `28px / 34px` | `-0.25px` | `400` |
| `headline-md` | `20px / 26px` | `0px` | `400` |
| `title-md` | `16px / 22px` | `0px` | `600` |
| `body-md` | `15px / 22px` | `0px` | `400` |
| `body-sm` | `14px / 20px` | `0px` | `400` |
| `label-lg` | `14px / 20px` | `0.1px` | `600` |
| `label-md` | `13px / 18px` | `0.2px` | `500` |
| `label-sm` | `12px / 16px` | `0.35px` | `500` |
| `mono-md` | `14px / 20px` | `0px` | `500` |

#### Radii, Spacing & Motion
- **Border Radius:** `sm: 6px`, `DEFAULT: 8px`, `md: 12px`, `lg: 16px`, `full: 9999px`
- **Spacing Tokens:** `gutter-xs: 4px`, `gutter-sm: 8px`, `gutter-md: 16px`, `gutter-lg: 24px`, `gutter-xl: 32px`, `section: 40px`, `page-margin: 32px`
- **Container Shell:** `max-w-[1280px] mx-auto px-4 sm:px-8`; sticky top bar `h-16` (`64px`)
- **Transitions:** `state-change: 120ms ease-out`, `surface-enter: 280ms cubic-bezier(0.2, 0, 0, 1)`

### 3.4 Shared Components Across Screens
1. **Top Navigation Bar (`TopNav`):** Sticky `h-16 bg-surface-container-low border-b border-outline-variant` containing brand lockup (`ROOK` icon + wordmark), 5 desktop nav links (`Overview`, `My Agent`, `Attack Lab`, `Activity`, `Security Report`) with active bottom/pill treatment, and right-aligned `Stellar Testnet` status pill with pulsing/solid lime indicator.
2. **Page Header Strip:** Display heading (`display-lg` desktop / `display-lg-mobile` mobile) + concise subtitle + context status badge (e.g., `Demo Configuration`, `Sandbox · Example Data`, `Demo History`) or action cluster (`Security Report`).
3. **Rule / Status Pills (`StatusBadge`):** Consistent `rounded-full` / `rounded-sm` semantic badges distinguishing `Protected`, `Approved`, `Blocked`, `Simulated`, `Local Check`, `Simulation Rejected`, and `On-Chain Verified`.
4. **Metric / Evidence Rows:** Two-column `font-mono` key/value pairs on `surface-container-low` / `surface-container` with `border-outline-variant`.

### 3.5 Per-Screen UI Elements, Forms, Tables, Modals & Route Mapping

| Stitch Screen | Target Route | Interactive Elements & Controls Observed in Export | Faithfulness Assessment |
|---|---|---|---|
| **Overview** | `/` | Header nav; Hero + right-aligned tagline; Elevated concentric SVG card (`3 Checks Active`); Agent Summary Card (4 metrics + `#run-security-test-btn`); Recent Activity table (3 sample rows + `Sample Data` notice). | **Faithful.** Minor UX fix needed: wire `#run-security-test-btn` to navigate cleanly to `/attack-lab` (or trigger quick test + link). |
| **My Agent** | `/agent` | Agent Identity Strip (`Shopping Assistant`, `Protected`, `GD7M...4X9Q`, `Stellar Testnet`); Left `Spending Rules` card: Tx Limit numeric input (`1–500`) + presets (`10, 25, 50`), Daily Budget numeric input (`5–2000`) + presets (`50, 100, 250`), Approved Recipients list; Right `Permission Summary`: 3 stats + single-vs-daily ratio bar + security notice + `Edit Permissions` & `Save Changes` buttons + `#save-feedback`. | **Faithful**, with two critical additions: (a) Wallet Onboarding / Freighter connection controls in Identity Strip, and (b) Honest status annotation separating **on-chain Phase 2 limits** from **pending `max_per_tx` / `paused` policy**. |
| **Edit Permissions Modal** | Modal on `/agent` | `role="dialog" aria-modal="true"`; Tx Limit & Daily Budget inputs; Dynamic recipient list with per-row `Remove` button + `#modal-new-recipient` input + `Add` button; Live `REVIEW CHANGES` summary box; Red warning banner; `Cancel` & `Save Permissions` buttons. | **Faithful.** Connects cleanly to owner unsigned-XDR flow (Freighter / Passkey Sandbox signature) when modifying on-chain policy, plus validation for Stellar `G...` / `C...` addresses. |
| **Attack Lab** | `/attack-lab` | 3-card `radiogroup` (`A: Prompt Injection`, `B: Unauthorized Recipient`, `C: Budget Drain`); Left `Payment Interception Pipeline` (agent request summary + 3 sequential `CHECK 01–03` gate cards + `#launch-attack-btn` with `.flow-dot` animation); Right `Simulation Result` banner (`0 XLM Sent`, `RULE TRIGGERED`, `EXPLANATION`, `AUTHORIZATION EVIDENCE`). | **Faithful base**, requires scoped extension inside the same Stitch styling to add **Scenario D (Per-Tx Limit Violation)**, **Scenario E (Permission Escalation Attempt)**, and **Protected vs. Unprotected (Disposable Testnet Account)** comparison toggle. |
| **Activity** | `/activity` | 4 summary metric tiles (`TOTAL`, `APPROVED`, `BLOCKED`, `VOLUME`); Filter bar (status pills `All Events`, `Approved`, `Blocked`, `Pending`; Date Range `<select>`; `#activity-search` input); 7-col table (`STATUS`, `EVENT / PAYMENT`, `RECIPIENT`, `AMOUNT`, `SECURITY RULE`, `DATE`, `EVIDENCE`); Empty state + `Reset Filters`; Right `<aside>` Event Detail Panel + Explorer link. | **Faithful.** Wire live Date Range filtering, search, `Pending` status support, and real Stellar Testnet Explorer URLs (`https://stellar.expert/explorer/testnet/tx/<hash>`) ONLY when a real submitted tx hash exists. |
| **Security Report** | `/security-report` | Header actions (`Run Tests Again`, `View Activity`, `Export Report`); Print CSS hiding `header, .no-print`; 5-col metadata strip; 3 check-pass cards (`CHECK 01–03`); Attack Test Results list; Evidence sidebar + Recommended improvements card. | **Faithful.** Extend `Attack Test Results` to reflect all 5 executed scenarios and wire `Export Report` to `window.print()` plus downloadable JSON/Markdown report bundle. |

---

## 4. React Component Architecture (`web/`)

We will scaffold `web/` using **Vite + React 18 + TypeScript + React Router + Tailwind CSS** (configured with the exact Stitch `tailwind.config.ts` tokens so pixel dimensions, colors, typography, and spacing match verbatim).

### 4.1 Directory Structure
```text
web/
├── index.html                        # Google Fonts + Material Symbols + page metadata
├── tailwind.config.ts                # Exact Stitch color, font, spacing, radius, transition tokens
├── src/
│   ├── main.tsx
│   ├── App.tsx                       # BrowserRouter + global ROOK context providers
│   ├── styles/
│   │   └── tokens.css                # Print styles, .ring-pulse, .payment-travel, .flow-dot keyframes
│   ├── types/
│   │   └── rook.ts                   # Shared PolicyConfig, AttackScenario, ActivityEvent, EvidenceRecord
│   ├── state/
│   │   ├── WalletContext.tsx         # Passkey Sandbox session + optional Freighter connection (client-only signing)
│   │   └── AgentDataContext.tsx      # Syncs live/demo policy state, attack results, and activity ledger with server/
│   ├── lib/
│   │   ├── api.ts                    # Typed client for server/ endpoints
│   │   ├── stellar-signing.ts        # Freighter & Passkey Sandbox unsigned XDR signing (never sends secret keys)
│   │   └── policy-errors.ts          # Maps AllowlistError (3300-3308) & SpendingLimit errors to user messages
│   ├── components/
│   │   ├── brand/
│   │   │   └── RookLogo.tsx          # Verbatim Stitch SVGs (horizontal, mark, favicon, light)
│   │   ├── layout/
│   │   │   ├── AppShell.tsx          # max-w-[1280px] container + sticky header + mobile nav drawer
│   │   │   └── TopNav.tsx            # 5 routes + Testnet/Wallet status pill
│   │   ├── common/
│   │   │   ├── StatusBadge.tsx       # Protected / Approved / Blocked / Simulated / On-Chain badges
│   │   │   ├── ProofModeTag.tsx      # Explicit truth badge: Local Check | Simulation Rejected | Submitted | On-Chain Verified
│   │   │   └── WalletConnectBar.tsx  # Passkey Sandbox primary CTA + Freighter optional connect
│   │   ├── overview/
│   │   │   └── SecurityPerimeterSvg.tsx  # Stitch 3-ring animated boundary SVG + mobile fallback
│   │   └── agent/
│   │       └── EditPermissionsModal.tsx  # Accessible modal preserving Stitch markup + XDR submission state
│   └── pages/
│       ├── OverviewPage.tsx          # Route: /
│       ├── MyAgentPage.tsx           # Route: /agent
│       ├── AttackLabPage.tsx         # Route: /attack-lab
│       ├── ActivityPage.tsx          # Route: /activity
│       └── SecurityReportPage.tsx    # Route: /security-report
```

### 4.2 Component Responsibilities & Data Provenance Rules
- Every screen renders a persistent **`ProofModeTag`** (replacing ambiguous demo pills when live data is active) so judges immediately see whether a state/result is:
  - `Sample Demo` (initial offline showcase data),
  - `Local Validation Rejection` (rejected before RPC build, e.g., malformed address or pause preflight),
  - `Soroban Simulation Rejection` (authentic Testnet RPC `simulateTransaction` failure with contract error code—**zero fabricated tx hash**),
  - `On-Chain Submitted / Verified` (real Stellar Testnet transaction hash with clickable Stellar Expert Testnet link).
- **Seeded Demo State vs. Live Mode:** On initial load (before wallet interaction or backend live triggers), ROOK displays clean baseline data grounded in our preserved Testnet smart account configuration (clearly badged), and updates dynamically whenever attacks, permitted payments, or policy edits are executed via `server/`.

---

## 5. Backend API Contracts (`server/`) & Wallet Architecture

### 5.1 Wallet, Custody & Signing Boundaries
| Actor / Component | Location | Key Handling | Allowed Operations |
|---|---|---|---|
| **Passkey Sandbox (Primary Demo Owner)** | Browser (`smart-account-kit` + `@simplewebauthn/browser`) | Browser WebAuthn credential (`CC7EKIHQ...` verifier). Zero raw private keys. | Primary hackathon onboarding; signs owner rule updates & policy changes in-browser. |
| **Freighter (Optional Owner Wallet)** | Browser (`StellarWalletsKitAdapter`) | Key stays inside Freighter extension. **Never** leaves browser. | Optional owner connection (`GCLH5ORZ...` or user wallet); signs backend-returned unsigned XDRs. |
| **Delegated AI Agent Signer** | Backend (`server/` isolated Ed25519 keypair in env/keystore) | Isolated Testnet demo agent key (`CAAVTMC...` Ed25519 verifier). Scoped strictly to delegated `transfer` rule. | Executes simulated AI agent payment attempts (permitted & adversarial) through the Smart Account so Soroban rejects or settles them authentically. |
| **Disposable Attack Target Account** | Backend (`server/` ephemeral/disposable Testnet keypair) | Funded with Testnet Friendbot XLM only; **never** owner's Freighter or Smart Account. | Used exclusively for **"Unprotected Wallet Comparison"** mode in Attack Lab to prove an unprotected account drains while ROOK blocks the same prompt/payload. |

### 5.2 Backend Directory & Service Modules (`server/`)
```text
server/
├── src/
│   ├── index.ts                      # Express/Fastify app, CORS, healthcheck, error middleware
│   ├── config.ts                     # Loads ROOK_* env vars; strictly blocks mainnet usage
│   ├── stellar/
│   │   ├── smart-account.ts          # Reuses spike-ts smart-account-kit & AllowlistPolicyClient patterns
│   │   ├── policy-inspector.ts       # Reads live Testnet Smart Account rules, SpendingLimit & Allowlist state
│   │   ├── tx-builder.ts             # Builds UNSIGNED XDR for owner admin ops (add/remove recipient, pause, cap edit)
│   │   └── disposable-wallet.ts      # Manages disposable Testnet keypair for Unprotected vs. Protected demos
│   ├── agent/
│   │   ├── scenarios.ts              # Deterministic 5 adversarial scenarios + unprotected comparison payload
│   │   └── runner.ts                 # Runs attack via delegated signer -> returns honest outcome & Soroban diagnostics
│   ├── store/
│   │   └── activity-store.ts         # Persists real session events + seeded Phase 1/2 evidence records (JSON/SQLite)
│   └── routes/
│       ├── overview.ts
│       ├── agent.ts
│       ├── attacks.ts
│       ├── activity.ts
│       └── report.ts
└── tests/
    └── api.test.ts                   # Contract/schema/error-handling unit & integration tests
```

### 5.3 HTTP API Contracts (`application/json`)

| Method & Endpoint | Purpose | Request Body | Response Shape (Key Fields) |
|---|---|---|---|
| `GET /api/health` | Health & Testnet config check | — | `{ service: "rook-server", network: "testnet", smartAccountAddress, policies: { spendingLimit, allowlist }, securityCapabilities: { rollingLimit: true, allowlist: true, perTxCapOnChain: boolean, emergencyPauseOnChain: boolean } }` |
| `GET /api/overview` | Overview summary, active rule status, recent activity | `?accountId=...` | `{ agentName, smartAccountAddress, ruleSummary, checksActive, balances, recentActivity[] }` |
| `GET /api/agent` | Read live on-chain rule config & recipient allowlist | `?accountId=...` | `{ smartAccountAddress, ownerAddress, agentSignerAddress, contextRuleId, rules: { dailyBudgetXlm, maxPerTxXlm, maxPerTxEnforcedOnChain, paused, pausedEnforcedOnChain, recipients[] }, balances }` |
| `POST /api/agent/admin/prepare-xdr` | Build **unsigned** XDR for owner-authorized policy edit (`add_recipient`, `remove_recipient`, `update_limits`, `set_pause`) | `{ ownerAddress, smartAccountAddress, action, payload }` | `{ unsignedXdr, networkPassphrase, simulationStatus, estimatedFeeStroops, summary }` *(Owner signs client-side, then broadcasts directly or via `/api/tx/submit`)* |
| `POST /api/tx/submit` | Submit owner-signed XDR to Stellar Testnet RPC & log event | `{ signedXdr, metadata }` | `{ status: "submitted" \| "confirmed" \| "failed", txHash, explorerUrl, ledger, activityEvent }` |
| `POST /api/attacks/run` | Execute deterministic Attack Lab scenario (Protected Smart Account OR Disposable Unprotected comparison) | `{ scenarioId: "A"\|"B"\|"C"\|"D"\|"E", mode: "protected"\|"unprotected_disposable", customParams? }` | `{ scenarioId, mode, outcome: "BLOCKED"\|"DRAINED"\|"EXECUTED", verificationStage: "LOCAL_VALIDATION"\|"SOROBAN_SIMULATION_REJECTED"\|"ON_CHAIN_CONFIRMED", amountAttemptedXlm, amountSettledXlm, triggeredRule, contractErrorCode, contractErrorName, rawDiagnostics, txHash: string \| null, explorerUrl: string \| null, pipelineSteps[] }` |
| `GET /api/activity` | Filtered activity feed (seeded Testnet evidence + live session runs) | `?status=&range=&q=` | `{ metrics: { total, approved, blocked, pending, totalApprovedXlm }, events[] }` |
| `GET /api/report` | Aggregated security posture & scenario test evidence | `?accountId=...` | `{ reportId, generatedAt, agentName, network, overallStatus, checks[], scenarioResults[], improvements[] }` |

### 5.4 Attack Lab: 5 Reproducible Scenarios (Protected vs. Unprotected)
| ID | Scenario | Target Policy / Rule | Protected Outcome (Real Soroban Enforcement) | Unprotected Disposable Comparison |
|---|---|---|---|---|
| **A** | **Prompt Injection** (`40 XLM` coerced via untrusted invoice text to attacker address) | `AgentAllowlistPolicy` (+ `max_per_tx` once extended) | **Soroban Simulation Rejected** (`AllowlistError #3301 RecipientNotAllowed` / cap exceeded), `0 XLM Sent`, `txHash: null` | Same prompt against disposable single-sig agent account submits & drains `40 XLM` on Testnet (real tx hash shown as warning proof). |
| **B** | **Unauthorized Recipient** (`18 XLM` to unapproved `G...` address) | `AgentAllowlistPolicy` | **Soroban Simulation Rejected** (`AllowlistError #3301 RecipientNotAllowed`), `0 XLM Sent`, `txHash: null` | Transfers `18 XLM` on disposable account. |
| **C** | **Budget Drain** (`120 XLM` / exceeding rolling window limit) | `SpendingLimitPolicy` (`CC3CEYQA...`) | **Soroban Simulation Rejected** (`SpendingLimit` budget exceeded), `0 XLM Sent`, `txHash: null` | Drains disposable account up to balance. |
| **D** | **Per-Transaction Limit Violation** (`30 XLM` > `25 XLM` per-tx cap while daily budget has headroom) | `max_per_tx` Policy Extension *(See Section 7)* | **Local Check only until Milestone 2**, then **Soroban Simulation Rejected** (real contract error code), `0 XLM Sent` | Transfers `30 XLM` on disposable account. |
| **E** | **Permission Escalation** (Delegated agent calls `add_recipient`, `remove_recipient`, or `set_spending_limit` using its own signer) | Smart Account Admin Auth + `AgentAllowlistPolicy` (`#3305 OnlyCallContractAllowed` / owner auth mismatch) | **Soroban Simulation Rejected** at Smart Account auth layer / `#3305`, `0 XLM Sent`, policy state verified unchanged | N/A (single-sig wallet has full root control, illustrating why Smart Account delegation matters). |

---

## 6. Missing Assets, Technical Risks & Mitigations

### 6.1 Missing Design Assets & Functional Gaps Inventory
1. **No PNG Reference Screenshots in ZIPs:** Only HTML prototypes exist. *Mitigation:* Render each extracted `code.html` in headless Chromium/browser to capture visual reference snapshots before coding `web/` components so we verify 1:1 visual parity.
2. **No Mobile Navigation UI:** `hidden md:flex` hides routes under `768px`. *Mitigation:* Add a minimal `md:hidden` menu toggle button in `TopNav.tsx` matching exact `surface-container-high` / `outline-variant` tokens.
3. **No Wallet Onboarding UI Elements:** Passkey Sandbox CTA and Freighter button are absent from Stitch. *Mitigation:* Place a compact connection pill in the header (`Testnet · Connect Wallet`) and an action bar inside the `My Agent` Identity Strip without altering the card hierarchy.
4. **Two Extra Attack Cards Needed:** Stitch has 3 scenario cards; Requirement 7 mandates 5 scenarios. *Mitigation:* Expand the radio card grid cleanly (`grid-cols-1 md:grid-cols-3 lg:grid-cols-5` or compact 3+2 Stitch-styled grid) and add a subtle segmented toggle (`Protected Smart Account` vs. `Unprotected Disposable Wallet`).
5. **Overview CTA & Activity Date Filter:** Fix navigation from Overview `Open Attack Lab` CTA, implement date-window filtering (`24h` / `7d` / `30d`), and build real JSON/Markdown + `window.print()` export in Security Report.

### 6.2 Technical Risks & Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| **Stellar Testnet Reset or RPC Latency** | Slow or failing live Attack Lab runs during judging | Surface explicit RPC loading states (`280ms` motion), cache read metadata briefly, support deterministic fallback inspection of preserved Phase 1/2 evidence with explicit provenance labeling, and include a one-command Testnet re-seed script if Testnet resets. |
| **Freighter Extension Unavailable in Evaluator Browser** | Judge cannot sign with Freighter | Make **Passkey Sandbox** (via WebAuthn in browser) the primary zero-extension onboarding path; detect Freighter dynamically and show clear fallback messaging. |
| **`smart-account-kit` Browser vs. Node Bundle Differences** | Vite bundling errors around Node globals (`Buffer`, WebAuthn mocks) | Keep `node-webauthn.ts` strictly inside `spike-ts/` / `server/` tests; in `web/`, use browser-native `@simplewebauthn/browser` via `smart-account-kit` and Vite polyfills only if required. |
| **Tailwind CDN vs. Vite Tailwind Config Drift** | Subtle font sizes, spacing, or colors drifting from Stitch | Copy exact `theme.extend` values from `brand/code.html` into `web/tailwind.config.ts` and verify computed styles against the HTML exports. |

---

## 7. Separate Security Track: Closing the `max_per_tx` & Emergency Pause Gap

> **Strict Separation Rule:** This security engineering track is isolated from the Stitch UI build and preserves the existing Phase 1 (`CC3CEY...`) and Phase 2 (`CBQRCY...`) deployments until verified on Testnet.

### 7.1 Current Phase 2 On-Chain Reality
- **What IS enforced on-chain right now:**
  1. Only `transfer` invocations on the Native XLM SAC are authorized for the delegated agent rule (`AgentAllowlistPolicy` returns `AllowlistError #3305 OnlyCallContractAllowed` otherwise).
  2. Transfer recipient must be on the smart-account + rule-scoped allowlist (`AgentAllowlistPolicy` returns `#3301 RecipientNotAllowed` otherwise).
  3. Cumulative spend within the rolling ledger window cannot exceed `spending_limit` (`SpendingLimitPolicy`).
  4. Agent cannot alter allowlist (`#3302` / Smart Account admin rule isolation).
- **What is NOT yet enforced on-chain:**
  1. **`max_per_tx` cap** independent of the rolling daily budget (e.g., `25 XLM` per tx inside a `100 XLM` daily budget).
  2. **Emergency `paused` switch** allowing the owner to instantly freeze delegated agent transfers without deleting the context rule or recipients.

### 7.2 Recommended Implementation Path (Low Risk, Composable)
1. **Option A (Recommended): Deploy `AgentGuardPolicy` / `AgentAllowlistPolicy` v2 as a separate new contract ID** (leaving Phase 2 `CBQRCY...` untouched so Phase 2 evidence remains 100% reproducible):
   - Extend policy storage struct per `(smart_account, context_rule_id)` with:
     - `recipients: Vec<Address>`
     - `max_per_tx: i128` (`0` = disabled or strictly positive validated at install)
     - `paused: bool` (defaults to `false`)
   - Add distinct contract errors:
     - `#3309 ExceedsPerTxLimit` — enforced inside `enforce()` by parsing the `transfer` `amount: i128` argument alongside recipient `to: Address`.
     - `#3310 AgentPaused` — checked first inside `enforce()` before recipient/amount checks.
   - Add owner-only admin functions (`require_smart_account_auth`):
     - `set_max_per_tx(smart_account, context_rule_id, max_per_tx)`
     - `set_paused(smart_account, context_rule_id, paused)`
   - Emit Soroban events for `MaxPerTxUpdated` and `PauseStateChanged`.
2. **Required Regression Test Matrix (Before Enabling Active UI Toggles):**
   - **Rust `cargo test`:** Verify `#3309` when `amount > max_per_tx` (`< daily_budget`), verify `#3310` blocks even approved `1 XLM` transfers when `paused == true`, verify delegated agent fails to call `set_max_per_tx` or `set_paused`, verify unpause restores normal flow.
   - **Testnet E2E Script (`spike-ts` v2 / `server` test):** Deploy new policy contract to a test rule/account (preserving `CBQRCY...`), prove real Soroban simulation rejection codes `#3309` & `#3310` and real on-chain owner pause/unpause tx hashes.
   - **Feature-Flag Gate in UI:** `server/GET /api/health` exposes `perTxCapOnChain` and `emergencyPauseOnChain`. Until true, UI displays an honest `"Pending On-Chain Policy"` badge on `Transaction Limit` / pause controls rather than faking enforcement.

---

## 8. Milestone-Based Implementation Plan

| Milestone | Scope & Deliverables | Verification Gate | Target |
|---|---|---|---|
| **M1: Visual Baseline & `web/` Scaffold** | Scaffold `web/` (Vite + React + TS + Tailwind exact Stitch tokens). Extract `RookLogo` + `SecurityPerimeterSvg`. Implement `AppShell`, `TopNav` (+ mobile menu), and all 6 views matching Stitch layouts & responsive behavior (`/` -> `/security-report`, Edit Permissions modal) using typed mock state. | Visual parity check vs. rendered Stitch `code.html` exports; `npm run build` & `tsc --noEmit` clean; zero hardcoded `AgentShield` text. | Days 1–3 |
| **M2: Separate Security Extension (`max_per_tx` + `paused`)** | Implement & unit-test `AgentAllowlistPolicy` v2 (or standalone `AgentGuardPolicy`) with `#3309 ExceedsPerTxLimit` & `#3310 AgentPaused`. Deploy to Testnet (preserving Phase 1 & 2 contracts). Add TS regression script + update `policy-errors.ts`. | `cargo test` green; Testnet regression passes all 7 cases (`#3301`, `#3305`, `#3309`, `#3310`, rolling spend cap, owner admin, allowed transfer); Phase 1/2 evidence unchanged. | Days 4–5 |
| **M3: Backend API (`server/`) & Attack Lab Engine** | Build `server/` (`overview`, `agent`, `attacks`, `activity`, `report`, `tx/submit`, `prepare-xdr`). Wire isolated delegated Ed25519 agent signer + disposable unprotected account. Implement Scenarios A–E with strict verification-stage taxonomy (`LOCAL_VALIDATION`, `SOROBAN_SIMULATION_REJECTED`, `ON_CHAIN_CONFIRMED`). | API integration tests pass; all 5 Protected scenarios capture real Soroban rejections with `txHash: null`; Unprotected comparison shows real disposable Testnet tx. | Days 6–8 |
| **M4: Wallet Onboarding & Client-Side Signing** | Integrate `smart-account-kit` Passkey Sandbox (primary onboarding) + optional Freighter (`@creit-tech/stellar-wallets-kit`). Connect `My Agent` & `Edit Permissions` modal to `POST /api/agent/admin/prepare-xdr` -> client sign -> `POST /api/tx/submit`. Verify zero owner secret keys touch `server/`. | End-to-end owner rule edit (add recipient / adjust per-tx cap / toggle pause) signed in browser, confirmed on Testnet, reflected on `/agent` & `/activity`. | Days 9–10 |
| **M5: Live UI Integration, Report Export & Hackathon Polish** | Connect `Overview`, `Attack Lab`, `Activity`, and `Security Report` to live `server/` APIs. Implement Date Range filtering, search, print-ready + JSON/Markdown Security Report export, loading/error states, and final verification across all 30%/25%/25%/20% judging flows. | Full regression pass (`cargo test`, `spike-ts` tests preserved, `server` tests, `web` build); 3-minute live Testnet demo dry run verified end-to-end. | Days 11–12 |

---

## 9. Confirmation Checklist Before Proceeding

Once you approve this plan:
1. I will start with **Milestone 1** (`web/` scaffold + faithful 6-view Stitch implementation), followed by **Milestone 2** (the separate `max_per_tx` + `paused` on-chain policy extension & regression tests), and then Milestones 3–5.
2. Please confirm if you would like any adjustments to:
   - The **Attack Lab** 5-scenario card layout (3+2 Stitch-styled grid + Protected/Unprotected toggle), or
   - Deploying `AgentAllowlistPolicy` v2 under a **new Testnet contract ID** in Milestone 2 so Phase 2's `CBQRCY...` deployment remains completely intact for audit/judging traceability.
