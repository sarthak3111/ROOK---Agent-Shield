import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Keypair, scValToNative } from '@stellar/stellar-sdk';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { encodeGuardInstallScVal } from '../lib/passkey-kit';

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('ROOK M1 Frontend Navigation & Stitch Views', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Overview hero, 3 security checks diagram, and sample activity', () => {
    renderAt('/');
    expect(screen.getByRole('heading', { name: 'Your agent. Your rules.' })).toBeInTheDocument();
    expect(screen.getByText('Every payment passes 3 security checks')).toBeInTheDocument();
    expect(screen.getByText('Sample Data')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Open Attack Lab/i })).toBeInTheDocument();
  });

  it('navigates across all five routes cleanly without legacy AgentShield branding', () => {
    renderAt('/');

    fireEvent.click(screen.getByRole('link', { name: 'My Agent' }));
    expect(screen.getByRole('heading', { name: 'Your agent. Your permissions.' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Attack Lab' }));
    expect(screen.getByRole('heading', { name: 'Put your agent to the test.' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Activity' }));
    expect(screen.getByRole('heading', { name: 'Every action. Accounted for.' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Security Report' }));
    expect(screen.getByRole('heading', { name: "Your agent's security report." })).toBeInTheDocument();

    expect(document.body.textContent).not.toMatch(/AgentShield/i);
  });

  it('toggles mobile navigation drawer and allows route switching', () => {
    renderAt('/');

    const toggle = screen.getByRole('button', { name: /Open navigation menu/i });
    fireEvent.click(toggle);

    const mobileNav = screen.getByRole('navigation', { name: 'Mobile primary navigation' });
    fireEvent.click(within(mobileNav).getByRole('link', { name: 'Attack Lab' }));
    expect(screen.getByRole('heading', { name: 'Put your agent to the test.' })).toBeInTheDocument();
  });

  it('opens Edit Permissions modal on /agent and updates demo permissions locally', () => {
    renderAt('/agent');

    fireEvent.click(screen.getByRole('button', { name: /Edit Permissions/i }));
    const dialog = screen.getByRole('dialog', { name: 'Edit spending permissions' });
    expect(dialog).toBeInTheDocument();

    const newRecInput = within(dialog).getByPlaceholderText('Add recipient label or G... address');
    fireEvent.change(newRecInput, { target: { value: 'Hardware Lab Vendor' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(within(dialog).getByText(/Hardware Lab Vendor/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save Permissions' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('4 Demo Addresses')).toBeInTheDocument();
  });

  it('switches Attack Lab scenarios across all 5 threats and updates result summary', () => {
    renderAt('/attack-lab');

    fireEvent.click(screen.getByRole('radio', { name: /SCENARIO B/i }));
    expect(screen.getByText('Blocked · Unknown')).toBeInTheDocument();
    expect(screen.getByText('SIM-UR-3912')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /SCENARIO D/i }));
    expect(screen.getByText('SIM-TX-6104')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /SCENARIO E/i }));
    expect(screen.getByText('SIM-PE-9012')).toBeInTheDocument();
  });

  it('opens Wallet modal with Passkey Sandbox and Freighter tabs and never asks for secret keys', () => {
    renderAt('/');

    fireEvent.click(screen.getByRole('button', { name: /Connect Wallet/i }));
    const dialog = screen.getByRole('dialog', { name: 'Owner Wallet & Passkey Sandbox' });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /CREATE PASSKEY SMART ACCOUNT/i })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Freighter Extension/i }));
    expect(within(dialog).getByText(/ROOK never requests or stores secret keys/i)).toBeInTheDocument();
    expect(within(dialog).queryByPlaceholderText(/S\.\.\./i)).not.toBeInTheDocument();
  });

  it('filters Activity rows by status, search, and resets filters cleanly', () => {
    renderAt('/activity');

    fireEvent.click(screen.getByRole('button', { name: 'Pending' }));
    expect(screen.getByText('No matching events')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Reset Filters' }));
    expect(screen.getAllByText('Approved payment').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByPlaceholderText('Search recipient or ID...'), {
      target: { value: 'REJ-AUTH-4019' },
    });
    expect(screen.getByText('Unauthorized recipient')).toBeInTheDocument();
  });

  it('encodes AgentGuardPolicy install parameters in deterministic alphabetical Soroban struct order', () => {
    const recipient = Keypair.random().publicKey();
    const guardVal = encodeGuardInstallScVal({
      allowedRecipients: [recipient],
      maxPerTxXlm: 25,
      paused: false,
    });
    const decoded = scValToNative(guardVal) as {
      allowed_recipients: string[];
      max_per_tx: bigint;
      paused: boolean;
    };
    expect(decoded.allowed_recipients).toEqual([recipient]);
    expect(decoded.max_per_tx).toBe(250_000_000n);
    expect(decoded.paused).toBe(false);
  });

  it('shows offline warning banner and never falsely claims Live Testnet when backend fails', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));

    renderAt('/');

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Backend offline/i);
    });
    expect(screen.getByText('Sample Data')).toBeInTheDocument();
    expect(screen.queryByText('Live Testnet')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Retry Connection/i })).toBeInTheDocument();

    fetchSpy.mockRestore();
  });
});
