/** Ministry footer. `bottomSpace` leaves room for the floating phone navigation. */
export function Footer({ bottomSpace = false }: { bottomSpace?: boolean }) {
  return (
    <footer className={`mt-auto w-full px-4 ${bottomSpace ? 'pb-28 md:pb-8' : 'pb-8'}`}>
      <div className="max-w-5xl mx-auto bg-white/70 rounded-card px-5 py-6 text-center flex flex-col items-center gap-1">
        <h3 className="text-heading text-body-md font-bold mb-1">
          Ministère De La Santé Publique, Hygiène Et Prévoyance Sociale
        </h3>
        <p className="text-body-sm text-heading/80">
          République Démocratique du Congo,
        </p>
        <p className="text-body-sm text-heading/80">
          Kinshasa/Gombe, 30 Avenue de la Justice
        </p>
        <p className="text-body-sm text-heading/80">
          Kinshasa, Gombe
        </p>

        <div className="w-16 h-1 rounded-full bg-accent-400 my-4" aria-hidden="true"></div>

        <p className="text-body-sm text-heading/70">
          Tous droits réservés © Ministère de la Santé Publique, Hygiène et Prévoyance sociale | 2026
        </p>
      </div>
    </footer>
  );
}
