/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { AppRouter } from "./app/Router";
import { useSyncMigration } from "./store/useSyncMigration";
import { useDriveSyncWatcher } from "./store/driveSyncStore";
import { ErrorBoundary } from "./components/ErrorBoundary";

export default function App() {
  useSyncMigration();
  useDriveSyncWatcher();
  return (
    <ErrorBoundary>
      <AppRouter />
    </ErrorBoundary>
  );
}
