import type { ReactNode } from 'react';
import { useRookDemo } from '../../state/RookDemoContext';
import { useWallet } from '../../state/WalletContext';
import { WalletModal } from '../wallet/WalletModal';
import { TopNav } from './TopNav';

export function AppShell({ children }: { children: ReactNode }) {
  const { isWalletModalOpen, closeWalletModal, freighter, openWalletModal } = useWallet();
  const { backendOnline, loading, syncError, health, refreshAll } = useRookDemo();

  const wrongNetwork = freighter.connected && !freighter.isTestnet;
  const custodyDegraded = backendOnline && health?.custodyHealthy === false;
  const offlineAfterLoad = !loading && !backendOnline && Boolean(syncError);

  return (
    <div className="bg-surface text-on-surface font-body antialiased min-h-screen flex flex-col">
      <TopNav />

      {(wrongNetwork || custodyDegraded || offlineAfterLoad) && (
        <div
          role="alert"
          className="border-b border-error/40 bg-error-container/70 text-on-error-container px-gutter-md lg:px-gutter-xl py-2"
        >
          <div className="max-w-[1280px] mx-auto flex flex-wrap items-center justify-between gap-2 font-mono text-label-sm">
            {wrongNetwork ? (
              <>
                <span>
                  Wrong network detected in Freighter ({freighter.network || 'Unknown'}). Switch
                  Freighter to Stellar Testnet before signing.
                </span>
                <button
                  type="button"
                  onClick={openWalletModal}
                  className="underline text-on-surface hover:opacity-80"
                >
                  Open Wallet Settings
                </button>
              </>
            ) : custodyDegraded ? (
              <span>
                Runtime custody state failed validation — automated Testnet agent execution is
                safely disabled until demo-runtime.json is repaired.
              </span>
            ) : (
              <>
                <span>
                  Backend offline ({syncError}) — displaying clearly labelled Sample Demo preview
                  only.
                </span>
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="px-2 py-0.5 rounded bg-surface-container border border-outline-variant text-on-surface hover:border-primary"
                >
                  Retry Connection
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-gutter-md lg:px-gutter-xl py-gutter-lg lg:py-gutter-xl flex flex-col gap-gutter-lg">
        {children}
      </main>
      <WalletModal open={isWalletModalOpen} onClose={closeWalletModal} />
    </div>
  );
}
