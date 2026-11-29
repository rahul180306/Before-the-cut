import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  resolveRouteAccess,
  safeWorkspaceNextPath,
} from './lib/route-guards.ts';
import { MESSAGES_EN } from './lib/i18n/messages-en.ts';

const ROOT = process.cwd();

function readProjectFile(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

test('while auth is loading, every route renders the neutral loading screen (no flash)', () => {
  assert.deepEqual(resolveRouteAccess('landing', 'loading'), { action: 'loading' });
  assert.deepEqual(resolveRouteAccess('sign-in', 'loading'), { action: 'loading' });
  assert.deepEqual(resolveRouteAccess('protected', 'loading'), { action: 'loading' });
});

test('signed-out visitor sees landing and sign-in, and is redirected to / from protected routes', () => {
  assert.deepEqual(resolveRouteAccess('landing', 'signed-out'), { action: 'render' });
  assert.deepEqual(resolveRouteAccess('sign-in', 'signed-out'), { action: 'render' });
  assert.deepEqual(resolveRouteAccess('protected', 'signed-out'), {
    action: 'redirect',
    to: '/',
  });
});

test('signed-in visitor on / or /sign-in redirects to /dashboard (or safe workspace nextPath)', () => {
  assert.deepEqual(resolveRouteAccess('landing', 'signed-in'), {
    action: 'redirect',
    to: '/dashboard',
  });
  assert.deepEqual(resolveRouteAccess('sign-in', 'signed-in'), {
    action: 'redirect',
    to: '/dashboard',
  });
  assert.deepEqual(resolveRouteAccess('sign-in', 'signed-in', '/tickets/tkt-001'), {
    action: 'redirect',
    to: '/tickets/tkt-001',
  });
});

test('signed-in visitor stays on protected routes (/dashboard, /tickets/{id}) on reload', () => {
  assert.deepEqual(resolveRouteAccess('protected', 'signed-in'), { action: 'render' });
});

test('safeWorkspaceNextPath blocks open redirects, /sign-in loops, and / extra hops', () => {
  assert.equal(safeWorkspaceNextPath(null), '/dashboard');
  assert.equal(safeWorkspaceNextPath(undefined), '/dashboard');
  assert.equal(safeWorkspaceNextPath(''), '/dashboard');
  assert.equal(safeWorkspaceNextPath('/'), '/dashboard');
  assert.equal(safeWorkspaceNextPath('/sign-in'), '/dashboard');
  assert.equal(safeWorkspaceNextPath('/sign-in?next=/dashboard'), '/dashboard');
  assert.equal(safeWorkspaceNextPath('//evil.example/phish'), '/dashboard');
  assert.equal(safeWorkspaceNextPath('https://evil.example'), '/dashboard');
  assert.equal(safeWorkspaceNextPath('/dashboard'), '/dashboard');
  assert.equal(safeWorkspaceNextPath('/tickets/new'), '/tickets/new');
  assert.equal(safeWorkspaceNextPath('/tickets/tkt-42'), '/tickets/tkt-42');
});

test('all core App Router routes exist, workspace logo links to /dashboard, and landing uses PublicRouteGate', () => {
  const requiredRoutes = [
    'app/page.tsx',
    'app/sign-in/page.tsx',
    'app/dashboard/page.tsx',
    'app/tickets/new/page.tsx',
    'app/tickets/[ticketId]/page.tsx',
  ];
  for (const routeFile of requiredRoutes) {
    assert.equal(
      fs.existsSync(path.join(ROOT, routeFile)),
      true,
      `Expected route file to exist: ${routeFile}`
    );
  }

  const pageSrc = readProjectFile('app/page.tsx');
  const headerSrc = readProjectFile('components/WorkspaceHeader.tsx');
  const shellSrc = readProjectFile('components/ProtectedWorkspaceShell.tsx');

  assert.match(pageSrc, /<PublicRouteGate>/);
  assert.match(headerSrc, /href="\/dashboard"[\s\S]*Before the Cut/);
  assert.match(shellSrc, /href="\/dashboard"[\s\S]*Before the Cut/);
});

test('auth and routing components do not store login flags in localStorage or duplicate redirects on sign-out', () => {
  const files = [
    'components/AuthProvider.tsx',
    'components/PublicRouteGate.tsx',
    'components/SignInClient.tsx',
    'components/ProtectedWorkspaceShell.tsx',
    'components/WorkspaceHeader.tsx',
  ];

  for (const file of files) {
    const src = readProjectFile(file);
    assert.equal(
      src.includes('localStorage'),
      false,
      `${file} should rely on Firebase auth state rather than localStorage login flags`
    );
  }

  const headerSrc = readProjectFile('components/WorkspaceHeader.tsx');
  assert.equal(
    headerSrc.includes('router.replace'),
    false,
    'WorkspaceHeader should let ProtectedWorkspaceShell handle the single sign-out redirect to /'
  );

  const shellSrc = readProjectFile('components/ProtectedWorkspaceShell.tsx');
  assert.match(shellSrc, /t\('signIn\.retrySetup'\)/);
  assert.equal(MESSAGES_EN['signIn.retrySetup'], 'Retry shop setup');
  assert.match(shellSrc, /resolveRouteAccess\('protected', status, '\/dashboard', isGuest\)/);
});

test('isolated guest demo session allows protected routes immediately while real Firebase sign-in takes precedence', () => {
  // Active guest session renders protected routes even while Firebase auth is loading or signed out
  assert.deepEqual(resolveRouteAccess('protected', 'loading', '/dashboard', true), {
    action: 'render',
  });
  assert.deepEqual(resolveRouteAccess('protected', 'signed-out', '/dashboard', true), {
    action: 'render',
  });
  // Active guest session on /sign-in redirects cleanly to safe workspace path
  assert.deepEqual(resolveRouteAccess('sign-in', 'signed-out', '/dashboard', true), {
    action: 'redirect',
    to: '/dashboard',
  });
  assert.deepEqual(resolveRouteAccess('sign-in', 'loading', '/tickets/new', true), {
    action: 'redirect',
    to: '/tickets/new',
  });
  // Real Firebase signed-in status always takes precedence over guest mode
  assert.deepEqual(resolveRouteAccess('landing', 'signed-in', '/dashboard', true), {
    action: 'redirect',
    to: '/dashboard',
  });
  assert.deepEqual(resolveRouteAccess('protected', 'signed-in', '/dashboard', false), {
    action: 'render',
  });
});
