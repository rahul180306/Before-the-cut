'use client';

import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ChevronDown,
  LogOut,
  Pencil,
  Store,
  User as UserIcon,
  X,
} from 'lucide-react';
import beforeTheCutLogo from '@/Before the Cut logo lockup.png';
import { useAuth } from './AuthProvider';

export function WorkspaceHeader() {
  const { shop, signOut, saveShopDetails } = useAuth();
  const router = useRouter();

  const [menuOpen, setMenuOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [shopNameInput, setShopNameInput] = useState('');
  const [ownerNameInput, setOwnerNameInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [menuOpen]);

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
    router.replace('/sign-in');
  };

  if (!shop) return null;

  return (
    <>
      <header className="sticky top-0 z-30 w-full border-b border-[var(--fx-ink-line)] bg-[var(--fx-cream)]">
        <div className="mx-auto flex h-16 sm:h-[72px] max-w-[1600px] items-center justify-between gap-3 px-4 sm:px-8 lg:px-12 xl:px-14">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            <Link
              href="/"
              aria-label="Before the Cut — Home"
              className="fx-focus inline-flex shrink-0 items-center py-1 transition-opacity hover:opacity-85"
            >
              <Image
                src={beforeTheCutLogo}
                alt="Before the Cut"
                priority
                referrerPolicy="no-referrer"
                className="h-9 sm:h-10 w-auto object-contain"
              />
            </Link>

            <span
              aria-hidden="true"
              className="h-6 w-[1.5px] shrink-0 bg-[var(--fx-ink-line)]"
            />

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Store
                  className="h-3.5 w-3.5 shrink-0 text-[var(--fx-ink-muted)]"
                  aria-hidden="true"
                />
                <span className="truncate text-[14px] sm:text-[15px] font-bold tracking-[-0.01em] text-[var(--fx-ink)]">
                  {shop.shopName}
                </span>
              </div>
              <div className="hidden md:flex items-center gap-2 text-xs text-[var(--fx-ink-muted)]">
                <span className="truncate font-medium text-[var(--fx-ink)]/85">
                  {shop.ownerName}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[11px] font-semibold tracking-tight text-[var(--fx-ink)]">
                  {shop.shopCode}
                </span>
                <button
                  type="button"
                  onClick={openEditModal}
                  className="fx-focus inline-flex items-center gap-1 underline decoration-[var(--fx-ink)]/30 underline-offset-2 hover:text-[var(--fx-ink)]"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                  <span>Edit</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={handleSignOut}
              className="fx-focus hidden md:inline-flex items-center gap-1.5 rounded-[7px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-3.5 py-2 text-xs font-semibold text-[var(--fx-ink)] whitespace-nowrap transition-all hover:bg-[var(--fx-lilac)]"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>

            <div ref={menuRef} className="relative md:hidden">
              <button
                type="button"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                onClick={() => setMenuOpen((prev) => !prev)}
                className="fx-focus inline-flex items-center gap-1.5 rounded-[7px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] px-3 py-2 text-xs font-bold text-[var(--fx-ink)] whitespace-nowrap"
              >
                <UserIcon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Account</span>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-72 rounded-[10px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-cream-card)] p-4 fx-editorial-shadow-sm"
                >
                  <div className="space-y-1 border-b border-[var(--fx-ink-line)] pb-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fx-ink-muted)]">
                      Signed-in shop
                    </p>
                    <p className="text-sm font-extrabold text-[var(--fx-ink)]">
                      {shop.shopName}
                    </p>
                    <p className="text-xs font-medium text-[var(--fx-ink-muted)]">
                      Owner: {shop.ownerName}
                    </p>
                    <p className="pt-1 font-mono text-xs font-bold text-[var(--fx-ink)]">
                      Shop ID: {shop.shopCode}
                    </p>
                  </div>

                  <div className="mt-3 flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={openEditModal}
                      className="flex items-center gap-2 rounded-[6px] px-2.5 py-2 text-left text-sm font-semibold text-[var(--fx-ink)] hover:bg-[var(--fx-cream)]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Edit shop &amp; owner details</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="mt-1 flex items-center gap-2 rounded-[6px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-lilac)] px-3 py-2 text-left text-sm font-bold text-[var(--fx-ink)]"
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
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
                Shop profile
              </h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label="Close"
                className="fx-focus rounded p-1 hover:bg-[var(--fx-cream)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveShop} className="mt-4 space-y-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.05em] text-[var(--fx-ink-muted)]">
                  Readable Shop ID
                </p>
                <p className="mt-1 font-mono text-sm font-bold text-[var(--fx-ink)]">
                  {shop.shopCode}
                </p>
              </div>

              <div>
                <label
                  htmlFor="edit-shop-name"
                  className="block text-xs font-bold uppercase tracking-[0.05em] text-[var(--fx-ink-muted)]"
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
                  className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-owner-name"
                  className="block text-xs font-bold uppercase tracking-[0.05em] text-[var(--fx-ink-muted)]"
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
                  className="fx-focus mt-1.5 w-full rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-white px-3.5 py-2.5 text-sm font-medium text-[var(--fx-ink)]"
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
                  className="fx-focus rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-transparent px-4 py-2 text-sm font-semibold text-[var(--fx-ink)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="fx-focus rounded-[8px] border-[1.5px] border-[var(--fx-ink)] bg-[var(--fx-ink)] px-4 py-2 text-sm font-semibold text-[var(--fx-cream)] disabled:opacity-60"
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
