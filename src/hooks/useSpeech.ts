import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cancelSpeech,
  getSortedVoices,
  isSpeechSupported,
  loadSpeechPreferences,
  saveSpeechPreferences,
  splitIntoSpeechChunks,
} from '../utils/speechUtils';

export const SPEECH_DISCLAIMER =
  'Educational reference only. Always confirm with a licensed doctor or pharmacist.';

export function useSpeech() {
  const supported = isSpeechSupported();
  const initialPrefs = loadSpeechPreferences();

  const [autoRead, setAutoRead] = useState<boolean>(initialPrefs.autoRead);
  const [voiceURI, setVoiceURI] = useState<string>(initialPrefs.voiceURI);
  const [rate, setRate] = useState<number>(initialPrefs.rate);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const runIdRef = useRef(0);

  useEffect(() => {
    saveSpeechPreferences({ autoRead, voiceURI, rate });
  }, [autoRead, voiceURI, rate]);

  useEffect(() => {
    if (!supported) return;

    const updateVoices = () => {
      const list = getSortedVoices();
      setVoices(list);
      if (list.length > 0 && !list.some((v) => v.voiceURI === voiceURI)) {
        setVoiceURI(list[0].voiceURI);
      }
    };

    updateVoices();
    const synth = window.speechSynthesis;
    synth.addEventListener?.('voiceschanged', updateVoices);

    const handlePageHide = () => {
      runIdRef.current += 1;
      cancelSpeech();
      setActiveId(null);
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      synth.removeEventListener?.('voiceschanged', updateVoices);
      window.removeEventListener('pagehide', handlePageHide);
      runIdRef.current += 1;
      cancelSpeech();
    };
  }, [supported, voiceURI]);

  const stop = useCallback(() => {
    runIdRef.current += 1;
    cancelSpeech();
    setActiveId(null);
  }, []);

  const speak = useCallback(
    (text: string, id = 'default') => {
      if (!supported) return;

      if (activeId === id) {
        stop();
        return;
      }

      stop();
      const chunks = splitIntoSpeechChunks(text);
      if (!chunks.length) return;

      const currentRun = runIdRef.current;
      const selectedVoice = voices.find((v) => v.voiceURI === voiceURI) || null;
      let idx = 0;

      setActiveId(id);

      const speakNext = () => {
        if (currentRun !== runIdRef.current) return;
        if (idx >= chunks.length) {
          setActiveId(null);
          return;
        }

        const utterance = new SpeechSynthesisUtterance(chunks[idx++]);
        if (selectedVoice) {
          utterance.voice = selectedVoice;
          utterance.lang = selectedVoice.lang;
        } else {
          utterance.lang = 'en';
        }
        utterance.rate = rate;

        utterance.onend = speakNext;
        utterance.onerror = () => {
          if (currentRun === runIdRef.current) {
            setActiveId(null);
          }
        };

        window.speechSynthesis.speak(utterance);
      };

      speakNext();
    },
    [supported, activeId, stop, voices, voiceURI, rate]
  );

  return {
    supported,
    autoRead,
    setAutoRead,
    voiceURI,
    setVoiceURI,
    rate,
    setRate,
    voices,
    activeId,
    isSpeaking: activeId !== null,
    speak,
    stop,
  };
}