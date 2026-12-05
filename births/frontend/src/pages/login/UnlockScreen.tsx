import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Lock } from 'lucide-react';
import { useAuthStore } from '../../stores/auth.store';
import { unlockOffline } from '../../offline/session';
import { OFFLINE_DAYS } from '../../offline/vault';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';

const MAX_FAILURES = 5;

const MESSAGES = {
  'wrong-password': 'Mot de passe incorrect',
  'expired': `Dernière connexion en ligne il y a plus de ${OFFLINE_DAYS} jours : reconnectez-vous en ligne.`,
  'no-vault': "Cet appareil n'a pas encore été utilisé avec ce compte : reconnectez-vous en ligne.",
};

/**
 * Shown after a reload: the session is still known but the offline key is not in memory.
 * The password is checked on the device, so this works without a connection.
 */
export function UnlockScreen() {
  const user = useAuthStore((s) => s.user)!;
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Kept on the device so reloading the page does not reset the count.
  const failuresKey = `bcs-unlock-failures:${user.username.toLowerCase()}`;
  const failures = Number(localStorage.getItem(failuresKey) ?? '0');

  const onUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const problem = await unlockOffline(user.username, password);
    setBusy(false);
    if (problem === null) {
      localStorage.removeItem(failuresKey);
    } else if (problem === 'wrong-password') {
      // After 5 wrong passwords, only an online sign-in (with its own lockout) can open the session.
      localStorage.setItem(failuresKey, String(failures + 1));
      if (failures + 1 >= MAX_FAILURES) {
        localStorage.removeItem(failuresKey);
        setError('Trop de tentatives : reconnectez-vous en ligne.');
        setTimeout(() => { logout(); navigate('/login'); }, 2500);
      } else {
        setError(`${MESSAGES[problem]} (${MAX_FAILURES - failures - 1} essai(s) restant(s))`);
      }
    } else {
      setError(MESSAGES[problem]);
      setTimeout(() => { logout(); navigate('/login'); }, 2500);
    }
  };

  return (
    <div className="min-h-screen bg-page-bg flex items-center justify-center px-4">
      <form onSubmit={onUnlock} className="w-full max-w-md bg-white rounded-3xl p-6 md:p-8 space-y-5 shadow-soft">
        <div className="flex justify-center">
          <div className="w-14 h-14 rounded-full bg-sovereign-navy/10 flex items-center justify-center">
            <Lock className="w-7 h-7 text-sovereign-navy" />
          </div>
        </div>
        <h2 className="text-headline-md text-primary-text text-center font-semibold">Déverrouiller</h2>
        <p className="text-body-sm text-on-surface-variant text-center">
          {user.firstName ?? user.username}, saisissez votre mot de passe pour continuer.
          Cela fonctionne aussi sans connexion.
        </p>
        {error && (
          <div className="flex items-start gap-2 bg-error-container p-3 rounded text-body-sm text-error" role="alert">
            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" /><span>{error}</span>
          </div>
        )}
        <Input label="Mot de passe" type="password" required autoComplete="current-password"
               value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" fullWidth loading={busy}>Déverrouiller</Button>
        <button type="button" className="w-full text-body-sm text-on-surface-variant underline"
                onClick={() => { logout(); navigate('/login'); }}>
          Changer d'utilisateur
        </button>
      </form>
    </div>
  );
}
