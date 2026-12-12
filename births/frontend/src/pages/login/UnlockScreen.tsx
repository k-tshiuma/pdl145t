import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Lock } from 'lucide-react';
import { useAuthStore } from '../../stores/auth.store';
import { unlockOffline } from '../../offline/session';
import { OFFLINE_DAYS } from '../../offline/vault';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { AuthShell } from '../../components/layout/AuthShell';
import { Notice } from '../../components/ui/Card';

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
    <div className="min-h-screen flex items-center justify-center px-4 py-8">
      <AuthShell
        art={
          <div className="w-20 h-20 rounded-[28px] bg-accent-600 text-white flex items-center justify-center shadow-float">
            <Lock className="w-9 h-9" />
          </div>
        }
      >
      <form onSubmit={onUnlock} className="space-y-5">
        <div className="text-center space-y-2">
          <h2 className="text-headline-lg-mobile sm:text-headline-lg font-bold text-heading">Déverrouiller</h2>
          <p className="text-body-md text-muted">
            {user.firstName ?? user.username}, saisissez votre mot de passe pour continuer.
            Cela fonctionne aussi sans connexion.
          </p>
        </div>
        {error && (
          <Notice tone="danger" icon={<AlertCircle />} role="alert">{error}</Notice>
        )}
        <Input label="Mot de passe" type="password" required autoComplete="current-password" icon={<Lock />}
               value={password} onChange={(e) => setPassword(e.target.value)} />
        <Button type="submit" fullWidth size="lg" loading={busy}>Déverrouiller</Button>
        <button type="button"
                className="w-full min-h-[44px] rounded-pill text-body-sm font-semibold text-heading underline underline-offset-4 hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
                onClick={() => { logout(); navigate('/login'); }}>
          Changer d'utilisateur
        </button>
      </form>
      </AuthShell>
    </div>
  );
}
