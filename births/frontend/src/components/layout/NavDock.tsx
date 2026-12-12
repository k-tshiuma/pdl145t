import { ChevronLeft, ChevronRight } from 'lucide-react';
import { clsx } from 'clsx';

interface NavDockProps {
  onPrev?: () => void;
  onNext?: () => void;
  prevLabel?: string;
  nextLabel?: string;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  nextLoading?: boolean;
  formId?: string;
}

/**
 * NavDock — floating bottom bar of the registration steps.
 * Précédent = outlined pill (about a third), Suivant = orange pill (about two thirds).
 */
export function NavDock({
  onPrev,
  onNext,
  prevLabel = 'Précédent',
  nextLabel = 'Suivant',
  prevDisabled = false,
  nextDisabled = false,
  nextLoading = false,
  formId,
}: NavDockProps) {
  const focus = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-600 focus-visible:ring-offset-2';
  return (
    <div className="fixed bottom-0 left-0 w-full z-40 px-4 pb-4 pt-2 pointer-events-none">
      <div className="pointer-events-auto max-w-3xl mx-auto flex gap-3 bg-white rounded-pill p-2 shadow-float border border-line">
        <button
          type="button"
          onClick={onPrev}
          disabled={prevDisabled || !onPrev}
          className={clsx(
            'basis-[35%] min-h-[52px] flex items-center justify-center gap-1.5 rounded-pill',
            'border-[1.5px] border-line-strong text-heading text-body-md font-semibold',
            'hover:bg-subtle transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
            focus,
          )}
        >
          <ChevronLeft className="w-5 h-5" />
          <span>{prevLabel}</span>
        </button>

        <button
          type={formId ? 'submit' : 'button'}
          form={formId}
          onClick={formId ? undefined : onNext}
          disabled={nextDisabled || nextLoading || (!formId && !onNext)}
          className={clsx(
            'basis-[65%] min-h-[52px] flex items-center justify-center gap-1.5 rounded-pill px-3',
            'bg-accent-600 text-white text-body-md font-bold hover:bg-accent-700 transition-colors',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            focus,
          )}
        >
          <span className="truncate">{nextLabel}</span>
          <ChevronRight className="w-5 h-5 shrink-0" />
        </button>
      </div>
    </div>
  );
}
