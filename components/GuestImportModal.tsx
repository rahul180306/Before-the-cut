"use client";

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  importGuestTicketsToCloud,
  type GuestImportInventory,
  type GuestImportSummary,
} from '@/lib/ticket-store';
import type { ShopProfile } from '@/lib/types';

export interface GuestImportModalProps {
  open: boolean;
  destinationUid: string;
  destinationEmail: string | null;
  shop: Pick<ShopProfile, 'shopId' | 'shopName' | 'shopCode' | 'ownerName'>;
  inventory: GuestImportInventory;
  getCurrentUid: () => string | null;
  onInventoryChanged: () => void;
  onClose: () => void;
}

export function GuestImportModal({
  open,
  destinationUid,
  destinationEmail,
  shop,
  inventory,
  getCurrentUid,
  onInventoryChanged,
  onClose,
}: GuestImportModalProps) {
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<GuestImportSummary | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(ev: KeyboardEvent) {
      if (ev.key === 'Escape' && !importing) {
        onClose();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, importing, onClose]);

  if (!open) return null;

  const runImport = async (sourceTicketIds?: string[]) => {
    if (importing) return;
    const total = sourceTicketIds ? sourceTicketIds.length : inventory.eligible.length;
    setImporting(true);
    setFatalError(null);
    setProgress({ done: 0, total });

    try {
      const result = await importGuestTicketsToCloud({
        destinationUid,
        getCurrentUid,
        ...(sourceTicketIds ? { sourceTicketIds } : {}),
        onProgress: (done, count) => {
          setProgress({ done, total: count });
        },
      });
      setSummary(result);
      onInventoryChanged();
    } catch (err) {
      setFatalError(
        err instanceof Error
          ? err.message
          : 'Could not start guest ticket import right now. Your local tickets are still saved in this browser.'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleClose = () => {
    if (importing) return;
    setSummary(null);
    setFatalError(null);
    setProgress(null);
    onClose();
  };

  const eligibleCount = inventory.eligible.length;
  const excludedCount = inventory.excludedSamples.length;
  const alreadySyncedCount = inventory.alreadyImported.length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="guest-import-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] fx-editorial-shadow">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[var(--fx-ink-line)] px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <CloudUpload className="h-5 w-5 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
            <h2
              id="guest-import-title"
              className="text-lg font-extrabold tracking-[-0.02em] text-[var(--fx-ink)]"
            >
              {summary ? 'Guest import summary' : 'Import local guest tickets'}
            </h2>
          </div>
          <button
            type="button"
            disabled={importing}
            onClick={handleClose}
            aria-label="Close"
            className="fx-focus inline-flex h-10 w-10 items-center justify-center rounded-[8px] hover:bg-[var(--fx-cream)] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          {/* Destination account identity */}
          <div className="rounded-[10px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream)] p-3.5 text-xs sm:text-sm">
            <div className="flex items-center gap-2 font-bold text-[var(--fx-ink)]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#173A1D]" aria-hidden="true" />
              <span>Destination shop account</span>
            </div>
            <dl className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs">
              <div>
                <dt className="text-[var(--fx-ink-muted)]">Owner</dt>
                <dd className="font-bold text-[var(--fx-ink)] break-words">
                  {shop.ownerName}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--fx-ink-muted)]">Verified email</dt>
                <dd className="font-semibold text-[var(--fx-ink)] break-all">
                  {destinationEmail || 'Verified Google account'}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--fx-ink-muted)]">Shop</dt>
                <dd className="font-bold text-[var(--fx-ink)] break-words">
                  {shop.shopName}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--fx-ink-muted)]">Shop code</dt>
                <dd className="font-mono font-bold tabular-nums text-[var(--fx-ink)]">
                  {shop.shopCode}
                </dd>
              </div>
            </dl>
          </div>

          {fatalError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-[10px] border-[1.5px] border-red-700 bg-red-50 p-3.5 text-xs sm:text-sm font-semibold text-red-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{fatalError}</span>
            </div>
          )}

          {/* Review step (before import finishes) */}
          {!summary && (
            <>
              {eligibleCount > 0 ? (
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-[var(--fx-ink)]">
                      Ready to copy to your account ({eligibleCount})
                    </h3>
                    <span className="text-xs font-medium text-[var(--fx-ink-muted)]">
                      Assigned new shop ticket numbers
                    </span>
                  </div>
                  <ul className="max-h-48 divide-y divide-[var(--fx-ink-line)] overflow-y-auto rounded-[10px] border border-[var(--fx-ink-line)] bg-white text-xs sm:text-sm">
                    {inventory.eligible.map((item) => (
                      <li
                        key={item.sourceTicketId}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[var(--fx-ink)] truncate">
                            {item.garment}
                          </p>
                          <p className="text-xs text-[var(--fx-ink-muted)] tabular-nums">
                            Local {item.ticketNumber} · Rev #{item.latestRevisionNumber} ·{' '}
                            {item.status}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-[5px] border border-[var(--fx-ink)]/25 bg-[var(--fx-cream)] px-2 py-0.5 text-[11px] font-bold text-[var(--fx-ink)]">
                          Guest ticket
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs leading-relaxed text-[var(--fx-ink-muted)]">
                    Full alteration fields, revision history, status, dates, and saved transcript turns will be copied atomically per ticket. Nothing is deleted from this browser on partial failure, and retries will not create duplicates.
                  </p>
                </div>
              ) : (
                <div className="rounded-[10px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream)] p-4 text-sm text-[var(--fx-ink)]">
                  <p className="font-bold">No new guest-created tickets to import.</p>
                  <p className="mt-1 text-xs text-[var(--fx-ink-muted)]">
                    {alreadySyncedCount > 0
                      ? `${alreadySyncedCount} guest-created ${alreadySyncedCount === 1 ? 'ticket has' : 'tickets have'} already been copied to this account.`
                      : 'Only demo sample tickets exist in this browser, which are kept separate from your real shop account.'}
                  </p>
                </div>
              )}

              {excludedCount > 0 && (
                <div className="rounded-[10px] border border-[var(--fx-ink)]/25 bg-[#F4F0E5] p-3.5 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-[var(--fx-ink)]">
                    <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Excluded demo &amp; sample tickets ({excludedCount})</span>
                  </div>
                  <ul className="mt-2 space-y-1 text-[var(--fx-ink-muted)]">
                    {inventory.excludedSamples.map((sample) => (
                      <li key={sample.sourceTicketId} className="flex flex-wrap justify-between gap-1">
                        <span className="font-semibold text-[var(--fx-ink)]">
                          {sample.ticketNumber} · {sample.garment}
                        </span>
                        <span>{sample.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {importing && progress && (
                <div
                  role="status"
                  className="flex items-center gap-2.5 rounded-[10px] border border-[var(--fx-ink)]/30 bg-[var(--fx-lilac)]/35 px-3.5 py-2.5 text-xs font-bold text-[var(--fx-ink)]"
                >
                  <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
                  <span>
                    Importing ticket {Math.min(progress.done + 1, progress.total)} of {progress.total}…
                  </span>
                </div>
              )}
            </>
          )}

          {/* Post-import summary */}
          {summary && (
            <div className="space-y-3.5">
              {summary.abortedReason && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[10px] border-[1.5px] border-amber-700 bg-amber-50 p-3.5 text-xs sm:text-sm font-semibold text-amber-950"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{summary.abortedReason}</span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-[10px] border border-[var(--fx-ink)]/25 bg-[#DDF4DF] p-3">
                  <p className="font-mono text-xl font-extrabold tabular-nums text-[#173A1D]">
                    {summary.imported.length}
                  </p>
                  <p className="text-[11px] font-bold text-[#173A1D]">Imported</p>
                </div>
                <div className="rounded-[10px] border border-[var(--fx-ink)]/25 bg-[var(--fx-cream)] p-3">
                  <p className="font-mono text-xl font-extrabold tabular-nums text-[var(--fx-ink)]">
                    {summary.alreadyImported.length}
                  </p>
                  <p className="text-[11px] font-bold text-[var(--fx-ink-muted)]">Already synced</p>
                </div>
                <div className="rounded-[10px] border border-[var(--fx-ink)]/25 bg-[#FBE9E7] p-3">
                  <p className="font-mono text-xl font-extrabold tabular-nums text-[#6E1E19]">
                    {summary.failed.length}
                  </p>
                  <p className="text-[11px] font-bold text-[#6E1E19]">Failed</p>
                </div>
              </div>

              {summary.imported.length > 0 && (
                <div className="rounded-[10px] border border-[var(--fx-ink-line)] bg-white p-3 text-xs">
                  <p className="flex items-center gap-1.5 font-bold text-[#173A1D]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copied to {shop.shopName}</span>
                  </p>
                  <ul className="mt-1.5 space-y-1 text-[var(--fx-ink)]">
                    {summary.imported.map((item) => (
                      <li key={item.sourceTicketId} className="flex justify-between gap-2 tabular-nums">
                        <span className="truncate font-semibold">{item.garment}</span>
                        <span className="font-mono font-bold shrink-0">
                          {item.sourceTicketNumber} → {item.cloudTicketNumber}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {summary.failed.length > 0 && (
                <div
                  role="alert"
                  className="rounded-[10px] border-[1.5px] border-red-800/60 bg-red-50 p-3.5 text-xs text-red-950"
                >
                  <p className="font-extrabold">
                    Could not import {summary.failed.length}{' '}
                    {summary.failed.length === 1 ? 'ticket' : 'tickets'} (kept safely in this browser):
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {summary.failed.map((item) => (
                      <li key={item.sourceTicketId} className="space-y-0.5">
                        <span className="font-bold">
                          {item.sourceTicketNumber} · {item.garment}:
                        </span>{' '}
                        <span>{item.error}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--fx-ink-line)] bg-[var(--fx-cream)]/60 px-5 py-3.5 sm:px-6">
          {!summary ? (
            <>
              <button
                type="button"
                disabled={importing}
                onClick={handleClose}
                className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-transparent px-4 py-2 text-sm font-semibold text-[var(--fx-ink)] disabled:opacity-55"
              >
                {eligibleCount > 0 ? 'Skip for now' : 'Close'}
              </button>
              {eligibleCount > 0 && (
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void runImport()}
                  className="fx-focus inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2 text-sm font-bold text-[var(--fx-cream)] disabled:opacity-55"
                >
                  {importing ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CloudUpload className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
                  )}
                  <span>
                    Import {eligibleCount} {eligibleCount === 1 ? 'ticket' : 'tickets'}
                  </span>
                </button>
              )}
            </>
          ) : (
            <>
              {summary.failed.length > 0 && (
                <button
                  type="button"
                  disabled={importing}
                  onClick={() =>
                    void runImport(summary.failed.map((item) => item.sourceTicketId))
                  }
                  className="fx-focus inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-4 py-2 text-sm font-bold text-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/50 disabled:opacity-55"
                >
                  {importing ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>Retry failed ({summary.failed.length})</span>
                </button>
              )}
              <button
                type="button"
                disabled={importing}
                onClick={handleClose}
                className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2 text-sm font-bold text-[var(--fx-cream)] disabled:opacity-55"
              >
                Done
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
