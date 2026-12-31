import { Button } from './Button.tsx';

export interface StepBarProps {
  step: number;
  total: number;
  title: string;
  caption: string;
  onBack: () => void;
  onNext: () => void;
  nextLabel?: string;
}

export function StepBar({ step, total, title, caption, onBack, onNext, nextLabel = 'Next step' }: StepBarProps) {
  return (
    <div className="stepbar">
      <div>
        <p className="small quiet">
          Step {step} of {total}
        </p>
        <h2>{title}</h2>
        <p aria-live="polite">{caption}</p>
      </div>
      <div className="row">
        <Button variant="secondary" onClick={onBack} disabled={step <= 1}>
          Back
        </Button>
        <Button onClick={onNext} disabled={step >= total}>
          {nextLabel}
        </Button>
      </div>
    </div>
  );
}
