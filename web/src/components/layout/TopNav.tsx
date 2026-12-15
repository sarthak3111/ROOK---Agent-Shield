import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { truncateStellarAddress } from '../../lib/constants';
import { useWallet } from '../../state/WalletContext';
import { RookHeaderLockup } from '../brand/RookLogo';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', end: true },
  { to: '/agent', label: 'My Agent', end: false },
  { to: '/attack-lab', label: 'Attack Lab', end: false },
  { to: '/activity', label: 'Activity', end: false },
  { to: '/security-report', label: 'Security Report', end: false },
] as const;

export function TopNav() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { passkeySession, freighter, activeSigner, openWalletModal } = useWallet();

  const walletChipLabel =
    activeSigner === 'passkey' && passkeySession
      ? `Passkey: ${truncateStellarAddress(passkeySession.contractId, 4, 4)}`
      : freighter.connected && freighter.address
        ? `Freighter: ${truncateStellarAddress(freighter.address, 4, 4)}`
        : passkeySession
          ? `Passkey: ${truncateStellarAddress(passkeySession.contractId, 4, 4)}`
          : 'Connect Wallet';

  const hasConnectedWallet = Boolean(
    passkeySession || (freighter.connected && freighter.isTestnet),
  );

  return (
    <header className="border-b border-outline-variant bg-surface-container-low sticky top-0 z-30">
      <div className="max-w-[1280px] mx-auto px-gutter-md lg:px-gutter-xl h-16 flex items-center justify-between gap-gutter-lg">
        {/* Brand */}
        <Link
          to="/"
          onClick={() => setMobileOpen(false)}
          className="flex items-center gap-gutter-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary rounded shrink-0"
        >
          <RookHeaderLockup />
        </Link>

        {/* Desktop Navigation Links (verbatim Stitch md+ layout) */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center">
          <ul
            data-component-id="list-interactive"
            data-component-type="list"
            data-component-variant="interactive"
            className="flex items-center gap-gutter-xs"
          >
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    isActive
                      ? 'px-gutter-md py-gutter-sm rounded bg-surface-container-high text-on-surface font-label text-label-lg transition-colors duration-state-change ease-state-change'
                      : 'px-gutter-md py-gutter-sm rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors duration-state-change ease-state-change font-label text-label-lg'
                  }
                >
                  <span data-design-text-token="label-lg">{item.label}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        {/* Wallet + Stellar Testnet Indicator + Mobile Menu Toggle (< md only) */}
        <div className="flex items-center gap-gutter-sm shrink-0">
          <button
            type="button"
            onClick={openWalletModal}
            className={`hidden sm:inline-flex items-center gap-1.5 px-gutter-md py-gutter-xs rounded-full border font-mono text-label-sm transition-colors duration-state-change ease-state-change focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
              hasConnectedWallet
                ? 'bg-primary/15 border-primary/50 text-primary hover:bg-primary/20'
                : 'bg-surface-container-high border-outline-variant text-on-surface hover:border-primary/60'
            }`}
          >
            <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
              {hasConnectedWallet ? 'verified_user' : 'account_balance_wallet'}
            </span>
            <span>{walletChipLabel}</span>
          </button>

          <span
            data-component-id="badge-status"
            data-component-type="badge"
            data-component-variant="status"
            role="status"
            className="inline-flex items-center gap-gutter-sm px-gutter-md py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface font-mono"
          >
            <span
              data-component-id="badge-dot"
              data-component-type="badge"
              data-component-variant="dot"
              aria-hidden="true"
              className="inline-block w-2 h-2 rounded-full bg-primary"
            />
            <span data-design-text-token="label-sm" className="text-label-sm">
              Stellar Testnet
            </span>
          </span>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-primary-nav"
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container-high border border-outline-variant text-on-surface hover:bg-surface-container-highest focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary transition-colors duration-state-change ease-state-change"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              {mobileOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer (< md) */}
      {mobileOpen && (
        <nav
          id="mobile-primary-nav"
          aria-label="Mobile primary navigation"
          className="md:hidden border-t border-outline-variant bg-surface-container-low px-gutter-md py-gutter-sm"
        >
          <ul className="flex flex-col gap-gutter-xs">
            {NAV_ITEMS.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    isActive
                      ? 'block px-gutter-md py-gutter-sm rounded bg-surface-container-high text-on-surface font-label text-label-lg'
                      : 'block px-gutter-md py-gutter-sm rounded text-on-surface-variant hover:text-on-surface hover:bg-surface-container font-label text-label-lg'
                  }
                >
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
          <div className="mt-gutter-sm pt-gutter-sm border-t border-outline-variant sm:hidden">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                openWalletModal();
              }}
              className="w-full px-gutter-md py-gutter-sm rounded bg-surface-container-high border border-outline-variant text-on-surface font-mono text-label-sm flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                account_balance_wallet
              </span>
              <span>{walletChipLabel}</span>
            </button>
          </div>
        </nav>
      )}
    </header>
  );
}
