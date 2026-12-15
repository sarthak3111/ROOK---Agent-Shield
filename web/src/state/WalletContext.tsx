import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { ApiHealthResponse } from '../lib/api';
import {
  connectFreighterWallet,
  inspectFreighterState,
  signSmartAccountAdminXdrWithFreighter,
  signWithFreighterExtension,
  type FreighterConnectionInfo,
} from '../lib/freighter';
import {
  addFreighterOwnerToPasskeyAccount,
  createPasskeySmartAccount,
  executePasskeyAdminTx,
  loadSavedPasskeySession,
  reconnectPasskeySmartAccount,
  savePasskeySession,
  type PasskeyKitContracts,
  type PasskeySandboxSession,
} from '../lib/passkey-kit';

export type ActiveSignerKind = 'passkey' | 'freighter' | null;

interface WalletContextValue {
  freighter: FreighterConnectionInfo;
  freighterLoading: boolean;
  passkeySession: PasskeySandboxSession | null;
  passkeyLoading: boolean;
  passkeyError: string | null;
  activeSigner: ActiveSignerKind;
  setActiveSigner: (kind: ActiveSignerKind) => void;
  isWalletModalOpen: boolean;
  openWalletModal: () => void;
  closeWalletModal: () => void;
  connectFreighter: () => Promise<FreighterConnectionInfo>;
  disconnectFreighter: () => void;
  refreshFreighter: () => Promise<void>;
  signXdrWithFreighter: (unsignedXdr: string) => Promise<{ signedTxXdr: string; signerAddress: string }>;
  signAdminXdrWithFreighter: (params: {
    unsignedXdr: string;
    smartAccountAddress: string;
    accountWasmHash?: string;
  }) => Promise<{ signedTxXdr: string; signerAddress: string }>;
  createPasskeyAccount: (opts: {
    label?: string;
    agentSignerPublicKey?: string | null;
    approvedRecipients?: string[];
    maxPerTxXlm?: number;
    dailyBudgetXlm?: number;
    contracts?: PasskeyKitContracts;
  }) => Promise<PasskeySandboxSession>;
  reconnectPasskey: (contracts?: PasskeyKitContracts) => Promise<PasskeySandboxSession | null>;
  disconnectPasskey: () => void;
  attachFreighterCoSigner: (contracts?: PasskeyKitContracts) => Promise<{ txHash: string | null }>;
  executePasskeyAdmin: (params: {
    targetContract: string;
    targetFn: string;
    targetArgs: unknown[];
    contracts?: PasskeyKitContracts;
  }) => Promise<{ txHash: string | null; success: boolean; errorMessage?: string }>;
}

const DEFAULT_FREIGHTER: FreighterConnectionInfo = {
  installed: false,
  connected: false,
  address: null,
  network: null,
  networkPassphrase: null,
  isTestnet: false,
  error: null,
};

const WalletContext = createContext<WalletContextValue | null>(null);

