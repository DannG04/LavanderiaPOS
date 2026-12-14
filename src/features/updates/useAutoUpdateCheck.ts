import { useEffect } from "react";

import { useUpdaterActions } from "@/stores/updater";

const INITIAL_CHECK_DELAY_MS = 3_000;
const PERIODIC_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1_000;

/**
 * Initializes the app version and schedules silent background update checks
 * on launch and every 4 hours. Safe when offline (network failures stay silent).
 */
export function useAutoUpdateCheck(): void {
  const { initVersion, checkForUpdates } = useUpdaterActions();

  useEffect(() => {
    void initVersion();

    const initialTimer = window.setTimeout(() => {
      void checkForUpdates({ silent: true });
    }, INITIAL_CHECK_DELAY_MS);

    const intervalId = window.setInterval(() => {
      void checkForUpdates({ silent: true });
    }, PERIODIC_CHECK_INTERVAL_MS);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [initVersion, checkForUpdates]);
}
