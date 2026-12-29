export type View = 'anagrams' | 'words' | 'figures';
const NAMES: Record<View, string> = { anagrams: 'Anagrams', words: 'Words', figures: 'Figures' };

/** Which of the three things to show about a text: its anagrams, the words they are made of, or the numbers. */
export function Views({ view, onView }: { view: View; onView(view: View): void }) {
  return (
    <div role="group" aria-label="Show" className="raised mt-5 grid grid-cols-3 gap-1 rounded-[14px] p-1 sm:inline-grid">
      {(Object.keys(NAMES) as View[]).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === view}
          onClick={() => onView(v)}
          className={`min-h-11 rounded-[10px] px-1 text-[15px] font-semibold transition-colors duration-150 sm:min-h-9 sm:px-5 ${v === view ? 'bg-ink text-white' : 'text-ink-soft hover:bg-sunken hover:text-ink'}`}
        >
          {NAMES[v]}
        </button>
      ))}
    </div>
  );
}
