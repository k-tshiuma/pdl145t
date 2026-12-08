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
    <div className="min-h-screen bg-page-bg flex flex-col">
      <header className="bg-sovereign-navy py-6 flex flex-col items-center relative">
        <div className="absolute bottom-0 left-0 w-full h-1 flex">
          <div className="flex-1 bg-republican-crimson" /><div className="flex-1 bg-golden-yellow" /><div className="flex-1 bg-congo-azure" />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-4 px-4">
          <img src="/logo.png" alt="Ministère de la Santé Publique" className="h-14 sm:h-20 bg-white rounded-md px-3 py-1 object-contain" />
          <h1>
            <img src="/pdl145t-logo.jpg" alt="PDL-145T" className="h-14 sm:h-20 bg-white rounded-md px-3 py-1 object-contain" />
          </h1>
        </div>
        <p className="text-blue-100 text-body-md mt-2">Administration</p>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-8">
        {!mustChange ? (
          <form onSubmit={login.handleSubmit(onLogin)} className="w-full max-w-md bg-white rounded-3xl p-6 md:p-8 space-y-5 shadow-soft">
            <h2 className="text-headline-md text-primary-text text-center font-semibold">Connexion administrateur</h2>
            <ErrorBanner message={error} />
            <Input label="Nom d'utilisateur" required autoComplete="username" placeholder="ex: admin.national.test"
                   error={login.formState.errors.username?.message} {...login.register('username')} />
            <Input label="Mot de passe" type="password" required autoComplete="current-password"
                   error={login.formState.errors.password?.message} {...login.register('password')} />
            <Button type="submit" fullWidth loading={login.formState.isSubmitting}>Se connecter</Button>
          </form>
        ) : (
          <form onSubmit={change.handleSubmit(onChange)} className="w-full max-w-md bg-white rounded-3xl p-6 md:p-8 space-y-5 shadow-soft">
            <h2 className="text-headline-md text-primary-text text-center font-semibold">Nouveau mot de passe</h2>
            <p className="text-body-sm text-on-surface-variant text-center">
              Votre mot de passe est provisoire. Choisissez un mot de passe personnel d'au moins 10 caractères.
            </p>
            <ErrorBanner message={error} />
            <Input label="Nouveau mot de passe" type="password" required autoComplete="new-password"
                   error={change.formState.errors.newPassword?.message} {...change.register('newPassword')} />
            <Input label="Confirmer le mot de passe" type="password" required autoComplete="new-password"
                   error={change.formState.errors.confirm?.message} {...change.register('confirm')} />
            <Button type="submit" fullWidth loading={change.formState.isSubmitting}>Enregistrer et se connecter</Button>
          </form>
        )}
      </main>
      <Footer />
    </div>
  );
}
