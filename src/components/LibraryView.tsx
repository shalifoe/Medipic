import React, { useMemo, useState } from 'react';
import { MEDICINE_DATABASE } from '../data/medicines';
import { SPEECH_DISCLAIMER, useSpeech } from '../hooks/useSpeech';
import type { MedicineDbItem } from '../types';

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
  return [
    `${item.generic} ${item.strength}.`,
    `Category: ${item.category}.`,
    `Brands: ${item.brands}.`,
    `Schedule note: ${item.defaultNote}. Tablets: ${item.defaultTablets}.`,
    `Description: ${item.description}.`,
    `How it works: ${item.howItWorks}.`,
    `Examples and dosage forms: ${item.examples}.`,
    SPEECH_DISCLAIMER,
  ].join(' ');
}

export const LibraryView: React.FC<LibraryViewProps> = ({ onAddToTimers, speech }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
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
      if (!q) return true;
      return (
        item.generic.toLowerCase().includes(q) ||
        item.brands.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.howItWorks.toLowerCase().includes(q) ||
        item.examples.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedCategory]);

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
              your body, and real-world brand & dosage examples.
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
        </div>

        <div className="space-y-2.5">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#334155] bg-[#0b1120]/60 p-8 text-center">
              <p className="text-sm font-semibold text-slate-200">
                No medicines match "{searchQuery}"
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Try searching another generic name, brand name, or condition.
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              const isOpen = expandedIds.has(item.id);
              const btnId = `lib-${item.id}`;
              const isSpeakingThis = speech.activeId === btnId;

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