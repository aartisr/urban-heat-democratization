import { useEffect, useState } from "react";

export type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

export const PWA_DISMISS_KEY = "uhd.pwa.install-dismissed-until";
export const PWA_DISMISS_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
const OFFLINE_WARMED_KEY = "uhd.pwa.offline-warmed-v1";

const MONOGRAPH_URLS = [
  "/journal/urban-heat-democratization.pdf",
  "/journal/urban-heat-democratization.md",
  "/journal/urban-heat-democratization.docx",
  "/methods/cheeger-bottlenecks-method.pdf",
  "/methods/cheeger-bottlenecks-method.md",
  "/methods/low-cooling-access-method.pdf",
  "/methods/low-cooling-access-method.md",
  "/methods/scenario-interventions-method.pdf",
  "/methods/scenario-interventions-method.md",
];

const WORKBENCH_PAGE_URLS = [
  "/",
  "/modes",
  "/cities",
  "/cities/boston",
  "/scenarios",
  "/mitigation-lab",
  "/robustness",
  "/address-plan",
  "/exports",
  "/solution-suite",
  "/runs",
  "/contact",
];

export function canUsePwa(): boolean {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator;
}

export function isInstalledPwa(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return window.matchMedia("(display-mode: standalone)").matches
    || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function needsManualInstallGuide(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const appleMobile = /iPad|iPhone|iPod/.test(window.navigator.userAgent)
    || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  return appleMobile && !isInstalledPwa();
}

export function shouldOfferInstall(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  const dismissedUntil = Number(window.localStorage.getItem(PWA_DISMISS_KEY) ?? "0");
  return !isInstalledPwa() && dismissedUntil < Date.now();
}

export function dismissInstallOffer() {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem(PWA_DISMISS_KEY, String(Date.now() + PWA_DISMISS_DURATION_MS));
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(() => (
    typeof navigator !== "undefined" ? navigator.onLine : true
  ));

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return isOnline;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<InstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(() => isInstalledPwa());
  const [isIOS] = useState(() => needsManualInstallGuide());

  useEffect(() => {
    setIsInstalled(isInstalledPwa());

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as InstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

async function warmUrlBatch(urls: string[], cacheName: string) {
  if (typeof window === "undefined" || !("caches" in window)) {
    return;
  }
  try {
    const cache = await window.caches.open(cacheName);
    for (let index = 0; index < urls.length; index += 3) {
      const batch = urls.slice(index, index + 3);
      await Promise.allSettled(
        batch.map(async (url) => {
          const existing = await cache.match(url);
          if (existing) {
            return;
          }
          const response = await fetch(url, { credentials: "same-origin" });
          if (response.ok) {
            await cache.put(url, response.clone());
          }
        }),
      );
    }
  } catch {
    // Cache warming runs opportunistically and never interrupts live usage.
  }
}

export async function warmOfflineMonographAndWorkbench(): Promise<void> {
  if (typeof window === "undefined" || !navigator.onLine) {
    return;
  }
  try {
    if (window.sessionStorage.getItem(OFFLINE_WARMED_KEY) === "true") {
      return;
    }
    window.sessionStorage.setItem(OFFLINE_WARMED_KEY, "true");
  } catch {
    // Proceed even if sessionStorage is restricted.
  }

  await Promise.allSettled([
    warmUrlBatch(MONOGRAPH_URLS, "uhd-research-monograph"),
    warmUrlBatch(WORKBENCH_PAGE_URLS, "uhd-workbench-pages"),
    // Never warm API URLs here. PWA installation is a client-side asset
    // operation; calling serverless endpoints during install multiplies CPU
    // usage for every eligible visitor and can trigger expensive map,
    // spectral, trust-audit, and scenario computations before the user asks
    // for them. API responses are fetched lazily by the owning view instead.
    import("../routes/home"),
    import("../routes/cities"),
    import("../routes/city-detail"),
    import("../routes/scenarios"),
    import("../routes/mitigation-lab"),
    import("../routes/robustness"),
    import("../routes/address-plan"),
    import("../routes/exports"),
    import("../routes/solution-suite"),
    import("../routes/modes"),
    import("../routes/runs"),
    import("../routes/contact"),
  ]);
}
