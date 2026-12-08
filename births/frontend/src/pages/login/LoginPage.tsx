import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, AlertCircle } from 'lucide-react';
import { useAuthStore } from '../../stores/auth.store';
import { api } from '../../services/api';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Footer } from '../../components/layout/Footer';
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
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="w-full max-w-md bg-white rounded-3xl p-6 md:p-8 space-y-5 shadow-soft z-10 relative"
    >
      <h2 className="text-headline-md text-primary-text text-center font-semibold">Nouveau mot de passe</h2>
      <p className="text-body-sm text-on-surface-variant text-center">
        Votre mot de passe est provisoire. Choisissez un mot de passe personnel d'au moins 10 caractères.
      </p>

      {serverError && (
        <div className="flex items-start gap-2 bg-error-container p-3 rounded text-body-sm text-error">
          <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
          <span>{serverError}</span>
        </div>
      )}

      <Input label="Nouveau mot de passe" type="password" required autoComplete="new-password"
             error={errors.newPassword?.message} {...register('newPassword')} />
      <Input label="Confirmer le mot de passe" type="password" required autoComplete="new-password"
             error={errors.confirm?.message} {...register('confirm')} />

      <Button type="submit" fullWidth loading={isSubmitting}>
        Enregistrer et se connecter
      </Button>
    </form>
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
    <div className="min-h-screen bg-page-bg flex flex-col w-full relative overflow-hidden">
      {/* Top Bar */}
      <header className="bg-sovereign-navy py-6 flex flex-col items-center justify-center w-full relative shadow-sm z-20">
        <div className="absolute bottom-0 left-0 w-full h-1 flex">
          <div className="flex-1 bg-republican-crimson"></div>
          <div className="flex-1 bg-golden-yellow"></div>
          <div className="flex-1 bg-congo-azure"></div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4 px-4">
          <img src="/logo.png" alt="Ministère de la Santé Publique" className="h-14 sm:h-20 bg-white rounded-md px-3 py-1 object-contain" />
          <h1>
            <img src="/pdl145t-logo.jpg" alt="PDL-145T" className="h-14 sm:h-20 bg-white rounded-md px-3 py-1 object-contain" />
          </h1>
        </div>
        <p className="text-blue-100 text-body-md mt-2 text-center">
          Système d'enregistrement des naissances
        </p>
      </header>

      {/* Main Content */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 z-10 w-full py-8 md:py-0">
        {mustChange && <ChangePasswordForm credentials={mustChange} onDone={signIn} />}

        {/* Formulaire */}
        {!mustChange && <form
          onSubmit={handleSubmit(onSubmit)}
          className="w-full max-w-md bg-white rounded-3xl p-6 md:p-8 space-y-5 shadow-soft z-10 relative"
        >
          <h2 className="text-headline-md text-primary-text text-center font-semibold">Welcome Back</h2>

          {serverError && (
            <div className="flex items-start gap-2 bg-error-container p-3 rounded text-body-sm text-error">
              <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <span>{serverError}</span>
            </div>
          )}

          <Input
            label="Nom d'utilisateur"
            placeholder="ex: agent.test"
            required
            error={errors.username?.message}
            {...register('username')}
          />

          <div className="relative">
            <Input
              label="Mot de passe"
              type={showPassword ? 'text' : 'password'}
              placeholder="••••••••"
              required
              error={errors.password?.message}
              {...register('password')}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-[42px] text-on-surface-variant hover:text-ink"
              aria-label={showPassword ? 'Masquer' : 'Afficher'}
            >
              {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
            </button>
          </div>

          <Button type="submit" fullWidth loading={isSubmitting}>
            Se connecter
          </Button>

          <p className="text-center text-body-sm text-on-surface-variant">
            Contactez votre administrateur si vous n'avez pas de compte
          </p>
        </form>}
      </div>
      
      {/* Decorative background blob */}
      <div className="absolute top-0 left-0 w-full h-64 bg-brand-purple rounded-b-[40px] z-0 opacity-10 hidden"></div>
      <Footer />
    </div>
  );
}
