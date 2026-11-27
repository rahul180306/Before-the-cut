import type { Metadata } from 'next';
import { DashboardClient } from '@/components/DashboardClient';

export const metadata: Metadata = {
  title: 'Dashboard — Before the Cut',
  description: 'Shop owner alteration queue and ticket workspace for Before the Cut.',
};

export default function DashboardPage() {
  return <DashboardClient />;
}
