/**
- @license
- SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditTimeModal } from './components/EditTimeModal';
import { LibraryView } from './components/LibraryView';
import { ScannerView } from './components/ScannerView';
import { TimersView } from './components/TimersView';
import { VoiceSettingsBar } from './components/VoiceSettingsBar';
import { MEDICINE_DATABASE } from './data/medicines';
import { useSpeech } from './hooks/useSpeech';
import type { ActiveMedTimer, IntakeLogEntry, ToastState, WorkspaceSection } from './types';
import { playAlarmChime } from './utils/prescriptionUtils';

const STORAGE_KEY_MEDS = 'rx_scanner_active_meds_v5';
const STORAGE_KEY_LOGS = 'rx_scanner_intake_logs_v5';

function loadStoredMeds(): ActiveMedTimer[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MEDS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ActiveMedTimer[]) : [];
  } catch {
    return [];
  }
}

function loadStoredLogs(): IntakeLogEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LOGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as IntakeLogEntry[]) : [];
  } catch {
    return [];
  }
}

const SECTION_LABELS: Record<WorkspaceSection, string> = {
  scanner: 'Prescription Scanner',
  timers: 'My Medicine Timers',
  library: 'Medicine Library',
};

const TOAST_STYLES: Record<ToastState['type'], string> = {
  info: 'bg-sky-950/90 text-sky-200 border-sky-500/40',
  success: 'bg-emerald-950/90 text-emerald-200 border-emerald-500/40',
  warning: 'bg-amber-950/90 text-amber-200 border-amber-500/40',
  error: 'bg-rose-950/90 text-rose-200 border-rose-500/40',
};

export default function App() {
  const [activeSection, setActiveSection] = useState<WorkspaceSection>('scanner');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [toast, setToast] = useState<ToastState | null>(null);
  const [myMeds, setMyMeds] = useState<ActiveMedTimer[]>(loadStoredMeds);
  const [intakeLogs, setIntakeLogs] = useState<IntakeLogEntry[]>(loadStoredLogs);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [alarmMuted, setAlarmMuted] = useState(false);
  const [editingTarget, setEditingTarget] = useState<{
    medId: string;
    referenceMs: number | null;
  } | null>(null);

  const speech = useSpeech();
  const chimeIntervalRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_MEDS, JSON.stringify(myMeds));
    } catch {
      // ignore storage quota errors
    }
  }, [myMeds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(intakeLogs));
    } catch {
      // ignore storage quota errors
    }
  }, [intakeLogs]);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // 1-second timer tick and automatic alarm trigger check
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setMyMeds((prev) => {
        let changed = false;
        const next = prev.map((med) => {
          if (med.status === 'counting_down' && med.nextDueAt && now >= med.nextDueAt) {
            changed = true;
            setAlarmMuted(false);
            return {
              ...med,
              status: med.alarmEnabled ? ('alarm_ringing' as const) : ('waiting_to_drink' as const),
              alarmTriggeredAt: now,
              nextDueAt: null,
            };
          }
          return med;
        });
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const ringingMeds = useMemo(
    () => myMeds.filter((m) => m.status === 'alarm_ringing' || m.status === 'waiting_to_drink'),
    [myMeds]
  );

  // Chime loop when alarms are active and not muted
  useEffect(() => {
    if (ringingMeds.length > 0 && !alarmMuted) {
      playAlarmChime();
      if (!chimeIntervalRef.current) {
        chimeIntervalRef.current = window.setInterval(() => {
          playAlarmChime();
        }, 6000);
      }
    } else if (chimeIntervalRef.current) {
      window.clearInterval(chimeIntervalRef.current);
      chimeIntervalRef.current = null;
    }
    return () => {
      if (chimeIntervalRef.current) {
        window.clearInterval(chimeIntervalRef.current);
        chimeIntervalRef.current = null;
      }
    };
  }, [ringingMeds.length, alarmMuted]);

  const showToast = useCallback((message: string, type: ToastState['type'] = 'info') => {
    setToast({ message, type });
  }, []);

  const hideToast = useCallback(() => {
    setToast(null);
  }, []);

  const switchSection = useCallback(
    (section: WorkspaceSection) => {
      speech.stop();
      setActiveSection(section);
      setDrawerOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [speech]
  );

  const handleAddMedication = useCallback(
    (
      medInput: {
        name: string;
        tablets: string;
        note: string;
        description: string;
        intervalHours: number;
      },
      options?: { silentToast?: boolean; openTimers?: boolean }
    ) => {
      const name = String(medInput.name || '').trim();
      if (!name) return;

      const intervalHours = Math.max(1, Math.min(48, Number(medInput.intervalHours) || 8));
      const tablets = String(medInput.tablets || '1 tablet per dose').trim();
      const note = String(medInput.note || `Drink this every ${intervalHours} hours`).trim();
      const description = String(medInput.description || '').trim();
      const now = Date.now();

      setMyMeds((prev) => {
        const existingIdx = prev.findIndex((m) => m.name.toLowerCase() === name.toLowerCase());
        if (existingIdx >= 0) {
          const updated = [...prev];
          updated[existingIdx] = {
            ...updated[existingIdx],
            tablets,
            note,
            description: description || updated[existingIdx].description,
            intervalHours,
            alarmEnabled: true,
          };
          return updated;
        }

        const newMed: ActiveMedTimer = {
          id: `med-${now}-${Math.random().toString(36).slice(2, 7)}`,
          name,
          tablets,
          note,
          description,
          intervalHours,
          alarmEnabled: true,
          status: 'waiting_to_drink',
          alarmTriggeredAt: now,
          lastTakenAt: null,
          nextDueAt: null,
        };
        return [newMed, ...prev];
      });

      if (!options?.silentToast) {
        showToast(`"${name}" added to My Medicine Timers!`, 'success');
      }
      if (options?.openTimers) {
        switchSection('timers');
      }
    },
    [showToast, switchSection]
  );

  const handleFinishTakingDose = useCallback(
    (medId: string, customTakenAtMs: number | null = null) => {
      const targetMed = myMeds.find((m) => m.id === medId);
      if (!targetMed) return;

      const takenAt =
        typeof customTakenAtMs === 'number' && !Number.isNaN(customTakenAtMs)
          ? customTakenAtMs
          : Date.now();
      const intervalMs = (Number(targetMed.intervalHours) || 8) * 3600 * 1000;
      const nextDueAt = takenAt + intervalMs;

      setAlarmMuted(false);
      setMyMeds((prev) =>
        prev.map((med) =>
          med.id === medId
            ? {
                ...med,
                lastTakenAt: takenAt,
                nextDueAt,
                alarmTriggeredAt: null,
                status: 'counting_down',
              }
            : med
        )
      );

      setIntakeLogs((prev) =>
        [
          {
            id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            medId: targetMed.id,
            medName: targetMed.name,
            takenAt,
            nextDueAt,
          },
          ...prev,
        ].slice(0, 30)
      );

      showToast(
        `Finished taking ${targetMed.name}! Next dose timer started (${targetMed.intervalHours}h).`,
        'success'
      );
    },
    [myMeds, showToast]
  );

  const handleTriggerAlarmNow = useCallback((medId: string) => {
    setAlarmMuted(false);
    setMyMeds((prev) =>
      prev.map((med) =>
        med.id === medId
          ? {
              ...med,
              status: 'alarm_ringing',
              alarmTriggeredAt: Date.now(),
              nextDueAt: null,
            }
          : med
      )
    );
    playAlarmChime();
  }, []);

  const handleToggleAlarmEnabled = useCallback((medId: string) => {
    setMyMeds((prev) =>
      prev.map((med) =>
        med.id === medId ? { ...med, alarmEnabled: !med.alarmEnabled } : med
      )
    );
  }, []);

  const handleRemoveMedication = useCallback(
    (medId: string) => {
      setMyMeds((prev) => prev.filter((m) => m.id !== medId));
      showToast('Removed medication from timers.', 'info');
    },
    [showToast]
  );

  const handleClearAllMeds = useCallback(() => {
    if (!myMeds.length) return;
    setMyMeds([]);
    showToast('Cleared all active medicine timers.', 'info');
  }, [myMeds.length, showToast]);

  const primaryRingingMed = ringingMeds[0] || null;
  const editingMed = editingTarget
    ? myMeds.find((m) => m.id === editingTarget.medId) || null
    : null;

  return (
    <div className="bg-[#0b1120] text-[#f8fafc] min-h-screen antialiased">
      {/* Sticky Active Alarm Banner */}
      {primaryRingingMed && (
        <div className="sticky top-0 z-50 bg-gradient-to-r from-amber-600 via-amber-500 to-orange-500 text-slate-950 border-b border-amber-300 shadow-lg">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-xl bg-slate-950/15 flex items-center justify-center animate-bounce shrink-0">
                <svg
                  className="w-5 h-5 text-slate-950"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                  />
                </svg>
              </span>
              <div>
                <p className="text-sm sm:text-base font-extrabold tracking-tight">
                  {ringingMeds.length > 1
                    ? `Time to take ${primaryRingingMed.name} (+${ringingMeds.length - 1} more due)!`
                    : `Time to take ${primaryRingingMed.name}!`}
                </p>
                <p className="text-xs font-semibold text-slate-900/90">
                  {primaryRingingMed.tablets} • {primaryRingingMed.note} — Next timer waits until
                  you finish drinking.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setAlarmMuted(true);
                  showToast(
                    'Alarm chime silenced. Timer stays paused until you click "I Finished Taking It".',
                    'info'
                  );
                }}
                className="px-3 py-2 rounded-xl bg-slate-950/15 hover:bg-slate-950/25 text-slate-950 text-xs font-bold transition cursor-pointer"
              >
                Silence Chime
              </button>
              <button
                type="button"
                onClick={() => handleFinishTakingDose(primaryRingingMed.id)}
                className="px-4 py-2 rounded-xl bg-slate-950 hover:bg-slate-900 text-amber-300 text-xs sm:text-sm font-extrabold shadow-md transition cursor-pointer"
              >
                ✓ I Finished Taking It
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top App Bar */}
      <header className="sticky top-0 z-30 bg-[#111827]/95 backdrop-blur border-b border-[#334155]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 pl-11 sm:pl-12">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center shadow-sm shrink-0">
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12h6m-3-3v6m-7 4h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                />
              </svg>
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-50">
                  Rx & Medicine Scanner
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {SECTION_LABELS[activeSection]}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Automatic cursive Rx reader • Wait-until-taken timers • Searchable medicine library
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border ${
                isOnline
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-400' : 'bg-amber-400'}`}
              />
              <span>{isOnline ? 'Online' : 'Offline Mode'}</span>
            </span>
          </div>
        </div>
      </header>

      {/* Single Left-Side Toggle Button (|||) */}
      <button
        type="button"
        onClick={() => {
          speech.stop();
          setDrawerOpen(true);
        }}
        aria-label="Open Navigation Menu"
        aria-expanded={drawerOpen}
        className="fixed left-3 top-3.5 z-40 w-10 h-10 rounded-xl bg-[#1e293b] hover:bg-slate-700 text-emerald-400 border border-[#334155] shadow-xl flex items-center justify-center transition cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-400"
      >
        <svg
          className="w-5 h-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <line x1="6" y1="4" x2="6" y2="20" />
          <line x1="12" y1="4" x2="12" y2="20" />
          <line x1="18" y1="4" x2="18" y2="20" />
        </svg>
      </button>

      {/* Slide-Out Left Navigation Drawer & Backdrop */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/75 backdrop-blur-xs transition-opacity"
        />
      )}

      <aside
        aria-label="Section Navigation"
        className={`fixed top-0 left-0 bottom-0 z-50 w-72 max-w-[82vw] bg-[#111827] border-r border-[#334155] shadow-2xl transform transition-transform duration-200 ease-out flex flex-col justify-between p-4 ${
          drawerOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="space-y-5">
          <div className="flex items-center justify-between border-b border-[#334155] pb-3.5">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 flex items-center justify-center">
                <svg
                  className="w-4 h-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <line x1="6" y1="4" x2="6" y2="20" />
                  <line x1="12" y1="4" x2="12" y2="20" />
                  <line x1="18" y1="4" x2="18" y2="20" />
                </svg>
              </span>
              <div>
                <p className="text-sm font-bold text-slate-50">Navigation</p>
                <p className="text-[11px] text-slate-400">Switch workspace section</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="px-2.5 py-1.5 rounded-lg bg-[#1e293b] hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
            >
              ✕
            </button>
          </div>

          <nav className="space-y-2">
            <button
              type="button"
              onClick={() => switchSection('scanner')}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl text-left text-sm transition cursor-pointer ${
                activeSection === 'scanner'
                  ? 'font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                  : 'font-semibold bg-[#1e293b]/60 hover:bg-[#1e293b] text-slate-200 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="w-4 h-4 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"
                  />
                </svg>
                <span>Prescription Scanner</span>
              </span>
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-900/80 text-slate-300">
                Main
              </span>
            </button>

            <button
              type="button"
              onClick={() => switchSection('timers')}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl text-left text-sm transition cursor-pointer ${
                activeSection === 'timers'
                  ? 'font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                  : 'font-semibold bg-[#1e293b]/60 hover:bg-[#1e293b] text-slate-200 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="w-4 h-4 text-amber-400 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
                <span>My Medicine Timers</span>
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                {myMeds.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => switchSection('library')}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl text-left text-sm transition cursor-pointer ${
                activeSection === 'library'
                  ? 'font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                  : 'font-semibold bg-[#1e293b]/60 hover:bg-[#1e293b] text-slate-200 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <svg
                  className="w-4 h-4 text-sky-400 shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"
                  />
                </svg>
                <span>Medicine Library</span>
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                {MEDICINE_DATABASE.length}
              </span>
            </button>
          </nav>
        </div>

        <div className="rounded-xl bg-[#0b1120] border border-[#334155] p-3 text-[11px] text-slate-400 space-y-1">
          <p className="font-semibold text-slate-300">How It Works</p>
          <p>
            1. Scan a prescription in{' '}
            <strong className="text-emerald-300">Prescription Scanner</strong>.
          </p>
          <p>
            2. Tap <strong className="text-emerald-300">+</strong> or{' '}
            <strong className="text-emerald-300">Add all to timers</strong> only when ready.
          </p>
        </div>
      </aside>

      {/* Inline Status / Notification Banner */}
      {toast && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
          <div
            className={`rounded-xl px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 border shadow-md ${TOAST_STYLES[toast.type]}`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={hideToast}
              className="text-xs uppercase tracking-wider font-semibold opacity-75 hover:opacity-100 px-2 py-1 rounded-lg cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <VoiceSettingsBar
          supported={speech.supported}
          autoRead={speech.autoRead}
          onChangeAutoRead={speech.setAutoRead}
          voiceURI={speech.voiceURI}
          onChangeVoiceURI={speech.setVoiceURI}
          rate={speech.rate}
          onChangeRate={speech.setRate}
          voices={speech.voices}
          activeId={speech.activeId}
          onTestVoice={() =>
            speech.speak(
              'Hello. This is how Rx and Medicine Scanner reads your medication results.',
              'voice-test'
            )
          }
          onStop={speech.stop}
        />

        {activeSection === 'scanner' && (
          <ScannerView
            activeTimerCount={myMeds.length}
            onAddMedication={handleAddMedication}
            onShowToast={showToast}
            onHideToast={hideToast}
            onOpenTimers={() => switchSection('timers')}
            speech={speech}
          />
        )}

        {activeSection === 'timers' && (
          <TimersView
            myMeds={myMeds}
            intakeLogs={intakeLogs}
            nowMs={nowMs}
            onAddMedication={(med) => handleAddMedication(med, { openTimers: false })}
            onFinishTakingDose={(medId) => handleFinishTakingDose(medId)}
            onEditTimeTaken={(medId, referenceMs) =>
              setEditingTarget({ medId, referenceMs: referenceMs ?? null })
            }
            onTriggerAlarmNow={handleTriggerAlarmNow}
            onToggleAlarmEnabled={handleToggleAlarmEnabled}
            onRemoveMedication={handleRemoveMedication}
            onClearAll={handleClearAllMeds}
          />
        )}

        {activeSection === 'library' && (
          <LibraryView
            onAddToTimers={(med) => handleAddMedication(med, { openTimers: true })}
            speech={speech}
          />
        )}
      </main>

      {/* Edit Time Taken Modal */}
      <EditTimeModal
        med={editingMed}
        initialMs={editingTarget?.referenceMs ?? null}
        onClose={() => setEditingTarget(null)}
        onSave={(medId, takenAtMs) => {
          handleFinishTakingDose(medId, takenAtMs);
          setEditingTarget(null);
        }}
      />
    </div>
  );
}