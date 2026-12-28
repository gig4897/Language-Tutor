/** The small "Words · 7 of 28" line with a hairline of progress, shared by the checkpoint's steps. */
export function StepHeader({ label, index, total }: { label: string; index?: number; total?: number }) {
  const counted = index !== undefined && total !== undefined && total > 0;
  return (
    <div>
      <p className="eyebrow flex items-baseline justify-between gap-3">
        <span className="text-ink">{label}</span>
        {counted ? (
          <span className="tabular-nums">
            {Math.min(total, index + 1)} of {total}
          </span>
        ) : null}
      </p>
      {counted ? (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-sunken" aria-hidden="true">
          <div className="h-full rounded-full bg-thread transition-[width] duration-200 ease-soft" style={{ width: `${(index / total) * 100}%` }} />
        </div>
      ) : null}
    </div>
  );
}
