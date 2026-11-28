import type { Metadata } from 'next';
import { DemoQueuePreview } from '@/components/DemoQueuePreview';
export const metadata: Metadata = {title: 'Sample alteration queue — Before the Cut', description: 'Explore fictional alteration tickets and the tailor’s daily bench.', openGraph: {title: 'Sample alteration queue — Before the Cut', description: 'Explore fictional alteration tickets and the tailor’s daily bench.', type: 'website'}, twitter: {card: 'summary_large_image'}};
export default function Page() { return <DemoQueuePreview />; }
