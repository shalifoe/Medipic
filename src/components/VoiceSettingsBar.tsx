import React from 'react';

export interface SpeechVoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
}

export interface VoiceSettingsBarProps {
  supported: boolean;
  autoRead: boolean;
  onChangeAutoRead: (value: boolean) => void;
  voiceURI: string;
  onChangeVoiceURI: (value: string) => void;
  rate: number;
  onChangeRate: (value: number) => void;
  voices: SpeechVoiceOption[];
  activeId: string | null;
  onTestVoice: () => void;
  onStop: () => void;
}

export const VoiceSettingsBar: React.FC<VoiceSettingsBarProps> = ({
  supported,
  autoRead,
  onChangeAutoRead,
  voiceURI,
  onChangeVoiceURI,
  rate,
  onChangeRate,
  voices,
  activeId,
  onTestVoice,
  onStop,
}) => {
  if (!supported) {
    return (
      <section className="rounded-2xl border border-[#334155] bg-[#111827] px-4 py-3 text-xs text-slate-400">
        Voice Readout is not supported in this browser environment.
      </section>
    );
  }

  return (
    <section
      aria-label="Voice Readout Settings"
      className="rounded-2xl border border-[#334155] bg-[#111827] p-4 shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold text-slate-50">Voice Readout</h2>
            {activeId && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30 animate-pulse">
                Speaking
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Listen to scanned prescription results, dosing notes, and medicine library entries
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoRead}
              onChange={(e) => onChangeAutoRead(e.target.checked)}
              className="rounded border-[#334155] bg-[#0b1120] text-emerald-500 focus:ring-emerald-400"
            />
            <span>Read results aloud</span>
          </label>

          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <span className="text-slate-400">Voice:</span>
            <select
              value={voiceURI}
              onChange={(e) => onChangeVoiceURI(e.target.value)}
              className="rounded-xl border border-[#334155] bg-[#0b1120] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none max-w-[210px]"
            >
              <option value="">Default System Voice</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span className="text-slate-400">Speed:</span>
            <input
              type="range"
              min="0.7"
              max="1.4"
              step="0.1"
              value={rate}
              onChange={(e) => onChangeRate(parseFloat(e.target.value))}
              className="w-20 accent-emerald-400 cursor-pointer"
            />
            <span className="font-mono text-xs text-emerald-300 w-8">{rate.toFixed(1)}x</span>
          </label>

          <button
            type="button"
            onClick={onTestVoice}
            className="px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-xs font-bold border border-sky-500/30 transition cursor-pointer"
          >
            Test Voice
          </button>

          {activeId && (
            <button
              type="button"
              onClick={onStop}
              className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-bold border border-rose-500/30 transition cursor-pointer"
            >
              Stop
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

export default VoiceSettingsBar;