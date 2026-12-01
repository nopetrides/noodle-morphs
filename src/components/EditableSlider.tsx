import { useEffect, useRef, useState } from 'react';

interface EditableSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  decimals?: number;
  accentClass?: string;
  compact?: boolean;
  onChange: (next: number) => void;
}

/**
 * Slider with click-to-type numeric entry:
 * - Click the displayed number to type any uncapped value directly (Enter / blur commits, Escape cancels).
 * - If the entered value exceeds [min, max], the slider thumb sits maxed/minned out while preserving the exact value.
 */
export function EditableSlider({
  label,
  value,
  min,
  max,
  step,
  decimals = 2,
  accentClass = 'accent-[#56B8B0]',
  compact = false,
  onChange,
}: EditableSliderProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = () => {
    const parsed = parseFloat(draft.trim());
    if (Number.isFinite(parsed)) {
      onChange(parsed);
    }
    setEditing(false);
  };

  const sliderVal = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  const outOfRange = Number.isFinite(value) && (value < min - 1e-6 || value > max + 1e-6);

  return (
    <div className={compact ? 'space-y-0.5' : 'space-y-1'}>
      <div className={`flex items-center justify-between gap-1 ${compact ? 'text-[10px]' : ''}`}>
        <span className="text-[#B3A490] truncate">{label}</span>
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              }
            }}
            className="w-16 px-1 py-0 rounded bg-[#0F0C09] border border-[#D9A754] font-mono-code text-[11px] text-[#FFF1CF] text-right focus:outline-none"
          />
        ) : (
          <button
            type="button"
            title="Click to type any number"
            onClick={() => {
              setDraft(String(Number(value.toFixed(Math.max(decimals, 3)))));
              setEditing(true);
            }}
            className={`font-mono-code px-1 rounded cursor-text hover:bg-[#2E261E] transition-colors ${
              outOfRange ? 'text-[#7AE0D4] underline decoration-dotted' : 'text-[#DFC086]'
            }`}
          >
            {value.toFixed(decimals)}
          </button>
        )}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={sliderVal}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className={`w-full ${accentClass}`}
      />
    </div>
  );
}
