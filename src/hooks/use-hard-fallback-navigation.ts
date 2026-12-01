'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';

/**
 * router.push with a hard-navigation fallback: if the client router has not moved to the
 * target within about 1.2s, force window.location. Used by Create Application and pathway flows.
 */
export function useHardFallbackNavigation() {
  const router = useRouter();
  const timerRef = useRef<ReturnType<typeof setTimeout> | number | null>(null);

  const navigateWithHardFallback = useCallback((target: string) => {
    const destination = String(target || '').trim();
    if (!destination) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (typeof window === 'undefined') {
      router.push(destination);
      return;
    }
    const startPath = `${window.location.pathname}${window.location.search}`;
    try {
      router.push(destination);
      timerRef.current = window.setTimeout(() => {
        try {
          const expected = new URL(destination, window.location.origin);
          const currentPath = `${window.location.pathname}${window.location.search}`;
          const expectedPath = `${expected.pathname}${expected.search}`;
          // Only force hard navigation if we are still on the same page where
          // navigation started (prevents stale fallback from hijacking later clicks).
          if (currentPath === startPath && currentPath !== expectedPath) {
            window.location.assign(expected.href);
          }
        } catch {
          window.location.assign(destination);
        }
      }, 1200);
    } catch {
      window.location.assign(destination);
    }
  }, [router]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  return navigateWithHardFallback;
}
