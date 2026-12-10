import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';

/** "← Tableau de bord" link at the top of the pages opened from the dashboard. */
export function BackToDashboard() {
  return (
    <Link to="/" data-testid="back-to-dashboard"
          className="inline-flex items-center gap-1 text-body-md font-semibold text-congo-azure hover:underline">
      <ChevronLeft className="w-4 h-4" /> Tableau de bord
    </Link>
  );
}
