const STORAGE_VOICE_AUTO = 'rx_scanner_tts_auto_v1';
const STORAGE_VOICE_URI = 'rx_scanner_tts_voice_v1';
const STORAGE_VOICE_RATE = 'rx_scanner_tts_rate_v1';

export interface SpeechPreferences {
  autoRead: boolean;
  voiceURI: string;
  rate: number;
}

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    'SpeechSynthesisUtterance' in window
  );
}

export function loadSpeechPreferences(): SpeechPreferences {
  try {
    const autoRaw = localStorage.getItem(STORAGE_VOICE_AUTO);
    const voiceURI = localStorage.getItem(STORAGE_VOICE_URI) || '';
    const rateRaw = localStorage.getItem(STORAGE_VOICE_RATE);
    const parsedRate = rateRaw ? parseFloat(rateRaw) : 0.9;

    return {
      autoRead: autoRaw === null ? true : autoRaw === '1',
      voiceURI,
      rate: Number.isFinite(parsedRate) ? Math.max(0.6, Math.min(1.4, parsedRate)) : 0.9,
    };
  } catch {
    return { autoRead: true, voiceURI: '', rate: 0.9 };
  }
}

export function saveSpeechPreferences(prefs: SpeechPreferences): void {
  try {
    localStorage.setItem(STORAGE_VOICE_AUTO, prefs.autoRead ? '1' : '0');
    localStorage.setItem(STORAGE_VOICE_URI, prefs.voiceURI);
    localStorage.setItem(STORAGE_VOICE_RATE, String(prefs.rate));
  } catch {
    // ignore storage quota errors
  }
}

export function getSortedVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSupported()) return [];
  const all = window.speechSynthesis.getVoices();
  if (!all.length) return [];

  const preferred = all.filter((v) => /^(en|fil|tl)/i.test(v.lang));
  const rank = (v: SpeechSynthesisVoice): number => {
    if (/^(en-PH|fil|tl)/i.test(v.lang)) return 0;
    if (/^en-US/i.test(v.lang)) return 1;
    return 2;
  };

  return (preferred.length ? preferred : all)
    .slice()
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export function splitIntoSpeechChunks(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const matches = normalized.match(/[^.!?]+[.!?]*/g);
  if (!matches) return [normalized];
  return matches.map((part) => part.trim()).filter(Boolean);
}

export function cancelSpeech(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore speech synthesis errors
  }
}