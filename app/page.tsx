import { HomePageClient } from '@/components/HomePageClient';
import { PublicRouteGate } from '@/components/PublicRouteGate';

export default function HomePage() {
  return (
    <PublicRouteGate>
      <HomePageClient />
    </PublicRouteGate>
  );
}
