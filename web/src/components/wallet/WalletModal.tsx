import { useEffect, useState } from 'react';
import { rookApi } from '../../lib/api';
import { explorerTxUrl, truncateStellarAddress } from '../../lib/constants';
import { healthToPasskeyContracts, useWallet } from '../../state/WalletContext';
import { useRookDemo } from '../../state/RookDemoContext';
import { RookMarkSvg } from '../brand/RookLogo';

interface WalletModalProps {
  open: boolean;
  onClose: () => void;
}

export function WalletModal({ open, onClose }: WalletModalProps) {
  const {
    freighter,
    freighterLoading,
    passkeySession,
    passkeyLoading,
    passkeyError,
    activeSigner,
    setActiveSigner,
    connectFreighter,
    disconnectFreighter,
    createPasskeyAccount,
    disconnectPasskey,
    attachFreighterCoSigner,
  } = useWallet();

  const { health, ruleSummary, selectAccountPreset, refreshAll } = useRookDemo();

  const [tab, setTab] = useState<'passkey' | 'freighter'>('passkey');
  const [ownerLabel, setOwnerLabel] = useState('ROOK Owner Passkey');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleCreatePasskey = async () => {
    setErrorMessage(null);
    setStatusMessage(
      'Provisioning Testnet fee sponsor & awaiting browser WebAuthn passkey confirmation...',
    );
    try {
      let effectiveHealth = health;
      let effectiveSummary = ruleSummary;
      if (!effectiveSummary?.agentSignerPublicKey) {
        const [freshHealth, freshOverview] = await Promise.all([
          effectiveHealth ? Promise.resolve(effectiveHealth) : rookApi.getHealth().catch(() => null),
          rookApi.getOverview().catch(() => null),
        ]);
        if (freshHealth) effectiveHealth = freshHealth;
        if (freshOverview?.ruleSummary) effectiveSummary = freshOverview.ruleSummary;
      }

      const session = await createPasskeyAccount({
        label: ownerLabel.trim() || 'ROOK Owner Passkey',
        agentSignerPublicKey: effectiveSummary?.agentSignerPublicKey ?? null,
        approvedRecipients: effectiveSummary?.allowedRecipients.map((r) => r.address) ?? [],
        maxPerTxXlm: effectiveSummary?.maxPerTxXlm ?? 25,
        dailyBudgetXlm: effectiveSummary?.dailyBudgetXlm ?? 100,
        contracts: healthToPasskeyContracts(effectiveHealth),
      });
      selectAccountPreset('passkey', session.contractId);
      setStatusMessage(
        session.agentRuleInstalled
          ? `Passkey Smart Account deployed on Testnet with AgentGuardPolicy + SpendingLimitPolicy (Rule ${session.agentRuleId ?? 1}).`
          : 'Passkey Smart Account deployed & funded on Stellar Testnet.',
      );
    } catch (err) {
      setStatusMessage(null);
      setErrorMessage(err instanceof Error ? err.message : 'Passkey onboarding failed.');
    }
  };

  const handleConnectFreighter = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const info = await connectFreighter();
      setStatusMessage(
        `Freighter connected on Stellar Testnet (${truncateStellarAddress(info.address ?? '')}). Client-side signing only — secret keys never leave your browser.`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to connect Freighter.');
    }
  };

  const handleAttachCoSigner = async () => {
    setErrorMessage(null);
    setStatusMessage('Signing Rule 0 owner co-signer update with Passkey...');
    try {
      const res = await attachFreighterCoSigner(healthToPasskeyContracts(health));
      setStatusMessage(
        res.txHash
          ? `Freighter G... address authorized as Rule 0 co-signer (${truncateStellarAddress(res.txHash, 6, 6)}).`
          : 'Freighter co-signer registered on Rule 0.',
      );
      await refreshAll();
    } catch (err) {
      setStatusMessage(null);
      setErrorMessage(err instanceof Error ? err.message : 'Unable to attach Freighter co-signer.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] bg-surface-container border border-outline-variant rounded-md shadow-modal overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-gutter-lg py-gutter-md border-b border-outline-variant flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <RookMarkSvg className="w-6 h-6 shrink-0" variant="dark" decorative />
            <div>
              <h2 id="wallet-modal-title" className="font-headline text-title-lg text-on-surface">
                Owner Wallet & Passkey Sandbox
              </h2>
              <p className="font-mono text-label-sm text-on-surface-variant">
                Client-side Stellar Testnet signing • Owner keys stay in your browser
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wallet modal"
            className="w-8 h-8 rounded bg-surface-container-high border border-outline-variant text-on-surface-variant hover:text-on-surface inline-flex items-center justify-center"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>

        {/* Mode Switch Tabs */}
        <div className="px-gutter-lg pt-gutter-md flex gap-gutter-xs border-b border-outline-variant">
          <button
            type="button"
            onClick={() => {
              setTab('passkey');
              setErrorMessage(null);
            }}
            className={`px-gutter-md py-gutter-sm rounded-t font-label text-label-md border-b-2 transition-colors ${
              tab === 'passkey'
                ? 'border-primary text-primary bg-surface-container-high'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Passkey Sandbox (Primary Demo)
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('freighter');
              setErrorMessage(null);
            }}
            className={`px-gutter-md py-gutter-sm rounded-t font-label text-label-md border-b-2 transition-colors ${
              tab === 'freighter'
                ? 'border-primary text-primary bg-surface-container-high'
                : 'border-transparent text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Freighter Extension
          </button>
        </div>

        <div className="p-gutter-lg space-y-gutter-md">
          {tab === 'passkey' ? (
            <div className="space-y-gutter-md">
              <div className="p-gutter-md rounded bg-surface-container-low border border-outline-variant space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm uppercase tracking-wider text-primary">
                    Zero-Extension Smart Account Onboarding
                  </span>
                  <span className="font-mono text-label-sm text-on-surface-variant">
                    WebAuthn + Friendbot
                  </span>
                </div>
                <p className="text-body-sm text-on-surface-variant leading-relaxed">
                  Deploys a fresh Stellar Smart Account secured by your browser Passkey and attaches
                  M2 AgentGuardPolicy + SpendingLimitPolicy on Testnet.
                </p>
              </div>

              {passkeySession ? (
                <div className="p-gutter-md rounded bg-surface-container-high border border-primary/40 space-y-gutter-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-label-sm text-primary">
                      PASSKEY SMART ACCOUNT ACTIVE
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveSigner('passkey')}
                      className={`px-2 py-0.5 rounded font-mono text-label-sm ${
                        activeSigner === 'passkey'
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container border border-outline-variant text-on-surface-variant'
                      }`}
                    >
                      {activeSigner === 'passkey' ? 'Active Signer' : 'Use as Signer'}
                    </button>
                  </div>
                  <div className="font-mono text-body-sm text-on-surface break-all">
                    {passkeySession.contractId}
                  </div>
                  <div className="flex flex-wrap gap-gutter-sm font-mono text-label-sm text-on-surface-variant">
                    <span>
                      Rule Installed:{' '}
                      <strong className="text-on-surface">
                        {passkeySession.agentRuleInstalled
                          ? `Rule ${passkeySession.agentRuleId ?? 1} (Guard + Spending)`
                          : 'Default Owner Only'}
                      </strong>
                    </span>
                    {passkeySession.creationTxHash && (
                      <a
                        href={explorerTxUrl(passkeySession.creationTxHash)}
                        target="_blank"
                        rel="noreferrer"
                        className="text-primary underline hover:opacity-80"
                      >
                        Creation Tx ({truncateStellarAddress(passkeySession.creationTxHash, 6, 6)})
                      </a>
                    )}
                  </div>

                  <div className="pt-2 flex flex-wrap items-center gap-gutter-sm">
                    <button
                      type="button"
                      onClick={() => {
                        selectAccountPreset('passkey', passkeySession.contractId);
                        onClose();
                      }}
                      className="px-gutter-md py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:opacity-90"
                    >
                      Inspect in Dashboard
                    </button>
                    {freighter.connected && freighter.isTestnet && !passkeySession.freighterCoSignerAdded && (
                      <button
                        type="button"
                        disabled={passkeyLoading}
                        onClick={handleAttachCoSigner}
                        className="px-gutter-md py-gutter-sm rounded bg-surface-container border border-outline-variant text-on-surface font-label text-label-md hover:bg-surface-container-highest disabled:opacity-50"
                      >
                        Authorize Freighter as Co-Signer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={disconnectPasskey}
                      className="px-gutter-sm py-gutter-sm rounded text-on-surface-variant hover:text-error font-mono text-label-sm ml-auto"
                    >
                      Clear Session
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-gutter-sm">
                  <label className="block space-y-1">
                    <span className="font-mono text-label-sm text-on-surface-variant">
                      Passkey Credential Label
                    </span>
                    <input
                      type="text"
                      value={ownerLabel}
                      onChange={(e) => setOwnerLabel(e.target.value)}
                      placeholder="ROOK Owner Passkey"
                      className="w-full px-gutter-md py-gutter-sm rounded bg-surface-container-low border border-outline-variant text-on-surface font-mono text-body-sm focus:border-primary focus:outline-none"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={passkeyLoading}
                    onClick={handleCreatePasskey}
                    className="w-full py-gutter-sm px-gutter-md rounded bg-primary text-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
                  >
                    {passkeyLoading
                      ? 'Deploying Passkey Smart Account on Testnet...'
                      : 'CREATE PASSKEY SMART ACCOUNT'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-gutter-md">
              <div className="p-gutter-md rounded bg-surface-container-low border border-outline-variant space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-sm uppercase tracking-wider text-primary">
                    Freighter Browser Signing (G... Address)
                  </span>
                  <span className="font-mono text-label-sm text-on-surface-variant">
                    Unsigned XDR -&gt; Sign -&gt; Submit
                  </span>
                </div>
                <p className="text-body-sm text-on-surface-variant leading-relaxed">
                  Authorizes owner transactions via Freighter extension on Stellar Testnet. ROOK
                  never requests or stores secret keys or recovery phrases.
                </p>
              </div>

              {freighter.connected && freighter.address ? (
                <div className="p-gutter-md rounded bg-surface-container-high border border-primary/40 space-y-gutter-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-label-sm text-primary">
                      FREIGHTER CONNECTED ({freighter.network || 'TESTNET'})
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveSigner('freighter')}
                      className={`px-2 py-0.5 rounded font-mono text-label-sm ${
                        activeSigner === 'freighter'
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container border border-outline-variant text-on-surface-variant'
                      }`}
                    >
                      {activeSigner === 'freighter' ? 'Active Signer' : 'Use as Signer'}
                    </button>
                  </div>
                  <div className="font-mono text-body-sm text-on-surface break-all">
                    {freighter.address}
                  </div>
                  {!freighter.isTestnet && (
                    <div className="p-2 rounded bg-error-container border border-error/40 text-error text-body-sm">
                      Freighter is not on Stellar Testnet. Switch networks in Freighter before
                      signing.
                    </div>
                  )}
                  <div className="flex items-center gap-gutter-sm pt-1">
                    <button
                      type="button"
                      onClick={handleConnectFreighter}
                      disabled={freighterLoading}
                      className="px-gutter-md py-gutter-sm rounded bg-surface-container border border-outline-variant text-on-surface font-label text-label-sm hover:bg-surface-container-highest"
                    >
                      Refresh Account
                    </button>
                    <button
                      type="button"
                      onClick={disconnectFreighter}
                      className="px-gutter-sm py-gutter-sm rounded text-on-surface-variant hover:text-error font-mono text-label-sm ml-auto"
                    >
                      Disconnect
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={freighterLoading}
                  onClick={handleConnectFreighter}
                  className="w-full py-gutter-sm px-gutter-md rounded bg-primary text-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50"
                >
                  {freighterLoading ? 'Requesting Freighter Access...' : 'CONNECT FREIGHTER TESTNET'}
                </button>
              )}
            </div>
          )}

          {(statusMessage || errorMessage || passkeyError || freighter.error) && (
            <div
              className={`p-gutter-sm rounded border text-body-sm font-mono ${
                errorMessage || passkeyError || freighter.error
                  ? 'bg-error-container/60 border-error/40 text-error'
                  : 'bg-surface-container-low border-primary/40 text-primary'
              }`}
            >
              {errorMessage || passkeyError || freighter.error || statusMessage}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
