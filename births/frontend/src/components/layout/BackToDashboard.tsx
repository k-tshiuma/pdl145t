import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';

/** "← Tableau de bord" pill at the top of the pages opened from the dashboard. */
export function BackToDashboard() {
  return (
    <Link to="/" data-testid="back-to-dashboard"
          className="inline-flex items-center gap-1 min-h-[40px] pl-2 pr-4 rounded-pill bg-white text-body-sm font-semibold text-heading shadow-card hover:bg-subtle focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2">
      <ChevronLeft className="w-4 h-4" /> Tableau de bord
    </Link>
  );
}
