import React, { useMemo, useState } from 'react';
import { MEDICINE_DATABASE } from '../data/medicines';
import { SPEECH_DISCLAIMER, useSpeech } from '../hooks/useSpeech';
import type { MedicineDbItem } from '../types';

export type CautionTier = 'Routine' | 'Needs Caution' | 'Higher Concern';

interface CautionMeta {
  tier: CautionTier;
  badgeClass: string;
  guidance: string;
}

export function getCautionMeta(item: MedicineDbItem): CautionMeta {
  const genericLower = item.generic.toLowerCase();
  const categoryLower = item.category.toLowerCase();
  const noteLower = item.defaultNote.toLowerCase();

  // Higher Concern: higher-risk classes (e.g., opioids/tramadol, strong NSAIDs/COX-2,
  // certain antibiotics/antipsychotics/anticonvulsants when flagged)
  if (
    genericLower.includes('tramadol') ||
    genericLower.includes('celecoxib') ||
    genericLower.includes('mefenamic') ||
    genericLower.includes('ketorolac') ||
    genericLower.includes('diclofenac') ||
    genericLower.includes('warfarin') ||
    genericLower.includes('digoxin') ||
    noteLower.includes('high') ||
    noteLower.includes('caution') && categoryLower.includes('pain')
  ) {
    return {
      tier: 'Higher Concern',
      badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
      guidance:
        'Higher Concern reference tier: requires extra care in older adults (GI, kidney, bleeding, or sedation risks). Verify with a doctor or pharmacist.',
    };
  }

  // Needs Caution: antibiotics, NSAIDs/fever meds, allergy/respiratory/GI meds with special rules
  if (
    categoryLower.includes('antibiotic') ||
    categoryLower.includes('pain') ||
    categoryLower.includes('fever') ||
    categoryLower.includes('allergy') ||
    categoryLower.includes('respiratory') ||
    categoryLower.includes('stomach') ||
    noteLower.includes('meal') ||
    noteLower.includes('food') ||
    noteLower.includes('course') ||
    noteLower.includes('finish')
  ) {
    return {
      tier: 'Needs Caution',
      badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
      guidance:
        'Needs Caution reference tier: pay close attention to timing, food/stomach instructions, or full course rules, and confirm with a pharmacist.',
    };
  }

  // Routine: general maintenance/vitamins/standard reference items
  return {
    tier: 'Routine',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    guidance:
      'Routine reference tier: standard educational reference entry; still follow your healthcare provider’s prescription instructions.',
  };
}

interface LibraryViewProps {
  onAddToTimers: (medInput: {
    name: string;
    tablets: string;
    note: string;
    description: string;
    intervalHours: number;
  }) => void;
  speech: ReturnType<typeof useSpeech>;
}

function buildLibraryItemSpeechText(item: MedicineDbItem): string {
  const caution = getCautionMeta(item);
  return [
    `${item.generic} ${item.strength}.`,
    `Category: ${item.category}.`,
    `Safety screening tier: ${caution.tier}.`,
    `Brands: ${item.brands}.`,
    `Schedule note: ${item.defaultNote}. Tablets: ${item.defaultTablets}.`,
    `Description: ${item.description}.`,
    `How it works: ${item.howItWorks}.`,
    `Examples and dosage forms: ${item.examples}.`,
    caution.guidance,
    SPEECH_DISCLAIMER,
  ].join(' ');
}

const TIER_FILTERS: Array<'All' | CautionTier> = [
  'All',
  'Routine',
  'Needs Caution',
  'Higher Concern',
];

