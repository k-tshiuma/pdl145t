import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, AlertCircle, User, Lock } from 'lucide-react';
import { useAuthStore } from '../../stores/auth.store';
import { api } from '../../services/api';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Footer } from '../../components/layout/Footer';
import { AuthShell } from '../../components/layout/AuthShell';
import { Notice } from '../../components/ui/Card';
import type { ApiResponse, LoginResponse } from '../../types';
import { unlockOnline } from '../../offline/session';

const loginSchema = z.object({
  username: z.string().min(1, 'Nom d\'utilisateur requis'),
  password: z.string().min(1, 'Mot de passe requis'),
});

type LoginFormData = z.infer<typeof loginSchema>;

const changeSchema = z.object({
  newPassword: z.string().min(10, 'Au moins 10 caractères'),
  confirm: z.string(),
}).refine((d) => d.newPassword === d.confirm, { message: 'Les mots de passe ne correspondent pas', path: ['confirm'] });

type ChangeFormData = z.infer<typeof changeSchema>;

/**
 * Shown after signing in with a one-time password: the account gets no session
 * until the password is changed.
 */
function ChangePasswordForm({ credentials, onDone }: {
  credentials: LoginFormData;
  onDone: (response: LoginResponse, password: string) => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<ChangeFormData>({
    resolver: zodResolver(changeSchema),
  });

  const onSubmit = async (data: ChangeFormData) => {
    setServerError(null);
    try {
      const response = await api.post<ApiResponse<LoginResponse>>('/auth/change-password', {
        username: credentials.username,
        currentPassword: credentials.password,
        newPassword: data.newPassword,
      });
      onDone(response.data.data, data.newPassword);
    } catch (err: any) {
      setServerError(err?.response?.data?.error?.message ?? 'Erreur lors du changement de mot de passe');
    }
  };

  return (
    <AuthShell>
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
      <div className="text-center space-y-2">
        <h2 className="text-headline-lg-mobile sm:text-headline-lg font-bold text-heading">Nouveau mot de passe</h2>
        <p className="text-body-md text-muted">
          Votre mot de passe est provisoire. Choisissez un mot de passe personnel d'au moins 10 caractères.
        </p>
      </div>

      {serverError && (
        <Notice tone="danger" icon={<AlertCircle />}>{serverError}</Notice>
      )}

      <Input label="Nouveau mot de passe" type="password" required autoComplete="new-password"
             error={errors.newPassword?.message} {...register('newPassword')} />
      <Input label="Confirmer le mot de passe" type="password" required autoComplete="new-password"
             error={errors.confirm?.message} {...register('confirm')} />

      <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
        Enregistrer et se connecter
      </Button>
    </form>
    </AuthShell>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  const setAuth = useAuthStore((s) => s.setAuth);
  const [showPassword, setShowPassword] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [mustChange, setMustChange] = useState<LoginFormData | null>(null);

  const signIn = async ({ accessToken, user }: LoginResponse, password: string) => {
    // The refresh token is kept by the browser in an HttpOnly cookie, not in JavaScript.
    setAuth(accessToken!, user);
    // Unlock this device's offline queue with a key derived from the password (kept in memory only).
    await unlockOnline(user.username, password);
    navigate('/');
  };

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginFormData) => {
    setServerError(null);
    try {
      const response = await api.post<ApiResponse<LoginResponse>>('/auth/login', data);
      if (response.data.data.passwordChangeRequired) {
        setMustChange(data);
        return;
      }
      await signIn(response.data.data, data.password);
    } catch (err: any) {
      const message = err?.response?.data?.error?.message ?? 'Erreur de connexion';
      setServerError(message);
    }
  };

  return (
    <div className="min-h-screen flex flex-col w-full relative">
      <div className="flex-1 flex flex-col items-center justify-center px-4 w-full py-8 md:py-12">
        {mustChange && <ChangePasswordForm credentials={mustChange} onDone={signIn} />}

        {/* Formulaire */}
        {!mustChange && <AuthShell>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <div className="text-center space-y-2">
            <h2 className="text-headline-lg-mobile sm:text-headline-lg font-bold text-heading">Connexion</h2>
            <p className="text-body-md text-muted">Système d'enregistrement des naissances</p>
          </div>

          {serverError && (
            <Notice tone="danger" icon={<AlertCircle />}>{serverError}</Notice>
          )}

          <Input
            label="Nom d'utilisateur"
            placeholder="ex: agent.test"
            autoComplete="username"
            icon={<User />}
            required
            error={errors.username?.message}
            {...register('username')}
          />

          <Input
            label="Mot de passe"
            type={showPassword ? 'text' : 'password'}
            placeholder="••••••••"
            autoComplete="current-password"
            icon={<Lock />}
            required
            error={errors.password?.message}
            trailing={
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="flex items-center justify-center w-10 h-10 rounded-full text-muted hover:text-heading hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600"
                aria-label={showPassword ? 'Masquer' : 'Afficher'}
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            }
            {...register('password')}
          />

          <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
            Se connecter
          </Button>

          <p className="text-center text-body-sm text-muted">
            Contactez votre administrateur si vous n'avez pas de compte
          </p>
        </form>
        </AuthShell>}
      </div>

      <Footer />
    </div>
  );
}
