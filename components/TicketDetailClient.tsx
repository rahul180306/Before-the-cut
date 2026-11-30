"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, useReducedMotion } from 'motion/react';
import { GoldPin, HoldStamp } from '@/components/queue/QueueBits';
import {
  FADED_SWATCH,
  PERFORATION,
  ReadyStamp,
  SILK_SWATCH,
  TapeMeasure,
} from '@/components/ticket/TicketBits';
import { TailorShears } from '@/components/signin/TailorShears';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { useLocale } from '@/components/LocaleProvider';
import { useOnlineStatus } from '@/lib/use-online-status';
import { ProtectedWorkspaceShell } from './ProtectedWorkspaceShell';
import { AskLunaWidget } from '@/components/assistant/AskLunaWidget';
import {
  addTicketRevision,
  confirmTicketRevision,
  deleteTicket,
  getTicketDetail,
  markTicketCompleted,
  reopenTicket,
} from '@/lib/ticket-store';
import {
  formatLocaleDateTime,
  formatLocalePickupDeadline,
  formatTicketStatusLabel,
} from '@/lib/i18n/locales';
import {
  sanitizeAlterationFields,
  StaleRevisionError,
  toDatetimeLocalValue,
  type RevisionStatus,
  type ShopProfile,
  type TicketDetail,
  type TicketStatus,
} from '@/lib/types';

function ticketStatusStyle(status: TicketStatus): string {
  switch (status) {
    case 'Ready for work':
      return 'border-[var(--fx-ink)] bg-[#DDF4DF] text-[#173A1D]';
    case 'Awaiting confirmation':
      return 'border-[var(--fx-ink)] bg-[var(--fx-gold)]/75 text-[var(--fx-ink)]';
    case 'Draft':
      return 'border-[var(--fx-ink)] bg-[var(--fx-lilac)] text-[var(--fx-ink)]';
    case 'Completed':
      return 'border-[var(--fx-ink)]/40 bg-[#EAE6DC] text-[var(--fx-ink-muted)]';
    case 'Cancelled':
      return 'border-red-900/40 bg-[#FBE9E7] text-[#6E1E19]';
  }
}

function revisionStatusStyle(status: RevisionStatus): string {
  switch (status) {
    case 'Confirmed':
      return 'border-[var(--fx-ink)] bg-[#DDF4DF] text-[#173A1D]';
    case 'Awaiting confirmation':
      return 'border-[var(--fx-ink)] bg-[var(--fx-gold)]/75 text-[var(--fx-ink)]';
    case 'Superseded':
      return 'border-[var(--fx-ink)]/35 bg-[#EAE6DC] text-[var(--fx-ink-muted)]';
    case 'Draft':
      return 'border-[var(--fx-ink)] bg-[var(--fx-lilac)] text-[var(--fx-ink)]';
  }
}

function formatRevisionStatusLabel(
  status: RevisionStatus,
  locale: Parameters<typeof formatTicketStatusLabel>[1],
  t: (key: 'ticketDetail.revStatusConfirmed' | 'ticketDetail.revStatusSuperseded') => string
): string {
  if (status === 'Confirmed') return t('ticketDetail.revStatusConfirmed');
  if (status === 'Superseded') return t('ticketDetail.revStatusSuperseded');
  return formatTicketStatusLabel(status, locale);
}

