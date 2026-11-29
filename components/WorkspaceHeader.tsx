"use client";

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChevronDown,
  CloudUpload,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
const beforeTheCutLogo = '/before-the-cut-logo.png';
import { useAuth } from '@/components/AuthProvider';
import { getGuestImportInventory } from '@/lib/ticket-store';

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
        err instanceof Error ? err.message : 'Unable to save shop details.'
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
        <div className="mx-auto flex min-h-16 sm:min-h-[72px] max-w-[1440px] items-center justify-between gap-3 sm:gap-6 px-4 py-2.5 sm:px-8 lg:px-12">
          {/* Left: Scissors logo + single shop identity (wraps cleanly on phones without pushing controls offscreen) */}
          <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-5">
            <Link
              href="/dashboard"
              aria-label="Before the Cut — Dashboard"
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
                    Guest demo
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Single Account menu holding owner details, shop edit, and Sign out */}
          <div ref={menuRef} className="relative shrink-0">
            <button
              type="button"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={handleToggleMenu}
              className="fx-focus inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-[var(--fx-ink)]/30 bg-[var(--fx-cream-card)] px-3.5 py-2 text-sm font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-colors duration-150 hover:border-[var(--fx-ink)] hover:bg-[var(--fx-lilac)]/35"
            >
              <UserIcon className="h-4 w-4 shrink-0 text-[var(--fx-ink-muted)]" aria-hidden="true" />
              <span>{isGuest ? 'Guest demo' : 'Account'}</span>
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
                aria-label={isGuest ? 'Guest demo menu' : 'Shop account menu'}
                className="absolute right-0 mt-2 w-[min(19rem,calc(100vw-2rem))] rounded-[12px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-4 fx-editorial-shadow-sm"
              >
                <div className="space-y-1 border-b border-[var(--fx-ink-line)] pb-3.5">
                  <p className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                    {isGuest ? 'Guest demo · Local browser only' : 'Signed-in account'}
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
                      <LayoutDashboard className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                      <span>Tickets dashboard</span>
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
                        <Loader2 className="h-4 w-4 animate-spin text-[var(--fx-gold)]" aria-hidden="true" />
                      ) : (
                        <LogIn className="h-4 w-4 text-[var(--fx-gold)]" aria-hidden="true" />
                      )}
                      <span>Sign in to keep your tickets</span>
                    </button>
                  )}

                  {!isGuest && pendingGuestImportCount > 0 && (
                    <button
                      role="menuitem"
                      type="button"
                      onClick={handleOpenImportReview}
                      className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] bg-[var(--fx-lilac)]/55 px-3 py-2 text-left text-sm font-bold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-lilac)]"
                    >
                      <CloudUpload className="h-4 w-4 text-[var(--fx-ink)]" aria-hidden="true" />
                      <span>
                        Import local guest tickets ({pendingGuestImportCount})
                      </span>
                    </button>
                  )}

                  <button
                    role="menuitem"
                    type="button"
                    onClick={openEditModal}
                    className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-semibold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-cream)]"
                  >
                    <Pencil className="h-4 w-4 text-[var(--fx-ink-muted)]" aria-hidden="true" />
                    <span>
                      {isGuest ? 'Edit demo shop details (local)' : 'Edit shop & owner details'}
                    </span>
                  </button>

                  <div className="my-1 border-t border-[var(--fx-ink-line)]" />

                  {isGuest ? (
                    <button
                      role="menuitem"
                      type="button"
                      onClick={handleExitGuestMode}
                      className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-bold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-lilac)]/60"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>Exit guest mode</span>
                    </button>
                  ) : (
                    <button
                      role="menuitem"
                      type="button"
                      onClick={handleSignOut}
                      className="fx-focus flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-bold text-[var(--fx-ink)] transition-colors duration-150 hover:bg-[var(--fx-lilac)]/60"
                    >
                      <LogOut className="h-4 w-4" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  )}
                </div>
              </div>
            )}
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
                {isGuest ? 'Guest demo shop profile' : 'Shop profile'}
              </h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label="Close"
                className="fx-focus inline-flex h-11 w-11 items-center justify-center rounded-[8px] hover:bg-[var(--fx-cream)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveShop} className="mt-4 space-y-4">
              <div>
                <p className="text-xs font-semibold text-[var(--fx-ink-muted)]">
                  Shop ID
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
                  Shop name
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
                  Owner name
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
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="fx-focus min-h-[44px] rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-sm font-semibold text-[var(--fx-cream)] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
