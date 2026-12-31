import { cn } from '@/lib/utils';
import { LANGUAGE_OPTIONS, type MessageLanguage } from '@/lib/whatsapp';

// WhatsApp message language as a two-button toggle: [ हिंदी | English ] (owner decision,
// 2026-12-24). The selected side is highlighted. Used by Add/Edit Customer and by
// Create Order. One tap, no dropdown.
export default function LanguageToggle({
  value,
  onChange,
  id,
  label = 'WhatsApp Message Language',
  name,
}: {
  value: MessageLanguage;
  onChange: (value: MessageLanguage) => void;
  id?: string;
  label?: string;
  name?: string;
}) {
  return (
    <div id={id} role="radiogroup" aria-label={label} className="flex w-fit overflow-hidden rounded-md border">
      {LANGUAGE_OPTIONS.map((o, i) => {
        const selected = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            name={name}
            data-value={o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'min-w-20 px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              i > 0 && 'border-l',
              selected ? 'bg-primary text-primary-foreground' : 'bg-background text-muted-foreground hover:bg-accent hover:text-accent-foreground'
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
