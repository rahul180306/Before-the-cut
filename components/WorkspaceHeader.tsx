"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ChevronDown,
  CloudUpload,
  HardDrive,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  User as UserIcon,
  X,
} from 'lucide-react';
const beforeTheCutLogo = '/before-the-cut-logo.png';
import { useAuth } from '@/components/AuthProvider';
import { useLocale } from '@/components/LocaleProvider';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { getGuestImportInventory } from '@/lib/ticket-store';
import {
  isIndexedDBSupported,
  isTrustedOfflineEnabledForUid,
  setTrustedOfflineEnabledForUid,
  subscribeOfflineSessionWipe,
  wipeOfflineQueueAndBroadcast,
} from '@/lib/offline-queue-db';

const emptySubscribe = () => () => {};

function subscribeTrustedOfflineStore(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onChanged = () => onChange();
  window.addEventListener('btc:trusted-offline-changed', onChanged);
  window.addEventListener('storage', onChanged);
  const unsubWipe = subscribeOfflineSessionWipe((evt) => {
    if (evt.type === 'SIGN_OUT' || evt.type === 'ACCOUNT_SWITCH' || evt.type === 'TRUST_REVOKED') {
      onChange();
    }
  });
  return () => {
    window.removeEventListener('btc:trusted-offline-changed', onChanged);
    window.removeEventListener('storage', onChanged);
    unsubWipe();
  };
}

