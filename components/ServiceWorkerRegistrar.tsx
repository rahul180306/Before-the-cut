"use client";

import { useEffect } from 'react';
import { syncServiceWorkerRegistration } from '@/lib/sw-registration';

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    void syncServiceWorkerRegistration();
  }, []);

  return null;
}