function TicketDetailInner({ ticketId }: { ticketId: string }) {
  const router = useRouter();
  const { shop, storageMode, isGuest } = useAuth();
  const { t } = useLocale();
  const isOnline = useOnlineStatus();
  const isOfflineReadOnly = !isGuest && !isOnline;

  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [actionBusy, setActionBusy] = useState<TicketActionBusy>(null);
  const [staleConflictMessage, setStaleConflictMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  // Correction form state
  const [correcting, setCorrecting] = useState(false);
  const [editGarment, setEditGarment] = useState('');
  const [editAlteration, setEditAlteration] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editUnit, setEditUnit] = useState('');
  const [editMethod, setEditMethod] = useState('');
  const [editPickup, setEditPickup] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const populateCorrectionForm = useCallback((loaded: TicketDetail) => {
    const f = loaded.ticket.latestFields;
    setEditGarment(f.garment || loaded.ticket.garment || '');
    setEditAlteration(f.alteration || '');
    setEditAmount(f.measurement || '');
    setEditUnit(f.unit || 'inch');
    setEditMethod(f.method || '');
    setEditPickup(toDatetimeLocalValue(f.pickupDeadline || loaded.ticket.pickupDeadline));
    setEditNotes(f.notes || '');
  }, []);

  const loadTicket = useCallback(
    async (isManualRefresh = false) => {
      if (!shop) return;
      if (isManualRefresh) {
        setActionBusy('refresh');
      } else {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const result = await getTicketDetail(storageMode, shop.shopId, ticketId);
        if (!result) {
          setNotFound(true);
          setDetail(null);
        } else {
          setNotFound(false);
          setDetail(result);
          populateCorrectionForm(result);
        }
      } catch (err) {
        setLoadError(
          err instanceof Error
            ? err.message
            : storageMode === 'preview'
              ? 'Unable to load this demo ticket.'
              : 'Unable to load this ticket from Firestore.'
        );
      } finally {
        setLoading(false);
        setActionBusy(null);
      }
    },
    [shop, storageMode, ticketId, populateCorrectionForm]
  );

  const activeShopId = shop?.shopId ?? null;

  useEffect(() => {
    if (!activeShopId) return;
    let cancelled = false;

    getTicketDetail(storageMode, activeShopId, ticketId)
      .then((result) => {
        if (cancelled) return;
        setLoadError(null);
        if (!result) {
          setNotFound(true);
          setDetail(null);
        } else {
          setNotFound(false);
          setDetail(result);
          populateCorrectionForm(result);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : storageMode === 'preview'
              ? 'Unable to load this demo ticket.'
              : 'Unable to load this ticket from Firestore.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeShopId, storageMode, ticketId, populateCorrectionForm]);

  if (!shop) return null;

  if (loading) {
    return (
      <div
        role="status"
        className="mx-auto flex max-w-[1160px] flex-col items-center justify-center px-4 py-20 text-center"
      >
        <Loader2 className="h-6 w-6 animate-spin text-[var(--fx-ink)]" aria-hidden="true" />
        <p className="mt-3 text-sm font-semibold text-[var(--fx-ink-muted)]">
          {t('ticketDetail.loading')}
        </p>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="mx-auto max-w-[820px] px-4 py-14 sm:px-8">
        <div className="rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-8 text-center fx-editorial-shadow-sm">
          <h1 className="text-xl font-extrabold text-[var(--fx-ink)]">
            {t('ticketDetail.notFoundTitle')}
          </h1>
          <p className="mt-2 text-sm text-[var(--fx-ink-muted)]">
            {isGuest
              ? t('ticketDetail.notFoundGuest', { shopCode: shop.shopCode })
              : t('ticketDetail.notFoundShop', { shopCode: shop.shopCode })}
          </p>
          <Link
            href="/dashboard"
            className="fx-focus mt-5 inline-flex items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>{t('common.backToQueue')}</span>
          </Link>
        </div>
      </div>
    );
  }

  if (loadError || !detail) {
    return (
      <div className="mx-auto max-w-[820px] px-4 py-14 sm:px-8">
        <div
          role="alert"
          className="rounded-[12px] border-[1.5px] border-red-700 bg-red-50 p-6 text-sm font-semibold text-red-900"
        >
          <p>Could not load ticket: {loadError || 'Unknown error'}</p>
          <button
            type="button"
            onClick={() => void loadTicket(false)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-[7px] border border-red-800 bg-white px-4 py-2 text-xs font-bold text-red-900"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const { ticket } = detail;
  // Revisions are sorted descending by revisionNumber
  const viewedRevisionNumber = ticket.latestRevisionNumber;

  const handleConfirmViewedRevision = async () => {
    setActionBusy('confirm');
    setActionError(null);
    setActionSuccess(null);
    setStaleConflictMessage(null);

    try {
      const updated = await confirmTicketRevision(
        storageMode,
        shop.shopId,
        ticket.ticketId,
        viewedRevisionNumber
      );
      setDetail(updated);
      populateCorrectionForm(updated);
      setActionSuccess(`Confirmed Revision #${viewedRevisionNumber}. Ticket is now Ready for work.`);
    } catch (err) {
      if (err instanceof StaleRevisionError) {
        setStaleConflictMessage(
          `Confirmation of Revision #${err.attemptedRevisionNumber} was rejected because Revision #${err.latestRevisionNumber} was saved in another session. Review the previous and current instructions below before confirming Revision #${err.latestRevisionNumber}.`
        );
        // Reload fresh state so owner immediately sees previous + current instructions
        try {
          const fresh = await getTicketDetail(storageMode, shop.shopId, ticket.ticketId);
          if (fresh) {
            setDetail(fresh);
            populateCorrectionForm(fresh);
          }
        } catch {
          // Keep conflict banner visible even if follow-up refresh fails
        }
      } else {
        setActionError(
          err instanceof Error ? err.message : 'Unable to confirm this revision.'
        );
      }
    } finally {
      setActionBusy(null);
    }
  };

  const handleSaveCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editGarment.trim() || !editAlteration.trim() || !editAmount.trim() || !editMethod.trim()) {
      setActionError('Please fill in garment, alteration, amount, and method to save a correction.');
      return;
    }

    setActionBusy('correct');
    setActionError(null);
    setActionSuccess(null);
    setStaleConflictMessage(null);

    const fields = sanitizeAlterationFields({
      garment: editGarment,
      alteration: editAlteration,
      measurement: editAmount,
      unit: editUnit,
      method: editMethod,
      pickupDeadline: editPickup ? new Date(editPickup).toISOString() : '',
      preservedPhrases: [],
      notes: editNotes,
    });

    const summary = `${fields.garment} · ${fields.alteration} · ${fields.measurement} ${fields.unit} · ${fields.method}`.trim();

    const ownerLang = shop.defaultOwnerLanguage || ticket.ownerLanguage || 'en';
    const customerLang = shop.defaultCustomerLanguage || ticket.customerLanguage || ownerLang;

    try {
      const updated = await addTicketRevision(storageMode, shop.shopId, ticket.ticketId, {
        ownerLanguage: ownerLang,
        customerLanguage: customerLang,
        spokenLanguage: ownerLang,
        translatedLanguage: ownerLang,
        originalTranscript: summary,
        translatedText: summary,
        fields,
        instructionAt: new Date().toISOString(),
      });
      setDetail(updated);
      populateCorrectionForm(updated);
      setCorrecting(false);
      setActionSuccess(
        `Saved Revision #${updated.ticket.latestRevisionNumber}. Any earlier approval has been invalidated — review and confirm Revision #${updated.ticket.latestRevisionNumber}.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not save correction.'
      );
    } finally {
      setActionBusy(null);
    }
  };

  const handleMarkCompleted = async () => {
    setActionBusy('complete');
    setActionError(null);
    setActionSuccess(null);

    try {
      await markTicketCompleted(storageMode, shop.shopId, ticket.ticketId);
      const fresh = await getTicketDetail(storageMode, shop.shopId, ticket.ticketId);
      if (fresh) {
        setDetail(fresh);
        populateCorrectionForm(fresh);
      }
      setActionSuccess('Ticket marked completed.');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to mark ticket completed.'
      );
    } finally {
      setActionBusy(null);
    }
  };

  const handleReopen = async () => {
    setActionBusy('reopen');
    setActionError(null);
    setActionSuccess(null);
    try {
      await reopenTicket(storageMode, shop.shopId, ticket.ticketId);
      const fresh = await getTicketDetail(storageMode, shop.shopId, ticket.ticketId);
      if (fresh) {
        setDetail(fresh);
        populateCorrectionForm(fresh);
      }
      setActionSuccess('Ticket reopened — it is back in Ready for work.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to reopen this ticket.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleDelete = async () => {
    setActionBusy('delete');
    setActionError(null);
    setActionSuccess(null);
    try {
      await deleteTicket(storageMode, shop.shopId, ticket.ticketId);
      void router.replace('/dashboard');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete this ticket.');
      setActionBusy(null);
    }
  };

  return (
    <TicketDetailView
      shop={shop}
      detail={detail}
      isOfflineReadOnly={isOfflineReadOnly}
      actionBusy={actionBusy}
      staleConflictMessage={staleConflictMessage}
      actionError={actionError}
      actionSuccess={actionSuccess}
      correcting={correcting}
      form={{
        garment: editGarment,
        alteration: editAlteration,
        amount: editAmount,
        unit: editUnit,
        method: editMethod,
        pickup: editPickup,
        notes: editNotes,
      }}
      onFormChange={(patch) => {
        if (patch.garment !== undefined) setEditGarment(patch.garment);
        if (patch.alteration !== undefined) setEditAlteration(patch.alteration);
        if (patch.amount !== undefined) setEditAmount(patch.amount);
        if (patch.unit !== undefined) setEditUnit(patch.unit);
        if (patch.method !== undefined) setEditMethod(patch.method);
        if (patch.pickup !== undefined) setEditPickup(patch.pickup);
        if (patch.notes !== undefined) setEditNotes(patch.notes);
      }}
      onToggleCorrecting={() => {
        setActionError(null);
        setCorrecting((prev) => !prev);
      }}
      onCancelCorrecting={() => setCorrecting(false)}
      onRefresh={() => void loadTicket(true)}
      onConfirm={() => void handleConfirmViewedRevision()}
      onSaveCorrection={(e) => void handleSaveCorrection(e)}
      onMarkCompleted={() => void handleMarkCompleted()}
      onReopen={() => void handleReopen()}
      onDelete={() => void handleDelete()}
    />
  );
}

export type TicketActionBusy = 'confirm' | 'correct' | 'complete' | 'reopen' | 'delete' | 'refresh' | null;

export interface CorrectionFormValues {
  garment: string;
  alteration: string;
  amount: string;
  unit: string;
  method: string;
  pickup: string;
  notes: string;
}

export interface TicketDetailViewProps {
  shop: Pick<ShopProfile, 'timezone'>;
  detail: TicketDetail;
  isOfflineReadOnly?: boolean;
  actionBusy: TicketActionBusy;
  staleConflictMessage: string | null;
  actionError: string | null;
  actionSuccess: string | null;
  correcting: boolean;
  form: CorrectionFormValues;
  onFormChange: (patch: Partial<CorrectionFormValues>) => void;
  onToggleCorrecting: () => void;
  onCancelCorrecting: () => void;
  onRefresh: () => void;
  onConfirm: () => void;
  onSaveCorrection: (e: React.FormEvent) => void;
  onMarkCompleted: () => void;
  onReopen: () => void;
  onDelete: () => void;
}

/** Presentational order-ticket screen; data and actions come from props. */
export function TicketDetailView({
  shop,
  detail,
  isOfflineReadOnly = false,
  actionBusy,
  staleConflictMessage,
  actionError,
  actionSuccess,
  correcting,
  form,
  onFormChange,
  onToggleCorrecting,
  onCancelCorrecting,
  onRefresh,
  onConfirm,
  onSaveCorrection,
  onMarkCompleted,
  onReopen,
  onDelete,
}: TicketDetailViewProps) {
  const reduce = useReducedMotion();
  const { locale, t } = useLocale();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const { ticket, revisions } = detail;
  const currentRevision = revisions[0] ?? null;
  const previousRevision = revisions[1] ?? null;
  const viewedRevisionNumber = ticket.latestRevisionNumber;
  const isConfirmedAtViewed =
    ticket.confirmedRevisionNumber === viewedRevisionNumber &&
    (ticket.status === 'Ready for work' || ticket.status === 'Completed');
  const referenceLabel =
    ticket.customerReference || ticket.customerName || t('common.walkIn');
  const mutationsDisabled = actionBusy !== null || isOfflineReadOnly;

  return (
    <div className="mx-auto max-w-[1160px] px-4 py-8 pb-28 sm:px-8 sm:py-10 lg:px-12 space-y-7">
      {isOfflineReadOnly && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-gold)]/35 px-4 py-3 text-xs sm:text-sm font-bold text-[var(--fx-ink)]"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('ticketDetail.offlineBanner')}</span>
        </div>
      )}

      {/* Top breadcrumb + refresh */}
      <div className="flex items-center justify-between gap-4">
        <Link
          href="/dashboard"
          className="fx-focus inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--fx-ink-muted)] hover:text-[var(--fx-ink)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>{t('common.backToQueue')}</span>
        </Link>

        <button
          type="button"
          disabled={actionBusy !== null}
          onClick={() => onRefresh()}
          className="fx-focus inline-flex items-center gap-1.5 rounded-[7px] border-[1.5px] border-[var(--fx-ink)]/35 bg-[var(--fx-cream-card)] px-3 py-1.5 text-xs font-bold text-[var(--fx-ink)] hover:border-[var(--fx-ink)] disabled:opacity-55"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${actionBusy === 'refresh' ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{t('common.retry')}</span>
        </button>
      </div>

      {/* Ticket title & status bar */}
      <div className="relative flex flex-col gap-4 overflow-visible rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-5 pb-8 pt-7 pl-8 sm:flex-row sm:items-end sm:justify-between sm:px-8 sm:pl-11 fx-editorial-shadow-sm">
        <span aria-hidden="true" className={`pointer-events-none absolute inset-y-3 left-2.5 w-2.5 ${PERFORATION}`} />
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-6 border-l-[1.5px] border-dashed border-[var(--fx-ink)]/30 sm:left-8" />
        <GoldPin className="absolute -top-1.5 left-12 h-4 w-4 sm:left-1/2 sm:-translate-x-1/2" />
        <TapeMeasure className="absolute inset-x-0 bottom-0 rounded-b-[12px]" />
        <div className="absolute -top-4 right-5 sm:right-8">
          {ticket.status === 'Completed' ? null : isConfirmedAtViewed ? (
            <ReadyStamp />
          ) : (
            <HoldStamp big />
          )}
        </div>
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-base sm:text-lg font-extrabold tabular-nums text-[var(--fx-ink)]">
              {ticket.ticketNumber}
            </span>
            <span
              className={`inline-block rounded-[6px] border px-2.5 py-0.5 text-xs font-bold ${ticketStatusStyle(
                ticket.status
              )}`}
            >
              {formatTicketStatusLabel(ticket.status, locale)}
            </span>
            <span className="text-xs font-semibold tabular-nums text-[var(--fx-ink-muted)]">
              {t('ticketDetail.viewingRev', { rev: viewedRevisionNumber })}
            </span>
          </div>
          <h1 className="mt-2 text-[26px] sm:text-[34px] font-extrabold tracking-[-0.03em] leading-[1.15] text-[var(--fx-ink)]">
            {ticket.garment}
          </h1>
          <p className="mt-1 text-sm text-[var(--fx-ink-muted)]">
            {t('ticketDetail.customerReferenceLabel')}{' '}
            <strong className="text-[var(--fx-ink)]">{referenceLabel}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {ticket.status !== 'Completed' && ticket.status !== 'Cancelled' && (
            <button
              type="button"
              disabled={isOfflineReadOnly}
              onClick={onToggleCorrecting}
              className="fx-focus inline-flex items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-4 py-2.5 text-sm font-bold text-[var(--fx-ink)] whitespace-nowrap hover:bg-[var(--fx-lilac)] disabled:opacity-55"
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              <span>
                {correcting
                  ? t('ticketDetail.closeCorrectionForm')
                  : t('ticketDetail.addCorrection')}
              </span>
            </button>
          )}

          {!isConfirmedAtViewed && ticket.status !== 'Completed' && ticket.status !== 'Cancelled' && (
            <button
              type="button"
              disabled={mutationsDisabled}
              onClick={() => onConfirm()}
              className="fx-focus inline-flex items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all hover:-translate-y-0.5 hover:shadow-[3px_3px_0_0_var(--fx-gold)] disabled:opacity-55"
            >
              {actionBusy === 'confirm' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <TailorShears className="h-4 w-11 text-[var(--fx-gold)]" />
              )}
              <span>{t('ticketDetail.confirmRevision', { rev: viewedRevisionNumber })}</span>
            </button>
          )}

          {ticket.status === 'Ready for work' && isConfirmedAtViewed && (
            <button
              type="button"
              disabled={mutationsDisabled}
              onClick={() => onMarkCompleted()}
              className="fx-focus inline-flex items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[#DDF4DF] px-4 py-2.5 text-sm font-bold text-[#173A1D] whitespace-nowrap disabled:opacity-55"
            >
              {actionBusy === 'complete' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{t('ticketDetail.markCompleted')}</span>
            </button>
          )}

          {ticket.status === 'Completed' && (
            <button
              type="button"
              disabled={mutationsDisabled}
              onClick={() => onReopen()}
              className="fx-focus inline-flex items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)] whitespace-nowrap transition-all hover:-translate-y-0.5 hover:shadow-[3px_3px_0_0_var(--fx-gold)] disabled:opacity-55"
            >
              {actionBusy === 'reopen' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{t('ticketDetail.reopenTicket')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={mutationsDisabled}
            onClick={() => setConfirmDeleteOpen(true)}
            className="fx-focus inline-flex items-center gap-2 rounded-[8px] border-[1.5px] border-red-800/40 bg-[var(--fx-cream-card)] px-4 py-2.5 text-sm font-bold text-red-800 whitespace-nowrap hover:border-red-800 hover:bg-red-50 disabled:opacity-55"
          >
            {actionBusy === 'delete' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{t('dashboard.deleteTicket')}</span>
          </button>
        </div>
      </div>

      {/* Ticket-scoped Ask Luna assistant & live contextual summary */}
      <AskLunaWidget
        key={ticket.ticketId}
        ticket={ticket}
        shopTimezone={shop.timezone}
        isOfflineReadOnly={isOfflineReadOnly}
      />

      {/* Stale confirmation conflict banner */}
      {staleConflictMessage && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-[12px] border-[1.5px] border-red-800 bg-red-50 p-4 sm:p-5 text-sm text-red-950 fx-editorial-shadow-xs"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-extrabold">{t('ticketDetail.staleRejectedTitle')}</p>
            <p className="leading-relaxed">{staleConflictMessage}</p>
          </div>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="rounded-[10px] border-[1.5px] border-red-700 bg-red-50 px-4 py-3 text-sm font-semibold text-red-900"
        >
          {actionError}
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[#DDF4DF] px-4 py-3 text-sm font-semibold text-[#173A1D]"
        >
          {actionSuccess}
        </div>
      )}

      {/* Previous vs. Current Instruction Comparison (shown whenever a correction exists) */}
      {previousRevision && currentRevision && (
        <section
          aria-labelledby="comparison-heading"
          className="relative rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] overflow-hidden fx-editorial-shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] px-5 py-3">
            <h2 id="comparison-heading" className="text-sm font-extrabold text-[var(--fx-ink)]">
              {t('ticketDetail.comparisonHeading')}
            </h2>
            <span className="text-xs font-semibold tabular-nums text-[var(--fx-ink)]/80">
              Rev #{previousRevision.revisionNumber} → Rev #{currentRevision.revisionNumber}
            </span>
          </div>

          <div className="relative grid grid-cols-1 gap-4 p-4 sm:p-5 md:grid-cols-2 md:gap-10">
            <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 z-10 hidden h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream)] text-[var(--fx-silk)] md:flex">
              <ArrowRight className="h-5 w-5" strokeWidth={2.5} />
            </span>
            <div className={`relative rounded-[10px] border-[1.5px] border-dashed border-[var(--fx-ink)]/40 p-5 opacity-80 [clip-path:polygon(0_0,96%_0,100%_8%,100%_100%,4%_100%,0_92%)] ${FADED_SWATCH}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[var(--fx-ink-muted)]">
                  {t('ticketDetail.previousRev', { rev: previousRevision.revisionNumber })}
                </p>
                <span
                  className={`rounded-[5px] border px-2 py-0.5 text-[11px] font-bold ${revisionStatusStyle(
                    previousRevision.status
                  )}`}
                >
                  {formatRevisionStatusLabel(previousRevision.status, locale, t)}
                </span>
              </div>
              <p className="mt-2.5 text-[15px] font-semibold leading-relaxed text-[var(--fx-ink-muted)] line-through decoration-dashed decoration-2 decoration-[var(--fx-silk)]">
                {previousRevision.instructionSummary}
              </p>
              <p className="mt-2 text-xs tabular-nums text-[var(--fx-ink-muted)]">
                {t('ticketDetail.capturedAt', {
                  time: formatLocaleDateTime(previousRevision.instructionAt, locale, shop.timezone),
                })}
              </p>
            </div>

            <div className={`relative rounded-[10px] border-[1.5px] border-[var(--fx-ink)] p-5 shadow-[3px_3px_0_0_var(--fx-ink)] ${SILK_SWATCH}`}>
              <span aria-hidden="true" className="pointer-events-none absolute inset-1.5 rounded-[7px] border border-dashed border-[var(--fx-gold)]" />
              <div className="relative flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[var(--fx-ink)]">
                  {t('ticketDetail.currentRev', { rev: currentRevision.revisionNumber })}
                </p>
                <span
                  className={`rounded-[5px] border px-2 py-0.5 text-[11px] font-bold ${revisionStatusStyle(
                    currentRevision.status
                  )}`}
                >
                  {formatRevisionStatusLabel(currentRevision.status, locale, t)}
                </span>
              </div>
              <p className="mt-2.5 text-[16px] font-extrabold leading-relaxed text-[var(--fx-ink)]">
                {currentRevision.instructionSummary}
              </p>
              <p className="mt-2 text-xs tabular-nums text-[var(--fx-ink-muted)]">
                {t('ticketDetail.capturedAt', {
                  time: formatLocaleDateTime(currentRevision.instructionAt, locale, shop.timezone),
                })}
              </p>
            </div>
          </div>

          {currentRevision.changes.length > 0 && (
            <div className="border-t border-[var(--fx-ink-line)] bg-[var(--fx-cream)]/40 px-5 py-3.5">
              <p className="text-xs font-bold text-[var(--fx-ink-muted)] mb-2">
                {t('ticketDetail.changedDetails')}
              </p>
              <ul className="space-y-1.5 text-sm">
                {currentRevision.changes.map((change) => (
                  <li key={change.field} className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-bold text-[var(--fx-ink)]">{change.label}:</span>
                    <del className="text-[var(--fx-ink-muted)]">{change.before}</del>
                    <span aria-hidden="true" className="text-[var(--fx-ink-muted)]">→</span>
                    <ins className="no-underline inline-block -rotate-2 rounded-full border-[1.5px] border-dashed border-[var(--fx-ink)] bg-[var(--fx-gold)]/75 px-2.5 py-0.5 text-xs font-extrabold text-[var(--fx-ink)]">
                      {change.after}
                    </ins>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Inline Correction Form */}
      {correcting && ticket.status !== 'Completed' && ticket.status !== 'Cancelled' && (
        <section
          aria-labelledby="correction-form-heading"
          className="rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-7 fx-editorial-shadow"
        >
          <div className="border-b border-[var(--fx-ink-line)] pb-4">
            <h2 id="correction-form-heading" className="text-lg font-extrabold text-[var(--fx-ink)]">
              {t('ticketDetail.saveCorrectionHeading', { rev: ticket.latestRevisionNumber + 1 })}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[var(--fx-ink-muted)]">
              {t('ticketDetail.saveCorrectionHint', { rev: ticket.latestRevisionNumber })}
            </p>
          </div>

          <form onSubmit={onSaveCorrection} className="mt-5 space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="corr-garment" className="block text-xs font-bold text-[var(--fx-ink)]">
                  {t('ticketDetail.fieldGarment')}
                </label>
                <input
                  id="corr-garment"
                  type="text"
                  required
                  maxLength={100}
                  value={form.garment}
                  onChange={(e) => onFormChange({ garment: e.target.value })}
                  className="fx-focus mt-1 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>

              <div>
                <label htmlFor="corr-alteration" className="block text-xs font-bold text-[var(--fx-ink)]">
                  {t('ticketDetail.fieldAlteration')}
                </label>
                <input
                  id="corr-alteration"
                  type="text"
                  required
                  maxLength={200}
                  value={form.alteration}
                  onChange={(e) => onFormChange({ alteration: e.target.value })}
                  className="fx-focus mt-1 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="corr-amount" className="block text-xs font-bold text-[var(--fx-ink)]">
                  {t('ticketDetail.fieldAmount')}
                </label>
                <input
                  id="corr-amount"
                  type="text"
                  required
                  maxLength={60}
                  value={form.amount}
                  onChange={(e) => onFormChange({ amount: e.target.value })}
                  className="fx-focus mt-1 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>

              <div>
                <label htmlFor="corr-unit" className="block text-xs font-bold text-[var(--fx-ink)]">
                  {t('ticketDetail.fieldUnit')}
                </label>
                <input
                  id="corr-unit"
                  type="text"
                  maxLength={32}
                  value={form.unit}
                  onChange={(e) => onFormChange({ unit: e.target.value })}
                  className="fx-focus mt-1 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>

              <div>
                <label htmlFor="corr-pickup" className="block text-xs font-bold text-[var(--fx-ink)]">
                  {t('ticketDetail.fieldPickupOptional')}
                </label>
                <input
                  id="corr-pickup"
                  type="datetime-local"
                  value={form.pickup}
                  onChange={(e) => onFormChange({ pickup: e.target.value })}
                  className="fx-focus mt-1 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="corr-method" className="block text-xs font-bold text-[var(--fx-ink)]">
                  {t('ticketDetail.fieldMethod')}
                </label>
                <input
                  id="corr-method"
                  type="text"
                  required
                  maxLength={140}
                  value={form.method}
                  onChange={(e) => onFormChange({ method: e.target.value })}
                  className="fx-focus mt-1 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>

              <div>
                <label htmlFor="corr-notes" className="block text-xs font-bold text-[var(--fx-ink)]">
                  {t('ticketDetail.fieldNotesOptional')}
                </label>
                <input
                  id="corr-notes"
                  type="text"
                  maxLength={300}
                  value={form.notes}
                  onChange={(e) => onFormChange({ notes: e.target.value })}
                  className="fx-focus mt-1 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onCancelCorrecting}
                className="fx-focus rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-transparent px-4 py-2 text-sm font-semibold text-[var(--fx-ink)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                disabled={mutationsDisabled}
                className="fx-focus inline-flex items-center gap-2 rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-5 py-2.5 text-sm font-bold text-[var(--fx-cream)] disabled:opacity-55"
              >
                {actionBusy === 'correct' && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                <span>{t('ticketDetail.saveRevision', { rev: ticket.latestRevisionNumber + 1 })}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Current Instruction Details + Separate Timestamps */}
      <section
        aria-labelledby="current-details-heading"
        className="rounded-[14px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] overflow-hidden fx-editorial-shadow-xs"
      >
        <TapeMeasure className="border-b border-[var(--fx-ink)]" />
        <div className="p-5 sm:p-7 space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="current-details-heading" className="text-base font-extrabold text-[var(--fx-ink)]">
              {t('ticketDetail.currentInstructionHeading', { rev: ticket.latestRevisionNumber })}
            </h2>
            <span className="text-xs font-semibold text-[var(--fx-ink-muted)]">
              {isConfirmedAtViewed
                ? t('ticketDetail.confirmedOnRev', { rev: ticket.confirmedRevisionNumber ?? ticket.latestRevisionNumber })
                : t('ticketDetail.notYetConfirmed')}
            </span>
          </div>

          <p className="text-lg sm:text-xl font-extrabold leading-snug text-[var(--fx-ink)]">
            {ticket.latestInstructionSummary}
          </p>

          <dl className="grid grid-cols-1 gap-4 border-t border-[var(--fx-ink-line)] pt-5 sm:grid-cols-2 lg:grid-cols-4 text-sm">
            <div>
              <dt className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                {t('ticketDetail.fieldGarment')}
              </dt>
              <dd className="mt-1 font-bold text-[var(--fx-ink)]">
                {ticket.latestFields.garment || ticket.garment}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                {t('ticketDetail.fieldAlteration')}
              </dt>
              <dd className="mt-1 font-bold text-[var(--fx-ink)]">
                {ticket.latestFields.alteration || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                {t('ticketDetail.fieldAmountUnit')}
              </dt>
              <dd className="mt-1 font-bold text-[var(--fx-ink)]">
                {[ticket.latestFields.measurement, ticket.latestFields.unit]
                  .filter(Boolean)
                  .join(' ') || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                {t('ticketDetail.fieldMethod')}
              </dt>
              <dd className="mt-1 font-bold text-[var(--fx-ink)]">
                {ticket.latestFields.method || '—'}
              </dd>
            </div>
          </dl>

          {ticket.latestFields.notes && (
            <div className="border-t border-[var(--fx-ink-line)] pt-4 text-sm">
              <span className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                {t('ticketDetail.notesPrefix')}{' '}
              </span>
              <span className="font-medium text-[var(--fx-ink)]">{ticket.latestFields.notes}</span>
            </div>
          )}

          {/* Clearly separated instruction timestamp & pickup deadline */}
          <div className="grid grid-cols-1 gap-3 border-t border-[var(--fx-ink-line)] pt-4 sm:grid-cols-2 text-xs sm:text-sm">
            <div className="flex items-center gap-2 tabular-nums">
              <Clock className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
              <span className="text-[var(--fx-ink-muted)]">{t('dashboard.instructionReceived')}:</span>
              <strong className="text-[var(--fx-ink)]">
                {formatLocaleDateTime(ticket.instructionAt, locale, shop.timezone)}
              </strong>
            </div>
            <div className="flex items-center gap-2 tabular-nums">
              <CalendarClock className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
              <span className="text-[var(--fx-ink-muted)]">{t('dashboard.pickupDue')}:</span>
              <strong className="text-[var(--fx-ink)]">
                {formatLocalePickupDeadline(
                  ticket.pickupDeadline,
                  locale,
                  shop.timezone,
                  t('common.notSet')
                )}
              </strong>
            </div>
          </div>
        </div>
      </section>

      {/* Immutable Revision History */}
      <section aria-labelledby="history-heading" className="space-y-3.5">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[var(--fx-ink)]" aria-hidden="true" />
          <h2 id="history-heading" className="text-base font-extrabold text-[var(--fx-ink)]">
            {t('ticketDetail.revisionHistoryHeading', { count: revisions.length })}
          </h2>
        </div>

        <ol className="relative space-y-3 pl-9">
          <motion.span
            aria-hidden="true"
            initial={reduce ? false : { scaleY: 0 }}
            whileInView={{ scaleY: 1 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 1.2, ease: 'easeOut' }}
            style={{ originY: 0 }}
            className="pointer-events-none absolute bottom-6 left-[13px] top-6 w-0 border-l-[2.5px] border-dashed border-[var(--fx-silk)]"
          />
          {revisions.map((rev, idx) => (
            <motion.li
              key={rev.revisionId}
              initial={reduce ? false : { opacity: 0, x: -12 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.4 }}
              transition={{ duration: 0.4, delay: idx * 0.12 }}
              className="relative rounded-[12px] border-[1.5px] border-[var(--fx-ink)]/80 bg-[var(--fx-cream-card)] p-4 sm:p-5"
            >
              <span
                aria-hidden="true"
                className={`absolute -left-[31px] top-5 h-4 w-4 rounded-full border-[1.5px] border-[var(--fx-ink)] ${idx === 0 ? 'bg-[var(--fx-silk)]' : 'bg-[var(--fx-cream)]'}`}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs font-extrabold tabular-nums text-[var(--fx-ink)]">
                    Rev #{rev.revisionNumber}
                  </span>
                  <span
                    className={`rounded-[5px] border px-2 py-0.5 text-[11px] font-bold ${revisionStatusStyle(
                      rev.status
                    )}`}
                  >
                    {formatRevisionStatusLabel(rev.status, locale, t)}
                  </span>
                </div>
                <span className="text-xs tabular-nums text-[var(--fx-ink-muted)]">
                  {t('ticketDetail.capturedAt', {
                    time: formatLocaleDateTime(rev.instructionAt, locale, shop.timezone),
                  })}
                </span>
              </div>

              <p className="mt-2.5 text-sm sm:text-[15px] font-bold text-[var(--fx-ink)]">
                {rev.instructionSummary}
              </p>

              {rev.confirmedAt && (
                <p className="mt-1.5 text-xs tabular-nums text-[var(--fx-ink-muted)]">
                  {t('ticketDetail.previouslyConfirmedAt', {
                    time: formatLocaleDateTime(rev.confirmedAt, locale, shop.timezone),
                  })}
                </p>
              )}
            </motion.li>
          ))}
        </ol>
      </section>

      {confirmDeleteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ticket-detail-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-sm rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-5 sm:p-6 fx-editorial-shadow space-y-4">
            <h2
              id="ticket-detail-delete-title"
              className="text-base font-extrabold text-[var(--fx-ink)]"
            >
              {t('dashboard.deleteTicket')}
            </h2>
            <p className="text-sm leading-relaxed text-[var(--fx-ink-muted)]">
              {t('dashboard.deleteConfirm', { ticketNumber: ticket.ticketNumber })}
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-transparent px-4 py-2 text-sm font-semibold text-[var(--fx-ink)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  onDelete();
                }}
                className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-red-800 bg-red-700 px-4 py-2 text-sm font-bold text-white hover:bg-red-800"
              >
                {t('dashboard.deleteTicket')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function TicketDetailClient({ ticketId }: { ticketId: string }) {
  return (
    <ProtectedWorkspaceShell>
      <TicketDetailInner ticketId={ticketId} />
    </ProtectedWorkspaceShell>
  );
}
