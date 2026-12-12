import { useEffect, useRef } from 'react';
import { clsx } from 'clsx';
import { Check } from 'lucide-react';

import { WORKFLOW_STEPS } from '../../types';

interface StepperNavProps {
  stepIndex: number;
}

/**
 * Stepper for the registration workflow: a horizontally scrollable row of pills.
 * Current step = orange pill, completed = check mark, upcoming = grey. Display only.
 */
export function StepperNav({ stepIndex }: StepperNavProps) {
  const current = useRef<HTMLLIElement>(null);
  const row = useRef<HTMLOListElement>(null);

  // Keep the current step in view on narrow screens (scrolls the pill row only, not the page).
  useEffect(() => {
    const li = current.current;
    const ol = row.current;
    if (li && ol) ol.scrollTo({ left: li.offsetLeft - (ol.clientWidth - li.clientWidth) / 2, behavior: 'smooth' });
  }, [stepIndex]);

  return (
    <nav aria-label="Étapes de l'enregistrement" className="max-w-5xl mx-auto w-full pt-4">
      <ol ref={row} className="relative flex gap-2 overflow-x-auto no-scrollbar py-1 px-1">
        {WORKFLOW_STEPS.map((step, idx) => {
          const isCurrent = idx === stepIndex;
          const isCompleted = idx < stepIndex;

          return (
            <li
              key={step.key}
              ref={isCurrent ? current : undefined}
              aria-current={isCurrent ? 'step' : undefined}
              className={clsx(
                'shrink-0 inline-flex items-center gap-2 min-h-[40px] pl-1.5 pr-4 rounded-pill text-body-sm font-semibold',
                isCurrent && 'bg-accent-600 text-white shadow-float',
                isCompleted && 'bg-white text-heading',
                !isCurrent && !isCompleted && 'bg-white/60 text-heading/70',
              )}
            >
              <span
                className={clsx(
                  'w-7 h-7 rounded-full flex items-center justify-center text-label-md',
                  isCurrent && 'bg-white text-accent-700',
                  isCompleted && 'bg-ok-bg text-ok-fg',
                  !isCurrent && !isCompleted && 'bg-subtle text-muted',
                )}
              >
                {isCompleted ? <Check className="w-4 h-4" aria-label="terminée" /> : idx + 1}
              </span>
              <span className="whitespace-nowrap">{step.label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
