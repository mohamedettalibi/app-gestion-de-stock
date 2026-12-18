import { useCallback, useEffect, useRef, useState } from "react";

export const SIDEBAR_TRANSITION_MS = 200;

const MOBILE_MEDIA_QUERY = "(max-width: 1023px)";

/**
 * État centralisé de la barre latérale : repli desktop et tiroir mobile.
 * Une garde de 200 ms empêche les doubles clics pendant la transition CSS.
 */
export function useSidebarState() {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const lockRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const beginTransition = useCallback(() => {
    if (lockRef.current) return false;
    lockRef.current = true;
    setIsTransitioning(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      lockRef.current = false;
      setIsTransitioning(false);
      timerRef.current = null;
    }, SIDEBAR_TRANSITION_MS);
    return true;
  }, []);

  useEffect(() => {
    const onResize = () => {
      if (!window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
        setIsMobileDrawerOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsMobileDrawerOpen(false);
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("keydown", onKeyDown);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const toggleSidebar = useCallback(() => {
    if (!beginTransition()) return;
    if (window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
      setIsMobileDrawerOpen((open) => !open);
    } else {
      setIsSidebarCollapsed((collapsed) => !collapsed);
    }
  }, [beginTransition]);

  const openSidebar = useCallback(() => {
    if (!beginTransition()) return;
    if (window.matchMedia(MOBILE_MEDIA_QUERY).matches) {
      setIsMobileDrawerOpen(true);
    } else {
      setIsSidebarCollapsed(false);
    }
  }, [beginTransition]);

  const closeMobileDrawer = useCallback(() => {
    setIsMobileDrawerOpen(false);
  }, []);

  return {
    isSidebarCollapsed,
    isMobileDrawerOpen,
    isTransitioning,
    toggleSidebar,
    openSidebar,
    closeMobileDrawer,
  };
}
