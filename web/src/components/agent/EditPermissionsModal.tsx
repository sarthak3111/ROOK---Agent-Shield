import { useEffect, useState } from 'react';
import type { RecipientEntry } from '../../types/rook';
import { RookMarkSvg } from '../brand/RookLogo';

interface EditPermissionsModalProps {
  open: boolean;
  agentName: string;
  initialTxLimit: number;
  initialDailyBudget: number;
  initialRecipients: RecipientEntry[];
  liveModeLabel?: string;
  onClose: () => void;
  onSave: (next: {
    txLimitXlm: number;
    dailyBudgetXlm: number;
    recipients: RecipientEntry[];
  }) => void | Promise<void>;
}

export function EditPermissionsModal({
  open,
  agentName,
  initialTxLimit,
  initialDailyBudget,
  initialRecipients,
  liveModeLabel,
  onClose,
  onSave,
}: EditPermissionsModalProps) {
  const [txLimit, setTxLimit] = useState(String(initialTxLimit));
  const [dailyBudget, setDailyBudget] = useState(String(initialDailyBudget));
  const [recipients, setRecipients] = useState<RecipientEntry[]>(initialRecipients);
  const [newRecipient, setNewRecipient] = useState('');

  useEffect(() => {
    if (open) {
      setTxLimit(String(initialTxLimit));
      setDailyBudget(String(initialDailyBudget));
      setRecipients(initialRecipients);
      setNewRecipient('');
    }
  }, [open, initialTxLimit, initialDailyBudget, initialRecipients]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const parsedTx = Math.max(1, Number.parseInt(txLimit, 10) || 25);
  const parsedBudget = Math.max(5, Number.parseInt(dailyBudget, 10) || 100);

  const handleAddRecipient = () => {
    const trimmed = newRecipient.trim();
    if (!trimmed) return;
    const looksLikeAddress =
      (trimmed.startsWith('G') || trimmed.startsWith('C')) && trimmed.length >= 10;
    const entry: RecipientEntry = {
      id: `rec-${Date.now()}`,
      label: looksLikeAddress ? 'Custom Stellar Address' : trimmed,
      addressDisplay: looksLikeAddress
        ? `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`
        : 'Demo Address',
      addressFull: looksLikeAddress ? trimmed : undefined,
      modeTag: looksLikeAddress ? 'Testnet' : 'Demo',
    };
    setRecipients((prev) => [...prev, entry]);
    setNewRecipient('');
  };

  return (
    <div
      id="permissions-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      className="fixed inset-0 z-50 bg-surface/80 flex items-center justify-center p-gutter-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-md bg-surface-container border border-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
        <header className="flex items-start justify-between gap-gutter-md pb-gutter-sm border-b border-outline-variant">
          <div className="flex flex-col gap-gutter-xs">
            <div className="flex items-center gap-gutter-sm">
              <RookMarkSvg className="w-5 h-5 shrink-0" variant="dark" decorative />
              <h2 id="modal-title" className="font-headline text-headline-md text-on-surface">
                Edit spending permissions
              </h2>
              <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-surface-container-high border border-outline-variant text-on-surface-variant font-mono text-label-sm">
                {liveModeLabel ? liveModeLabel : 'Demo prototype'}
              </span>
            </div>
            <p className="font-body text-body-sm text-on-surface-variant">
              {liveModeLabel
                ? 'Authorized changes prepare unsigned Testnet XDRs for client-side signing.'
                : 'Demo values until the backend is connected.'}
            </p>
          </div>
          <button
            id="modal-close-btn"
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container-high border border-outline-variant text-on-surface hover:bg-surface-container-highest"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
              close
            </span>
          </button>
        </header>

        <div className="flex flex-col gap-gutter-md">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-md">
            <div className="flex flex-col gap-gutter-xs">
              <label htmlFor="modal-tx-limit" className="font-label text-label-md text-on-surface">
                Maximum per-transaction amount
              </label>
              <div className="relative flex items-center">
                <input
                  id="modal-tx-limit"
                  type="number"
                  min={1}
                  max={500}
                  value={txLimit}
                  onChange={(e) => setTxLimit(e.target.value)}
                  className="w-full rounded bg-surface-container-high border border-outline-variant px-gutter-md py-gutter-xs pr-12 font-mono text-mono-md text-on-surface tabular-nums focus:border-primary focus:ring-1 focus:ring-primary"
                />
                <span className="absolute right-3 font-mono text-label-sm text-on-surface-variant">
                  XLM
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <label
                htmlFor="modal-daily-budget"
                className="font-label text-label-md text-on-surface"
              >
                Maximum daily budget
              </label>
              <div className="relative flex items-center">
                <input
                  id="modal-daily-budget"
                  type="number"
                  min={5}
                  max={2000}
                  value={dailyBudget}
                  onChange={(e) => setDailyBudget(e.target.value)}
                  className="w-full rounded bg-surface-container-high border border-outline-variant px-gutter-md py-gutter-xs pr-12 font-mono text-mono-md text-on-surface tabular-nums focus:border-primary focus:ring-1 focus:ring-primary"
                />
                <span className="absolute right-3 font-mono text-label-sm text-on-surface-variant">
                  XLM
                </span>
              </div>
            </div>
          </div>

          {/* Approved recipient addresses */}
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-on-surface">
              Approved recipient addresses
            </span>
            <ul
              id="modal-recipients-list"
              className="divide-y divide-outline-variant rounded bg-surface-container-low border border-outline-variant px-gutter-md"
            >
              {recipients.length === 0 ? (
                <li className="py-gutter-xs font-body text-body-sm text-on-surface-variant">
                  No demo recipients left — add at least one recipient before saving.
                </li>
              ) : (
                recipients.map((rec) => (
                  <li
                    key={rec.id}
                    className="py-gutter-xs flex items-center justify-between gap-gutter-sm"
                  >
                    <span className="font-body text-body-sm text-on-surface">
                      {rec.label}{' '}
                      <span className="font-mono text-label-sm text-on-surface-variant">
                        ({rec.addressDisplay})
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRecipients((prev) => prev.filter((item) => item.id !== rec.id))
                      }
                      className="remove-recipient-btn text-error font-mono text-label-sm hover:underline"
                    >
                      Remove
                    </button>
                  </li>
                ))
              )}
            </ul>
            <div className="flex items-center gap-gutter-xs pt-gutter-xs">
              <input
                id="modal-new-recipient"
                type="text"
                value={newRecipient}
                onChange={(e) => setNewRecipient(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddRecipient();
                  }
                }}
                placeholder="Add recipient label or G... address"
                className="flex-1 rounded bg-surface-container-high border border-outline-variant px-gutter-md py-gutter-xs font-body text-body-sm text-on-surface placeholder:text-on-surface-variant focus:border-primary focus:ring-1 focus:ring-primary"
              />
              <button
                id="modal-add-recipient-btn"
                type="button"
                onClick={handleAddRecipient}
                className="px-gutter-md py-gutter-xs rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-lg hover:bg-surface-container-highest"
              >
                Add
              </button>
            </div>
          </div>

          {/* Review changes before saving */}
          <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-sm flex items-center justify-between gap-gutter-sm">
            <span className="font-mono text-label-sm text-on-surface-variant">REVIEW CHANGES</span>
            <span
              id="modal-review-summary"
              className="font-mono text-label-sm text-primary tabular-nums"
            >
              {parsedTx} XLM / tx · {parsedBudget} XLM / day · {recipients.length} recipients
            </span>
          </div>

          {/* Warning */}
          <div className="rounded bg-error-container/50 border border-error/40 p-gutter-sm flex items-start gap-gutter-sm">
            <span
              className="material-symbols-outlined text-error text-[18px] mt-0.5 shrink-0"
              aria-hidden="true"
            >
              warning
            </span>
            <p className="font-body text-body-sm text-on-error-container text-pretty">
              Changing permissions immediately updates what {agentName} is authorized to spend.
            </p>
          </div>
        </div>

        <footer className="pt-gutter-sm border-t border-outline-variant flex items-center justify-end gap-gutter-sm">
          <button
            id="modal-cancel-btn"
            type="button"
            onClick={onClose}
            className="px-gutter-md py-gutter-xs min-h-[40px] rounded bg-surface-container-high border border-outline-variant text-on-surface font-label text-label-lg hover:bg-surface-container-highest"
          >
            Cancel
          </button>
          <button
            id="modal-save-btn"
            type="button"
            onClick={() => {
              onSave({
                txLimitXlm: parsedTx,
                dailyBudgetXlm: parsedBudget,
                recipients,
              });
              onClose();
            }}
            className="px-gutter-lg py-gutter-xs min-h-[40px] rounded bg-primary text-on-primary font-label text-label-lg hover:bg-on-primary-container"
          >
            Save Permissions
          </button>
        </footer>
      </div>
    </div>
  );
}
