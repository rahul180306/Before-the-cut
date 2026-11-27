import type { Metadata } from 'next';
import { SignInClient } from '@/components/SignInClient';

export const metadata: Metadata = {
  title: 'Sign in — Before the Cut',
  description: 'Sign in with Google to open your private Before the Cut shop workspace.',
};

export default function SignInPage() {
  return <SignInClient />;
}
