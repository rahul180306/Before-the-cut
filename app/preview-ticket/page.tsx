import type { Metadata } from 'next';
import { DemoTicketPreview } from '@/components/DemoTicketPreview';
export const metadata: Metadata = {title: 'Sample order ticket — Before the Cut', description: 'Explore a fictional alteration ticket and its revision history.', openGraph: {title: 'Sample order ticket — Before the Cut', description: 'Explore a fictional alteration ticket and its revision history.', type: 'website'}, twitter: {card: 'summary_large_image'}};
export default function Page() { return <DemoTicketPreview />; }
