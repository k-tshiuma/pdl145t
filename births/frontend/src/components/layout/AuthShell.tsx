import React from 'react';

/**
 * Welcome-screen frame for sign-in and unlock: peach page, a white card whose top is a soft
 * illustration area (glow + programme logos or an icon), then the form.
 */
export function AuthShell({ art, children }: { art?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="w-full max-w-md bg-white rounded-[28px] shadow-card overflow-hidden relative z-10">
      <div className="relative h-44 sm:h-52 flex items-center justify-center overflow-hidden bg-gradient-to-b from-accent-50 to-white">
        <div aria-hidden="true" className="absolute w-72 h-72 rounded-full bg-accent-100/70 -top-24" />
        <div aria-hidden="true" className="absolute w-40 h-40 rounded-full bg-accent-400/15 top-6 -left-10" />
        <div aria-hidden="true" className="absolute w-28 h-28 rounded-full bg-peach-100 bottom-2 -right-6" />
        <div className="relative">{art ?? <AuthLogos />}</div>
      </div>
      <div className="px-6 pb-7 sm:px-8 sm:pb-8 -mt-2 relative">{children}</div>
    </div>
  );
}

export function AuthLogos() {
  return (
    <div className="flex items-center gap-3 bg-white rounded-tile px-4 py-3 shadow-card">
      <img src="/logo.png" alt="Ministère de la Santé Publique" className="h-12 sm:h-14 object-contain" />
      <span aria-hidden="true" className="w-px self-stretch bg-line" />
      <h1>
        <img src="/pdl145t-logo.jpg" alt="PDL-145T" className="h-12 sm:h-14 object-contain rounded-lg" />
      </h1>
    </div>
  );
}
