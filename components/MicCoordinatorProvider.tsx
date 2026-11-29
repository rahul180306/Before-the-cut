"use client";

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';

export type MicOwner = 'new-ticket' | 'ask-luna' | null;

interface MicCoordinatorContextValue {
  activeMicOwner: MicOwner;
  acquireMic: (owner: Exclude<MicOwner, null>) => boolean;
  releaseMic: (owner: Exclude<MicOwner, null>) => void;
}

const MicCoordinatorContext = createContext<MicCoordinatorContextValue | null>(null);

export function MicCoordinatorProvider({ children }: { children: React.ReactNode }) {
  const [activeMicOwner, setActiveMicOwner] = useState<MicOwner>(null);
  const ownerRef = useRef<MicOwner>(null);

  const acquireMic = useCallback((owner: Exclude<MicOwner, null>): boolean => {
    if (ownerRef.current && ownerRef.current !== owner) {
      return false;
    }
    ownerRef.current = owner;
    setActiveMicOwner(owner);
    return true;
  }, []);

  const releaseMic = useCallback((owner: Exclude<MicOwner, null>): void => {
    if (ownerRef.current === owner) {
      ownerRef.current = null;
      setActiveMicOwner(null);
    }
  }, []);

  const value = useMemo(
    () => ({ activeMicOwner, acquireMic, releaseMic }),
    [activeMicOwner, acquireMic, releaseMic]
  );

  return (
    <MicCoordinatorContext.Provider value={value}>
      {children}
    </MicCoordinatorContext.Provider>
  );
}

export function useMicCoordinator(): MicCoordinatorContextValue {
  const ctx = useContext(MicCoordinatorContext);
  if (!ctx) {
    return {
      activeMicOwner: null,
      acquireMic: () => true,
      releaseMic: () => {},
    };
  }
  return ctx;
}
