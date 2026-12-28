import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flag,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings,
  Timer,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  formatAnnotatorTimer,
  makeId,
  stepFrameTime,
} from "../../../lib/annotator-utils";
import {
  deliverCompletedMp4Export,
  type ExportMaxDimension,
  type ExportQualityPreset,
  isWebCodecsMp4Supported,
  type Mp4ExportProgress,
  type Mp4ExportResult,
  type ProbedVideoMeta,
  probeVideoFile,
} from "../../../lib/annotator-export";
import {
  type CompareAspectPreset,
  type CompareAudioMode,
  type CompareClipSpec,
  type CompareLayoutId,
  computeCompareCellRects,
  computeCompareCssVideoPlacement,
  computeCompareMasterWindow,
  computeCoverDrawPlacement,
  clampCompareBorderPx,
  DEFAULT_COMPARE_BORDER_PX,
  exportCompareMp4,
  findCompareLayoutMeta,
  getCompareLayoutsForCount,
  getDefaultCompareLayout,
  isLayoutValidForCount,
  mapRelTimeToClipTime,
  renderCompareCellHud,
  resolveCompareCanvasDimensions,
  resolveCompareCanvasGapPx,
  type VideoLabSharedClip,
} from "../../../lib/video-lab-export";
import {
  type VideoLabSpeedRate,
  VIDEO_LAB_EXPORT_PREFS_KEY,
  acquireVideoExportWakeLock,
  compactCompareSlotsOnRemove,
  computeDualGearScrubDeltaSec,
  cycleVideoLabSpeedRate,
  hibernateHtmlVideoDecoders,
  isConstrainedMobileVideoDevice,
  isMobilePhoneVideoDevice,
  isVideoHibernationRestoring,
  loadCompareBorderPx,
  loadVideoLabExportPrefs,
  OFFSCREEN_DECODER_VIDEO_CLASS,
  planCompareFileInsertion,
  planCompareTemplateSwitch,
  primeVideoFirstFrame,
  renderVideoLabAttributionWatermark,
  resolveDisplayVideoDimensions,
  saveCompareBorderPx,
  saveVideoLabExportPrefs,
  shouldAutoSwitchCompareToRace,
  snapTimelineTimeToDetents,
  triggerVideoLabTactileTick,
  useCoalescedVideoSeek,
  usePressHoldRepeat,
  validateLocalVideoFile,
} from "../../../lib/video-lab-shared";
import {
  CompareBorderControl,
  CompareEmptyStagePicker,
  CompareGridMatrix,
  CompareLayoutThumb,
} from "./CompareLayoutPicker";
import { VideoLabExportModal } from "./VideoLabExportModal";
import type { VideoLabHeaderConfig } from "./VideoLabHeader";

export interface ASRCompareToolProps {
  initialFiles?: File[] | null;
  onConsumeInitialFiles?: () => void;
  promotedClip?: VideoLabSharedClip | null;
  onConsumePromotedClip?: () => void;
  sessionClip?: VideoLabSharedClip | null;
  onSessionClipChange?: (clip: VideoLabSharedClip | null) => void;
  onRegisterHeaderConfig?: (config: VideoLabHeaderConfig | null) => void;
}

const SLOT_LABELS = ["Run A", "Run B", "Run C", "Run D"] as const;
const SHORT_SLOT_CODES = ["A", "B", "C", "D"] as const;

function createEmptySlot(index: number): CompareClipSpec {
  return {
    id: makeId("slot"),
    label: SLOT_LABELS[index] || `Run ${index + 1}`,
    file: null,
    videoUrl: null,
    durationSec: 0,
    width: 1920,
    height: 1080,
    fps: 60,
    syncSec: 0,
    startMarked: false,
    finishSec: null,
    panX: 0,
    panY: 0,
    zoom: 1,
  };
}

function clampCellZoom(value: number): number {
  return Math.max(0.25, Math.min(2.4, Number(value.toFixed(2))));
}

const ASPECT_OPTIONS: { id: CompareAspectPreset; label: string }[] = [
  { id: "9:16", label: "9:16" },
  { id: "16:9", label: "16:9" },
  { id: "1:1", label: "1:1" },
];

function getEffectiveDuration(
  slot: CompareClipSpec | undefined,
  vEl: HTMLVideoElement | null,
): number {
  if (slot && Number.isFinite(slot.durationSec) && slot.durationSec > 0) {
    return slot.durationSec;
  }
  if (vEl && Number.isFinite(vEl.duration) && vEl.duration > 0) {
    return vEl.duration;
  }
  return 0;
}

