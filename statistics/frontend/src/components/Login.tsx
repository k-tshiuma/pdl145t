import React, { useState } from 'react';
import { errorMessage, login } from '../services/api';

export default function Login({ onLogin }: { onLogin: () => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(username, password);
      onLogin();
    } catch (err: any) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#E9EAF7] flex items-center justify-center p-4">
      <div className="bg-white max-w-md w-full overflow-hidden border border-[#D5D8EC] rounded-xl shadow-lg">
        <div className="bg-[#06485A] px-8 py-6 text-white text-center">
          <div className="flex flex-wrap items-center justify-center gap-4 mb-3">
            <img src="/drc-flag.svg" alt="Drapeau de la RDC" className="h-10 w-10 rounded-full object-cover object-left border border-white/30" />
            <img src="/logo.png" alt="Ministère de la Santé Publique" className="h-12 object-contain bg-white rounded-md p-1" />
            <img src="/pdl145t-logo.jpg" alt="PDL-145T" className="h-12 object-contain rounded-md bg-white p-0.5" />
          </div>
          <h2 className="text-xl font-bold tracking-tight">Statistiques Démographiques</h2>
          <p className="text-xs text-white/75 mt-1">République Démocratique du Congo • PDL-145T</p>
        </div>

        <div className="p-8">
          <p className="text-center text-[#5A647A] text-sm mb-6">Authentification requise</p>

          {error && (
            <div className="bg-[#FEF2F2] text-[#DC2626] p-3 rounded-lg mb-4 text-sm border border-[#FECACA]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-[#1B2432] mb-1">Nom d'utilisateur</label>
              <input
                type="text"
                className="w-full border border-[#D5D8EC] rounded-lg px-3 py-2.5 text-sm focus:border-[#0879B9] focus:ring-2 focus:ring-[#0879B9]/20 outline-none transition"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#1B2432] mb-1">Mot de passe</label>
              <input
                type="password"
                className="w-full border border-[#D5D8EC] rounded-lg px-3 py-2.5 text-sm focus:border-[#0879B9] focus:ring-2 focus:ring-[#0879B9]/20 outline-none transition"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-[#06485A] hover:bg-[#0B647A] active:bg-[#0879B9] text-white font-semibold py-2.5 px-4 rounded-lg transition-colors disabled:opacity-70 cursor-pointer"
            >
              {loading ? 'Connexion...' : 'Se connecter'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