export function healthToPasskeyContracts(health: ApiHealthResponse | null): PasskeyKitContracts | undefined {
  if (!health) return undefined;
  return {
    accountWasmHash: health.contracts.accountWasmHash,
    webauthnVerifier: health.contracts.webauthnVerifier,
    ed25519Verifier: health.contracts.ed25519Verifier,
    spendingLimitPolicy: health.contracts.spendingLimitPolicy,
    agentGuardPolicy: health.contracts.agentGuardPolicy,
    nativeXlmSac: health.contracts.nativeXlmSac,
  };
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [freighter, setFreighter] = useState<FreighterConnectionInfo>(DEFAULT_FREIGHTER);
  const [freighterLoading, setFreighterLoading] = useState(false);
  const [passkeySession, setPasskeySession] = useState<PasskeySandboxSession | null>(() => {
    if (typeof window === 'undefined') return null;
    return loadSavedPasskeySession();
  });
  const [passkeyLoading, setPasskeyLoading] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [activeSigner, setActiveSigner] = useState<ActiveSignerKind>(() => {
    if (typeof window !== 'undefined' && loadSavedPasskeySession()) return 'passkey';
    return null;
  });
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false);

  const refreshFreighter = useCallback(async () => {
    const info = await inspectFreighterState();
    setFreighter(info);
    if (info.connected && info.isTestnet) {
      setActiveSigner((prev) => prev ?? 'freighter');
    }
  }, []);

  useEffect(() => {
    void refreshFreighter();
  }, [refreshFreighter]);

  const connectFreighter = useCallback(async () => {
    setFreighterLoading(true);
    try {
      const info = await connectFreighterWallet();
      setFreighter(info);
      setActiveSigner('freighter');
      return info;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to connect Freighter wallet.';
      setFreighter((prev) => ({ ...prev, error: msg }));
      throw err;
    } finally {
      setFreighterLoading(false);
    }
  }, []);

  const disconnectFreighter = useCallback(() => {
    setFreighter(DEFAULT_FREIGHTER);
    setActiveSigner((prev) => (prev === 'freighter' ? (passkeySession ? 'passkey' : null) : prev));
  }, [passkeySession]);

  const signXdrWithFreighter = useCallback(
    async (unsignedXdr: string) => {
      if (!freighter.connected || !freighter.address) {
        throw new Error('Freighter wallet is not connected.');
      }
      return signWithFreighterExtension(unsignedXdr, freighter.address);
    },
    [freighter],
  );

  const signAdminXdrWithFreighter = useCallback(
    async (params: {
      unsignedXdr: string;
      smartAccountAddress: string;
      accountWasmHash?: string;
    }) => {
      if (!freighter.connected || !freighter.address) {
        throw new Error('Freighter wallet is not connected.');
      }
      return signSmartAccountAdminXdrWithFreighter({
        unsignedXdr: params.unsignedXdr,
        smartAccountAddress: params.smartAccountAddress,
        freighterAddress: freighter.address,
        accountWasmHash: params.accountWasmHash,
      });
    },
    [freighter],
  );

  const createPasskeyAccount = useCallback(
    async (opts: {
      label?: string;
      agentSignerPublicKey?: string | null;
      approvedRecipients?: string[];
      maxPerTxXlm?: number;
      dailyBudgetXlm?: number;
      contracts?: PasskeyKitContracts;
    }) => {
      setPasskeyLoading(true);
      setPasskeyError(null);
      try {
        const created = await createPasskeySmartAccount(opts);
        setPasskeySession(created);
        setActiveSigner('passkey');
        return created;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to create Passkey Smart Account.';
        setPasskeyError(msg);
        throw err;
      } finally {
        setPasskeyLoading(false);
      }
    },
    [],
  );

  const reconnectPasskey = useCallback(async (contracts?: PasskeyKitContracts) => {
    setPasskeyLoading(true);
    setPasskeyError(null);
    try {
      const restored = await reconnectPasskeySmartAccount(contracts);
      setPasskeySession(restored);
      if (restored) setActiveSigner('passkey');
      return restored;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to reconnect Passkey session.';
      setPasskeyError(msg);
      return null;
    } finally {
      setPasskeyLoading(false);
    }
  }, []);

  const disconnectPasskey = useCallback(() => {
    savePasskeySession(null);
    setPasskeySession(null);
    setPasskeyError(null);
    setActiveSigner((prev) => (prev === 'passkey' ? (freighter.connected ? 'freighter' : null) : prev));
  }, [freighter.connected]);

  const attachFreighterCoSigner = useCallback(
    async (contracts?: PasskeyKitContracts) => {
      if (!passkeySession) {
        throw new Error('Create or connect a Passkey Smart Account first.');
      }
      if (!freighter.connected || !freighter.address || !freighter.isTestnet) {
        throw new Error('Connect Freighter on Stellar Testnet first.');
      }
      setPasskeyLoading(true);
      setPasskeyError(null);
      try {
        const res = await addFreighterOwnerToPasskeyAccount({
          session: passkeySession,
          freighterAddress: freighter.address,
          contracts,
        });
        setPasskeySession(loadSavedPasskeySession());
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to add Freighter co-signer.';
        setPasskeyError(msg);
        throw err;
      } finally {
        setPasskeyLoading(false);
      }
    },
    [passkeySession, freighter],
  );

  const executePasskeyAdmin = useCallback(
    async (params: {
      targetContract: string;
      targetFn: string;
      targetArgs: unknown[];
      contracts?: PasskeyKitContracts;
    }) => {
      if (!passkeySession) {
        throw new Error('No Passkey Sandbox session connected.');
      }
      setPasskeyLoading(true);
      setPasskeyError(null);
      try {
        return await executePasskeyAdminTx({
          session: passkeySession,
          targetContract: params.targetContract,
          targetFn: params.targetFn,
          targetArgs: params.targetArgs,
          contracts: params.contracts,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Passkey admin execution failed.';
        setPasskeyError(msg);
        throw err;
      } finally {
        setPasskeyLoading(false);
      }
    },
    [passkeySession],
  );

  const value = useMemo<WalletContextValue>(
    () => ({
      freighter,
      freighterLoading,
      passkeySession,
      passkeyLoading,
      passkeyError,
      activeSigner,
      setActiveSigner,
      isWalletModalOpen,
      openWalletModal: () => setIsWalletModalOpen(true),
      closeWalletModal: () => setIsWalletModalOpen(false),
      connectFreighter,
      disconnectFreighter,
      refreshFreighter,
      signXdrWithFreighter,
      signAdminXdrWithFreighter,
      createPasskeyAccount,
      reconnectPasskey,
      disconnectPasskey,
      attachFreighterCoSigner,
      executePasskeyAdmin,
    }),
    [
      freighter,
      freighterLoading,
      passkeySession,
      passkeyLoading,
      passkeyError,
      activeSigner,
      isWalletModalOpen,
      connectFreighter,
      disconnectFreighter,
      refreshFreighter,
      signXdrWithFreighter,
      signAdminXdrWithFreighter,
      createPasskeyAccount,
      reconnectPasskey,
      disconnectPasskey,
      attachFreighterCoSigner,
      executePasskeyAdmin,
    ],
  );

  return <WalletContext.Provider value={value}>{children}</WalletContext.Provider>;
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error('useWallet must be used within WalletProvider');
  }
  return ctx;
}