export function ASRCompareTool({
  initialFiles,
  onConsumeInitialFiles,
  promotedClip,
  onConsumePromotedClip,
  sessionClip,
  onSessionClipChange,
  onRegisterHeaderConfig,
}: ASRCompareToolProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  const timelineClockRef = useRef<HTMLSpanElement>(null);
  const playheadBarRef = useRef<HTMLDivElement>(null);
  const scrubBubbleRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const slotFileInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const multiFileInputRef = useRef<HTMLInputElement>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const slotProbedMetaRef = useRef<(ProbedVideoMeta | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const exportAbortRef = useRef<AbortController | null>(null);

  // Offscreen per-slot decoded frame cache — eliminates black/Loading flicker during seeks without copying every playback tick
  const cellFrameCacheRef = useRef<(HTMLCanvasElement | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const hasDecodedSlotRef = useRef<boolean[]>([false, false, false, false]);
  const cacheNeedsRefreshRef = useRef<boolean[]>([true, true, true, true]);
  const lastCompositeTimesRef = useRef<number[]>([-1, -1, -1, -1]);
  const lastSeekWallMsRef = useRef<number[]>([0, 0, 0, 0]);
  const playInFlightRef = useRef<boolean[]>([false, false, false, false]);
  const playbackStartMsRef = useRef<number>(0);
  const userPickedLayoutRef = useRef<boolean>(false);
  const userPickedGridShapeRef = useRef<boolean>(false);

  // Core multi-clip state (always 4 backing slots; slotCount auto-expands 2 -> 3 -> 4 and compacts on remove)
  const [slots, setSlots] = useState<CompareClipSpec[]>(() => [
    createEmptySlot(0),
    createEmptySlot(1),
    createEmptySlot(2),
    createEmptySlot(3),
  ]);
  const [slotErrors, setSlotErrors] = useState<(string | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const [slotCount, setSlotCount] = useState<2 | 3 | 4>(2);
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(0);
  const [isRenamingSlot, setIsRenamingSlot] = useState(false);
  const [isDraggingEmpty, setIsDraggingEmpty] = useState(false);
  const [isEmptyGridMinimized, setIsEmptyGridMinimized] = useState(false);

  // Canvas layout & framing state (defaults to NO trimming; 4K + Master + native FPS export defaults)
  const [aspect, setAspect] = useState<CompareAspectPreset>("9:16");
  const [layout, setLayout] = useState<CompareLayoutId>("2-stack");
  const [borderPx, setBorderPx] = useState<number>(() =>
    loadCompareBorderPx(DEFAULT_COMPARE_BORDER_PX),
  );
  const handleChangeBorderPx = useCallback((nextPx: number) => {
    const clean = clampCompareBorderPx(nextPx);
    setBorderPx(clean);
    saveCompareBorderPx(clean);
  }, []);
  const [trimInRelSec, setTrimInRelSec] = useState<number | null>(null);
  const [trimOutRelSec, setTrimOutRelSec] = useState<number | null>(null);
  const [showTimers, setShowTimers] = useState<boolean>(true);
  const [showWatermark, setShowWatermark] = useState<boolean>(true);
  const [hudScale, setHudScale] = useState<number>(1);
  const [audioMode, setAudioMode] = useState<CompareAudioMode>("clip-0");
  const [isPreviewMuted, setIsPreviewMuted] = useState<boolean>(false);
  const [exportMaxDim, setExportMaxDim] = useState<ExportMaxDimension>(3840);
  const userOverrodeMaxDimRef = useRef(false);
  const [quality, setQuality] = useState<ExportQualityPreset>("master");
  const [exportFps, setExportFps] = useState<24 | 30 | 60>(60);
  const userOverrodeFpsRef = useRef(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showHudMenu, setShowHudMenu] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showMobileLayoutMenu, setShowMobileLayoutMenu] = useState(false);
  const hudMenuRef = useRef<HTMLDivElement>(null);
  const mobileLayoutMenuRef = useRef<HTMLDivElement>(null);
  const scrubDragKindRef = useRef<
    "playhead" | "start" | "stop" | "trimIn" | "trimOut" | null
  >(null);
  const compareScrubGestureRef = useRef<{
    lastClientX: number;
    lastTsMs: number;
    virtualSec: number;
    lastSnappedDetent: number | null;
    lastFrameIndex: number;
  } | null>(null);
  const coalescedSeek = useCoalescedVideoSeek();
  const isConstrainedMobile = useMemo(
    () => isConstrainedMobileVideoDevice(),
    [],
  );
  const isMobilePhone = useMemo(() => isMobilePhoneVideoDevice(), []);
  const maxCompareSlots: 2 | 4 = isMobilePhone ? 2 : 4;
  const stageViewportRef = useRef<HTMLDivElement>(null);
  const [stageViewportSize, setStageViewportSize] = useState<{
    width: number;
    height: number;
  }>({ width: 0, height: 0 });

  useEffect(() => {
    const el = stageViewportRef.current;
    if (!el) return;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      setStageViewportSize((prev) =>
        Math.abs(prev.width - rect.width) < 0.5 &&
        Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    syncSize();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", syncSize);
      return () => window.removeEventListener("resize", syncSize);
    }
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Hydrate saved non-clip-specific export preferences (defaulting constrained mobile devices to fast 1080p Standard)
  useEffect(() => {
    const hasExplicitSavedPrefs = (() => {
      try {
        return (
          typeof localStorage !== "undefined" &&
          localStorage.getItem(VIDEO_LAB_EXPORT_PREFS_KEY) !== null
        );
      } catch {
        return false;
      }
    })();
    const prefs = loadVideoLabExportPrefs();
    setQuality(
      !hasExplicitSavedPrefs && isConstrainedMobile ? "standard" : prefs.quality,
    );
    if (!hasExplicitSavedPrefs && isConstrainedMobile) {
      setExportMaxDim(1920);
    }
    setShowWatermark(prefs.showWatermark);
    if (!prefs.includeAudio) {
      setAudioMode("mute");
    }
  }, [isConstrainedMobile]);

  // Transport mode: "synced" (Race) locks all clips around t_rel = 0.00; "clip" (Edit) scrubs activeSlotIdx
  const [transportMode, setTransportMode] = useState<"clip" | "synced">("clip");
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<VideoLabSpeedRate>(1);
  const [masterRelSec, setMasterRelSec] = useState<number>(0);
  const [clipLocalSec, setClipLocalSec] = useState<number>(0);

  // Export progress & non-blocking toast
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] =
    useState<Mp4ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<{
    result: Mp4ExportResult;
    url: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportToast, setExportToast] = useState<string | null>(null);
  const webCodecsSupported = useMemo(() => isWebCodecsMp4Supported(), []);

  useEffect(() => {
    if (!exportToast) return;
    const id = window.setTimeout(() => setExportToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [exportToast]);

  useEffect(() => {
    if (isRenamingSlot) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [isRenamingSlot]);

  // Drag-to-pan & 2-finger pinch-to-zoom state on canvas
  const dragPanStateRef = useRef<{
    slotIdx: number;
    wasAlreadySelected: boolean;
    startClientX: number;
    startClientY: number;
    initialPanX: number;
    initialPanY: number;
    moved: boolean;
  } | null>(null);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(
    new Map(),
  );
  const pinchZoomRef = useRef<{
    slotIdx: number;
    startDist: number;
    startZoom: number;
  } | null>(null);

  const visibleSlots = useMemo(
    () => slots.slice(0, slotCount),
    [slots, slotCount],
  );
  const loadedCount = useMemo(
    () => visibleSlots.filter((s) => Boolean(s.videoUrl)).length,
    [visibleSlots],
  );
  const totalLoadedCount = useMemo(
    () => slots.filter((s) => Boolean(s.videoUrl)).length,
    [slots],
  );
  const activeSlot = slots[activeSlotIdx] ?? slots[0];

  const masterFps = useMemo<24 | 30 | 60>(() => {
    const loaded = visibleSlots.filter((s) => Boolean(s.videoUrl));
    if (loaded.length === 0) return 60;
    const max = Math.max(...loaded.map((s) => s.fps));
    return max >= 50 ? 60 : max >= 28 ? 30 : 24;
  }, [visibleSlots]);

  useEffect(() => {
    if (!userOverrodeFpsRef.current) {
      setExportFps(masterFps);
    }
  }, [masterFps]);

  // Match Compare export canvas to 1080p on constrained mobile or when all loaded clips are <=1080p (avoids 4-stream 4K OOM unless overridden)
  useEffect(() => {
    if (userOverrodeMaxDimRef.current) return;
    const loaded = visibleSlots.filter((s) => Boolean(s.videoUrl));
    if (loaded.length === 0) return;
    const maxLoadedEdge = Math.max(
      ...loaded.map((s) => Math.max(s.width || 0, s.height || 0)),
    );
    if (maxLoadedEdge > 0) {
      setExportMaxDim(
        isConstrainedMobile || maxLoadedEdge <= 1920 ? 1920 : 3840,
      );
    }
  }, [visibleSlots, isConstrainedMobile]);

  // Invalidate cached export result whenever layout, HUD, or encoding options change
  useEffect(() => {
    setExportResult(null);
  }, [
    aspect,
    layout,
    borderPx,
    showTimers,
    showWatermark,
    hudScale,
    audioMode,
    exportMaxDim,
    quality,
    exportFps,
  ]);

  const fullMasterWindow = useMemo(
    () => computeCompareMasterWindow(visibleSlots, "full"),
    [visibleSlots],
  );

  const masterWindow = useMemo(
    () =>
      computeCompareMasterWindow(visibleSlots, "full", {
        inRelSec: trimInRelSec,
        outRelSec: trimOutRelSec,
      }),
    [visibleSlots, trimInRelSec, trimOutRelSec],
  );

  const isTrimmed = useMemo(
    () =>
      fullMasterWindow.totalDurationSec > 0 &&
      (masterWindow.minRelSec > fullMasterWindow.minRelSec + 0.04 ||
        masterWindow.maxRelSec < fullMasterWindow.maxRelSec - 0.04),
    [fullMasterWindow, masterWindow],
  );

  // Live preview canvas pixel dimensions (540p/720p on mobile, 720p/960p on desktop for smooth 4-stream GPU compositing)
  const previewCanvasDims = useMemo(() => {
    if (isConstrainedMobile) {
      if (aspect === "9:16") return { width: 540, height: 960 };
      if (aspect === "1:1") return { width: 720, height: 720 };
      return { width: 960, height: 540 };
    }
    if (aspect === "9:16") return { width: 720, height: 1280 };
    if (aspect === "1:1") return { width: 960, height: 960 };
    return { width: 1280, height: 720 };
  }, [aspect, isConstrainedMobile]);

  const previewGapPx = useMemo(
    () =>
      resolveCompareCanvasGapPx(
        borderPx,
        previewCanvasDims.width,
        previewCanvasDims.height,
      ),
    [borderPx, previewCanvasDims],
  );

  const previewCells = useMemo(
    () =>
      computeCompareCellRects(
        previewCanvasDims.width,
        previewCanvasDims.height,
        slotCount,
        layout,
        previewGapPx,
      ),
    [previewCanvasDims, slotCount, layout, previewGapPx],
  );

  const fittedStageStyle = useMemo<React.CSSProperties>(() => {
    const targetAspect = previewCanvasDims.width / previewCanvasDims.height;
    if (stageViewportSize.width > 16 && stageViewportSize.height > 16) {
      let fitW = stageViewportSize.width;
      let fitH = fitW / targetAspect;
      if (fitH > stageViewportSize.height) {
        fitH = stageViewportSize.height;
        fitW = fitH * targetAspect;
      }
      return {
        width: `${Math.max(1, Math.floor(fitW))}px`,
        height: `${Math.max(1, Math.floor(fitH))}px`,
      };
    }
    return {
      aspectRatio: `${previewCanvasDims.width} / ${previewCanvasDims.height}`,
      width: "100%",
      maxWidth: "100%",
      maxHeight: "100%",
    };
  }, [previewCanvasDims, stageViewportSize]);

  // Live refs for zero-restart rAF playback loop
  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const slotErrorsRef = useRef(slotErrors);
  slotErrorsRef.current = slotErrors;
  const slotCountRef = useRef(slotCount);
  slotCountRef.current = slotCount;
  const activeSlotIdxRef = useRef(activeSlotIdx);
  activeSlotIdxRef.current = activeSlotIdx;
  const masterWindowRef = useRef(masterWindow);
  masterWindowRef.current = masterWindow;
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;
  const audioModeRef = useRef(audioMode);
  audioModeRef.current = audioMode;
  const isPreviewMutedRef = useRef(isPreviewMuted);
  isPreviewMutedRef.current = isPreviewMuted;
  const masterRelSecRef = useRef(masterRelSec);
  masterRelSecRef.current = masterRelSec;
  const clipLocalSecRef = useRef(clipLocalSec);
  clipLocalSecRef.current = clipLocalSec;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const seekEpochRef = useRef(0);
  const isScrubbingRef = useRef(false);
  const allowOutsideTrimEndRef = useRef(false);

  const handleChangeAspect = useCallback(
    (nextAspect: CompareAspectPreset) => {
      userPickedLayoutRef.current = true;
      setAspect(nextAspect);
      if (
        !userPickedGridShapeRef.current ||
        !isLayoutValidForCount(layout, slotCount, nextAspect)
      ) {
        setLayout(getDefaultCompareLayout(slotCount, nextAspect));
      }
    },
    [layout, slotCount],
  );

  const handleSelectGridTemplate = useCallback(
    (targetCount: 2 | 3 | 4, targetLayout: CompareLayoutId) => {
      if (targetCount > maxCompareSlots) {
        setExportToast("3–4 clip grids require tablet or desktop");
        return;
      }
      const occupied = slotsRef.current.map((s) => Boolean(s.videoUrl));
      const plan = planCompareTemplateSwitch(
        occupied,
        targetCount,
        activeSlotIdxRef.current,
      );
      if (!plan.canApply) return;

      userPickedLayoutRef.current = true;
      userPickedGridShapeRef.current = true;
      setIsRenamingSlot(false);

      if (plan.didReorder) {
        const nextDecoded: boolean[] = [false, false, false, false];
        const nextCache: (HTMLCanvasElement | null)[] = [
          null,
          null,
          null,
          null,
        ];
        const nextSeekMs: number[] = [0, 0, 0, 0];
        const nextPlayFlight: boolean[] = [false, false, false, false];
        const nextProbedMeta: (ProbedVideoMeta | null)[] = [
          null,
          null,
          null,
          null,
        ];

        for (let newIdx = 0; newIdx < 4; newIdx++) {
          const origIdx = plan.slotOrder[newIdx];
          nextDecoded[newIdx] = hasDecodedSlotRef.current[origIdx] ?? false;
          nextCache[newIdx] = cellFrameCacheRef.current[origIdx] ?? null;
          nextSeekMs[newIdx] = lastSeekWallMsRef.current[origIdx] ?? 0;
          nextPlayFlight[newIdx] = playInFlightRef.current[origIdx] ?? false;
          nextProbedMeta[newIdx] = slotProbedMetaRef.current[origIdx] ?? null;
        }
        hasDecodedSlotRef.current = nextDecoded;
        cellFrameCacheRef.current = nextCache;
        cacheNeedsRefreshRef.current = [true, true, true, true];
        lastSeekWallMsRef.current = nextSeekMs;
        playInFlightRef.current = nextPlayFlight;
        slotProbedMetaRef.current = nextProbedMeta;

        setSlotErrors((prevErrs) =>
          plan.slotOrder.map((origIdx) => prevErrs[origIdx] ?? null),
        );
        setSlots((prev) =>
          plan.slotOrder.map((origIdx, newIdx) => {
            const existing = prev[origIdx];
            if (!existing) return createEmptySlot(newIdx);
            const hadDefaultLabel = existing.label === SLOT_LABELS[origIdx];
            return {
              ...existing,
              label: hadDefaultLabel ? SLOT_LABELS[newIdx] : existing.label,
            };
          }),
        );
      }

      slotCountRef.current = plan.nextSlotCount;
      setSlotCount(plan.nextSlotCount);
      setLayout(targetLayout);
      activeSlotIdxRef.current = plan.nextActiveSlot;
      setActiveSlotIdx(plan.nextActiveSlot);
      setExportResult(null);
      triggerVideoLabTactileTick("frame", false);
    },
    [maxCompareSlots],
  );

  const updateSlot = useCallback(
    (index: number, patch: Partial<CompareClipSpec>) => {
      setSlots((prev) =>
        prev.map((slot, i) => (i === index ? { ...slot, ...patch } : slot)),
      );
      setExportResult(null);
    },
    [],
  );

  const computePlayingSlotMuted = useCallback(
    (
      slotIdx: number,
      modeOverride?: "clip" | "synced",
      activeIdxOverride?: number,
    ): boolean => {
      if (isPreviewMutedRef.current || audioModeRef.current === "mute") {
        return true;
      }
      const mode = modeOverride ?? transportMode;
      const activeIdx = activeIdxOverride ?? activeSlotIdxRef.current;
      if (mode === "clip") {
        return slotIdx !== activeIdx;
      }
      if (audioModeRef.current === "mix") {
        return slotIdx >= slotCountRef.current;
      }
      const targetIdx = Number(audioModeRef.current.replace("clip-", ""));
      return slotIdx !== targetIdx;
    },
    [transportMode],
  );

  const pauseAllVideos = useCallback(() => {
    for (let i = 0; i < videoRefs.current.length; i++) {
      const v = videoRefs.current[i];
      if (v) {
        if (!v.paused) v.pause();
        v.muted = true;
        cacheNeedsRefreshRef.current[i] = true;
      }
    }
    setMasterRelSec(masterRelSecRef.current);
    setClipLocalSec(clipLocalSecRef.current);
    setIsPlaying(false);
  }, []);

  const snapshotSlotFrameBeforeSeek = useCallback((slotIdx: number) => {
    const vEl = videoRefs.current[slotIdx];
    const slot = slotsRef.current[slotIdx];
    if (
      !vEl ||
      !slot?.videoUrl ||
      vEl.readyState < 2 ||
      vEl.videoWidth <= 0 ||
      vEl.videoHeight <= 0
    ) {
      return;
    }
    // Direct <video> cells retain their last hardware-decoded IOSurface frame natively during seeks
    // with zero 2D canvas GPU readback or texture copy overhead.
    hasDecodedSlotRef.current[slotIdx] = true;
    cacheNeedsRefreshRef.current[slotIdx] = false;
  }, []);

  const safeSeekVideo = useCallback(
    (
      v: HTMLVideoElement,
      slotIdx: number,
      targetSec: number,
      dur: number,
      fast = false,
    ) => {
      const safeMax = dur > 0 ? Math.max(0, dur - 0.01) : targetSec;
      const clamped = Math.max(0, Math.min(safeMax, targetSec));
      if (
        !fast ||
        Math.abs(v.currentTime - clamped) > 0.012 ||
        coalescedSeek.hasPending(v)
      ) {
        if (cacheNeedsRefreshRef.current[slotIdx]) {
          snapshotSlotFrameBeforeSeek(slotIdx);
        }
        lastSeekWallMsRef.current[slotIdx] = performance.now();
        coalescedSeek.seek(v, clamped, fast ? { fast: true } : undefined);
      }
    },
    [coalescedSeek, snapshotSlotFrameBeforeSeek],
  );

  const safePlayVideo = useCallback(
    (v: HTMLVideoElement, slotIdx: number, onFail?: () => void) => {
      if (playInFlightRef.current[slotIdx]) return;
      playInFlightRef.current[slotIdx] = true;
      const playPromise = v.play();
      if (!playPromise) {
        playInFlightRef.current[slotIdx] = false;
        return;
      }
      playPromise
        .catch(() => {
          // Mobile autoplay fallback: retry muted if browser blocked unmuted stream
          if (!v.muted) {
            v.muted = true;
            return v.play();
          }
          throw new Error("PLAY_BLOCKED");
        })
        .catch(() => {
          onFail?.();
        })
        .finally(() => {
          playInFlightRef.current[slotIdx] = false;
        });
    },
    [],
  );

  const selectSlot = useCallback(
    (idx: number) => {
      const prevIdx = activeSlotIdxRef.current;
      setIsRenamingSlot(false);
      if (idx === prevIdx) return;
      if (transportMode === "clip") {
        const wasPlaying = isPlayingRef.current;
        for (let i = 0; i < videoRefs.current.length; i++) {
          const v = videoRefs.current[i];
          if (v && i !== idx) {
            if (!v.paused) v.pause();
            v.muted = true;
          }
        }
        const nextSlot = slotsRef.current[idx];
        const nextV = videoRefs.current[idx];
        const nextT = nextV?.currentTime ?? nextSlot?.syncSec ?? 0;
        clipLocalSecRef.current = nextT;
        setClipLocalSec(nextT);
        if (wasPlaying && nextV && nextSlot?.videoUrl) {
          const dur = getEffectiveDuration(nextSlot, nextV);
          if (dur > 0 && nextV.currentTime >= dur - 0.03) {
            lastSeekWallMsRef.current[idx] = 0;
            safeSeekVideo(nextV, idx, 0, dur);
            clipLocalSecRef.current = 0;
            setClipLocalSec(0);
          }
          nextV.muted = computePlayingSlotMuted(idx, "clip", idx);
          safePlayVideo(nextV, idx, () => setIsPlaying(false));
        }
      }
      activeSlotIdxRef.current = idx;
      setActiveSlotIdx(idx);
    },
    [transportMode, safeSeekVideo, safePlayVideo, computePlayingSlotMuted],
  );

  const loadFileIntoSlot = useCallback(
    (
      index: number,
      file: File,
      preset?: Partial<CompareClipSpec>,
      keepActiveSlot = false,
    ) => {
      const validation = validateLocalVideoFile(file);
      if (!validation.valid) {
        setSlotErrors((prev) =>
          prev.map((e, i) => (i === index ? validation.reason : e)),
        );
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const cleanName = (file.name || "")
        .replace(/\.[^.]+$/, "")
        .replace(/[_-]+/g, " ")
        .trim();

      hasDecodedSlotRef.current[index] = false;
      cacheNeedsRefreshRef.current[index] = true;
      const prevCache = cellFrameCacheRef.current[index];
      if (prevCache) {
        prevCache.width = 0;
        prevCache.height = 0;
      }
      cellFrameCacheRef.current[index] = null;
      lastSeekWallMsRef.current[index] = 0;
      playInFlightRef.current[index] = false;
      setSlotErrors((prev) => prev.map((e, i) => (i === index ? null : e)));
      setIsRenamingSlot(false);

      const hasPresetStart =
        preset?.startMarked === true ||
        (typeof preset?.syncSec === "number" && preset.syncSec > 0.005);

      setSlots((prev) =>
        prev.map((slot, i) => {
          if (i !== index) return slot;
          if (slot.videoUrl && slot.videoUrl !== preset?.videoUrl) {
            try {
              URL.revokeObjectURL(slot.videoUrl);
            } catch {
              // Ignore
            }
          }
          return {
            ...slot,
            file,
            videoUrl: objectUrl,
            label:
              preset?.label ||
              (slot.label === SLOT_LABELS[i] && cleanName
                ? cleanName.slice(0, 22)
                : slot.label),
            durationSec: preset?.durationSec ?? 0,
            width: preset?.width ?? 1920,
            height: preset?.height ?? 1080,
            fps: preset?.fps ?? 60,
            syncSec: preset?.syncSec ?? 0,
            startMarked: hasPresetStart,
            finishSec: preset?.finishSec ?? null,
            panX: 0,
            panY: 0,
            zoom: 1,
          };
        }),
      );

      if (!keepActiveSlot) {
        activeSlotIdxRef.current = index;
        setActiveSlotIdx(index);
        setClipLocalSec(preset?.syncSec ?? 0);
      }
      setTransportMode("clip");
      setTrimInRelSec(null);
      setTrimOutRelSec(null);
      setIsPlaying(false);
      setExportResult(null);

      slotProbedMetaRef.current[index] = null;
      void probeVideoFile(file).then((meta) => {
        if (!meta) return;
        if (slotsRef.current[index]?.file !== file) return;
        slotProbedMetaRef.current[index] = meta;
        const liveVid = videoRefs.current[index];
        const liveDims =
          liveVid && liveVid.videoWidth > 0 && liveVid.videoHeight > 0
            ? { width: liveVid.videoWidth, height: liveVid.videoHeight }
            : null;
        const resolved = resolveDisplayVideoDimensions(liveDims, meta);
        setSlots((prev) =>
          prev.map((slot, i) =>
            i === index && slot.file === file
              ? {
                  ...slot,
                  width: resolved.width || slot.width,
                  height: resolved.height || slot.height,
                  fps: meta.snappedFps,
                  durationSec:
                    meta.durationSec > 0 ? meta.durationSec : slot.durationSec,
                }
              : slot,
          ),
        );
        if (
          index === 0 &&
          !userPickedLayoutRef.current &&
          slotCountRef.current === 2 &&
          resolved.height > resolved.width
        ) {
          setLayout("2-side");
        }
      });
    },
    [],
  );

  const loadBatchFiles = useCallback(
    (files: File[]) => {
      if (files.length > maxCompareSlots) {
        setExportToast(
          maxCompareSlots === 2
            ? "Phone limit: loaded first 2 clips (use tablet/desktop for 3–4)"
            : "Loaded first 4 clips",
        );
      }
      const batch = files.slice(0, maxCompareSlots);
      if (batch.length === 0) return;

      if (maxCompareSlots === 2) {
        const occ0 = Boolean(slotsRef.current[0]?.videoUrl);
        const occ1 = Boolean(slotsRef.current[1]?.videoUrl);
        let targetSlots: number[];
        if (!occ0 && !occ1) {
          targetSlots = batch.length === 1 ? [0] : [0, 1];
        } else if (batch.length >= 2) {
          targetSlots = [0, 1];
        } else if (!occ0) {
          targetSlots = [0];
        } else if (!occ1) {
          targetSlots = [1];
        } else {
          targetSlots = [Math.max(0, Math.min(1, activeSlotIdxRef.current))];
        }
        if (slotCountRef.current !== 2) {
          slotCountRef.current = 2;
          setSlotCount(2);
          if (!isLayoutValidForCount(layout, 2, aspect)) {
            setLayout(getDefaultCompareLayout(2, aspect));
          }
        }
        batch.forEach((f, idx) => {
          const targetSlot = targetSlots[idx];
          if (typeof targetSlot === "number") {
            loadFileIntoSlot(targetSlot, f, undefined, idx > 0);
          }
        });
        const nextActive = targetSlots[0] ?? 0;
        activeSlotIdxRef.current = nextActive;
        setActiveSlotIdx(nextActive);
        setClipLocalSec(0);
        return;
      }

      const occupied = slotsRef.current.map((s) => Boolean(s.videoUrl));
      const plan = planCompareFileInsertion(
        occupied,
        slotCountRef.current,
        batch.length,
        activeSlotIdxRef.current,
      );

      if (plan.nextSlotCount !== slotCountRef.current) {
        slotCountRef.current = plan.nextSlotCount;
        setSlotCount(plan.nextSlotCount);
        if (!isLayoutValidForCount(layout, plan.nextSlotCount, aspect)) {
          setLayout(getDefaultCompareLayout(plan.nextSlotCount, aspect));
        }
      }

      batch.forEach((f, idx) => {
        const targetSlot = plan.targetSlots[idx];
        if (typeof targetSlot === "number") {
          loadFileIntoSlot(targetSlot, f, undefined, idx > 0);
        }
      });
      activeSlotIdxRef.current = plan.nextActiveSlot;
      setActiveSlotIdx(plan.nextActiveSlot);
      setClipLocalSec(0);
    },
    [aspect, layout, loadFileIntoSlot, maxCompareSlots],
  );

  const handleAddAnotherSlot = useCallback(() => {
    setIsRenamingSlot(false);
    const firstEmptyVisible = slotsRef.current
      .slice(0, slotCountRef.current)
      .findIndex((s) => !s.videoUrl);
    if (firstEmptyVisible >= 0) {
      selectSlot(firstEmptyVisible);
      slotFileInputRefs.current[firstEmptyVisible]?.click();
      return;
    }
    if (slotCountRef.current < maxCompareSlots) {
      const nextCount = (slotCountRef.current + 1) as 3 | 4;
      const newIdx = nextCount - 1;
      slotCountRef.current = nextCount;
      setSlotCount(nextCount);
      if (!isLayoutValidForCount(layout, nextCount, aspect)) {
        setLayout(getDefaultCompareLayout(nextCount, aspect));
      }
      selectSlot(newIdx);
      window.setTimeout(() => {
        slotFileInputRefs.current[newIdx]?.click();
      }, 0);
      return;
    }
    multiFileInputRef.current?.click();
  }, [aspect, layout, maxCompareSlots, selectSlot]);

  const handleRemoveSlot = useCallback(
    (removeIdx: number) => {
      pauseAllVideos();
      setIsRenamingSlot(false);
      const prevSlots = slotsRef.current;
      const removedSlot = prevSlots[removeIdx];
      if (removedSlot?.videoUrl) {
        try {
          URL.revokeObjectURL(removedSlot.videoUrl);
        } catch {
          // Ignore
        }
      }

      const occupied = prevSlots.map((s) => Boolean(s.videoUrl));
      const plan = compactCompareSlotsOnRemove(
        occupied,
        slotCountRef.current,
        removeIdx,
        activeSlotIdxRef.current,
      );

      const nextDecoded: boolean[] = [false, false, false, false];
      const nextCache: (HTMLCanvasElement | null)[] = [null, null, null, null];
      const nextSeekMs: number[] = [0, 0, 0, 0];
      const nextPlayFlight: boolean[] = [false, false, false, false];
      const nextProbedMeta: (ProbedVideoMeta | null)[] = [
        null,
        null,
        null,
        null,
      ];

      for (let newIdx = 0; newIdx < 4; newIdx++) {
        const origIdx = plan.slotOrder[newIdx];
        if (origIdx !== plan.clearedOriginalSlot) {
          nextDecoded[newIdx] = hasDecodedSlotRef.current[origIdx] ?? false;
          nextCache[newIdx] = cellFrameCacheRef.current[origIdx] ?? null;
          nextSeekMs[newIdx] = lastSeekWallMsRef.current[origIdx] ?? 0;
          nextPlayFlight[newIdx] = playInFlightRef.current[origIdx] ?? false;
          nextProbedMeta[newIdx] = slotProbedMetaRef.current[origIdx] ?? null;
        }
      }
      hasDecodedSlotRef.current = nextDecoded;
      cellFrameCacheRef.current = nextCache;
      cacheNeedsRefreshRef.current = [true, true, true, true];
      lastSeekWallMsRef.current = nextSeekMs;
      playInFlightRef.current = nextPlayFlight;
      slotProbedMetaRef.current = nextProbedMeta;

      setSlotErrors((prevErrs) =>
        plan.slotOrder.map((origIdx) =>
          origIdx === plan.clearedOriginalSlot ? null : prevErrs[origIdx],
        ),
      );

      setSlots((prev) =>
        plan.slotOrder.map((origIdx, newIdx) => {
          if (origIdx === plan.clearedOriginalSlot) {
            return createEmptySlot(newIdx);
          }
          const existing = prev[origIdx];
          if (!existing) return createEmptySlot(newIdx);
          const hadDefaultLabel = existing.label === SLOT_LABELS[origIdx];
          return {
            ...existing,
            label: hadDefaultLabel ? SLOT_LABELS[newIdx] : existing.label,
          };
        }),
      );

      if (plan.nextSlotCount !== slotCountRef.current) {
        slotCountRef.current = plan.nextSlotCount;
        setSlotCount(plan.nextSlotCount);
        if (!isLayoutValidForCount(layout, plan.nextSlotCount, aspect)) {
          setLayout(getDefaultCompareLayout(plan.nextSlotCount, aspect));
        }
      }

      activeSlotIdxRef.current = plan.nextActiveSlot;
      setActiveSlotIdx(plan.nextActiveSlot);
      setExportResult(null);
    },
    [aspect, layout, pauseAllVideos],
  );

  // Hydrate multi-file selection from ASR Video Lab Hub
  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    if (initialFiles.length > maxCompareSlots) {
      setExportToast(
        maxCompareSlots === 2
          ? "Phone limit: loaded first 2 clips (use tablet/desktop for 3–4)"
          : "Loaded first 4 clips",
      );
    }
    const batch = initialFiles.slice(0, maxCompareSlots);
    const neededCount: 2 | 3 | 4 =
      batch.length >= 4 ? 4 : batch.length === 3 ? 3 : 2;
    setSlotCount(neededCount);
    setLayout(getDefaultCompareLayout(neededCount, aspect));
    batch.forEach((f, idx) => {
      loadFileIntoSlot(idx, f, undefined, idx > 0);
    });
    setActiveSlotIdx(0);
    onConsumeInitialFiles?.();
  }, [
    initialFiles,
    aspect,
    loadFileIntoSlot,
    maxCompareSlots,
    onConsumeInitialFiles,
  ]);

  // Hydrate promoted clip from Stopwatch or Checkpoints (keeps exact startSec & stopSec!)
  useEffect(() => {
    if (!promotedClip) return;
    const clipIsHorizontal = promotedClip.width > promotedClip.height;
    const nextAspect: CompareAspectPreset = clipIsHorizontal ? "16:9" : "9:16";
    userPickedLayoutRef.current = true;
    setAspect(nextAspect);
    setLayout(
      clipIsHorizontal
        ? getDefaultCompareLayout(slotCount, nextAspect)
        : slotCount === 2
          ? "2-side"
          : getDefaultCompareLayout(slotCount, nextAspect),
    );
    loadFileIntoSlot(0, promotedClip.file, {
      label: promotedClip.label || "Run A",
      durationSec: promotedClip.durationSec,
      width: promotedClip.width,
      height: promotedClip.height,
      fps: promotedClip.fps,
      syncSec: promotedClip.startSec ?? 0,
      startMarked: promotedClip.startSec !== null,
      finishSec: promotedClip.stopSec,
    });
    onConsumePromotedClip?.();
  }, [promotedClip, slotCount, loadFileIntoSlot, onConsumePromotedClip]);

  // Listen to native non-bubbling HTMLVideoElement "resize" events so delayed iOS WebKit presentationSize updates sync immediately
  const slotUrlsSig = slots.map((s) => s.videoUrl || "").join("|");
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    for (let idx = 0; idx < slotCount; idx++) {
      const v = videoRefs.current[idx];
      if (!v) continue;
      const onResize = () => {
        if (!(v.videoWidth > 0 && v.videoHeight > 0)) return;
        const resolved = resolveDisplayVideoDimensions(
          { width: v.videoWidth, height: v.videoHeight },
          slotProbedMetaRef.current[idx],
        );
        if (!(resolved.width > 0 && resolved.height > 0)) return;
        setSlots((prev) =>
          prev.map((s, sIdx) =>
            sIdx === idx &&
            (s.width !== resolved.width || s.height !== resolved.height)
              ? { ...s, width: resolved.width, height: resolved.height }
              : s,
          ),
        );
      };
      v.addEventListener("resize", onResize);
      cleanups.push(() => v.removeEventListener("resize", onResize));
    }
    return () => {
      for (const fn of cleanups) fn();
    };
  }, [slotUrlsSig, slotCount]);

  // Deterministically release all hardware video decoders, offscreen frame caches, and ObjectURLs on unmount
  useEffect(() => {
    const videosSnapshot = videoRefs.current;
    return () => {
      exportAbortRef.current?.abort();
      for (const v of videosSnapshot) {
        if (v) {
          try {
            v.pause();
            v.removeAttribute("src");
            v.load();
          } catch {
            // Ignore unmount cleanup errors
          }
        }
      }
      for (let i = 0; i < cellFrameCacheRef.current.length; i++) {
        const c = cellFrameCacheRef.current[i];
        if (c) {
          c.width = 0;
          c.height = 0;
          cellFrameCacheRef.current[i] = null;
        }
      }
      for (const slot of slotsRef.current) {
        if (slot.videoUrl) {
          try {
            URL.revokeObjectURL(slot.videoUrl);
          } catch {
            // Ignore
          }
        }
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (exportResult?.url) {
        try {
          URL.revokeObjectURL(exportResult.url);
        } catch {
          // Ignore
        }
      }
    };
  }, [exportResult]);

  const buildActiveSharedClip = useCallback((): VideoLabSharedClip | null => {
    if (!activeSlot?.file || !activeSlot.videoUrl) return null;
    return {
      file: activeSlot.file,
      objectUrl: activeSlot.videoUrl,
      filename: activeSlot.file.name || `${activeSlot.label}.mp4`,
      meta: null,
      durationSec: activeSlot.durationSec,
      width: activeSlot.width,
      height: activeSlot.height,
      fps: activeSlot.fps,
      startSec:
        activeSlot.startMarked || activeSlot.syncSec > 0.005
          ? activeSlot.syncSec
          : null,
      stopSec: activeSlot.finishSec,
      label: activeSlot.label,
    };
  }, [activeSlot]);

  useEffect(() => {
    if (!onSessionClipChange || !activeSlot?.file || !activeSlot.videoUrl) {
      return;
    }
    onSessionClipChange(buildActiveSharedClip());
  }, [onSessionClipChange, activeSlot, buildActiveSharedClip]);

  // Draw transparent vector HUD overlay over direct hardware-composited <video> grid cells
  const renderCompositeStage = useCallback(
    (relOverride?: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      if (
        canvas.width !== previewCanvasDims.width ||
        canvas.height !== previewCanvasDims.height
      ) {
        canvas.width = previewCanvasDims.width;
        canvas.height = previewCanvasDims.height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const curSlots = slotsRef.current;
      const curErrors = slotErrorsRef.current;
      const curActiveIdx = activeSlotIdxRef.current;
      const curActiveSlot = curSlots[curActiveIdx] ?? curSlots[0];

      const relSec =
        relOverride ??
        (transportMode === "synced"
          ? masterRelSecRef.current
          : clipLocalSecRef.current - (curActiveSlot?.syncSec ?? 0));

      const finishedCount = curSlots
        .slice(0, slotCount)
        .filter(
          (c) =>
            Boolean(c.videoUrl) &&
            c.finishSec !== null &&
            c.finishSec > c.syncSec,
        ).length;

      for (let i = 0; i < slotCount; i++) {
        const slot = curSlots[i];
        const cell = previewCells[i];
        const vEl = videoRefs.current[i];
        const slotErr = curErrors[i];
        if (!slot || !cell) continue;

        if (
          slot.videoUrl &&
          !slotErr &&
          vEl &&
          vEl.readyState >= 2 &&
          vEl.videoWidth > 0 &&
          vEl.videoHeight > 0
        ) {
          hasDecodedSlotRef.current[i] = true;
          cacheNeedsRefreshRef.current[i] = false;
        }

        const hasDecodedVideo = Boolean(
          slot.videoUrl && !slotErr && hasDecodedSlotRef.current[i],
        );

        if (!slot.videoUrl || slotErr || !hasDecodedVideo) {
          ctx.save();
          ctx.fillStyle = "#111114";
          ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
          ctx.strokeStyle =
            slotErr
              ? "rgba(239, 68, 68, 0.55)"
              : i === curActiveIdx
                ? "#ffffff"
                : "rgba(255,255,255,0.14)";
          ctx.lineWidth = 2;
          ctx.strokeRect(
            cell.x + 1,
            cell.y + 1,
            cell.width - 2,
            cell.height - 2,
          );

          const fontPx = Math.max(
            22,
            Math.min(34, Math.round(Math.min(cell.width, cell.height) * 0.068)),
          );
          ctx.fillStyle = slotErr ? "#fca5a5" : "#d4d4d8";
          ctx.font = `600 ${fontPx}px "Space Grotesk", system-ui, -apple-system, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const statusMsg = slotErr
            ? `${slot.label} · Tap to replace`
            : slot.videoUrl
              ? `Loading ${slot.label}`
              : `+ ${slot.label}`;
          ctx.fillText(
            statusMsg,
            cell.x + cell.width / 2,
            cell.y + cell.height / 2,
            Math.max(60, cell.width - 28),
          );
          ctx.restore();
          continue;
        }

        if (i === curActiveIdx && transportMode === "clip") {
          ctx.save();
          ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
          ctx.lineWidth = 3;
          ctx.strokeRect(
            cell.x + 1.5,
            cell.y + 1.5,
            cell.width - 3,
            cell.height - 3,
          );
          ctx.restore();
        }

        const slotRelSec =
          transportMode === "synced"
            ? relSec
            : i === curActiveIdx
              ? clipLocalSecRef.current - slot.syncSec
              : (vEl?.currentTime ?? 0) - slot.syncSec;

        const runDurationSec =
          slot.finishSec !== null && slot.finishSec > slot.syncSec
            ? slot.finishSec - slot.syncSec
            : null;

        renderCompareCellHud(ctx, cell, {
          label: slot.label,
          relSec: slotRelSec,
          runDurationSec,
          fastestRunSec: masterWindow.fastestRunSec,
          compareFinishedCount: finishedCount,
          showTimer: showTimers,
          hudScale,
          isActiveSlot: i === curActiveIdx,
        });
      }

      if (showWatermark) {
        renderVideoLabAttributionWatermark(ctx, canvas.width, canvas.height);
      }
    },
    [
      previewCanvasDims,
      transportMode,
      slotCount,
      previewCells,
      masterWindow.fastestRunSec,
      showTimers,
      hudScale,
      showWatermark,
    ],
  );

  // Redraw composite whenever state changes while paused or scrubbing
  useEffect(() => {
    renderCompositeStage();
  }, [
    renderCompositeStage,
    slots,
    slotErrors,
    activeSlotIdx,
    masterRelSec,
    clipLocalSec,
  ]);

  // Keep <video> mute & playbackRate states synced (always muted while paused so iOS WebKit decodes frame 0)
  useEffect(() => {
    for (let i = 0; i < 4; i++) {
      const v = videoRefs.current[i];
      if (!v) continue;
      v.playbackRate = playbackRate;
      if (!isPlaying || isPreviewMuted || audioMode === "mute") {
        v.muted = true;
      } else if (transportMode === "clip") {
        v.muted = i !== activeSlotIdx;
      } else if (audioMode === "mix") {
        v.muted = i >= slotCount;
      } else {
        const targetIdx = Number(audioMode.replace("clip-", ""));
        v.muted = i !== targetIdx;
      }
    }
  }, [
    isPlaying,
    playbackRate,
    transportMode,
    activeSlotIdx,
    audioMode,
    isPreviewMuted,
    slotCount,
    slots,
  ]);

  // Imperatively updates timeline timestamp & playhead bar without re-rendering the 4k-line React tree at 60-120Hz
  const syncCompareTimelineDom = useCallback(
    (modeOverride?: "clip" | "synced") => {
      const mode = modeOverride ?? transportMode;
      if (mode === "synced") {
        const rel = masterRelSecRef.current;
        if (timelineClockRef.current) {
          timelineClockRef.current.textContent = `${rel < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(rel))}`;
        }
        if (playheadBarRef.current && fullMasterWindow.totalDurationSec > 0) {
          const pct = Math.max(
            0,
            Math.min(
              100,
              ((rel - fullMasterWindow.minRelSec) /
                fullMasterWindow.totalDurationSec) *
                100,
            ),
          );
          playheadBarRef.current.style.left = `${pct}%`;
        }
      } else {
        const idx = activeSlotIdxRef.current;
        const localT = clipLocalSecRef.current;
        if (timelineClockRef.current) {
          timelineClockRef.current.textContent = formatAnnotatorTimer(localT);
        }
        const dur = getEffectiveDuration(
          slotsRef.current[idx],
          videoRefs.current[idx],
        );
        if (playheadBarRef.current && dur > 0) {
          const pct = Math.max(0, Math.min(100, (localT / dur) * 100));
          playheadBarRef.current.style.left = `${pct}%`;
        }
      }
    },
    [
      transportMode,
      fullMasterWindow.minRelSec,
      fullMasterWindow.totalDurationSec,
    ],
  );

  const seekMasterRel = useCallback(
    (
      targetRel: number,
      pause = false,
      options?: { fast?: boolean; skipReactState?: boolean },
    ) => {
      if (pause) pauseAllVideos();
      const clampedRel = Math.max(
        fullMasterWindow.minRelSec,
        Math.min(fullMasterWindow.maxRelSec, targetRel),
      );
      masterRelSecRef.current = clampedRel;
      syncCompareTimelineDom("synced");
      if (!options?.skipReactState) {
        setMasterRelSec(clampedRel);
      }
      seekEpochRef.current += 1;
      playbackStartMsRef.current = performance.now();
      allowOutsideTrimEndRef.current =
        isTrimmed && clampedRel >= masterWindowRef.current.maxRelSec - 0.02;

      const keepRunning = !pause && isPlayingRef.current;

      for (let i = 0; i < slotCount; i++) {
        const slot = slotsRef.current[i];
        const v = videoRefs.current[i];
        const dur = getEffectiveDuration(slot, v);
        if (!slot?.videoUrl || !v || dur <= 0) continue;
        const desired = slot.syncSec + clampedRel;
        const targetClipT = mapRelTimeToClipTime(
          { syncSec: slot.syncSec, durationSec: dur },
          clampedRel,
        );
        lastSeekWallMsRef.current[i] = 0;
        safeSeekVideo(v, i, targetClipT, dur, Boolean(options?.fast));
        if (keepRunning) {
          if (desired >= -0.01 && desired < dur - 0.03) {
            safePlayVideo(v, i);
          } else if (!v.paused) {
            v.pause();
          }
        }
      }
      renderCompositeStage(clampedRel);
    },
    [
      fullMasterWindow,
      isTrimmed,
      pauseAllVideos,
      slotCount,
      safeSeekVideo,
      safePlayVideo,
      renderCompositeStage,
      syncCompareTimelineDom,
    ],
  );

  const seekActiveClipLocal = useCallback(
    (
      targetLocalSec: number,
      pause = false,
      options?: { fast?: boolean; skipReactState?: boolean },
    ) => {
      if (pause) pauseAllVideos();
      const idx = activeSlotIdxRef.current;
      const v = videoRefs.current[idx];
      const slot = slotsRef.current[idx];
      if (!v || !slot?.videoUrl) return;
      const maxDur = getEffectiveDuration(slot, v);
      const clamped = Math.max(0, Math.min(maxDur, targetLocalSec));
      lastSeekWallMsRef.current[idx] = 0;
      safeSeekVideo(v, idx, clamped, maxDur, Boolean(options?.fast));
      clipLocalSecRef.current = clamped;
      syncCompareTimelineDom("clip");
      if (!options?.skipReactState) {
        setClipLocalSec(clamped);
      }
      if (
        !pause &&
        isPlayingRef.current &&
        v.paused &&
        (maxDur <= 0 || clamped < maxDur - 0.02)
      ) {
        safePlayVideo(v, idx, () => setIsPlaying(false));
      }
      renderCompositeStage();
    },
    [
      pauseAllVideos,
      safeSeekVideo,
      safePlayVideo,
      renderCompositeStage,
      syncCompareTimelineDom,
    ],
  );

  // Hardware-clock-anchored playback loop for Edit ("clip") and Race ("synced") modes (0 React re-renders/frame, skips duplicate 120Hz frames)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    let virtualRel = masterRelSecRef.current;
    let seenSeekEpoch = seekEpochRef.current;
    lastCompositeTimesRef.current = [-1, -1, -1, -1];

    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      if (seekEpochRef.current !== seenSeekEpoch) {
        seenSeekEpoch = seekEpochRef.current;
        virtualRel = masterRelSecRef.current;
      }

      if (transportMode === "clip") {
        const idx = activeSlotIdxRef.current;
        const slot = slotsRef.current[idx];
        const v = videoRefs.current[idx];
        if (!v || !slot?.videoUrl) {
          setIsPlaying(false);
          return;
        }
        const dur = getEffectiveDuration(slot, v);
        if (
          !isScrubbingRef.current &&
          (v.ended || (dur > 0.04 && v.currentTime >= dur - 0.015))
        ) {
          lastSeekWallMsRef.current[idx] = 0;
          safeSeekVideo(v, idx, 0, dur);
          clipLocalSecRef.current = 0;
          syncCompareTimelineDom("clip");
          setClipLocalSec(0);
          safePlayVideo(v, idx, () => setIsPlaying(false));
          renderCompositeStage();
          rafId = requestAnimationFrame(tick);
          return;
        }
        if (
          v.paused &&
          !playInFlightRef.current[idx] &&
          !v.seeking &&
          !isScrubbingRef.current
        ) {
          setClipLocalSec(v.currentTime);
          setIsPlaying(false);
          return;
        }
        const curT = v.currentTime;
        if (Math.abs(curT - (lastCompositeTimesRef.current[idx] ?? -1)) > 0.0005) {
          lastCompositeTimesRef.current[idx] = curT;
          clipLocalSecRef.current = curT;
          syncCompareTimelineDom("clip");
          renderCompositeStage();
        }
        rafId = requestAnimationFrame(tick);
        return;
      }

      const curSlots = slotsRef.current;
      const curCount = slotCountRef.current;
      const win = masterWindowRef.current;
      const rate = playbackRateRef.current;

      // Hold clock briefly (<320ms) while initial startup seek settles so virtualRel never runs ahead
      if (now - playbackStartMsRef.current < 320) {
        let startupSeeking = false;
        for (let i = 0; i < curCount; i++) {
          const s = curSlots[i];
          const v = videoRefs.current[i];
          const dur = getEffectiveDuration(s, v);
          if (!s?.videoUrl || !v || dur <= 0) continue;
          const des = s.syncSec + virtualRel;
          if (des >= -0.01 && des < dur - 0.04 && v.seeking) {
            startupSeeking = true;
            break;
          }
        }
        if (startupSeeking) {
          renderCompositeStage(virtualRel);
          rafId = requestAnimationFrame(tick);
          return;
        }
      }

      // Anchor master timeline to active playing leader video hardware clock (zero self-fight!)
      let leaderIdx = -1;
      const preferredAudioIdx = audioModeRef.current.startsWith("clip-")
        ? Number(audioModeRef.current.replace("clip-", ""))
        : -1;

      const isCandidateLeader = (idx: number): boolean => {
        if (idx < 0 || idx >= curCount) return false;
        const s = curSlots[idx];
        const v = videoRefs.current[idx];
        const dur = getEffectiveDuration(s, v);
        if (!s?.videoUrl || !v || dur <= 0) return false;
        if (v.paused || v.seeking || v.ended || v.readyState < 2) return false;
        const des = s.syncSec + virtualRel;
        return des >= -0.02 && des < dur - 0.05;
      };

      if (isCandidateLeader(preferredAudioIdx)) {
        leaderIdx = preferredAudioIdx;
      } else {
        for (let i = 0; i < curCount; i++) {
          if (isCandidateLeader(i)) {
            leaderIdx = i;
            break;
          }
        }
      }

      if (leaderIdx >= 0) {
        const leaderSlot = curSlots[leaderIdx];
        const leaderV = videoRefs.current[leaderIdx];
        if (leaderSlot && leaderV) {
          const hwRel = leaderV.currentTime - leaderSlot.syncSec;
          // Follow hardware media clock smoothly without backward jumps
          if (hwRel >= virtualRel - 0.01 && hwRel <= virtualRel + 0.25) {
            virtualRel = Math.max(virtualRel, hwRel);
          } else {
            virtualRel += dt * rate;
          }
        }
      } else {
        virtualRel += dt * rate;
      }

      if (allowOutsideTrimEndRef.current && virtualRel < win.maxRelSec - 0.05) {
        allowOutsideTrimEndRef.current = false;
      }

      const activeLoopEnd = allowOutsideTrimEndRef.current
        ? fullMasterWindow.maxRelSec
        : win.maxRelSec;

      if (!isScrubbingRef.current && virtualRel >= activeLoopEnd) {
        allowOutsideTrimEndRef.current = false;
        if (win.maxRelSec <= win.minRelSec + 0.02) {
          for (let i = 0; i < curCount; i++) {
            const v = videoRefs.current[i];
            if (v && !v.paused) v.pause();
          }
          masterRelSecRef.current = win.maxRelSec;
          setMasterRelSec(win.maxRelSec);
          renderCompositeStage(win.maxRelSec);
          setIsPlaying(false);
          return;
        }

        // Loop synchronized Race timeline seamlessly back to master start (or custom Trim In)
        const loopRel = win.minRelSec;
        virtualRel = loopRel;
        playbackStartMsRef.current = now;
        masterRelSecRef.current = loopRel;
        setMasterRelSec(loopRel);

        for (let i = 0; i < curCount; i++) {
          const slot = curSlots[i];
          const v = videoRefs.current[i];
          const dur = getEffectiveDuration(slot, v);
          if (!slot?.videoUrl || !v || dur <= 0 || slotErrorsRef.current[i]) {
            continue;
          }
          const desired = slot.syncSec + loopRel;
          const clamped = Math.max(
            0,
            Math.min(Math.max(0, dur - 0.01), desired),
          );
          lastSeekWallMsRef.current[i] = 0;
          safeSeekVideo(v, i, clamped, dur);
          if (desired >= -0.01 && desired < dur - 0.03) {
            safePlayVideo(v, i);
          } else if (!v.paused) {
            v.pause();
          }
        }

        renderCompositeStage(loopRel);
        rafId = requestAnimationFrame(tick);
        return;
      }

      for (let i = 0; i < curCount; i++) {
        const slot = curSlots[i];
        const v = videoRefs.current[i];
        const dur = getEffectiveDuration(slot, v);
        if (!slot?.videoUrl || !v || dur <= 0 || slotErrorsRef.current[i]) {
          continue;
        }

        const desiredClipSec = slot.syncSec + virtualRel;
        if (desiredClipSec < -0.01) {
          if (!v.paused) v.pause();
          if (
            !v.seeking &&
            v.currentTime > 0.04 &&
            now - lastSeekWallMsRef.current[i] > 400
          ) {
            safeSeekVideo(v, i, 0, dur);
          }
        } else if (desiredClipSec >= dur - 0.03) {
          if (!v.paused) v.pause();
        } else if (v.paused && !v.seeking && !playInFlightRef.current[i]) {
          if (
            Math.abs(v.currentTime - desiredClipSec) > 0.08 &&
            now - lastSeekWallMsRef.current[i] > 350
          ) {
            safeSeekVideo(v, i, desiredClipSec, dur);
          }
          safePlayVideo(v, i);
        } else if (
          !v.paused &&
          !v.seeking &&
          i !== leaderIdx &&
          Math.abs(v.currentTime - desiredClipSec) > 0.22 &&
          now - lastSeekWallMsRef.current[i] > 500
        ) {
          // Only nudge follower if true clock drift exceeds 220ms
          safeSeekVideo(v, i, desiredClipSec, dur);
        }
      }

      let anyVideoFrameAdvanced = leaderIdx < 0;
      for (let i = 0; i < curCount; i++) {
        const v = videoRefs.current[i];
        if (!v) continue;
        const vt = v.currentTime;
        if (Math.abs(vt - (lastCompositeTimesRef.current[i] ?? -1)) > 0.0005) {
          lastCompositeTimesRef.current[i] = vt;
          anyVideoFrameAdvanced = true;
        }
      }

      masterRelSecRef.current = virtualRel;
      syncCompareTimelineDom("synced");
      if (anyVideoFrameAdvanced) {
        renderCompositeStage(virtualRel);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    transportMode,
    fullMasterWindow.maxRelSec,
    renderCompositeStage,
    safeSeekVideo,
    safePlayVideo,
    syncCompareTimelineDom,
  ]);

  const handlePlayPause = useCallback(() => {
    if (isPlaying) {
      pauseAllVideos();
      return;
    }

    if (transportMode === "clip") {
      const idx = activeSlotIdxRef.current;
      const slot = slotsRef.current[idx];
      const v = videoRefs.current[idx];
      if (!v || !slot?.videoUrl) return;
      const dur = getEffectiveDuration(slot, v);
      if (dur > 0 && v.currentTime >= dur - 0.04) {
        safeSeekVideo(v, idx, 0, dur);
        clipLocalSecRef.current = 0;
        setClipLocalSec(0);
      }
      v.muted = computePlayingSlotMuted(idx, "clip", idx);
      playbackStartMsRef.current = performance.now();
      setIsPlaying(true);
      safePlayVideo(v, idx, () => {
        v.muted = true;
        setIsPlaying(false);
      });
      return;
    }

    const win = masterWindowRef.current;
    let startRel = masterRelSecRef.current;
    if (startRel >= win.maxRelSec - 0.04 || startRel < win.minRelSec - 0.02) {
      startRel = win.minRelSec;
      masterRelSecRef.current = startRel;
      setMasterRelSec(startRel);
    }

    playbackStartMsRef.current = performance.now();

    for (let i = 0; i < slotCountRef.current; i++) {
      const slot = slotsRef.current[i];
      const v = videoRefs.current[i];
      const dur = getEffectiveDuration(slot, v);
      if (!slot?.videoUrl || !v || dur <= 0 || slotErrorsRef.current[i]) {
        continue;
      }
      const desired = slot.syncSec + startRel;
      const clamped = Math.max(0, Math.min(Math.max(0, dur - 0.01), desired));
      safeSeekVideo(v, i, clamped, dur);
      const targetMuted = computePlayingSlotMuted(
        i,
        "synced",
        activeSlotIdxRef.current,
      );

      if (desired >= -0.01 && desired < dur - 0.03) {
        v.muted = targetMuted;
        safePlayVideo(v, i);
      } else if (desired < -0.01 && v.paused) {
        // Unlock gesture playback permission on mobile for pre-roll streams
        v.muted = true;
        const unlock = v.play();
        if (unlock) {
          void unlock
            .then(() => {
              if (masterRelSecRef.current + slot.syncSec < -0.01) {
                v.pause();
              }
              v.muted = targetMuted;
            })
            .catch(() => {
              v.muted = targetMuted;
            });
        } else {
          v.muted = targetMuted;
        }
      }
    }
    setIsPlaying(true);
  }, [
    isPlaying,
    pauseAllVideos,
    transportMode,
    safeSeekVideo,
    safePlayVideo,
    computePlayingSlotMuted,
  ]);

  const stepFrames = useCallback(
    (deltaFrames: number) => {
      if (transportMode === "clip") {
        const idx = activeSlotIdxRef.current;
        const slot = slotsRef.current[idx];
        const v = videoRefs.current[idx];
        if (!slot?.videoUrl || !v) return;
        const dur = getEffectiveDuration(slot, v);
        const next = stepFrameTime(
          clipLocalSecRef.current,
          deltaFrames,
          slot.fps || 60,
          dur,
        );
        seekActiveClipLocal(next, true);
        triggerVideoLabTactileTick("frame", !isPreviewMutedRef.current);
      } else {
        const nextRel = Math.max(
          fullMasterWindow.minRelSec,
          Math.min(
            fullMasterWindow.maxRelSec,
            masterRelSecRef.current + deltaFrames / masterFps,
          ),
        );
        seekMasterRel(nextRel, true);
        triggerVideoLabTactileTick("frame", !isPreviewMutedRef.current);
      }
    },
    [
      transportMode,
      seekActiveClipLocal,
      fullMasterWindow,
      masterFps,
      seekMasterRel,
    ],
  );

  const { startHoldPointerDown, stopHold, handleClickFallback } =
    usePressHoldRepeat(stepFrames);

  const switchToEditSlotAt = useCallback(
    (slotIdx: number, targetSec: number, pause = false) => {
      const wasPlaying = !pause && isPlayingRef.current;
      if (pause) {
        pauseAllVideos();
      } else {
        for (let i = 0; i < videoRefs.current.length; i++) {
          const otherV = videoRefs.current[i];
          if (otherV && i !== slotIdx) {
            if (!otherV.paused) otherV.pause();
            otherV.muted = true;
          }
        }
      }
      activeSlotIdxRef.current = slotIdx;
      setActiveSlotIdx(slotIdx);
      setTransportMode("clip");
      const v = videoRefs.current[slotIdx];
      const slot = slotsRef.current[slotIdx];
      if (v && slot?.videoUrl) {
        const dur = getEffectiveDuration(slot, v);
        const clamped = Math.max(0, Math.min(dur, targetSec));
        lastSeekWallMsRef.current[slotIdx] = 0;
        safeSeekVideo(v, slotIdx, clamped, dur);
        clipLocalSecRef.current = clamped;
        setClipLocalSec(clamped);
        if (wasPlaying && (dur <= 0 || clamped < dur - 0.02)) {
          v.muted = computePlayingSlotMuted(slotIdx, "clip", slotIdx);
          safePlayVideo(v, slotIdx, () => setIsPlaying(false));
        }
      }
    },
    [pauseAllVideos, safeSeekVideo, safePlayVideo, computePlayingSlotMuted],
  );

  const handleMarkActiveStart = useCallback(() => {
    const idx = activeSlotIdxRef.current;
    const slot = slotsRef.current[idx];
    const v = videoRefs.current[idx];
    if (!slot?.videoUrl || !v) return;
    if (transportMode !== "clip") {
      switchToEditSlotAt(idx, v.currentTime, false);
    }
    const t = v.currentTime;
    const nextFinish =
      slot.finishSec !== null && slot.finishSec <= t + 0.01
        ? null
        : slot.finishSec;
    updateSlot(idx, { syncSec: t, startMarked: true, finishSec: nextFinish });
  }, [transportMode, switchToEditSlotAt, updateSlot]);

  const handleMarkActiveFinish = useCallback(() => {
    const idx = activeSlotIdxRef.current;
    const prevSlots = slotsRef.current;
    const slot = prevSlots[idx];
    const v = videoRefs.current[idx];
    if (!slot?.videoUrl || !v) return;
    if (transportMode !== "clip") {
      switchToEditSlotAt(idx, v.currentTime, false);
    }

    const wasReadyBefore = shouldAutoSwitchCompareToRace(
      prevSlots.map((s) => ({
        hasClip: Boolean(s.videoUrl),
        syncSec: s.syncSec,
        startMarked: s.startMarked,
        finishSec: s.finishSec,
      })),
      slotCountRef.current,
    );

    const t = v.currentTime;
    let patch: Partial<CompareClipSpec> | null = null;
    if (t > slot.syncSec + 0.005) {
      patch = { startMarked: true, finishSec: t };
    } else if (Math.abs(t - slot.syncSec) <= 0.005) {
      const dur = getEffectiveDuration(slot, v);
      const frameStep = 1 / Math.max(24, slot.fps || 60);
      const upper = dur > 0 ? dur : slot.syncSec + frameStep;
      if (upper > slot.syncSec + 0.005) {
        patch = {
          startMarked: true,
          finishSec: Math.min(upper, slot.syncSec + frameStep),
        };
      }
    } else {
      patch = {
        syncSec: t,
        startMarked: true,
        finishSec: slot.syncSec,
      };
    }

    if (!patch) return;

    const nextSlotsSnapshot = prevSlots.map((s, i) =>
      i === idx ? { ...s, ...patch } : s,
    );
    slotsRef.current = nextSlotsSnapshot;
    updateSlot(idx, patch);

    const isReadyNow = shouldAutoSwitchCompareToRace(
      nextSlotsSnapshot.map((s) => ({
        hasClip: Boolean(s.videoUrl),
        syncSec: s.syncSec,
        startMarked: s.startMarked,
        finishSec: s.finishSec,
      })),
      slotCountRef.current,
    );

    // Smart Auto-Race: the moment all visible runs have Start + >=2 runs have Stop, lock to Race 0.00!
    if (!wasReadyBefore && isReadyNow) {
      pauseAllVideos();
      setTransportMode("synced");
      masterRelSecRef.current = 0;
      setMasterRelSec(0);
      for (let i = 0; i < slotCountRef.current; i++) {
        const s = nextSlotsSnapshot[i];
        const vid = videoRefs.current[i];
        const dur = getEffectiveDuration(s, vid);
        if (!s?.videoUrl || !vid || dur <= 0) continue;
        lastSeekWallMsRef.current[i] = 0;
        safeSeekVideo(vid, i, s.syncSec, dur);
      }
      renderCompositeStage(0);
    }
  }, [
    transportMode,
    switchToEditSlotAt,
    updateSlot,
    pauseAllVideos,
    safeSeekVideo,
    renderCompositeStage,
  ]);

  // Frame-accurate live sync nudge (-1f / +1f) — works live in Race mode while watching side-by-side!
  const nudgeActiveSyncFrames = useCallback(
    (deltaFrames: number) => {
      const idx = activeSlotIdxRef.current;
      const slot = slotsRef.current[idx];
      const v = videoRefs.current[idx];
      if (!slot?.videoUrl || !v) return;
      const dur = getEffectiveDuration(slot, v);
      if (dur <= 0) return;
      const nextSync = stepFrameTime(
        slot.syncSec,
        deltaFrames,
        slot.fps || 60,
        dur,
      );
      const nextFinish =
        slot.finishSec !== null && slot.finishSec <= nextSync + 0.01
          ? null
          : slot.finishSec;
      updateSlot(idx, {
        syncSec: nextSync,
        startMarked: true,
        finishSec: nextFinish,
      });

      lastSeekWallMsRef.current[idx] = 0;
      if (transportMode === "synced") {
        const desired = nextSync + masterRelSecRef.current;
        const targetClipT = Math.max(
          0,
          Math.min(Math.max(0, dur - 0.01), desired),
        );
        playbackStartMsRef.current = performance.now();
        safeSeekVideo(v, idx, targetClipT, dur);
        if (isPlayingRef.current) {
          if (desired >= -0.01 && desired < dur - 0.03) {
            safePlayVideo(v, idx);
          } else if (!v.paused) {
            v.pause();
          }
        }
        renderCompositeStage(masterRelSecRef.current);
      } else {
        safeSeekVideo(v, idx, nextSync, dur);
        clipLocalSecRef.current = nextSync;
        setClipLocalSec(nextSync);
        if (isPlayingRef.current && v.paused && nextSync < dur - 0.02) {
          safePlayVideo(v, idx, () => setIsPlaying(false));
        }
        renderCompositeStage();
      }
    },
    [
      updateSlot,
      transportMode,
      safeSeekVideo,
      safePlayVideo,
      renderCompositeStage,
    ],
  );

  // Frame-accurate live Stop nudge (-1f / +1f) — works live in both Race and Edit modes
  const nudgeActiveFinishFrames = useCallback(
    (deltaFrames: number) => {
      const idx = activeSlotIdxRef.current;
      const slot = slotsRef.current[idx];
      const v = videoRefs.current[idx];
      if (!slot?.videoUrl || !v || slot.finishSec === null) return;
      const dur = getEffectiveDuration(slot, v);
      if (dur <= 0) return;
      const frameStep = 1 / Math.max(24, slot.fps || 60);
      const rawNext = stepFrameTime(
        slot.finishSec,
        deltaFrames,
        slot.fps || 60,
        dur,
      );
      const nextFinish = Math.max(
        Math.min(dur, slot.syncSec + frameStep),
        rawNext,
      );
      updateSlot(idx, { finishSec: nextFinish });

      if (transportMode === "synced") {
        seekMasterRel(nextFinish - slot.syncSec, true);
      } else {
        seekActiveClipLocal(nextFinish, true);
      }
    },
    [updateSlot, transportMode, seekMasterRel, seekActiveClipLocal],
  );

  const focusSlotForEdit = useCallback(
    (idx: number) => {
      setIsRenamingSlot(false);
      if (transportMode !== "clip") {
        const slot = slotsRef.current[idx];
        const v = videoRefs.current[idx];
        const targetSec = v?.currentTime ?? slot?.syncSec ?? 0;
        switchToEditSlotAt(idx, targetSec, false);
        return;
      }
      selectSlot(idx);
    },
    [transportMode, switchToEditSlotAt, selectSlot],
  );

  const currentRelTimeForTrim = useCallback((): number => {
    if (transportMode === "synced") return masterRelSecRef.current;
    const sync = activeSlot?.syncSec ?? 0;
    return clipLocalSecRef.current - sync;
  }, [transportMode, activeSlot]);

  const handleSetTrimIn = useCallback(() => {
    if (fullMasterWindow.totalDurationSec <= 0) return;
    const rel = Number(currentRelTimeForTrim().toFixed(3));
    const clamped = Math.max(
      fullMasterWindow.minRelSec,
      Math.min(fullMasterWindow.maxRelSec - 0.1, rel),
    );
    setTrimInRelSec(clamped);
    if (trimOutRelSec !== null && trimOutRelSec <= clamped + 0.1) {
      setTrimOutRelSec(null);
    }
    setExportResult(null);
  }, [fullMasterWindow, currentRelTimeForTrim, trimOutRelSec]);

  const handleSetTrimOut = useCallback(() => {
    if (fullMasterWindow.totalDurationSec <= 0) return;
    const rel = Number(currentRelTimeForTrim().toFixed(3));
    const clamped = Math.max(
      fullMasterWindow.minRelSec + 0.1,
      Math.min(fullMasterWindow.maxRelSec, rel),
    );
    if (trimInRelSec !== null && clamped <= trimInRelSec + 0.1) {
      setTrimInRelSec(null);
    }
    setTrimOutRelSec(clamped);
    setExportResult(null);
  }, [fullMasterWindow, currentRelTimeForTrim, trimInRelSec]);

  const handleResetTrim = useCallback(() => {
    setTrimInRelSec(null);
    setTrimOutRelSec(null);
    setExportResult(null);
  }, []);

  const maxFinishedRunRelSec = useMemo<number | null>(() => {
    const durs = visibleSlots
      .filter(
        (s) =>
          Boolean(s.videoUrl) && s.finishSec !== null && s.finishSec > s.syncSec,
      )
      .map((s) => (s.finishSec as number) - s.syncSec);
    return durs.length > 0 ? Math.max(...durs) : null;
  }, [visibleSlots]);

  const handleAutoPadTrim = useCallback(() => {
    if (
      fullMasterWindow.totalDurationSec <= 0 ||
      maxFinishedRunRelSec === null
    ) {
      return;
    }
    const nextIn = Number(
      Math.max(fullMasterWindow.minRelSec, -1).toFixed(3),
    );
    const nextOut = Number(
      Math.min(fullMasterWindow.maxRelSec, maxFinishedRunRelSec + 1).toFixed(3),
    );
    if (nextOut <= nextIn + 0.1) return;
    setTrimInRelSec(
      nextIn > fullMasterWindow.minRelSec + 0.02 ? nextIn : null,
    );
    setTrimOutRelSec(
      nextOut < fullMasterWindow.maxRelSec - 0.02 ? nextOut : null,
    );
    setExportResult(null);
  }, [fullMasterWindow, maxFinishedRunRelSec]);

  const toggleEditRaceMode = useCallback(() => {
    if (transportMode === "synced") {
      const idx = activeSlotIdxRef.current;
      for (let i = 0; i < videoRefs.current.length; i++) {
        const otherV = videoRefs.current[i];
        if (otherV && i !== idx && !otherV.paused) otherV.pause();
      }
      setTransportMode("clip");
      const v = videoRefs.current[idx];
      const slot = slotsRef.current[idx];
      if (v) {
        clipLocalSecRef.current = v.currentTime;
        setClipLocalSec(v.currentTime);
        if (isPlayingRef.current && v.paused && slot?.videoUrl) {
          safePlayVideo(v, idx, () => setIsPlaying(false));
        }
      }
    } else if (loadedCount >= 2) {
      setTransportMode("synced");
      seekMasterRel(0, false);
    }
  }, [transportMode, loadedCount, seekMasterRel, safePlayVideo]);

  // Compute exact Fit (uncropped letterbox) zoom for active slot inside its cell
  const activeFitZoom = useMemo(() => {
    const cell = previewCells[activeSlotIdx];
    const vEl = videoRefs.current[activeSlotIdx];
    if (!activeSlot || !cell) return 1;
    const resolved = resolveDisplayVideoDimensions(
      vEl && vEl.videoWidth > 0 && vEl.videoHeight > 0
        ? { width: vEl.videoWidth, height: vEl.videoHeight }
        : null,
      slotProbedMetaRef.current[activeSlotIdx] ??
        (activeSlot.width > 0 && activeSlot.height > 0
          ? { width: activeSlot.width, height: activeSlot.height }
          : null),
    );
    const srcW = Math.max(1, resolved.width || activeSlot.width);
    const srcH = Math.max(1, resolved.height || activeSlot.height);
    const containScale = Math.min(cell.width / srcW, cell.height / srcH);
    const coverScale = Math.max(cell.width / srcW, cell.height / srcH);
    if (coverScale <= 0) return 1;
    return Math.max(0.25, Math.min(1, containScale / coverScale));
  }, [previewCells, activeSlotIdx, activeSlot]);

  // Unified keyboard shortcuts: Space=Play, Arrows=1f (Shift=5f), 1=Start, 2=Stop, I/O=Trim, S=Speed, R=Race, [/]=Slot
  useEffect(() => {
    if (loadedCount === 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === " ") {
        e.preventDefault();
        handlePlayPause();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepFrames(e.shiftKey ? -5 : -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepFrames(e.shiftKey ? 5 : 1);
      } else if (e.key === "1") {
        e.preventDefault();
        handleMarkActiveStart();
      } else if (e.key === "2") {
        e.preventDefault();
        handleMarkActiveFinish();
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        handleSetTrimIn();
      } else if (e.key === "o" || e.key === "O") {
        e.preventDefault();
        handleSetTrimOut();
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        setPlaybackRate(cycleVideoLabSpeedRate);
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        toggleEditRaceMode();
      } else if (e.key === "[") {
        e.preventDefault();
        selectSlot((activeSlotIdxRef.current - 1 + slotCount) % slotCount);
      } else if (e.key === "]") {
        e.preventDefault();
        selectSlot((activeSlotIdxRef.current + 1) % slotCount);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    loadedCount,
    handlePlayPause,
    stepFrames,
    handleMarkActiveStart,
    handleMarkActiveFinish,
    handleSetTrimIn,
    handleSetTrimOut,
    toggleEditRaceMode,
    selectSlot,
    slotCount,
  ]);

  const handleExport = useCallback(async () => {
    if (loadedCount < 2 || isExporting) return;
    if (!isWebCodecsMp4Supported()) {
      setExportError(
        "This browser does not support video export. Open in Chrome, Safari 16.4+, or Edge.",
      );
      setShowExportModal(true);
      return;
    }

    pauseAllVideos();
    const abort = new AbortController();
    exportAbortRef.current = abort;
    setIsExporting(true);
    setExportError(null);
    setExportResult(null);
    setExportProgress({
      phase: "preparing",
      percent: 2,
      currentFrame: 0,
      totalFrames: 0,
      detail: "Preparing...",
    });

    const releaseWakeLock = await acquireVideoExportWakeLock();
    const hibernatedStage = hibernateHtmlVideoDecoders(videoRefs.current);

    try {
      const titleSlug = visibleSlots
        .filter((s) => Boolean(s.videoUrl))
        .map((s) => s.label)
        .join("-vs-");

      const res = await exportCompareMp4({
        clips: slots,
        slotCount,
        aspect,
        layout,
        borderPx,
        trimPad: "full",
        customTrim: {
          inRelSec: trimInRelSec,
          outRelSec: trimOutRelSec,
        },
        showTimers,
        showWatermark,
        hudScale,
        audioMode,
        maxDimension: exportMaxDim,
        quality,
        fps: exportFps,
        titleSlug,
        signal: abort.signal,
        onProgress: setExportProgress,
      });
      const delivery = await deliverCompletedMp4Export(
        res.blob,
        res.filename,
        "APEX SPEED RUN Compare",
      );
      if (delivery === "needs-manual-save") {
        const url = URL.createObjectURL(res.blob);
        setExportResult({ result: res, url });
        setShowExportModal(true);
      } else {
        if (!isConstrainedMobile) {
          const url = URL.createObjectURL(res.blob);
          setExportResult({ result: res, url });
        }
        setShowExportModal(false);
        setExportToast("Video exported");
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setExportError(null);
      } else {
        setExportError(
          err instanceof Error ? err.message : "Could not export video.",
        );
        setShowExportModal(true);
      }
    } finally {
      await hibernatedStage.restore();
      await releaseWakeLock();
      setIsExporting(false);
      setExportProgress(null);
      exportAbortRef.current = null;
    }
  }, [
    loadedCount,
    isExporting,
    isConstrainedMobile,
    pauseAllVideos,
    visibleSlots,
    slots,
    slotCount,
    aspect,
    layout,
    borderPx,
    trimInRelSec,
    trimOutRelSec,
    showTimers,
    showWatermark,
    hudScale,
    audioMode,
    exportMaxDim,
    quality,
    exportFps,
  ]);

  const hitTestCellIndex = (
    clientX: number,
    clientY: number,
  ): { idx: number; scaleToCanvas: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const cx = (clientX - rect.left) * scaleX;
    const cy = (clientY - rect.top) * scaleY;

    const idx = previewCells.findIndex(
      (c) =>
        cx >= c.x && cx <= c.x + c.width && cy >= c.y && cy <= c.y + c.height,
    );
    return idx >= 0 ? { idx, scaleToCanvas: (scaleX + scaleY) / 2 } : null;
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size === 2) {
        dragPanStateRef.current = null;
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) / 2;
        const midY = (pts[0].y + pts[1].y) / 2;
        const hit = hitTestCellIndex(midX, midY);
        const targetIdx = hit ? hit.idx : activeSlotIdxRef.current;
        const targetSlot = slotsRef.current[targetIdx];
        if (targetSlot?.videoUrl && dist > 8) {
          selectSlot(targetIdx);
          pinchZoomRef.current = {
            slotIdx: targetIdx,
            startDist: dist,
            startZoom: targetSlot.zoom,
          };
        }
        return;
      }
    }

    const hit = hitTestCellIndex(e.clientX, e.clientY);
    if (!hit) return;
    const targetSlot = slots[hit.idx];
    if (!targetSlot) return;

    if (!targetSlot.videoUrl || slotErrors[hit.idx]) {
      slotFileInputRefs.current[hit.idx]?.click();
      return;
    }

    const wasAlreadySelected = hit.idx === activeSlotIdxRef.current;
    if (!wasAlreadySelected) {
      selectSlot(hit.idx);
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    dragPanStateRef.current = {
      slotIdx: hit.idx,
      wasAlreadySelected,
      startClientX: e.clientX,
      startClientY: e.clientY,
      initialPanX: targetSlot.panX,
      initialPanY: targetSlot.panY,
      moved: false,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch" && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activeTouchesRef.current.size >= 2 && pinchZoomRef.current) {
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (dist > 8 && pinchZoomRef.current.startDist > 8) {
          const nextZoom = clampCellZoom(
            pinchZoomRef.current.startZoom *
              (dist / pinchZoomRef.current.startDist),
          );
          updateSlot(pinchZoomRef.current.slotIdx, { zoom: nextZoom });
        }
        return;
      }
    }

    const drag = dragPanStateRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas) return;

    const dxClient = e.clientX - drag.startClientX;
    const dyClient = e.clientY - drag.startClientY;
    if (Math.hypot(dxClient, dyClient) > 4) {
      drag.moved = true;
    }
    if (!drag.moved) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const slot = slots[drag.slotIdx];
    const cell = previewCells[drag.slotIdx];
    const vEl = videoRefs.current[drag.slotIdx];
    if (!slot || !cell) return;

    const resolved = resolveDisplayVideoDimensions(
      vEl && vEl.videoWidth > 0 && vEl.videoHeight > 0
        ? { width: vEl.videoWidth, height: vEl.videoHeight }
        : null,
      slotProbedMetaRef.current[drag.slotIdx] ??
        (slot.width > 0 && slot.height > 0
          ? { width: slot.width, height: slot.height }
          : null),
    );
    const srcW = resolved.width || slot.width;
    const srcH = resolved.height || slot.height;
    const { overflowX, overflowY } = computeCoverDrawPlacement(
      srcW,
      srcH,
      cell,
      drag.initialPanX,
      drag.initialPanY,
      slot.zoom,
    );

    const dxCanvas = dxClient * (canvas.width / rect.width);
    const dyCanvas = dyClient * (canvas.height / rect.height);

    const nextPanX =
      overflowX > 0.5
        ? Math.max(-1, Math.min(1, drag.initialPanX - dxCanvas / overflowX))
        : 0;
    const nextPanY =
      overflowY > 0.5
        ? Math.max(-1, Math.min(1, drag.initialPanY - dyCanvas / overflowY))
        : 0;

    updateSlot(drag.slotIdx, { panX: nextPanX, panY: nextPanY });
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2) {
        if (pinchZoomRef.current) {
          pinchZoomRef.current = null;
          dragPanStateRef.current = null;
          return;
        }
      }
    }

    const drag = dragPanStateRef.current;
    dragPanStateRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    // Tap without drag: toggle Play/Pause in Race mode, or when tapping the already-active cell in Edit mode
    if (drag && !drag.moved) {
      if (transportMode === "synced" || drag.wasAlreadySelected) {
        handlePlayPause();
      }
    }
  };

  const showCompareScrubBubbleDom = (
    info: { pct: number; label: string } | null,
  ) => {
    const bubble = scrubBubbleRef.current;
    if (!bubble) return;
    if (!info) {
      bubble.style.display = "none";
      return;
    }
    bubble.style.display = "block";
    bubble.style.left = `${info.pct}%`;
    bubble.textContent = info.label;
  };

  const applyTimelineDragFromClientX = (clientX: number, isMove = false) => {
    const track = scrubberRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const nowMs = performance.now();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const kind = scrubDragKindRef.current || "playhead";

    if (transportMode === "clip") {
      const dur = getEffectiveDuration(
        activeSlot,
        videoRefs.current[activeSlotIdx],
      );
      if (dur <= 0 || !activeSlot) return;
      const rawSec = pct * dur;
      const slotFps = Math.max(24, activeSlot.fps || 60);
      const frameStep = 1 / slotFps;

      if (kind === "start") {
        const maxStart =
          activeSlot.finishSec !== null
            ? Math.max(0, activeSlot.finishSec - frameStep)
            : dur;
        const clamped = Math.max(0, Math.min(maxStart, rawSec));
        updateSlot(activeSlotIdx, { syncSec: clamped, startMarked: true });
        showCompareScrubBubbleDom({
          pct: Math.max(2, Math.min(98, (clamped / dur) * 100)),
          label: formatAnnotatorTimer(clamped),
        });
        seekActiveClipLocal(clamped, true, {
          fast: isMove,
          skipReactState: isMove,
        });
        return;
      }
      if (kind === "stop") {
        const minStop = Math.min(dur, activeSlot.syncSec + frameStep);
        const clamped = Math.max(minStop, Math.min(dur, rawSec));
        updateSlot(activeSlotIdx, { startMarked: true, finishSec: clamped });
        showCompareScrubBubbleDom({
          pct: Math.max(2, Math.min(98, (clamped / dur) * 100)),
          label: formatAnnotatorTimer(clamped),
        });
        seekActiveClipLocal(clamped, true, {
          fast: isMove,
          skipReactState: isMove,
        });
        return;
      }

      let candidateSec = rawSec;
      let isFineGear = false;
      const prevG = compareScrubGestureRef.current;
      if (isMove && prevG) {
        const dx = clientX - prevG.lastClientX;
        const dtMs = Math.max(1, nowMs - prevG.lastTsMs);
        const geared = computeDualGearScrubDeltaSec(
          dx,
          dx / dtMs,
          slotFps,
          rect.width,
          dur,
        );
        if (geared.gear === "fine" || geared.gear === "glide") {
          isFineGear = geared.gear === "fine";
          candidateSec = Math.max(
            0,
            Math.min(dur, prevG.virtualSec + geared.deltaSec),
          );
        }
      }

      const clipDetents = [
        activeSlot.startMarked || activeSlot.syncSec > 0.005
          ? activeSlot.syncSec
          : null,
        activeSlot.finishSec,
      ];
      const snap = snapTimelineTimeToDetents(
        candidateSec,
        dur,
        rect.width,
        clipDetents,
        isFineGear ? 5 : 8,
      );
      const frameIdx = Math.round(snap.timeSec * slotFps);
      if (
        snap.snapped &&
        snap.snappedDetentSec !== prevG?.lastSnappedDetent
      ) {
        triggerVideoLabTactileTick("snap", !isPreviewMutedRef.current);
      } else if (isFineGear && prevG && frameIdx !== prevG.lastFrameIndex) {
        triggerVideoLabTactileTick("frame", !isPreviewMutedRef.current);
      }
      compareScrubGestureRef.current = {
        lastClientX: clientX,
        lastTsMs: nowMs,
        virtualSec: candidateSec,
        lastSnappedDetent: snap.snappedDetentSec,
        lastFrameIndex: frameIdx,
      };

      if (snap.snapped || isMove) {
        showCompareScrubBubbleDom({
          pct: Math.max(2, Math.min(98, (snap.timeSec / dur) * 100)),
          label: formatAnnotatorTimer(snap.timeSec),
        });
        seekActiveClipLocal(snap.timeSec, false, {
          fast: isMove && !isFineGear && !snap.snapped,
          skipReactState: isMove,
        });
        return;
      }

      showCompareScrubBubbleDom({
        pct: Math.max(2, Math.min(98, pct * 100)),
        label: formatAnnotatorTimer(rawSec),
      });
      if (dur > 0) seekActiveClipLocal(pct * dur, false);
      return;
    }

    if (fullMasterWindow.totalDurationSec <= 0) return;
    const targetRel =
      fullMasterWindow.minRelSec + pct * fullMasterWindow.totalDurationSec;

    if (kind === "trimIn") {
      const maxIn = Math.max(
        fullMasterWindow.minRelSec,
        masterWindow.maxRelSec - 0.1,
      );
      const clamped = Number(
        Math.max(fullMasterWindow.minRelSec, Math.min(maxIn, targetRel)).toFixed(
          3,
        ),
      );
      setTrimInRelSec(
        clamped > fullMasterWindow.minRelSec + 0.02 ? clamped : null,
      );
      setExportResult(null);
      showCompareScrubBubbleDom({
        pct: Math.max(
          2,
          Math.min(
            98,
            ((clamped - fullMasterWindow.minRelSec) /
              fullMasterWindow.totalDurationSec) *
              100,
          ),
        ),
        label: `${clamped < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(clamped))}`,
      });
      seekMasterRel(clamped, true, { fast: isMove, skipReactState: isMove });
      return;
    }
    if (kind === "trimOut") {
      const minOut = Math.min(
        fullMasterWindow.maxRelSec,
        masterWindow.minRelSec + 0.1,
      );
      const clamped = Number(
        Math.max(
          minOut,
          Math.min(fullMasterWindow.maxRelSec, targetRel),
        ).toFixed(3),
      );
      setTrimOutRelSec(
        clamped < fullMasterWindow.maxRelSec - 0.02 ? clamped : null,
      );
      setExportResult(null);
      showCompareScrubBubbleDom({
        pct: Math.max(
          2,
          Math.min(
            98,
            ((clamped - fullMasterWindow.minRelSec) /
              fullMasterWindow.totalDurationSec) *
              100,
          ),
        ),
        label: `${clamped < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(clamped))}`,
      });
      seekMasterRel(clamped, true, { fast: isMove, skipReactState: isMove });
      return;
    }

    const totalSpan = fullMasterWindow.totalDurationSec;
    let candidateOffset = pct * totalSpan;
    let isFineRaceGear = false;
    const prevRaceG = compareScrubGestureRef.current;
    if (isMove && prevRaceG) {
      const dx = clientX - prevRaceG.lastClientX;
      const dtMs = Math.max(1, nowMs - prevRaceG.lastTsMs);
      const geared = computeDualGearScrubDeltaSec(
        dx,
        dx / dtMs,
        masterFps,
        rect.width,
        totalSpan,
      );
      if (geared.gear === "fine" || geared.gear === "glide") {
        isFineRaceGear = geared.gear === "fine";
        candidateOffset = Math.max(
          0,
          Math.min(totalSpan, prevRaceG.virtualSec + geared.deltaSec),
        );
      }
    }

    const raceDetentsOffset: number[] = [-fullMasterWindow.minRelSec];
    if (isTrimmed) {
      raceDetentsOffset.push(
        masterWindow.minRelSec - fullMasterWindow.minRelSec,
        masterWindow.maxRelSec - fullMasterWindow.minRelSec,
      );
    }
    for (const s of visibleSlots) {
      if (s.videoUrl && s.finishSec !== null && s.finishSec > s.syncSec) {
        raceDetentsOffset.push(
          s.finishSec - s.syncSec - fullMasterWindow.minRelSec,
        );
      }
    }

    const raceSnap = snapTimelineTimeToDetents(
      candidateOffset,
      totalSpan,
      rect.width,
      raceDetentsOffset,
      isFineRaceGear ? 5 : 8,
    );
    const resolvedRel = fullMasterWindow.minRelSec + raceSnap.timeSec;
    const raceFrameIdx = Math.round(resolvedRel * masterFps);
    if (
      raceSnap.snapped &&
      raceSnap.snappedDetentSec !== prevRaceG?.lastSnappedDetent
    ) {
      triggerVideoLabTactileTick("snap", !isPreviewMutedRef.current);
    } else if (
      isFineRaceGear &&
      prevRaceG &&
      raceFrameIdx !== prevRaceG.lastFrameIndex
    ) {
      triggerVideoLabTactileTick("frame", !isPreviewMutedRef.current);
    }
    compareScrubGestureRef.current = {
      lastClientX: clientX,
      lastTsMs: nowMs,
      virtualSec: candidateOffset,
      lastSnappedDetent: raceSnap.snappedDetentSec,
      lastFrameIndex: raceFrameIdx,
    };

    if (raceSnap.snapped || isMove) {
      const snappedPct = (raceSnap.timeSec / totalSpan) * 100;
      showCompareScrubBubbleDom({
        pct: Math.max(2, Math.min(98, snappedPct)),
        label: `${resolvedRel < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(resolvedRel))}`,
      });
      seekMasterRel(resolvedRel, false, {
        fast: isMove && !isFineRaceGear && !raceSnap.snapped,
        skipReactState: isMove,
      });
      return;
    }

    showCompareScrubBubbleDom({
      pct: Math.max(2, Math.min(98, pct * 100)),
      label: `${targetRel < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(targetRel))}`,
    });
    seekMasterRel(targetRel, false);
  };

  const finishCompareTimelineDrag = () => {
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    scrubDragKindRef.current = null;
    compareScrubGestureRef.current = null;
    showCompareScrubBubbleDom(null);
    if (transportMode === "clip") {
      seekActiveClipLocal(clipLocalSecRef.current, false, {
        fast: false,
        skipReactState: false,
      });
    } else {
      seekMasterRel(masterRelSecRef.current, false, {
        fast: false,
        skipReactState: false,
      });
    }
  };

  const layoutOptions = useMemo(
    () => getCompareLayoutsForCount(slotCount, aspect),
    [slotCount, aspect],
  );
  const activeDuration =
    transportMode === "clip"
      ? getEffectiveDuration(activeSlot, videoRefs.current[activeSlotIdx])
      : fullMasterWindow.totalDurationSec;
  const playheadPct =
    transportMode === "clip"
      ? activeDuration > 0
        ? Math.max(0, Math.min(100, (clipLocalSec / activeDuration) * 100))
        : 0
      : fullMasterWindow.totalDurationSec > 0
        ? Math.max(
            0,
            Math.min(
              100,
              ((masterRelSec - fullMasterWindow.minRelSec) /
                fullMasterWindow.totalDurationSec) *
                100,
            ),
          )
        : 0;

  const syncAnchorPct =
    transportMode === "synced" && fullMasterWindow.totalDurationSec > 0
      ? Math.max(
          0,
          Math.min(
            100,
            (-fullMasterWindow.minRelSec / fullMasterWindow.totalDurationSec) *
              100,
          ),
        )
      : activeDuration > 0 && activeSlot?.videoUrl
        ? Math.max(
            0,
            Math.min(100, (activeSlot.syncSec / activeDuration) * 100),
          )
        : null;

  const finishAnchorPct =
    transportMode === "clip" &&
    activeDuration > 0 &&
    activeSlot?.videoUrl &&
    activeSlot.finishSec !== null
      ? Math.max(
          0,
          Math.min(100, (activeSlot.finishSec / activeDuration) * 100),
        )
      : null;

  const trimInPct =
    transportMode === "synced" && fullMasterWindow.totalDurationSec > 0
      ? Math.max(
          0,
          Math.min(
            100,
            ((masterWindow.minRelSec - fullMasterWindow.minRelSec) /
              fullMasterWindow.totalDurationSec) *
              100,
          ),
        )
      : 0;

  const trimOutPct =
    transportMode === "synced" && fullMasterWindow.totalDurationSec > 0
      ? Math.max(
          0,
          Math.min(
            100,
            ((masterWindow.maxRelSec - fullMasterWindow.minRelSec) /
              fullMasterWindow.totalDurationSec) *
              100,
          ),
        )
      : 100;

  const activeSlotHasStart = Boolean(
    activeSlot && (activeSlot.startMarked || activeSlot.syncSec > 0.005),
  );

  const firstVisibleErrorIdx = visibleSlots.findIndex((_, i) =>
    Boolean(slotErrors[i]),
  );

  const compareExportCanvasDims = useMemo(
    () => resolveCompareCanvasDimensions(aspect, exportMaxDim),
    [aspect, exportMaxDim],
  );

  useEffect(() => {
    if (!showHudMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        hudMenuRef.current &&
        !hudMenuRef.current.contains(e.target as Node)
      ) {
        setShowHudMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowHudMenu(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showHudMenu]);

  useEffect(() => {
    if (!showMobileLayoutMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        mobileLayoutMenuRef.current &&
        !mobileLayoutMenuRef.current.contains(e.target as Node)
      ) {
        setShowMobileLayoutMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowMobileLayoutMenu(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showMobileLayoutMenu]);

  const activeLayoutLabel = useMemo(
    () =>
      findCompareLayoutMeta(layout)?.option.badgeLabel ??
      layoutOptions.find((o) => o.id === layout)?.label ??
      "Layout",
    [layoutOptions, layout],
  );

  const layoutSwitcherGroup = useMemo(
    () => (
      <div
        ref={mobileLayoutMenuRef}
        className="relative flex items-center gap-1.5 shrink-0"
      >
        {/* Fast inline aspect buttons on lg+ desktop */}
        <div
          role="group"
          aria-label="Canvas aspect ratio"
          className="hidden lg:flex rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden shrink-0"
        >
          {ASPECT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleChangeAspect(opt.id)}
              className={cn(
                "h-7 px-2 text-xs font-mono font-medium transition-colors whitespace-nowrap cursor-pointer",
                aspect === opt.id
                  ? "bg-white text-zinc-950 font-semibold"
                  : "text-zinc-400 hover:text-white",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* Visual grid trigger button (opens 2, 3, and 4-frame grid matrix on mobile & desktop) */}
        <button
          type="button"
          aria-label="Canvas aspect and layout"
          aria-expanded={showMobileLayoutMenu}
          onClick={() => setShowMobileLayoutMenu((v) => !v)}
          className={cn(
            "h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer",
            showMobileLayoutMenu
              ? "border-white bg-zinc-800 text-white"
              : "border-zinc-800 bg-zinc-900 text-zinc-200 hover:text-white hover:border-zinc-600",
          )}
        >
          <CompareLayoutThumb
            aspect={aspect}
            count={slotCount}
            layoutId={layout}
            size="xs"
          />
          <span className="font-mono font-semibold lg:hidden">{aspect}</span>
          <span aria-hidden="true" className="text-zinc-500 lg:hidden">
            ·
          </span>
          <span>{activeLayoutLabel}</span>
          <ChevronDown
            size={12}
            className={cn(
              "text-zinc-400 transition-transform",
              showMobileLayoutMenu && "rotate-180 text-white",
            )}
          />
        </button>

        {showMobileLayoutMenu && (
          <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-50 w-72 rounded-2xl border border-zinc-800 bg-zinc-950 p-3 shadow-2xl flex flex-col gap-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-zinc-400">
                Aspect
              </span>
              <div
                role="group"
                aria-label="Canvas aspect ratio"
                className="grid grid-cols-3 gap-1 flex-1 max-w-[180px]"
              >
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleChangeAspect(opt.id)}
                    className={cn(
                      "h-7 rounded-md border font-mono text-xs transition-colors cursor-pointer",
                      aspect === opt.id
                        ? "border-white bg-white text-zinc-950 font-semibold"
                        : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white",
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-400">
                  {maxCompareSlots === 2
                    ? "Grid layout (2 frames)"
                    : "Grid layout (2–4 frames)"}
                </span>
                {totalLoadedCount >= 3 && (
                  <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                    {totalLoadedCount} loaded
                  </span>
                )}
              </div>
              <CompareGridMatrix
                aspect={aspect}
                activeCount={slotCount}
                activeLayout={layout}
                totalLoadedCount={totalLoadedCount}
                maxSlots={maxCompareSlots}
                compact
                onSelectTemplate={(nextCount, nextLayout) => {
                  handleSelectGridTemplate(nextCount, nextLayout);
                  setShowMobileLayoutMenu(false);
                }}
              />
            </div>

            <div className="pt-1.5 border-t border-zinc-800/80">
              <CompareBorderControl
                borderPx={borderPx}
                onChangeBorderPx={handleChangeBorderPx}
                compact
              />
            </div>
          </div>
        )}
      </div>
    ),
    [
      aspect,
      slotCount,
      layout,
      borderPx,
      activeLayoutLabel,
      totalLoadedCount,
      maxCompareSlots,
      showMobileLayoutMenu,
      handleChangeAspect,
      handleSelectGridTemplate,
      handleChangeBorderPx,
    ],
  );

  const handleTriggerMultiLoad = useCallback(() => {
    multiFileInputRef.current?.click();
  }, []);

  const handleOpenCompareExportSettings = useCallback(() => {
    pauseAllVideos();
    setShowExportModal(true);
  }, [pauseAllVideos]);

  const handleDirectCompareExport = useCallback(() => {
    pauseAllVideos();
    if (exportResult) {
      void deliverCompletedMp4Export(
        exportResult.result.blob,
        exportResult.result.filename,
        "APEX SPEED RUN Compare",
      ).then((delivery) => {
        if (delivery === "needs-manual-save") {
          setShowExportModal(true);
        } else {
          setShowExportModal(false);
          setExportToast("Video exported");
        }
      });
      return;
    }
    void handleExport();
  }, [pauseAllVideos, exportResult, handleExport]);

  const handleCancelCompareExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const compareHeaderConfig = useMemo<VideoLabHeaderConfig>(
    () => ({
      centerContent: layoutSwitcherGroup,
      secondaryAction:
        loadedCount === 0
          ? {
              label: "Load videos",
              disabled: isExporting,
              onClick: handleTriggerMultiLoad,
            }
          : null,
      primaryAction: {
        label: "Export",
        disabled: loadedCount < 2 || isExporting,
        onClick: handleDirectCompareExport,
        onOpenOptions: handleOpenCompareExportSettings,
        optionsAriaLabel: "Export settings",
        progressPercent: isExporting ? (exportProgress?.percent ?? 2) : null,
        onCancelProgress: handleCancelCompareExport,
      },
    }),
    [
      layoutSwitcherGroup,
      loadedCount,
      isExporting,
      exportProgress?.percent,
      handleTriggerMultiLoad,
      handleDirectCompareExport,
      handleOpenCompareExportSettings,
      handleCancelCompareExport,
    ],
  );

  useEffect(() => {
    onRegisterHeaderConfig?.(compareHeaderConfig);
  }, [onRegisterHeaderConfig, compareHeaderConfig]);

  useEffect(() => {
    return () => {
      onRegisterHeaderConfig?.(null);
    };
  }, [onRegisterHeaderConfig]);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-zinc-950 text-zinc-100 relative [color-scheme:dark]">
      {/* Per-slot file inputs + fallback offscreen <video> mount for any hidden slot >= slotCount */}
      {slots.map((slot, idx) => (
        <React.Fragment key={slot.id}>
          <input
            ref={(el) => {
              slotFileInputRefs.current[idx] = el;
            }}
            type="file"
            accept="video/mp4,video/quicktime,video/webm,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) loadFileIntoSlot(idx, f);
              e.target.value = "";
            }}
          />
          {slot.videoUrl && idx >= slotCount ? (
            <video
              ref={(el) => {
                videoRefs.current[idx] = el;
              }}
              src={slot.videoUrl}
              preload="metadata"
              playsInline
              muted
              controls={false}
              className={OFFSCREEN_DECODER_VIDEO_CLASS}
            />
          ) : null}
        </React.Fragment>
      ))}

      <input
        ref={multiFileInputRef}
        type="file"
        multiple
        accept="video/mp4,video/quicktime,video/webm,video/*"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          if (files.length > 0) loadBatchFiles(files);
          e.target.value = "";
        }}
      />

      {/* Full-Width Zero-Scroll Direct Hardware <video> Grid + Transparent Vector HUD Stage */}
      <div
        ref={stageViewportRef}
        onWheel={(e) => {
          if (loadedCount === 0) return;
          if (e.ctrlKey || e.metaKey || e.altKey) {
            e.preventDefault();
            const hit = hitTestCellIndex(e.clientX, e.clientY);
            const targetIdx = hit ? hit.idx : activeSlotIdxRef.current;
            const targetSlot = slotsRef.current[targetIdx];
            if (!targetSlot?.videoUrl) return;
            const delta = e.deltaY < 0 ? 0.08 : -0.08;
            updateSlot(targetIdx, {
              zoom: clampCellZoom(targetSlot.zoom + delta),
            });
            return;
          }
          if (Math.abs(e.deltaY) > 2) {
            e.preventDefault();
            stepFrames(e.deltaY > 0 ? 1 : -1);
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingEmpty(true);
        }}
        onDragLeave={() => setIsDraggingEmpty(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingEmpty(false);
          const files = Array.from(e.dataTransfer.files || []);
          if (files.length === 0) return;
          if (files.length >= 2) {
            loadBatchFiles(files);
            return;
          }
          const hit = hitTestCellIndex(e.clientX, e.clientY);
          loadFileIntoSlot(hit ? hit.idx : activeSlotIdx, files[0]);
        }}
        className={cn(
          "relative w-full flex-1 min-h-[140px] bg-black p-0 sm:p-1.5 flex items-center justify-center overflow-hidden select-none",
          isDraggingEmpty && "ring-2 ring-inset ring-white",
        )}
      >
        <div
          style={fittedStageStyle}
          className="relative bg-[#09090b] overflow-hidden sm:rounded-lg sm:border sm:border-zinc-800"
        >
          {/* Direct Hardware-Composited <video> Cells (Zero 60fps 2D Canvas Blit) */}
          {previewCells.map((cell, idx) => {
            const slot = slots[idx];
            if (!slot) return null;
            const leftPct = (cell.x / previewCanvasDims.width) * 100;
            const topPct = (cell.y / previewCanvasDims.height) * 100;
            const widthPct = (cell.width / previewCanvasDims.width) * 100;
            const heightPct = (cell.height / previewCanvasDims.height) * 100;
            const cssPlacement = computeCompareCssVideoPlacement(
              slot.width,
              slot.height,
              cell,
              slot.panX,
              slot.panY,
              slot.zoom,
            );

            return (
              <div
                key={slot.id}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  width: `${widthPct}%`,
                  height: `${heightPct}%`,
                }}
                className="absolute overflow-hidden bg-[#09090b] pointer-events-none"
              >
                {slot.videoUrl ? (
                  <video
                    ref={(el) => {
                      videoRefs.current[idx] = el;
                    }}
                    src={slot.videoUrl}
                    preload="metadata"
                    playsInline
                    muted={
                      !isPlaying || isPreviewMuted || audioMode === "mute"
                        ? true
                        : transportMode === "clip"
                          ? idx !== activeSlotIdx
                          : audioMode === "mix"
                            ? idx >= slotCount
                            : idx !== Number(audioMode.replace("clip-", ""))
                    }
                    controls={false}
                    style={{
                      left: `${cssPlacement.leftPct}%`,
                      top: `${cssPlacement.topPct}%`,
                      width: `${cssPlacement.widthPct}%`,
                      height: `${cssPlacement.heightPct}%`,
                    }}
                    className="absolute max-w-none max-h-none object-cover pointer-events-none select-none"
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      const dur = Number.isFinite(v.duration) ? v.duration : 0;
                      if (v.videoWidth === 0 || v.videoHeight === 0) {
                        setSlotErrors((prev) =>
                          prev.map((err, eIdx) =>
                            eIdx === idx
                              ? "Browser could not decode this video codec. Open in Safari or replace with H.264."
                              : err,
                          ),
                        );
                        return;
                      }
                      setSlotErrors((prev) =>
                        prev.map((err, eIdx) => (eIdx === idx ? null : err)),
                      );
                      const resolved = resolveDisplayVideoDimensions(
                        { width: v.videoWidth, height: v.videoHeight },
                        slotProbedMetaRef.current[idx],
                      );
                      setSlots((prev) =>
                        prev.map((s, sIdx) =>
                          sIdx === idx
                            ? {
                                ...s,
                                durationSec: dur > 0 ? dur : s.durationSec,
                                width: resolved.width || s.width,
                                height: resolved.height || s.height,
                              }
                            : s,
                        ),
                      );
                      // Smart initial layout: keep 2 portrait phone runs full-height side-by-side
                      if (
                        idx === 0 &&
                        !userPickedLayoutRef.current &&
                        slotCountRef.current === 2 &&
                        resolved.height > resolved.width
                      ) {
                        setLayout("2-side");
                      }
                      cacheNeedsRefreshRef.current[idx] = true;
                      if (!isVideoHibernationRestoring(v)) {
                        primeVideoFirstFrame(v, slot.syncSec, dur);
                      }
                      renderCompositeStage();
                    }}
                    onLoadedData={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        const resolved = resolveDisplayVideoDimensions(
                          { width: v.videoWidth, height: v.videoHeight },
                          slotProbedMetaRef.current[idx],
                        );
                        setSlots((prev) =>
                          prev.map((s, sIdx) =>
                            sIdx === idx &&
                            (s.width !== resolved.width ||
                              s.height !== resolved.height)
                              ? { ...s, width: resolved.width, height: resolved.height }
                              : s,
                          ),
                        );
                      }
                      hasDecodedSlotRef.current[idx] = true;
                      cacheNeedsRefreshRef.current[idx] = false;
                      renderCompositeStage();
                    }}
                    onCanPlay={() => {
                      hasDecodedSlotRef.current[idx] = true;
                      renderCompositeStage();
                    }}
                    onSeeked={(e) => {
                      if (coalescedSeek.flush(e.currentTarget)) return;
                      hasDecodedSlotRef.current[idx] = true;
                      cacheNeedsRefreshRef.current[idx] = false;
                      renderCompositeStage();
                    }}
                    onError={() => {
                      if (!slot.videoUrl) return;
                      setSlotErrors((prev) =>
                        prev.map((err, eIdx) =>
                          eIdx === idx
                            ? "Could not decode video stream. Open in Safari or replace clip."
                            : err,
                        ),
                      );
                    }}
                  />
                ) : null}
              </div>
            );
          })}

          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={(e) => {
              activeTouchesRef.current.delete(e.pointerId);
              pinchZoomRef.current = null;
              dragPanStateRef.current = null;
            }}
            className={cn(
              "relative z-10 w-full h-full block touch-none",
              loadedCount === 0
                ? "cursor-pointer"
                : "cursor-grab active:cursor-grabbing",
            )}
          />
        </div>

        {loadedCount === 0 && (
          <CompareEmptyStagePicker
            aspect={aspect}
            slotCount={slotCount}
            maxSlots={maxCompareSlots}
            layout={layout}
            borderPx={borderPx}
            minimized={isEmptyGridMinimized}
            onToggleMinimized={setIsEmptyGridMinimized}
            onChangeAspect={handleChangeAspect}
            onSelectTemplate={handleSelectGridTemplate}
            onChangeBorderPx={handleChangeBorderPx}
            onTriggerMultiLoad={handleTriggerMultiLoad}
            sessionClipFilename={
              sessionClip?.file ? sessionClip.filename : null
            }
            onUseSessionClip={
              sessionClip?.file
                ? () =>
                    loadFileIntoSlot(0, sessionClip.file, {
                      label: sessionClip.label || SLOT_LABELS[0],
                      durationSec: sessionClip.durationSec,
                      width: sessionClip.width,
                      height: sessionClip.height,
                      fps: sessionClip.fps,
                      syncSec: sessionClip.startSec ?? 0,
                      startMarked: sessionClip.startSec !== null,
                      finishSec: sessionClip.stopSec,
                    })
                : undefined
            }
          />
        )}

        {exportToast && (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 px-3 h-8 rounded-lg border border-emerald-500/40 bg-zinc-950/95 text-xs font-semibold text-emerald-300 shadow-xl"
          >
            <Check size={13} className="text-emerald-400 shrink-0" />
            <span>{exportToast}</span>
          </div>
        )}
      </div>

      {/* Readable DOM Codec Error Alert Banner */}
      {firstVisibleErrorIdx >= 0 && (
        <div className="px-2.5 py-1.5 border-t border-red-500/30 bg-red-950/50 flex items-center justify-between gap-2 text-xs text-red-200 shrink-0">
          <span className="inline-flex items-center gap-1.5 min-w-0 overflow-hidden">
            <AlertTriangle size={14} className="text-red-400 shrink-0" />
            <span className="truncate">
              {slots[firstVisibleErrorIdx]?.label}:{" "}
              {slotErrors[firstVisibleErrorIdx]}
            </span>
          </span>
          <button
            type="button"
            onClick={() =>
              slotFileInputRefs.current[firstVisibleErrorIdx]?.click()
            }
            className="px-2.5 h-7 rounded-lg bg-white text-zinc-950 font-semibold shrink-0 cursor-pointer"
          >
            Replace
          </button>
        </div>
      )}

      {/* Unified Full-Width Compact Bottom Dock (Matches Stopwatch Stage-First Architecture) */}
      <div className="pl-[max(0.625rem,env(safe-area-inset-left,0px))] pr-[max(0.625rem,env(safe-area-inset-right,0px))] sm:px-3.5 lg:px-5 pt-1.5 pb-[max(0.625rem,calc(var(--safe-bottom)+0.375rem))] border-t border-zinc-800 bg-zinc-950 shrink-0 max-h-[48dvh] overflow-y-auto">
        <div className="w-full max-w-6xl mx-auto flex flex-col gap-1.5">
          {/* Row 1: Timeline Scrubber */}
          <div className="flex items-center gap-2">
            <span
              ref={timelineClockRef}
              className="font-mono tabular-nums text-xs text-zinc-300 w-11 shrink-0"
            >
              {transportMode === "synced"
                ? `${masterRelSec < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(masterRelSec))}`
                : formatAnnotatorTimer(clipLocalSec)}
            </span>

            <div
              ref={scrubberRef}
              role="slider"
              tabIndex={0}
              aria-label="Comparison timeline"
              aria-valuemin={0}
              aria-valuemax={Math.round(activeDuration * 100) / 100}
              aria-valuenow={Math.round(playheadPct)}
              onPointerDown={(e) => {
                isScrubbingRef.current = true;
                if (!scrubDragKindRef.current) {
                  scrubDragKindRef.current = "playhead";
                }
                e.currentTarget.setPointerCapture(e.pointerId);
                applyTimelineDragFromClientX(e.clientX, false);
              }}
              onPointerMove={(e) => {
                if (isScrubbingRef.current) {
                  applyTimelineDragFromClientX(e.clientX, true);
                }
              }}
              onPointerUp={finishCompareTimelineDrag}
              onPointerCancel={finishCompareTimelineDrag}
              onLostPointerCapture={finishCompareTimelineDrag}
              className="relative flex-1 h-8 sm:h-6 flex items-center cursor-pointer touch-none"
            >
              <div
                ref={scrubBubbleRef}
                style={{ display: "none", left: "0%" }}
                className="pointer-events-none absolute -top-6 -translate-x-1/2 z-30 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono tabular-nums text-[10px] font-semibold text-white shadow-lg whitespace-nowrap"
              />

              <div className="relative w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                {transportMode === "synced" && isTrimmed && (
                  <div
                    className="absolute top-0 bottom-0 bg-white/30"
                    style={{
                      left: `${trimInPct}%`,
                      width: `${Math.max(0, trimOutPct - trimInPct)}%`,
                    }}
                  />
                )}
                {syncAnchorPct !== null &&
                  finishAnchorPct !== null &&
                  finishAnchorPct > syncAnchorPct && (
                    <div
                      className="absolute top-0 bottom-0 bg-emerald-500/45"
                      style={{
                        left: `${syncAnchorPct}%`,
                        width: `${finishAnchorPct - syncAnchorPct}%`,
                      }}
                    />
                  )}
              </div>

              {transportMode === "synced" && isTrimmed && (
                <>
                  <div
                    role="slider"
                    aria-label="Trim start handle"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(trimInPct)}
                    title={`Drag In: ${formatAnnotatorTimer(masterWindow.minRelSec)}`}
                    onPointerDown={(e) => {
                      scrubDragKindRef.current = "trimIn";
                      isScrubbingRef.current = true;
                      scrubberRef.current?.setPointerCapture(e.pointerId);
                      e.stopPropagation();
                    }}
                    className="absolute top-0.5 bottom-0.5 w-1.5 rounded-sm bg-zinc-200 -translate-x-1/2 z-10 cursor-ew-resize after:content-[''] after:absolute after:-inset-2"
                    style={{ left: `${trimInPct}%` }}
                  />
                  <div
                    role="slider"
                    aria-label="Trim end handle"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(trimOutPct)}
                    title={`Drag Out: ${formatAnnotatorTimer(masterWindow.maxRelSec)}`}
                    onPointerDown={(e) => {
                      scrubDragKindRef.current = "trimOut";
                      isScrubbingRef.current = true;
                      scrubberRef.current?.setPointerCapture(e.pointerId);
                      e.stopPropagation();
                    }}
                    className="absolute top-0.5 bottom-0.5 w-1.5 rounded-sm bg-zinc-200 -translate-x-1/2 z-10 cursor-ew-resize after:content-[''] after:absolute after:-inset-2"
                    style={{ left: `${trimOutPct}%` }}
                  />
                </>
              )}

              {syncAnchorPct !== null && (
                <div
                  role={transportMode === "clip" ? "slider" : undefined}
                  aria-label={
                    transportMode === "clip" ? "Start mark handle" : undefined
                  }
                  aria-valuemin={transportMode === "clip" ? 0 : undefined}
                  aria-valuemax={transportMode === "clip" ? 100 : undefined}
                  aria-valuenow={
                    transportMode === "clip"
                      ? Math.round(syncAnchorPct)
                      : undefined
                  }
                  title={
                    transportMode === "clip"
                      ? "Drag Start"
                      : "0.00 Start Sync"
                  }
                  onPointerDown={
                    transportMode === "clip"
                      ? (e) => {
                          scrubDragKindRef.current = "start";
                          isScrubbingRef.current = true;
                          scrubberRef.current?.setPointerCapture(e.pointerId);
                          e.stopPropagation();
                        }
                      : undefined
                  }
                  className={cn(
                    "absolute top-0 bottom-0 w-1.5 rounded-full bg-emerald-400 -translate-x-1/2 z-20",
                    transportMode === "clip"
                      ? "cursor-ew-resize after:content-[''] after:absolute after:-inset-2"
                      : "pointer-events-none",
                  )}
                  style={{ left: `${syncAnchorPct}%` }}
                />
              )}
              {finishAnchorPct !== null && (
                <div
                  role="slider"
                  aria-label="Stop mark handle"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(finishAnchorPct)}
                  title="Drag Stop"
                  onPointerDown={(e) => {
                    scrubDragKindRef.current = "stop";
                    isScrubbingRef.current = true;
                    scrubberRef.current?.setPointerCapture(e.pointerId);
                    e.stopPropagation();
                  }}
                  className="absolute top-0 bottom-0 w-1.5 rounded-full bg-red-500 -translate-x-1/2 z-20 cursor-ew-resize after:content-[''] after:absolute after:-inset-2"
                  style={{ left: `${finishAnchorPct}%` }}
                />
              )}
              <div
                ref={playheadBarRef}
                className="absolute top-0 bottom-0 w-1 rounded-full bg-white shadow -translate-x-1/2 z-30 pointer-events-none"
                style={{ left: `${playheadPct}%` }}
              />
            </div>

            {transportMode === "synced" ? (
              <button
                type="button"
                onClick={() => seekMasterRel(0, false)}
                title="Jump to 0.00 start touch"
                className="font-mono tabular-nums text-xs text-emerald-400 hover:text-white shrink-0 cursor-pointer whitespace-nowrap"
              >
                0.00
              </button>
            ) : (
              <span className="font-mono tabular-nums text-xs text-zinc-500 w-11 text-right shrink-0">
                {formatAnnotatorTimer(activeDuration)}
              </span>
            )}
          </div>

          {/* Row 2: Unified Run Slot Tabs (Tap selected tab in Edit mode to rename) + [Race] Mode Pill + Slot Actions */}
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto no-scrollbar">
              {visibleSlots.map((slot, idx) => {
                const isSelected = idx === activeSlotIdx;
                const isIsolatedEdit =
                  isSelected && transportMode === "clip";
                const runDur =
                  slot.finishSec !== null && slot.finishSec > slot.syncSec
                    ? slot.finishSec - slot.syncSec
                    : null;
                const isFastest =
                  runDur !== null &&
                  masterWindow.fastestRunSec !== null &&
                  loadedCount >= 2 &&
                  runDur <= masterWindow.fastestRunSec + 0.004;

                if (isSelected && isRenamingSlot) {
                  return (
                    <input
                      key={slot.id}
                      ref={renameInputRef}
                      type="text"
                      aria-label="Run label"
                      value={slot.label}
                      onChange={(e) =>
                        updateSlot(idx, { label: e.target.value })
                      }
                      onBlur={() => setIsRenamingSlot(false)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "Escape") {
                          e.preventDefault();
                          setIsRenamingSlot(false);
                        }
                      }}
                      placeholder={SLOT_LABELS[idx]}
                      className="h-8 w-36 sm:w-44 px-2 rounded-lg border border-white bg-zinc-900 text-base font-semibold text-white placeholder:text-zinc-500 outline-none shrink-0"
                    />
                  );
                }

                return (
                  <button
                    key={slot.id}
                    type="button"
                    title={
                      !slot.videoUrl
                        ? `Load ${slot.label}`
                        : isIsolatedEdit
                          ? `${slot.label} — tap again to rename`
                          : `Edit ${slot.label}`
                    }
                    onDoubleClick={() => {
                      focusSlotForEdit(idx);
                      setIsRenamingSlot(true);
                    }}
                    onClick={() => {
                      if (!slot.videoUrl) {
                        focusSlotForEdit(idx);
                        slotFileInputRefs.current[idx]?.click();
                        return;
                      }
                      if (isIsolatedEdit) {
                        setIsRenamingSlot(true);
                        return;
                      }
                      focusSlotForEdit(idx);
                    }}
                    className={cn(
                      "h-8 px-2 sm:px-2.5 rounded-lg border text-left inline-flex items-center justify-between gap-1.5 transition-colors cursor-pointer min-w-0 flex-1 max-w-[190px]",
                      isIsolatedEdit
                        ? "border-white bg-zinc-900 text-white"
                        : isSelected
                          ? "border-zinc-600 bg-zinc-900/80 text-white"
                          : "border-zinc-800 bg-zinc-900/40 text-zinc-300 hover:border-zinc-700",
                    )}
                  >
                    <span className="text-xs font-semibold truncate">
                      {slotCount >= 4 ? SHORT_SLOT_CODES[idx] : slot.label}
                    </span>
                    <span
                      className={cn(
                        "font-mono tabular-nums text-[11px] shrink-0",
                        !slot.videoUrl
                          ? "text-zinc-400"
                          : isFastest
                            ? "text-emerald-400 font-semibold"
                            : runDur !== null
                              ? "text-zinc-200"
                              : slot.startMarked || slot.syncSec > 0.005
                                ? "text-zinc-400"
                                : "text-zinc-500",
                      )}
                    >
                      {!slot.videoUrl
                        ? "+"
                        : runDur !== null
                          ? formatAnnotatorTimer(runDur)
                          : formatAnnotatorTimer(slot.syncSec)}
                    </span>
                  </button>
                );
              })}

              {(slotCount < maxCompareSlots || loadedCount < slotCount) && (
                <button
                  type="button"
                  onClick={handleAddAnotherSlot}
                  aria-label="Add another run"
                  title={
                    maxCompareSlots === 2
                      ? "Add second run"
                      : "Add another run (up to 4)"
                  }
                  className="w-8 h-8 rounded-lg border border-dashed border-zinc-700 hover:border-zinc-500 bg-zinc-900/50 text-zinc-300 hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <Plus size={14} />
                </button>
              )}
            </div>

            {/* Synchronized Race Toggle + Active Slot Replace/Remove */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={loadedCount < 2}
                title={
                  transportMode === "synced"
                    ? "Synced Race active — tap a run tab to edit individually (Key R)"
                    : "Lock all runs to 0.00 start touch (Key R)"
                }
                onClick={toggleEditRaceMode}
                className={cn(
                  "h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
                  transportMode === "synced"
                    ? "border-white bg-white text-zinc-950"
                    : "border-zinc-800 bg-zinc-900 text-zinc-200 hover:text-white hover:border-zinc-600",
                )}
              >
                Race
              </button>

              {activeSlot && (
                <>
                  {!activeSlot.videoUrl &&
                    loadedCount > 0 &&
                    sessionClip?.file && (
                      <button
                        type="button"
                        onClick={() =>
                          loadFileIntoSlot(activeSlotIdx, sessionClip.file, {
                            label:
                              sessionClip.label || SLOT_LABELS[activeSlotIdx],
                            durationSec: sessionClip.durationSec,
                            width: sessionClip.width,
                            height: sessionClip.height,
                            fps: sessionClip.fps,
                            syncSec: sessionClip.startSec ?? 0,
                            startMarked: sessionClip.startSec !== null,
                            finishSec: sessionClip.stopSec,
                          })
                        }
                        className="h-8 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1 max-w-[110px] sm:max-w-[160px] overflow-hidden cursor-pointer"
                      >
                        <span className="truncate">
                          Use {sessionClip.filename}
                        </span>
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() =>
                      slotFileInputRefs.current[activeSlotIdx]?.click()
                    }
                    aria-label={
                      activeSlot.videoUrl ? "Replace clip" : "Load clip"
                    }
                    title={activeSlot.videoUrl ? "Replace clip" : "Load clip"}
                    className="h-8 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Upload size={13} />
                    <span className="hidden sm:inline">
                      {activeSlot.videoUrl ? "Replace" : "Load"}
                    </span>
                  </button>

                  {(activeSlot.videoUrl || slotCount > 2) && (
                    <button
                      type="button"
                      aria-label="Remove clip from slot"
                      title={
                        slotCount > 2
                          ? "Remove run slot"
                          : "Clear clip from slot"
                      }
                      onClick={() => handleRemoveSlot(activeSlotIdx)}
                      className="w-8 h-8 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-red-400 hover:border-zinc-700 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Row 3: Transport + Start (-1f/+1f) / Stop (-1f/+1f) + Settings Gear (1 row on lg+, 2 compact rows on mobile) */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[auto_minmax(320px,430px)_auto] items-center justify-between gap-x-1.5 gap-y-1.5">
            {/* Left Transport: [< 1f] [Play] [1f >] [In | Out | Auto] */}
            <div className="min-w-0 overflow-x-auto no-scrollbar flex items-center gap-1 flex-nowrap">
              <button
                type="button"
                disabled={loadedCount === 0}
                aria-label="Back 1 frame"
                title="Back 1 frame — hold to scrub (Left arrow)"
                onPointerDown={(e) => startHoldPointerDown(-1, e)}
                onPointerUp={stopHold}
                onPointerLeave={stopHold}
                onPointerCancel={stopHold}
                onClick={() => handleClickFallback(-1)}
                className="min-w-[38px] h-9 px-1.5 sm:px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap shrink-0"
              >
                <ChevronLeft size={13} />
                <span>1f</span>
              </button>

              <button
                type="button"
                disabled={loadedCount === 0}
                onClick={handlePlayPause}
                aria-label={isPlaying ? "Pause" : "Play"}
                title="Play / Pause (Space)"
                className="min-w-[40px] h-9 px-2.5 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-950 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                {isPlaying ? <Pause size={15} /> : <Play size={15} />}
              </button>

              <button
                type="button"
                disabled={loadedCount === 0}
                aria-label="Forward 1 frame"
                title="Forward 1 frame — hold to scrub (Right arrow)"
                onPointerDown={(e) => startHoldPointerDown(1, e)}
                onPointerUp={stopHold}
                onPointerLeave={stopHold}
                onPointerCancel={stopHold}
                onClick={() => handleClickFallback(1)}
                className="min-w-[38px] h-9 px-1.5 sm:px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap shrink-0"
              >
                <span>1f</span>
                <ChevronRight size={13} />
              </button>

              <div className="flex h-9 rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden text-xs font-medium shrink-0">
                <button
                  type="button"
                  disabled={loadedCount === 0}
                  onClick={handleSetTrimIn}
                  title={
                    trimInRelSec !== null
                      ? `Trim start (${trimInRelSec < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(trimInRelSec))}) — click to update (Key I)`
                      : "Set trim start at current frame (Key I)"
                  }
                  className={cn(
                    "px-1.5 sm:px-2 h-full transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35",
                    trimInRelSec !== null
                      ? "bg-zinc-800 text-white font-semibold"
                      : "text-zinc-300 hover:text-white",
                  )}
                >
                  In
                </button>
                <button
                  type="button"
                  disabled={loadedCount === 0}
                  onClick={handleSetTrimOut}
                  title={
                    trimOutRelSec !== null
                      ? `Trim end (${trimOutRelSec < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(trimOutRelSec))}) — click to update (Key O)`
                      : "Set trim end at current frame (Key O)"
                  }
                  className={cn(
                    "px-1.5 sm:px-2 h-full border-l border-zinc-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35",
                    trimOutRelSec !== null
                      ? "bg-zinc-800 text-white font-semibold"
                      : "text-zinc-300 hover:text-white",
                  )}
                >
                  Out
                </button>
                {maxFinishedRunRelSec !== null && (
                  <button
                    type="button"
                    onClick={handleAutoPadTrim}
                    title="Auto-trim 1s before synced Start and 1s after final Stop"
                    className="px-1.5 sm:px-2 h-full border-l border-zinc-800 text-zinc-300 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Auto
                  </button>
                )}
                {isTrimmed && (
                  <button
                    type="button"
                    onClick={handleResetTrim}
                    title="Clear custom trim"
                    aria-label="Reset trim"
                    className="px-1.5 h-full border-l border-zinc-800 text-zinc-400 hover:text-white inline-flex items-center justify-center cursor-pointer"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>

            {/* Center Timing Controls: Start (with inline -1f / +1f sync nudge) & Stop (with inline -1f / +1f finish nudge) */}
            <div className="col-span-2 row-start-2 lg:col-span-1 lg:col-start-2 lg:row-start-1 grid grid-cols-2 gap-1.5">
              {!activeSlot?.videoUrl || !activeSlotHasStart ? (
                <button
                  type="button"
                  disabled={!activeSlot?.videoUrl}
                  onClick={handleMarkActiveStart}
                  title="Mark Start at current frame (Key 1)"
                  className="h-9 px-2.5 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Timer size={13} />
                  <span>Start</span>
                </button>
              ) : (
                <div className="flex items-stretch h-9 rounded-lg border border-emerald-500/50 bg-emerald-500/15 overflow-hidden min-w-0">
                  <button
                    type="button"
                    onClick={handleMarkActiveStart}
                    title="Update Start to current frame (Key 1)"
                    className="px-1.5 text-emerald-200 hover:bg-emerald-500/20 text-[11px] font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Start
                  </button>
                  <button
                    type="button"
                    aria-label="Shift Start sync 1 frame earlier"
                    onClick={() => nudgeActiveSyncFrames(-1)}
                    title="Shift Start sync 1 frame earlier"
                    className="px-1 border-l border-emerald-500/25 text-emerald-200 hover:text-white hover:bg-emerald-500/25 font-mono text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer whitespace-nowrap shrink-0"
                  >
                    -1f
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      switchToEditSlotAt(activeSlotIdx, activeSlot.syncSec)
                    }
                    title="Jump to Start frame"
                    className="flex-1 min-w-0 px-1 border-l border-emerald-500/25 font-mono tabular-nums text-xs text-emerald-300 hover:text-white hover:bg-emerald-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                  >
                    {formatAnnotatorTimer(activeSlot.syncSec)}
                  </button>
                  <button
                    type="button"
                    aria-label="Shift Start sync 1 frame later"
                    onClick={() => nudgeActiveSyncFrames(1)}
                    title="Shift Start sync 1 frame later"
                    className="px-1 border-l border-emerald-500/25 text-emerald-200 hover:text-white hover:bg-emerald-500/25 font-mono text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer whitespace-nowrap shrink-0"
                  >
                    +1f
                  </button>
                  <button
                    type="button"
                    aria-label="Clear start mark"
                    title="Reset start to 0.00"
                    onClick={() =>
                      updateSlot(activeSlotIdx, {
                        syncSec: 0,
                        startMarked: false,
                      })
                    }
                    className="w-6 border-l border-emerald-500/30 text-emerald-300 hover:text-white hover:bg-emerald-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X size={11} />
                  </button>
                </div>
              )}

              {!activeSlot?.videoUrl || activeSlot.finishSec === null ? (
                <button
                  type="button"
                  disabled={!activeSlot?.videoUrl}
                  onClick={handleMarkActiveFinish}
                  title="Mark Stop at current frame (Key 2)"
                  className={cn(
                    "h-9 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
                    activeSlot?.videoUrl && activeSlotHasStart
                      ? "border-white bg-white text-zinc-950 hover:bg-zinc-200"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                  )}
                >
                  <Flag size={13} />
                  <span>Stop</span>
                </button>
              ) : (
                <div className="flex items-stretch h-9 rounded-lg border border-red-500/50 bg-red-500/15 overflow-hidden min-w-0">
                  <button
                    type="button"
                    onClick={handleMarkActiveFinish}
                    title="Update Stop to current frame (Key 2)"
                    className="px-1.5 text-red-200 hover:bg-red-500/20 text-[11px] font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Stop
                  </button>
                  <button
                    type="button"
                    aria-label="Shift Stop 1 frame earlier"
                    onClick={() => nudgeActiveFinishFrames(-1)}
                    title="Shift Stop 1 frame earlier"
                    className="px-1 border-l border-red-500/25 text-red-200 hover:text-white hover:bg-red-500/25 font-mono text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer whitespace-nowrap shrink-0"
                  >
                    -1f
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      switchToEditSlotAt(
                        activeSlotIdx,
                        activeSlot.finishSec as number,
                      )
                    }
                    title="Jump to Stop frame"
                    className="flex-1 min-w-0 px-1 border-l border-red-500/25 font-mono tabular-nums text-xs text-red-300 hover:text-white hover:bg-red-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                  >
                    {formatAnnotatorTimer(activeSlot.finishSec)}
                  </button>
                  <button
                    type="button"
                    aria-label="Shift Stop 1 frame later"
                    onClick={() => nudgeActiveFinishFrames(1)}
                    title="Shift Stop 1 frame later"
                    className="px-1 border-l border-red-500/25 text-red-200 hover:text-white hover:bg-red-500/25 font-mono text-[11px] font-semibold inline-flex items-center justify-center cursor-pointer whitespace-nowrap shrink-0"
                  >
                    +1f
                  </button>
                  <button
                    type="button"
                    aria-label="Clear stop mark"
                    title="Clear stop mark"
                    onClick={() =>
                      updateSlot(activeSlotIdx, { finishSec: null })
                    }
                    className="w-6 border-l border-red-500/30 text-red-300 hover:text-white hover:bg-red-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X size={11} />
                  </button>
                </div>
              )}
            </div>

            {/* Right Utilities (outside overflow-x-auto so upward HUD/Framing popover never clips): [1x] [Mute] [Settings] */}
            <div className="col-start-2 row-start-1 lg:col-start-3 flex items-center justify-end gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPlaybackRate(cycleVideoLabSpeedRate)}
                title="Cycle speed (Key S)"
                className="min-w-[36px] h-9 px-1.5 sm:px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-mono tabular-nums text-zinc-200 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                {playbackRate}x
              </button>

              <button
                type="button"
                onClick={() => setIsPreviewMuted((m) => !m)}
                aria-label={isPreviewMuted ? "Unmute preview" : "Mute preview"}
                title={isPreviewMuted ? "Unmute preview" : "Mute preview"}
                className="hidden sm:inline-flex w-9 h-9 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white items-center justify-center cursor-pointer shrink-0"
              >
                {isPreviewMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>

              <div ref={hudMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={showHudMenu}
                  aria-label="Compare framing and HUD options"
                  title="Framing, zoom, and timer options"
                  onClick={() => setShowHudMenu((v) => !v)}
                  className={cn(
                    "w-9 h-9 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer",
                    showHudMenu
                      ? "border-white bg-zinc-800 text-white"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                  )}
                >
                  <Settings size={14} />
                </button>

                {showHudMenu && (
                  <div className="absolute right-0 bottom-full mb-1.5 w-64 rounded-xl border border-zinc-800 bg-zinc-950 p-3 shadow-2xl z-40 flex flex-col gap-2.5 text-xs text-zinc-200">
                    {activeSlot?.videoUrl && (
                      <>
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-zinc-300 truncate">
                              Zoom ({SHORT_SLOT_CODES[activeSlotIdx]})
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {activeFitZoom < 0.98 &&
                                Math.abs(activeSlot.zoom - activeFitZoom) >
                                  0.03 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateSlot(activeSlotIdx, {
                                        zoom: activeFitZoom,
                                        panX: 0,
                                        panY: 0,
                                      })
                                    }
                                    className="h-6 px-1.5 rounded border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-[11px] font-medium text-zinc-200 hover:text-white cursor-pointer"
                                  >
                                    Fit
                                  </button>
                                )}
                              <button
                                type="button"
                                onClick={() =>
                                  updateSlot(activeSlotIdx, {
                                    zoom: 1,
                                    panX: 0,
                                    panY: 0,
                                  })
                                }
                                title="Reset zoom & pan to 1.00×"
                                className="h-6 px-1.5 rounded border border-zinc-800 bg-zinc-900 hover:border-zinc-600 font-mono tabular-nums text-[11px] text-zinc-200 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                              >
                                {(Math.abs(activeSlot.panX) > 0.01 ||
                                  Math.abs(activeSlot.panY) > 0.01) && (
                                  <RotateCcw size={10} />
                                )}
                                <span>{activeSlot.zoom.toFixed(2)}×</span>
                              </button>
                            </div>
                          </div>
                          <input
                            type="range"
                            aria-label="Zoom clip"
                            min={0.25}
                            max={2.4}
                            step={0.05}
                            value={activeSlot.zoom}
                            onChange={(e) =>
                              updateSlot(activeSlotIdx, {
                                zoom: clampCellZoom(Number(e.target.value)),
                              })
                            }
                            className="w-full accent-white text-base cursor-pointer"
                          />
                        </div>
                        <div className="h-px bg-zinc-800" />
                      </>
                    )}

                    <CompareBorderControl
                      borderPx={borderPx}
                      onChangeBorderPx={handleChangeBorderPx}
                    />

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-300">Run timers</span>
                      <button
                        type="button"
                        onClick={() => setShowTimers((v) => !v)}
                        className={cn(
                          "h-7 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer",
                          showTimers
                            ? "border-white bg-white text-zinc-950 font-semibold"
                            : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white",
                        )}
                      >
                        {showTimers ? "On" : "Off"}
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-zinc-300 shrink-0">Timer size</span>
                      <input
                        type="range"
                        aria-label="Timer size"
                        min={0.65}
                        max={1.85}
                        step={0.05}
                        disabled={!showTimers}
                        value={hudScale}
                        onChange={(e) =>
                          setHudScale(
                            Math.max(
                              0.65,
                              Math.min(
                                1.85,
                                Number(Number(e.target.value).toFixed(2)),
                              ),
                            ),
                          )
                        }
                        className="flex-1 min-w-0 accent-white text-base cursor-pointer disabled:opacity-35"
                      />
                      <button
                        type="button"
                        disabled={!showTimers}
                        onClick={() => setHudScale(1)}
                        className="h-6 px-1.5 rounded border border-zinc-800 bg-zinc-900 hover:border-zinc-600 font-mono tabular-nums text-[11px] text-zinc-200 hover:text-white disabled:opacity-35 cursor-pointer shrink-0"
                      >
                        {hudScale.toFixed(2)}×
                      </button>
                    </div>

                    <div className="sm:hidden flex items-center justify-between gap-2 pt-0.5 border-t border-zinc-900">
                      <span className="text-zinc-300">Preview sound</span>
                      <button
                        type="button"
                        onClick={() => setIsPreviewMuted((m) => !m)}
                        className={cn(
                          "h-7 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer",
                          !isPreviewMuted
                            ? "border-white bg-white text-zinc-950 font-semibold"
                            : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white",
                        )}
                      >
                        {isPreviewMuted ? "Muted" : "On"}
                      </button>
                    </div>

                    <div className="hidden sm:flex flex-col gap-1.5 pt-1 border-t border-zinc-900">
                      <button
                        type="button"
                        onClick={() => setShowShortcuts((v) => !v)}
                        className="flex items-center justify-between text-zinc-400 hover:text-white cursor-pointer"
                      >
                        <span>Keyboard shortcuts</span>
                        <span className="font-mono text-[10px]">
                          {showShortcuts ? "Hide" : "Show"}
                        </span>
                      </button>
                      {showShortcuts && (
                        <div className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 text-[11px] text-zinc-400 pt-0.5">
                          <kbd className="font-mono text-zinc-200">Space</kbd>
                          <span>Play / Pause</span>
                          <kbd className="font-mono text-zinc-200">← / →</kbd>
                          <span>Step ±1 frame (Shift ±5f)</span>
                          <kbd className="font-mono text-zinc-200">1 / 2</kbd>
                          <span>Mark Start / Stop</span>
                          <kbd className="font-mono text-zinc-200">R</kbd>
                          <span>Toggle Race / Edit run</span>
                          <kbd className="font-mono text-zinc-200">[ / ]</kbd>
                          <span>Previous / Next run</span>
                          <kbd className="font-mono text-zinc-200">I / O</kbd>
                          <span>Trim In / Out</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {showExportModal && (
        <VideoLabExportModal
          subtitle={`${visibleSlots
            .filter((s) => Boolean(s.videoUrl))
            .map((s) => s.label)
            .join(" vs ")} · ${masterWindow.totalDurationSec.toFixed(2)}s${
            isTrimmed ? " (trimmed)" : ""
          }`}
          shareTitle="APEX SPEED RUN Compare"
          webCodecsSupported={webCodecsSupported}
          canvasWidth={compareExportCanvasDims.width}
          canvasHeight={compareExportCanvasDims.height}
          forceExactMaxDimension
          outputDurationSec={masterWindow.totalDurationSec}
          nativeFps={masterFps}
          maxDimension={exportMaxDim}
          onChangeMaxDimension={(dim) => {
            userOverrodeMaxDimRef.current = true;
            setExportMaxDim(dim);
          }}
          fps={exportFps}
          onChangeFps={(nextFps) => {
            userOverrodeFpsRef.current = true;
            setExportFps(nextFps);
          }}
          quality={quality}
          onChangeQuality={(nextQ) => {
            setQuality(nextQ);
            saveVideoLabExportPrefs({ quality: nextQ });
          }}
          audioSelect={{
            id: "compare-audio-select",
            label: "Audio",
            value: audioMode,
            options: [
              ...visibleSlots.map((slot, idx) => ({
                value: `clip-${idx}`,
                label: slot.label,
              })),
              { value: "mix", label: "Mix all" },
              { value: "mute", label: "Mute" },
            ],
            onChange: (val) => {
              const nextMode = val as CompareAudioMode;
              setAudioMode(nextMode);
              saveVideoLabExportPrefs({ includeAudio: nextMode !== "mute" });
            },
          }}
          toggles={[
            {
              id: "compare-watermark",
              label: "Watermark",
              checked: showWatermark,
              onChange: (nextWm) => {
                setShowWatermark(nextWm);
                saveVideoLabExportPrefs({ showWatermark: nextWm });
              },
            },
          ]}
          progress={exportProgress}
          error={exportError}
          result={exportResult}
          onClearResult={() => setExportResult(null)}
          onStartExport={handleExport}
          onCancelExport={handleCancelCompareExport}
          onClose={() => {
            if (!isExporting) setShowExportModal(false);
          }}
        />
      )}
    </div>
  );
}
