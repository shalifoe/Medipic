import React, { useEffect, useRef, useState } from 'react';
import { MEDICINE_DATABASE } from '../data/medicines';
import { SPEECH_DISCLAIMER, type useSpeech } from '../hooks/useSpeech';
import type {
  MedicineDbItem,
  PreviewMode,
  ScannedMedication,
  StepState,
  ToastState,
} from '../types';
import {
  buildEnhancedOcrCanvas,
  generateSamplePrescriptionDataUrl,
  normalizeScannedMed,
  readWithOfflineTesseract,
  scanWithServerGemini,
} from '../utils/prescriptionUtils';

export type CautionTier = 'Routine' | 'Needs Caution' | 'Higher Concern';

interface CautionMeta {
  tier: CautionTier;
  badgeClass: string;
  guidance: string;
}

function normalizeScannedNameForMatching(name: string): string {
  return name
    .replace(/\bdeppake\b|\bdepakote\b|\bdepakene\b/gi, 'Divalproex')
    .trim();
}

function classifyCaution(
  genericOrName: string,
  category: string,
  note: string
): CautionMeta {
  const nameLower = genericOrName.toLowerCase();
  const categoryLower = category.toLowerCase();
  const noteLower = note.toLowerCase();

  if (
    nameLower.includes('tramadol') ||
    nameLower.includes('celecoxib') ||
    nameLower.includes('mefenamic') ||
    nameLower.includes('ketorolac') ||
    nameLower.includes('diclofenac') ||
    nameLower.includes('warfarin') ||
    nameLower.includes('digoxin') ||
    (noteLower.includes('caution') && categoryLower.includes('pain'))
  ) {
    return {
      tier: 'Higher Concern',
      badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
      guidance:
        'Higher Concern reference tier: requires extra care in older adults (GI, kidney, bleeding, or sedation risks). Verify with a doctor or pharmacist.',
    };
  }

  if (
    categoryLower.includes('antibiotic') ||
    categoryLower.includes('pain') ||
    categoryLower.includes('fever') ||
    categoryLower.includes('allergy') ||
    categoryLower.includes('respiratory') ||
    categoryLower.includes('stomach') ||
    nameLower.includes('amoxicillin') ||
    nameLower.includes('cefuroxime') ||
    nameLower.includes('azithromycin') ||
    nameLower.includes('ciprofloxacin') ||
    nameLower.includes('ibuprofen') ||
    nameLower.includes('mefenamic') ||
    nameLower.includes('omeprazole') ||
    nameLower.includes('losartan') ||
    nameLower.includes('amlodipine') ||
    nameLower.includes('metformin') ||
    nameLower.includes('atorvastatin') ||
    nameLower.includes('simvastatin') ||
    nameLower.includes('divalproex') ||
    nameLower.includes('aripiprazole') ||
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

  return {
    tier: 'Routine',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    guidance:
      'Routine reference tier: standard educational reference entry; still follow your healthcare provider’s prescription instructions.',
  };
}

function getScannedCautionMeta(med: ScannedMedication): CautionMeta {
  const normalizedName = normalizeScannedNameForMatching(med.name);
  const medLower = `${normalizedName} ${med.description ?? ''}`.toLowerCase();
  const matchedDbItem: MedicineDbItem | undefined = MEDICINE_DATABASE.find((dbItem) => {
    const generic = dbItem.generic.toLowerCase();
    const firstWord = generic.split(/\s+/)[0];
    return medLower.includes(generic) || (firstWord.length >= 4 && medLower.includes(firstWord));
  });

  if (matchedDbItem) {
    return classifyCaution(
      `${matchedDbItem.generic} ${normalizedName}`,
      matchedDbItem.category,
      `${matchedDbItem.defaultNote} ${med.note}`
    );
  }

  return classifyCaution(normalizedName, '', `${med.note} ${med.description ?? ''}`);
}

interface ScannerViewProps {
  activeTimerCount: number;
  onAddMedication: (
    medInput: {
      name: string;
      tablets: string;
      note: string;
      description: string;
      intervalHours: number;
    },
    options?: { silentToast?: boolean; openTimers?: boolean }
  ) => void;
  onShowToast: (message: string, type?: ToastState['type']) => void;
  onHideToast: () => void;
  onOpenTimers: () => void;
  speech: ReturnType<typeof useSpeech>;
}

interface PipelineStepInfo {
  status: StepState;
  title: string;
  desc: string;
}

const DEFAULT_STEPS: [PipelineStepInfo, PipelineStepInfo, PipelineStepInfo] = [
  {
    status: 'pending',
    title: 'Keep Photo Visible & Enhance Contrast',
    desc: 'Displays your prescription clearly while preparing a high-contrast OCR copy',
  },
  {
    status: 'pending',
    title: 'Cursive Vision OCR & Rx Lexicon Decode',
    desc: 'Reads doctor handwriting, tablet counts & dosage notes',
  },
  {
    status: 'pending',
    title: 'Medicines Listed Below Photo',
    desc: 'Shows Name, Reference Tier, Tablets, Note & Description with + timer buttons',
  },
];

function buildMedSpeechText(med: ScannedMedication): string {
  const displayName = normalizeScannedNameForMatching(med.name);
  const caution = getScannedCautionMeta(med);
  const parts = [
    displayName,
    `Reference screening tier: ${caution.tier}.`,
    `Tablets: ${med.tablets}.`,
    `Note: ${med.note}.`,
    med.description ? `Description: ${med.description}.` : '',
    caution.guidance,
    SPEECH_DISCLAIMER,
  ].filter(Boolean);
  return parts.join(' ');
}

function buildAllMedsSpeechText(meds: ScannedMedication[]): string {
  if (!meds.length) return '';
  const intro = `Found ${meds.length} medicine${meds.length > 1 ? 's' : ''} in prescription.`;
  const items = meds.map((m, i) => {
    const displayName = normalizeScannedNameForMatching(m.name);
    const caution = getScannedCautionMeta(m);
    const desc = m.description ? ` Description: ${m.description}.` : '';
    return `Medicine ${i + 1}: ${displayName}. Tier: ${caution.tier}. Tablets: ${m.tablets}. Note: ${m.note}.${desc}`;
  });
  return [intro, ...items, SPEECH_DISCLAIMER].join(' ');
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  activeTimerCount,
  onAddMedication,
  onShowToast,
  onHideToast,
  onOpenTimers,
  speech,
}) => {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [photoDataUrl, setPhotoDataUrl] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('original');
  const [imageDimsLabel, setImageDimsLabel] = useState(
    'Your uploaded photo remains visible here while medicines load below'
  );
  const [isScanning, setIsScanning] = useState(false);
  const [scanningOverlayText, setScanningOverlayText] = useState(
    'Reading handwritten prescription...'
  );
  const [engineUsedLabel, setEngineUsedLabel] = useState('');
  const [progressPercent, setProgressPercent] = useState(0);
  const [overallBadge, setOverallBadge] = useState<{
    text: string;
    tone: 'neutral' | 'scanning' | 'success' | 'warn';
  }>({ text: 'Waiting for image', tone: 'neutral' });
  const [steps, setSteps] =
    useState<[PipelineStepInfo, PipelineStepInfo, PipelineStepInfo]>(DEFAULT_STEPS);
  const [scannedMedications, setScannedMedications] = useState<ScannedMedication[]>([]);
  const [isCameraOpen, setIsCameraOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const enhancedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
  };

  useEffect(() => {
    return () => {
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (
      previewMode === 'enhanced' &&
      imageLoaded &&
      previewCanvasRef.current &&
      enhancedCanvasRef.current
    ) {
      const target = previewCanvasRef.current;
      const src = enhancedCanvasRef.current;
      target.width = src.width;
      target.height = src.height;
      target.getContext('2d')?.drawImage(src, 0, 0);
    }
  }, [previewMode, imageLoaded]);

  const updateStep = (idx: 0 | 1 | 2, info: Partial<PipelineStepInfo>) => {
    setSteps((prev) => {
      const next: [PipelineStepInfo, PipelineStepInfo, PipelineStepInfo] = [
        { ...prev[0] },
        { ...prev[1] },
        { ...prev[2] },
      ];
      next[idx] = { ...next[idx], ...info };
      return next;
    });
  };

  const runAutomaticPipeline = async (
    origCanvas: HTMLCanvasElement,
    enhCanvas: HTMLCanvasElement,
    sourceLabel: string
  ) => {
    speech.stop();
    setIsScanning(true);
    setScanningOverlayText('Enhancing photo & reading prescription...');
    setOverallBadge({ text: 'Auto-Scanning...', tone: 'scanning' });
    setSteps([
      {
        status: 'active',
        title: 'Keep Photo Visible & Enhance Contrast',
        desc: 'Prepared high-contrast copy while keeping your original photo displayed',
      },
      { ...DEFAULT_STEPS[1] },
      { ...DEFAULT_STEPS[2] },
    ]);
    setProgressPercent(30);

    setTimeout(() => {
      updateStep(0, {
        status: 'done',
        desc: `Photo displayed (${origCanvas.width}×${origCanvas.height}px)`,
      });
      updateStep(1, {
        status: 'active',
        desc: 'Decoding handwriting, tablet counts & dosage notes...',
      });
      setProgressPercent(65);
    }, 180);

    let rawMeds: ReturnType<typeof normalizeScannedMed>[] = [];
    let engineUsed = 'Gemini Vision AI';

    try {
      const extracted = await scanWithServerGemini(origCanvas);
      rawMeds = extracted.medications.map((m, idx) => normalizeScannedMed(m, idx));
      if (extracted.modelUsed) {
        engineUsed = `Gemini Vision AI (${extracted.modelUsed})`;
      }
    } catch (visionErr: unknown) {
      const errMsg =
        visionErr instanceof Error ? visionErr.message : 'Unable to reach Gemini Vision service.';

      if (!navigator.onLine) {
        setScanningOverlayText('Running offline OCR & medicine matching...');
        const offline = await readWithOfflineTesseract(enhCanvas);
        rawMeds = offline.medications.map((m, idx) => normalizeScannedMed(m, idx));
        engineUsed = 'Offline Tesseract + Formulary';
      } else {
        setIsScanning(false);
        setProgressPercent(100);
        setEngineUsedLabel('Reader: Gemini Vision AI');
        updateStep(0, {
          status: 'done',
          desc: `Photo displayed (${origCanvas.width}×${origCanvas.height}px)`,
        });
        updateStep(1, {
          status: 'warn',
          desc: errMsg,
        });
        updateStep(2, {
          status: 'warn',
          desc: 'Resolve the connection or API key issue in Settings > Secrets, then scan again.',
        });
        setOverallBadge({ text: 'Scan Error', tone: 'warn' });
        onShowToast(errMsg, 'error');
        return;
      }
    }

    setScannedMedications(rawMeds);
    setIsScanning(false);
    setProgressPercent(100);
    setEngineUsedLabel(`Reader: ${engineUsed}`);

    updateStep(0, {
      status: 'done',
      desc: `Photo displayed (${origCanvas.width}×${origCanvas.height}px)`,
    });
    updateStep(1, {
      status: 'done',
      desc: `Decoded via ${engineUsed}`,
    });

    if (rawMeds.length > 0) {
      updateStep(2, {
        status: 'done',
        desc: `${rawMeds.length} medicine(s) ready — tap + or Add all to timers`,
      });
      setOverallBadge({ text: `${rawMeds.length} Meds Found`, tone: 'success' });
      onShowToast(
        `Found ${rawMeds.length} medication(s) in "${sourceLabel}". Tap + on any card or "Add all to timers".`,
        'success'
      );
      if (speech.supported && speech.autoRead) {
        speech.speak(buildAllMedsSpeechText(rawMeds), 'scan-all');
      }
    } else {
      updateStep(2, {
        status: 'warn',
        desc: 'Handwriting was too faint to auto-detect — you can add medicines manually in My Timers or Medicine Library.',
      });
      setOverallBadge({ text: 'No Meds Detected', tone: 'warn' });
      onShowToast(
        `Photo loaded, but no medications could be read automatically from "${sourceLabel}". Try a clearer/closer photo or add from Medicine Library.`,
        'warning'
      );
    }
  };

  const loadDataUrlAndAutoScan = (dataUrl: string, fileName = 'prescription.jpg') => {
    onHideToast();
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 2048;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxSide || h > maxSide) {
          const scale = Math.min(maxSide / w, maxSide / h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }

        const origCanvas = document.createElement('canvas');
        origCanvas.width = w;
        origCanvas.height = h;
        origCanvas.getContext('2d')?.drawImage(img, 0, 0, w, h);

        const enhCanvas = buildEnhancedOcrCanvas(origCanvas);

        originalCanvasRef.current = origCanvas;
        enhancedCanvasRef.current = enhCanvas;
        setPhotoDataUrl(dataUrl);
        setImageLoaded(true);
        setPreviewMode('original');
        setImageDimsLabel(
          `${fileName} (${img.naturalWidth}×${img.naturalHeight}px) • Photo stays visible below`
        );

        void runAutomaticPipeline(origCanvas, enhCanvas, fileName);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        onShowToast(`Error preparing image: ${msg}`, 'error');
      }
    };
    img.onerror = () => {
      onShowToast('Could not load that image file. Try another JPG or PNG photo.', 'error');
    };
    img.src = dataUrl;
  };

  const handleToggleCamera = async () => {
    if (isCameraOpen) {
      stopCamera();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      onShowToast(
        'Camera API is not supported in this browser. Please use Upload Photo.',
        'warning'
      );
      return;
    }
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      cameraStreamRef.current = stream;
      setIsCameraOpen(true);
      requestAnimationFrame(() => {
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          void cameraVideoRef.current.play().catch(() => {});
        }
      });
    } catch {
      onShowToast(
        'Could not access camera. Check browser permissions or use Upload Photo.',
        'error'
      );
    }
  };

  const handleCapturePhoto = () => {
    if (!cameraVideoRef.current || !cameraStreamRef.current) return;
    const vw = cameraVideoRef.current.videoWidth || 1280;
    const vh = cameraVideoRef.current.videoHeight || 720;
    const capCanvas = document.createElement('canvas');
    capCanvas.width = vw;
    capCanvas.height = vh;
    capCanvas.getContext('2d')?.drawImage(cameraVideoRef.current, 0, 0, vw, vh);
    stopCamera();
    const dataUrl = capCanvas.toDataURL('image/jpeg', 0.92);
    loadDataUrlAndAutoScan(dataUrl, `camera-capture-${Date.now()}.jpg`);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        loadDataUrlAndAutoScan(ev.target.result, file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearScanner = () => {
    speech.stop();
    stopCamera();
    setImageLoaded(false);
    setPhotoDataUrl(null);
    originalCanvasRef.current = null;
    enhancedCanvasRef.current = null;
    setScannedMedications([]);
    setPreviewMode('original');
    setImageDimsLabel('Your uploaded photo remains visible here while medicines load below');
    setEngineUsedLabel('');
    setProgressPercent(0);
    setOverallBadge({ text: 'Waiting for image', tone: 'neutral' });
    setSteps(DEFAULT_STEPS);
    if (fileInputRef.current) fileInputRef.current.value = '';
    onHideToast();
  };

  const handleLoadSample = () => {
    const dataUrl = generateSamplePrescriptionDataUrl();
    if (dataUrl) {
      loadDataUrlAndAutoScan(dataUrl, 'sample-prescription-rx.jpg');
    }
  };

  const handleAddAllToTimers = () => {
    if (!scannedMedications.length) return;
    for (const m of scannedMedications) {
      const displayName = normalizeScannedNameForMatching(m.name);
      onAddMedication(
        {
          name: displayName,
          tablets: m.tablets,
          note: m.note,
          description: m.description,
          intervalHours: m.intervalHours,
        },
        { silentToast: true, openTimers: false }
      );
    }
    onShowToast(
      `Added ${scannedMedications.length} scanned medicine(s) to My Medicine Timers!`,
      'success'
    );
  };

  const badgeToneClass =
    overallBadge.tone === 'scanning'
      ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
      : overallBadge.tone === 'success'
        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
        : overallBadge.tone === 'warn'
          ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
          : 'bg-slate-800 text-slate-300 border-[#334155]';

  const getStepIconClass = (status: StepState) => {
    if (status === 'done') {
      return 'mt-0.5 w-4 h-4 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center text-[10px] font-extrabold shrink-0';
    }
    if (status === 'active') {
      return 'mt-0.5 w-4 h-4 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center text-[10px] font-extrabold animate-pulse shrink-0';
    }
    if (status === 'warn') {
      return 'mt-0.5 w-4 h-4 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center justify-center text-[10px] font-bold shrink-0';
    }
    return 'mt-0.5 w-4 h-4 rounded-full bg-slate-800 text-slate-400 border border-[#334155] flex items-center justify-center text-[10px] font-bold shrink-0';
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Capture & Live Pipeline Status (5 cols) */}
        <section className="lg:col-span-5 bg-[#111827] rounded-2xl border border-[#334155] shadow-lg p-4 sm:p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-50">
                1. Snap or Upload Prescription
              </h2>
              <p className="text-xs text-slate-400">
                Upload a photo or snap with camera — your photo stays visible on the right
              </p>
            </div>
            {imageLoaded && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={() => {
                    if (originalCanvasRef.current && enhancedCanvasRef.current) {
                      void runAutomaticPipeline(
                        originalCanvasRef.current,
                        enhancedCanvasRef.current,
                        'uploaded photo'
                      );
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-50 text-emerald-300 text-xs font-semibold border border-emerald-500/30 transition cursor-pointer"
                >
                  {isScanning ? 'Scanning...' : 'Rescan'}
                </button>
                <button
                  type="button"
                  onClick={handleClearScanner}
                  className="px-3 py-1.5 rounded-lg bg-[#1e293b] hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-[#334155] transition cursor-pointer"
                >
                  Clear Photo
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleToggleCamera}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-slate-950 font-bold text-sm transition shadow-sm cursor-pointer"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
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
              <span>{isCameraOpen ? 'Stop Camera' : 'Snap with Camera'}</span>
            </button>

            <label
              htmlFor="fileInput"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#1e293b] hover:bg-slate-700 text-slate-100 font-semibold text-sm transition border border-[#334155] cursor-pointer"
            >
              <svg
                className="w-4 h-4 text-sky-400"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                />
              </svg>
              <span>Upload Photo</span>
            </label>
            <input
              ref={fileInputRef}
              id="fileInput"
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="sr-only"
            />
          </div>

          {isCameraOpen && (
            <div className="rounded-xl overflow-hidden border border-[#334155] bg-slate-950 space-y-2.5 p-2.5">
              <div className="relative rounded-lg overflow-hidden bg-black aspect-[4/3] flex items-center justify-center">
                <video
                  ref={cameraVideoRef}
                  playsInline
                  autoPlay
                  muted
                  className="w-full h-full object-cover"
                />
                <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-emerald-400/70 rounded-lg flex items-end justify-center p-2">
                  <span className="bg-slate-950/85 text-emerald-300 text-[11px] px-2.5 py-0.5 rounded-full">
                    Hold steady over prescription — auto-reads on capture
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleCapturePhoto}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-sm transition cursor-pointer"
                >
                  Capture & Auto-Read
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-3.5 py-2.5 rounded-lg bg-[#1e293b] hover:bg-slate-700 text-slate-200 text-sm font-medium transition cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#334155]/70">
            <span className="text-xs text-slate-400">Testing the scanner?</span>
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-xs font-semibold border border-sky-500/30 transition cursor-pointer"
            >
              Test with Sample Prescription
            </button>
          </div>

          <div className="rounded-xl bg-[#1e293b]/70 border border-[#334155] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Automated Reading Pipeline
              </h3>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${badgeToneClass}`}
              >
                {overallBadge.text}
              </span>
            </div>

            <div className="space-y-2.5 text-xs">
              {steps.map((step, index) => (
                <div key={index} className="flex items-start gap-2.5">
                  <span className={getStepIconClass(step.status)}>
                    {step.status === 'done'
                      ? '✓'
                      : step.status === 'warn'
                        ? '!'
                        : String(index + 1)}
                  </span>
                  <div className="flex-1">
                    <p className="font-semibold text-slate-200">{step.title}</p>
                    <p className="text-slate-400 text-[11px]">{step.desc}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
              <div
                className="bg-emerald-500 h-full rounded-full transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        </section>

        {/* Right Column: Persistent Uploaded Photo Preview (7 cols) */}
        <section className="lg:col-span-7 bg-[#111827] rounded-2xl border border-[#334155] shadow-lg p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-50">
                2. Uploaded Prescription Photo
              </h2>
              <p className="text-xs text-slate-400">{imageDimsLabel}</p>
            </div>

            <div
              className="inline-flex rounded-xl bg-[#1e293b] p-1 border border-[#334155]"
              role="group"
              aria-label="Image view toggle"
            >
              <button
                type="button"
                onClick={() => setPreviewMode('original')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  previewMode === 'original' || !imageLoaded
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Original Photo
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('enhanced')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  previewMode === 'enhanced' && imageLoaded
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                OCR Enhanced
              </button>
            </div>
          </div>

          <div className="canvas-stage rounded-xl border border-[#334155] overflow-hidden min-h-[300px] sm:min-h-[380px] max-h-[540px] flex items-center justify-center relative bg-[#0b1120]">
            {imageLoaded && photoDataUrl && previewMode === 'original' && (
              <img
                src={photoDataUrl}
                alt="Uploaded prescription receipt"
                className="max-w-full max-h-[520px] w-auto h-auto object-contain block mx-auto select-none"
              />
            )}

            {imageLoaded && previewMode === 'enhanced' && (
              <canvas
                ref={previewCanvasRef}
                className="max-w-full max-h-[520px] w-auto h-auto object-contain block mx-auto"
              />
            )}

            {imageLoaded && scannedMedications.length > 0 && (
              <button
                type="button"
                onClick={handleAddAllToTimers}
                className="absolute bottom-3.5 right-3.5 z-20 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-slate-950 font-extrabold text-xs sm:text-sm shadow-xl shadow-slate-950/70 border border-emerald-300 transition cursor-pointer"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 4v16m8-8H4"
                  />
                </svg>
                <span>Add all to timers</span>
              </button>
            )}

            {isScanning && (
              <div className="pointer-events-none absolute inset-0 z-10 bg-slate-950/45 backdrop-blur-[1px] flex flex-col items-center justify-center">
                <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_16px_#10b981] scan-beam" />
                <div className="bg-[#111827]/95 text-slate-50 px-4 py-2.5 rounded-xl border border-emerald-500/40 shadow-xl flex items-center gap-2.5 text-xs font-semibold">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
                  <span>{scanningOverlayText}</span>
                </div>
              </div>
            )}

            {!imageLoaded && (
              <div className="text-center p-6 space-y-2.5 max-w-sm">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 flex items-center justify-center mx-auto">
                  <svg
                    className="w-6 h-6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    viewBox="0 0 24 24"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                    />
                  </svg>
                </div>
                <p className="text-sm font-semibold text-slate-200">
                  Upload or snap a prescription photo
                </p>
                <p className="text-xs text-slate-400">
                  Your photo will stay visible right here while all detected medicines appear
                  immediately below it.
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
            <span>
              Medical Safety Notice: Always verify tablet counts & instructions with a licensed
              pharmacist.
            </span>
            {engineUsedLabel && (
              <span className="font-medium text-emerald-400">{engineUsedLabel}</span>
            )}
          </div>
        </section>
      </div>

      {/* Scanned Medications Section Directly Below the Photo */}
      <section className="bg-[#111827] rounded-2xl border border-[#334155] shadow-lg p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#334155] pb-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-slate-50">
                3. Medicines Found in Prescription
              </h2>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                {scannedMedications.length} Found
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Tap the <strong className="text-emerald-300">+</strong> button on any medicine to add
              it to your timers, or tap <strong className="text-emerald-300">Add all to timers</strong>{' '}
              on the top-right. Tiers are non-diagnostic reference labels only.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {speech.supported && scannedMedications.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  speech.speak(buildAllMedsSpeechText(scannedMedications), 'scan-all')
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-xs font-bold border border-sky-500/30 transition cursor-pointer"
              >
                <span>{speech.activeId === 'scan-all' ? 'Stop Reading' : 'Read All Results'}</span>
              </button>
            )}

            {scannedMedications.length > 0 && (
              <button
                type="button"
                onClick={handleAddAllToTimers}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold shadow-sm transition cursor-pointer"
              >
                <svg
                  className="w-3.5 h-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 4v16m8-8H4"
                  />
                </svg>
                <span>Add all to timers</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenTimers}
              className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 text-xs font-bold border border-amber-500/30 transition cursor-pointer"
            >
              Open My Timers ({activeTimerCount}) →
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {scannedMedications.length === 0 ? (
            <div className="md:col-span-2 lg:col-span-3 rounded-xl border border-dashed border-[#334155] bg-[#0b1120]/60 p-8 text-center space-y-1.5">
              <p className="text-sm font-semibold text-slate-200">No scanned medicines yet</p>
              <p className="text-xs text-slate-400">
                Upload a prescription photo or click{' '}
                <strong className="text-sky-300">"Test with Sample Prescription"</strong> above to
                see every medicine listed here with its tablet count, note, and description.
              </p>
            </div>
          ) : (
            scannedMedications.map((med) => {
              const btnId = `scan-${med.id}`;
              const isSpeakingThis = speech.activeId === btnId;
              const displayName = normalizeScannedNameForMatching(med.name);
              const caution = getScannedCautionMeta(med);

              return (
                <article
                  key={med.id}
                  className="rounded-2xl border border-[#334155] bg-[#1e293b]/75 p-4 flex flex-col justify-between gap-4 shadow-sm hover:border-emerald-500/40 transition"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1.5">
                        <h3 className="text-base font-bold text-slate-50 leading-snug">
                          {displayName}
                        </h3>
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${caution.badgeClass}`}
                        >
                          {caution.tier}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {speech.supported && (
                          <button
                            type="button"
                            onClick={() => speech.speak(buildMedSpeechText(med), btnId)}
                            className="px-2.5 py-1.5 rounded-xl bg-[#0b1120] hover:bg-slate-800 text-sky-300 text-xs font-semibold border border-[#334155] transition cursor-pointer"
                          >
                            {isSpeakingThis ? 'Stop' : 'Listen'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onAddMedication(
                              {
                                name: displayName,
                                tablets: med.tablets,
                                note: med.note,
                                description: med.description,
                                intervalHours: med.intervalHours,
                              },
                              { openTimers: false }
                            )
                          }
                          title={`Add ${displayName} to timers`}
                          aria-label={`Add ${displayName} to timers`}
                          className="w-9 h-9 rounded-xl bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-slate-950 font-extrabold text-xl leading-none flex items-center justify-center shadow-md shrink-0 transition cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div className="text-xs space-y-1.5 bg-[#0b1120]/70 rounded-xl p-3 border border-[#334155]/80">
                      <p className="text-slate-200">
                        <span className="text-slate-400 font-semibold">Tablets:</span>
                        <span className="font-bold text-emerald-300 ml-1">{med.tablets}</span>
                      </p>
                      <p className="text-slate-200">
                        <span className="text-slate-400 font-semibold">Note:</span>
                        <span className="font-medium text-amber-200 ml-1">{med.note}</span>
                      </p>
                      {med.description && (
                        <p className="text-slate-300 pt-1 border-t border-[#334155]/60 leading-relaxed">
                          <span className="text-slate-400 font-semibold">Description:</span>
                          <span className="ml-1">{med.description}</span>
                        </p>
                      )}
                      <p className="text-slate-400 pt-1 border-t border-[#334155]/60 leading-relaxed text-[11px]">
                        {caution.guidance}
                      </p>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};