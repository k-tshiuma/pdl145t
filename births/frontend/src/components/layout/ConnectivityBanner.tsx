import { useConnectivityStore } from '../../stores/connectivity.store';
import { useOfflineStore } from '../../offline/sync';
import { WifiOff, AlertTriangle } from 'lucide-react';
import { clsx } from 'clsx';

/**
 * ConnectivityBanner — Sticky top-0 z-50 (DESIGN.md)
 * Toujours visible quand authentifié.
 * - masqué : en ligne
 * - ambre : connectivité dégradée / session expirée
 * - rouge : hors ligne
 */
export function ConnectivityBanner() {
  const status = useConnectivityStore((s) => s.status);
  const pending = useOfflineStore((s) => s.pending);
  const authNeeded = useOfflineStore((s) => s.authNeeded);

  if (status === 'online' && authNeeded && pending > 0) {
    return (
      <div className="sticky top-0 z-50 flex items-center justify-center gap-2 px-4 py-2 text-body-sm font-semibold bg-warn-bg text-warn-fg border-b border-warn-line" role="status">
        <AlertTriangle className="w-4 h-4" />
        <span>Session expirée — reconnectez-vous pour envoyer {pending} enregistrement(s) en attente</span>
      </div>
    );
  }
  if (status === 'online') return null; // Masqué quand connecté normalement

  return (
    <div
      className={clsx(
        'sticky top-0 z-50 flex items-center justify-center gap-2 px-4 py-2 text-body-sm font-semibold',
        status === 'offline' && 'bg-danger-fg text-white',
        status === 'degraded' && 'bg-warn-bg text-warn-fg border-b border-warn-line',
      )}
      role="status"
      aria-live="polite"
    >
      {status === 'offline' && (
        <>
          <WifiOff className="w-4 h-4" />
          <span>Mode hors-ligne — Les enregistrements seront envoyés au retour de la connexion{pending > 0 && ` (${pending} en attente)`}</span>
        </>
      )}
      {status === 'degraded' && (
        <>
          <AlertTriangle className="w-4 h-4" />
          <span>Connexion instable — Sauvegarde locale activée</span>
        </>
      )}
    </div>
  );
}