export const LibraryView: React.FC<LibraryViewProps> = ({ onAddToTimers, speech }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedTier, setSelectedTier] = useState<'All' | CautionTier>('All');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(MEDICINE_DATABASE.map((m) => m.category)))],
    []
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return MEDICINE_DATABASE.filter((item) => {
      const catOk = selectedCategory === 'All' || item.category === selectedCategory;
      if (!catOk) return false;

      const tierOk = selectedTier === 'All' || getCautionMeta(item).tier === selectedTier;
      if (!tierOk) return false;

      if (!q) return true;
      const tierText = getCautionMeta(item).tier.toLowerCase();
      return (
        item.generic.toLowerCase().includes(q) ||
        item.brands.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        tierText.includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.howItWorks.toLowerCase().includes(q) ||
        item.examples.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedCategory, selectedTier]);

  const toggleExpand = (item: MedicineDbItem) => {
    const btnId = `lib-${item.id}`;
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
        if (speech.activeId === btnId) {
          speech.stop();
        }
      } else {
        next.add(item.id);
        if (speech.supported && speech.autoRead) {
          speech.speak(buildLibraryItemSpeechText(item), btnId);
        }
      }
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <section className="bg-[#111827] rounded-2xl border border-[#334155] shadow-lg p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#334155] pb-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-slate-50">
                Medicine Library & Database
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                {filtered.length} of {MEDICINE_DATABASE.length} Medicines
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Click any medicine below to expand a dropdown with full details, how it works inside
              your body, real-world brand & dosage examples, and non-diagnostic reference tiers.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-slate-400">
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21 21l-4.35-4.35m1.85-5.15a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </span>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter medicines by name, brand (Biogesic, Zinnat, Ventolin...), or condition..."
              className="w-full rounded-xl border border-[#334155] bg-[#0b1120] pl-10 pr-4 py-3 text-sm text-slate-100 placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer ${
                    active
                      ? 'bg-sky-500 text-slate-950 border-sky-400 font-bold'
                      : 'bg-[#1e293b] text-slate-300 border-[#334155] hover:bg-slate-700'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[11px] font-semibold text-slate-400 mr-1">
              Reference Tier:
            </span>
            {TIER_FILTERS.map((tier) => {
              const active = selectedTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setSelectedTier(tier)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                    active
                      ? 'bg-slate-100 text-slate-950 border-white font-bold'
                      : 'bg-[#0b1120] text-slate-300 border-[#334155] hover:bg-slate-800'
                  }`}
                >
                  {tier}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#334155] bg-[#0b1120]/60 p-8 text-center">
              <p className="text-sm font-semibold text-slate-200">
                No medicines match your current filter
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Try clearing search text or switching back to "All".
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              const isOpen = expandedIds.has(item.id);
              const btnId = `lib-${item.id}`;
              const isSpeakingThis = speech.activeId === btnId;
              const caution = getCautionMeta(item);

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border overflow-hidden transition ${
                    isOpen
                      ? 'border-sky-500/50 bg-[#1e293b]/85'
                      : 'border-[#334155] bg-[#1e293b]/55'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(item)}
                    aria-expanded={isOpen}
                    className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-slate-800/60 transition cursor-pointer"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm sm:text-base font-bold text-slate-50">
                          {item.generic}
                        </span>
                        <span className="text-xs font-bold text-emerald-300">{item.strength}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                          {item.category}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${caution.badgeClass}`}
                        >
                          {caution.tier}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        Brands:{' '}
                        <span className="text-slate-200 font-medium">{item.brands}</span> • Every{' '}
                        {item.defaultIntervalHours} hrs
                      </p>
                    </div>

                    <span className="w-8 h-8 rounded-lg bg-[#0b1120] border border-[#334155] text-slate-300 flex items-center justify-center shrink-0">
                      <svg
                        className={`w-4 h-4 transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M19 9l-7 7-7-7"
                        />
                      </svg>
                    </span>
                  </button>

                  {isOpen && (
                    <div className="px-4 pb-4 pt-2 border-t border-[#334155]/80 bg-[#0b1120]/65 space-y-3 text-xs">
                      <div className="rounded-xl bg-[#111827] border border-[#334155] p-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="space-y-0.5">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${caution.badgeClass}`}
                          >
                            {caution.tier}
                          </span>
                          <p className="text-slate-300 leading-relaxed pt-1">{caution.guidance}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="rounded-xl bg-[#111827] border border-[#334155] p-3 space-y-1">
                          <p className="font-bold uppercase tracking-wider text-[10px] text-emerald-300">
                            Medicine Details & Schedule
                          </p>
                          <p className="text-slate-200 leading-relaxed">{item.description}</p>
                          <p className="text-amber-200 font-medium pt-1">
                            Note: {item.defaultNote}
                          </p>
                          <p className="text-slate-400">Tablets: {item.defaultTablets}</p>
                        </div>

                        <div className="rounded-xl bg-[#111827] border border-[#334155] p-3 space-y-1">
                          <p className="font-bold uppercase tracking-wider text-[10px] text-sky-300">
                            How It Works
                          </p>
                          <p className="text-slate-200 leading-relaxed">{item.howItWorks}</p>
                        </div>

                        <div className="rounded-xl bg-[#111827] border border-[#334155] p-3 space-y-1">
                          <p className="font-bold uppercase tracking-wider text-[10px] text-amber-300">
                            Examples & Dosage Forms
                          </p>
                          <p className="text-slate-200 leading-relaxed">{item.examples}</p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                        {speech.supported && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              speech.speak(buildLibraryItemSpeechText(item), btnId);
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1e293b] hover:bg-slate-700 text-sky-300 font-semibold text-xs border border-[#334155] transition cursor-pointer"
                          >
                            <span>{isSpeakingThis ? 'Stop' : 'Listen'}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onAddToTimers({
                              name: `${item.generic} ${item.strength}`,
                              tablets: item.defaultTablets,
                              note: item.defaultNote,
                              description: item.description,
                              intervalHours: item.defaultIntervalHours,
                            });
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs transition cursor-pointer"
                        >
                          <span>+ Add to My Timers</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};