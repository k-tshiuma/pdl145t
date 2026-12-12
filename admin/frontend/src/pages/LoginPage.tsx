import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api, errorMessage } from '../services/api';
import { useAuthStore } from '../stores/auth.store';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { ErrorBanner } from '../components/ui/kit';
import { Footer } from '../components/layout/Footer';
import type { LoginResponse } from '../types';

const loginSchema = z.object({
  username: z.string().min(1, "Nom d'utilisateur requis"),
  password: z.string().min(1, 'Mot de passe requis'),
});
type LoginData = z.infer<typeof loginSchema>;

const changeSchema = z.object({
  newPassword: z.string().min(10, 'Au moins 10 caractères'),
  confirm: z.string(),
}).refine((d) => d.newPassword === d.confirm, { message: 'Les mots de passe ne correspondent pas', path: ['confirm'] });
type ChangeData = z.infer<typeof changeSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const { setToken, setMe } = useAuthStore();
  const [error, setError] = useState<string | null>(null);
  const [mustChange, setMustChange] = useState<LoginData | null>(null);

  const login = useForm<LoginData>({ resolver: zodResolver(loginSchema) });
  const change = useForm<ChangeData>({ resolver: zodResolver(changeSchema) });

  const finish = async ({ accessToken, user }: LoginResponse) => {
    if (user.accountType !== 'ADMIN') {
      setError("Ce compte n'est pas un compte administrateur. Utilisez l'application d'enregistrement des naissances.");
      await api.post('/auth/logout').catch(() => undefined);
      return;
    }
    setToken(accessToken!);
    const { data } = await api.get('/admin/me');
    setMe(data.data);
    navigate('/');
  };

  const onLogin = async (values: LoginData) => {
    setError(null);
    try {
      const { data } = await api.post('/auth/login', values);
      if (data.data.passwordChangeRequired) setMustChange(values);
      else await finish(data.data);
    } catch (err) {
      setError(errorMessage(err, 'Erreur de connexion'));
    }
  };

  const onChange = async (values: ChangeData) => {
    setError(null);
    try {
      const { data } = await api.post('/auth/change-password', {
        username: mustChange!.username, currentPassword: mustChange!.password, newPassword: values.newPassword,
      });
      await finish(data.data);
    } catch (err) {
      setError(errorMessage(err, 'Erreur lors du changement de mot de passe'));
    }
  };

  return (
    <div className="min-h-screen bg-[#E9EAF7] flex flex-col">
      <main className="flex-1 flex items-center justify-center p-4 py-10">
        <div className="bg-white max-w-md w-full overflow-hidden border border-[#D5D8EC] rounded-xl shadow-lg">
          {/* Deep Teal Brand Header Banner (matching Statistics Login.tsx) */}
          <div className="bg-[#06485A] px-8 py-6 text-white text-center">
            <div className="flex flex-wrap items-center justify-center gap-4 mb-3">
              <img
                src="/drc-flag.svg"
                alt="Drapeau de la RDC"
                className="h-10 w-10 rounded-full object-cover object-left border border-white/30"
              />
              <img
                src="/logo.png"
                alt="Ministère de la Santé Publique"
                className="h-12 object-contain bg-white rounded-md p-1"
              />
              <img
                src="/pdl145t-logo.jpg"
                alt="PDL-145T"
                className="h-12 object-contain rounded-md bg-white p-0.5"
              />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Administration</h1>
            <p className="text-xs text-white/75 mt-1">République Démocratique du Congo • PDL-145T</p>
          </div>

          <div className="p-7 md:p-8">
            {!mustChange ? (
              <form onSubmit={login.handleSubmit(onLogin)} className="space-y-4">
                <h2 className="text-[16px] font-bold text-[#1B2432] text-center">Connexion administrateur</h2>
                <p className="text-center text-[#5A647A] text-xs -mt-2 mb-4">Authentification requise</p>
                <ErrorBanner message={error} />
                <Input
                  label="Nom d'utilisateur"
                  required
                  autoComplete="username"
                  placeholder="ex: admin.national.test"
                  error={login.formState.errors.username?.message}
                  {...login.register('username')}
                />
                <Input
                  label="Mot de passe"
                  type="password"
                  required
                  autoComplete="current-password"
                  error={login.formState.errors.password?.message}
                  {...login.register('password')}
                />
                <div className="pt-1">
                  <Button type="submit" fullWidth loading={login.formState.isSubmitting}>
                    Se connecter
                  </Button>
                </div>
              </form>
            ) : (
              <form onSubmit={change.handleSubmit(onChange)} className="space-y-4">
                <h2 className="text-[16px] font-bold text-[#1B2432] text-center">Nouveau mot de passe</h2>
                <p className="text-[12.5px] text-[#5A647A] text-center leading-relaxed">
                  Votre mot de passe est provisoire. Choisissez un mot de passe personnel d'au moins 10 caractères.
                </p>
                <ErrorBanner message={error} />
                <Input
                  label="Nouveau mot de passe"
                  type="password"
                  required
                  autoComplete="new-password"
                  error={change.formState.errors.newPassword?.message}
                  {...change.register('newPassword')}
                />
                <Input
                  label="Confirmer le mot de passe"
                  type="password"
                  required
                  autoComplete="new-password"
                  error={change.formState.errors.confirm?.message}
                  {...change.register('confirm')}
                />
                <div className="pt-1">
                  <Button type="submit" fullWidth loading={change.formState.isSubmitting}>
                    Enregistrer et se connecter
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