export function WorkspaceHeader() {
  const {
    isGuest,
    firebaseUser,
    shop,
    signingInWithGoogle,
    signInFromGuestToKeepTickets,
    signOut,
    exitGuestMode,
    saveShopDetails,
  } = useAuth();
  const { t } = useLocale();
  const pathname = usePathname();
  const router = useRouter();

  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [shopNameInput, setShopNameInput] = useState('');
  const [ownerNameInput, setOwnerNameInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingGuestImportCount, setPendingGuestImportCount] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);

  const signedInUid = !isGuest && firebaseUser ? firebaseUser.uid : null;

  const idbSupported = useSyncExternalStore(
    emptySubscribe,
    () => isIndexedDBSupported(),
    () => true
  );

  const trustedOffline = useSyncExternalStore(
    subscribeTrustedOfflineStore,
    () => (signedInUid ? isTrustedOfflineEnabledForUid(signedInUid) : false),
    () => false
  );

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setEditOpen(false);
      }
    }
    if (menuOpen || editOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen, editOpen]);

  useEffect(() => {
    if (typeof window === 'undefined' || !signedInUid) return;
    const syncInventoryCount = () => {
      const inv = getGuestImportInventory(signedInUid);
      setPendingGuestImportCount(inv.eligible.length);
    };
    window.addEventListener('btc:guest-inventory-changed', syncInventoryCount);
    return () => window.removeEventListener('btc:guest-inventory-changed', syncInventoryCount);
  }, [signedInUid]);

  const openEditModal = () => {
    setShopNameInput(shop?.shopName || '');
    setOwnerNameInput(shop?.ownerName || '');
    setSaveError(null);
    setMenuOpen(false);
    setEditOpen(true);
  };

  const handleSaveShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      await saveShopDetails({
        shopName: shopNameInput,
        ownerName: ownerNameInput,
      });
      setEditOpen(false);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : t('header.unableSaveShop')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    setMenuOpen(false);
    await signOut();
  };

  const handleExitGuestMode = () => {
    setMenuOpen(false);
    exitGuestMode();
  };

  const handleSignInFromGuest = async () => {
    setMenuOpen(false);
    const ok = await signInFromGuestToKeepTickets();
    if (ok && pathname !== '/dashboard') {
      router.push('/dashboard');
    }
  };

  const handleToggleTrustedOffline = async () => {
    if (!signedInUid || !idbSupported) return;
    const nextValue = !trustedOffline;
    setTrustedOfflineEnabledForUid(signedInUid, nextValue);
    if (!nextValue) {
      await wipeOfflineQueueAndBroadcast('TRUST_REVOKED', signedInUid);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('btc:trusted-offline-changed', {
          detail: { enabled: nextValue, uid: signedInUid },
        })
      );
    }
  };

  const handleToggleMenu = () => {
    const nextOpen = !menuOpen;
    if (nextOpen && !isGuest && firebaseUser) {
      const inv = getGuestImportInventory(firebaseUser.uid);
      setPendingGuestImportCount(inv.eligible.length);
    } else if (!nextOpen) {
      setPendingGuestImportCount(0);
    }
    setMenuOpen(nextOpen);
  };

  const handleOpenImportReview = () => {
    setMenuOpen(false);
    if (pathname === '/dashboard') {
      window.dispatchEvent(new CustomEvent('btc:open-guest-import'));
    } else {
      router.push('/dashboard?importGuest=1');
    }
  };

  if (!shop) return null;

  const isDashboard = pathname === '/dashboard';

  return (
    <>
      <header className="sticky top-0 z-30 w-full border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]/95 backdrop-blur-sm">
        <div className="mx-auto flex min-h-16 sm:min-h-[72px] max-w-[1440px] items-center justify-between gap-2.5 sm:gap-5 px-4 py-2.5 sm:px-8 lg:px-12">
          {/* Left: Scissors logo + single shop identity */}
          <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-5">
            <Link
              href="/dashboard"
              aria-label={`Before the Cut — ${t('header.ticketsDashboard')}`}
              className="fx-focus inline-flex shrink-0 items-center py-1 transition-opacity hover:opacity-85"
            >
              <img src={beforeTheCutLogo} alt="Before the Cut" referrerPolicy="no-referrer" className="h-8 sm:h-10 w-auto object-contain" />
            </Link>

            <span
              aria-hidden="true"
              className="h-7 w-px shrink-0 bg-[var(--fx-ink-line)]"
            />

            <div className="min-w-0 flex-1">
              <p className="text-[14px] sm:text-[15px] font-bold leading-snug tracking-[-0.01em] text-[var(--fx-ink)] break-words line-clamp-2">
                {shop.shopName}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <p className="font-mono text-[11px] sm:text-xs font-medium tabular-nums text-[var(--fx-ink-muted)] truncate">
                  {shop.shopCode}
                </p>
                {isGuest && (
                  <span className="inline-flex items-center rounded-[5px] border border-[var(--fx-ink)]/40 bg-[var(--fx-gold)]/55 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.04em] text-[var(--fx-ink)]">
                    {t('header.guestDemo')}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Language switcher + Account menu */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <LanguageSwitcher compact />

            <div ref={menuRef} className="relative shrink-0">
              <button
                type="button"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={handleToggleMenu}
                className="fx-focus inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] px-3 sm:px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
              >
                <UserIcon className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                <span className="hidden xs:inline sm:inline">
                  {isGuest ? t('header.guestDemo') : t('header.account')}
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-[var(--fx-ink-muted)] transition-transform duration-150 ${
                    menuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label={isGuest ? t('header.guestMenuLabel') : t('header.accountMenuLabel')}
                  className="absolute right-0 mt-2 w-[min(21rem,calc(100vw-2rem))] rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-4 fx-editorial-shadow-sm"
                >
                  <div className="space-y-1 border-b border-[var(--fx-ink-line)] pb-3.5">
                    <p className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                      {isGuest ? t('header.guestBrowserOnly') : t('header.signedInAccount')}
                    </p>
                    <p className="text-sm font-bold text-[var(--fx-ink)] break-words">
                      {shop.ownerName}
                    </p>
                    <p className="text-xs text-[var(--fx-ink-muted)] break-words">
                      {shop.shopName}
                    </p>
                    <p className="pt-0.5 font-mono text-xs font-semibold tabular-nums text-[var(--fx-ink)]">
                      {shop.shopCode} · {shop.timezone}
                    </p>
                  </div>

                  <div className="mt-2.5 flex flex-col gap-1">
                    {!isDashboard && (
                      <Link
                        role="menuitem"
                        href="/dashboard"
                        onClick={() => setMenuOpen(false)}
                        className="fx-focus flex min-h-[44px] items-center gap-2.5 rounded-[8px] px-3 py-2 text-sm font-semibold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-cream)]"
                      >
                        <LayoutDashboard className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                        <span>{t('header.ticketsDashboard')}</span>
                      </Link>
                    )}

                    {isGuest && (
                      <button
                        role="menuitem"
                        type="button"
                        disabled={signingInWithGoogle}
                        onClick={() => void handleSignInFromGuest()}
                        className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] bg-[var(--fx-ink)] px-3 py-2 text-left text-sm font-bold text-[var(--fx-cream)] transition-colors duration-150 hover:bg-[#2A2724] disabled:opacity-60"
                      >
                        {signingInWithGoogle ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--fx-gold)]" aria-hidden="true" />
                        ) : (
                          <LogIn className="h-4 w-4 shrink-0 text-[var(--fx-gold)]" aria-hidden="true" />
                        )}
                        <span>{t('header.signInKeepTickets')}</span>
                      </button>
                    )}

                    {!isGuest && pendingGuestImportCount > 0 && (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={handleOpenImportReview}
                        className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] bg-[var(--fx-lilac)]/55 px-3 py-2 text-left text-sm font-bold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-lilac)]"
                      >
                        <CloudUpload className="h-4 w-4 shrink-0 text-[var(--fx-ink)]" aria-hidden="true" />
                        <span>
                          {t('header.importGuestTickets', { count: pendingGuestImportCount })}
                        </span>
                      </button>
                    )}

                    <button
                      role="menuitem"
                      type="button"
                      onClick={openEditModal}
                      className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-semibold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-cream)]"
                    >
                      <Pencil className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                      <span>
                        {isGuest ? t('header.editDemoShop') : t('header.editShopDetails')}
                      </span>
                    </button>

                    {/* Trusted-device offline queue opt-in (signed-in owners only, off by default) */}
                    {signedInUid && (
                      <div className="my-1 rounded-[8px] border border-[var(--fx-ink-line)] bg-[var(--fx-cream)]/65 p-2.5">
                        <button
                          role="menuitemcheckbox"
                          aria-checked={trustedOffline}
                          type="button"
                          disabled={!idbSupported}
                          onClick={() => void handleToggleTrustedOffline()}
                          className="fx-focus flex min-h-[40px] w-full items-start justify-between gap-2.5 rounded-[6px] p-1 text-left transition-colors hover:bg-[var(--fx-cream)] disabled:opacity-55"
                        >
                          <span className="flex items-start gap-2 min-w-0">
                            <HardDrive
                              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]"
                              aria-hidden="true"
                            />
                            <span className="text-xs font-bold leading-snug text-[var(--fx-ink)]">
                              {t('offline.trustedToggleLabel')}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 rounded-[5px] border px-2 py-0.5 text-[11px] font-extrabold ${
                              trustedOffline
                                ? 'border-[var(--fx-ink)] bg-[#DDF4DF] text-[#173A1D]'
                                : 'border-[var(--fx-ink)]/30 bg-white text-[var(--fx-ink-muted)]'
                            }`}
                          >
                            {trustedOffline ? t('offline.trustedStateOn') : t('offline.trustedStateOff')}
                          </span>
                        </button>
                        <p className="mt-1 pl-6 text-[11px] leading-snug text-[var(--fx-ink-muted)]">
                          {!idbSupported
                            ? t('offline.unsupportedBody')
                            : trustedOffline
                              ? t('offline.trustedToggleHintOn')
                              : t('offline.trustedToggleHintOff')}
                        </p>
                      </div>
                    )}

                    {/* Home-screen PWA install trigger (hidden when already installed or unsupported) */}
                    <PWAInstallButton
                      variant="menu"
                      onActionComplete={() => setMenuOpen(false)}
                    />

                    <div className="my-1 border-t border-[var(--fx-ink-line)]" />

                    {isGuest ? (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={handleExitGuestMode}
                        className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-bold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-lilac)]/60"
                      >
                        <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('header.exitGuestMode')}</span>
                      </button>
                    ) : (
                      <button
                        role="menuitem"
                        type="button"
                        onClick={handleSignOut}
                        className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-bold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-lilac)]/60"
                      >
                        <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{t('common.signOut')}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {editOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-shop-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
        >
          <div className="w-full max-w-md rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-6 fx-editorial-shadow">
            <div className="flex items-center justify-between border-b border-[var(--fx-ink-line)] pb-3">
              <h2
                id="edit-shop-title"
                className="text-lg font-extrabold text-[var(--fx-ink)]"
              >
                {isGuest ? t('header.guestProfileTitle') : t('header.shopProfileTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label={t('common.close')}
                className="fx-focus inline-flex h-11 w-11 items-center justify-center rounded-[8px] hover:bg-[var(--fx-cream)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveShop} className="mt-4 space-y-4">
              <div>
                <p className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                  {t('header.shopId')}
                </p>
                <p className="mt-1 font-mono text-sm font-bold tabular-nums text-[var(--fx-ink)]">
                  {shop.shopCode}
                </p>
              </div>

              <div>
                <label
                  htmlFor="edit-shop-name"
                  className="block text-xs font-semibold text-[var(--fx-ink-muted)]"
                >
                  {t('header.shopName')}
                </label>
                <input
                  id="edit-shop-name"
                  type="text"
                  required
                  maxLength={80}
                  value={shopNameInput}
                  onChange={(e) => setShopNameInput(e.target.value)}
                  className="fx-focus mt-1.5 min-h-[44px] w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-owner-name"
                  className="block text-xs font-semibold text-[var(--fx-ink-muted)]"
                >
                  {t('header.ownerName')}
                </label>
                <input
                  id="edit-owner-name"
                  type="text"
                  required
                  maxLength={80}
                  value={ownerNameInput}
                  onChange={(e) => setOwnerNameInput(e.target.value)}
                  className="fx-focus mt-1.5 min-h-[44px] w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>

              {saveError && (
                <p role="alert" className="text-xs font-semibold text-red-700">
                  {saveError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-transparent px-4 py-2 text-sm font-semibold text-[var(--fx-ink)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-sm font-semibold text-[var(--fx-cream)] disabled:opacity-60"
                >
                  {saving ? t('common.saving') : t('common.saveChanges')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

