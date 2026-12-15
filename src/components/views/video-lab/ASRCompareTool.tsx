import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Flag,
  Pause,
  Play,
  RotateCcw,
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
  canShareMediaBlob,
  deliverCompletedMp4Export,
  type ExportMaxDimension,
  type ExportQualityPreset,
  isIosMediaDevice,
  isWebCodecsMp4Supported,
  type Mp4ExportProgress,
  type Mp4ExportResult,
  probeVideoFile,
  shareMediaBlob,
} from "../../../lib/annotator-export";
import {
  type CompareAspectPreset,
  type CompareAudioMode,
  type CompareClipSpec,
  type CompareLayoutId,
  computeCompareCellRects,
  computeCompareMasterWindow,
  computeCoverDrawPlacement,
  exportCompareMp4,
  getCompareLayoutsForCount,
  getDefaultCompareLayout,
  isLayoutValidForCount,
  mapRelTimeToClipTime,
  renderCompareCellHud,
  resolveCompareCanvasDimensions,
  type VideoLabSharedClip,
} from "../../../lib/video-lab-export";
import {
  type VideoLabSpeedRate,
  cycleVideoLabSpeedRate,
  OFFSCREEN_DECODER_VIDEO_CLASS,
  planCompareFileInsertion,
  primeVideoFirstFrame,
  usePressHoldRepeat,
} from "../../../lib/video-lab-shared";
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
  const slotFileInputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const multiFileInputRef = useRef<HTMLInputElement>(null);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const exportAbortRef = useRef<AbortController | null>(null);

  // Offscreen per-slot decoded frame cache — eliminates black/Loading flicker during seeks
  const cellFrameCacheRef = useRef<(HTMLCanvasElement | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const hasDecodedSlotRef = useRef<boolean[]>([false, false, false, false]);
  const lastSeekWallMsRef = useRef<number[]>([0, 0, 0, 0]);
  const playInFlightRef = useRef<boolean[]>([false, false, false, false]);
  const playbackStartMsRef = useRef<number>(0);
  const userPickedLayoutRef = useRef<boolean>(false);

  // Core multi-clip state (always 4 backing slots; slotCount controls 2, 3, or 4 visible)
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
  const [isDraggingEmpty, setIsDraggingEmpty] = useState(false);

  // Canvas layout & framing state (defaults to NO trimming; 4K + High + native FPS export defaults)
  const [aspect, setAspect] = useState<CompareAspectPreset>("9:16");
  const [layout, setLayout] = useState<CompareLayoutId>("2-stack");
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
  const hudMenuRef = useRef<HTMLDivElement>(null);

  // Transport mode: "synced" (Race) locks all clips around t_rel = 0.00; "clip" (Edit) scrubs activeSlotIdx
  const [transportMode, setTransportMode] = useState<"clip" | "synced">("clip");
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<VideoLabSpeedRate>(1);
  const [masterRelSec, setMasterRelSec] = useState<number>(0);
  const [clipLocalSec, setClipLocalSec] = useState<number>(0);

  // Export progress
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] =
    useState<Mp4ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<{
    result: Mp4ExportResult;
    url: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const webCodecsSupported = useMemo(() => isWebCodecsMp4Supported(), []);

  // Drag-to-pan state on canvas
  const dragPanStateRef = useRef<{
    slotIdx: number;
    wasAlreadySelected: boolean;
    startClientX: number;
    startClientY: number;
    initialPanX: number;
    initialPanY: number;
    moved: boolean;
  } | null>(null);

  const visibleSlots = useMemo(
    () => slots.slice(0, slotCount),
    [slots, slotCount],
  );
  const loadedCount = useMemo(
    () => visibleSlots.filter((s) => Boolean(s.videoUrl)).length,
    [visibleSlots],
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

  // Match Compare export canvas to 1080p when all loaded clips are <=1080p (avoids 4K upscaling bloat unless overridden)
  useEffect(() => {
    if (userOverrodeMaxDimRef.current) return;
    const loaded = visibleSlots.filter((s) => Boolean(s.videoUrl));
    if (loaded.length === 0) return;
    const maxLoadedEdge = Math.max(
      ...loaded.map((s) => Math.max(s.width || 0, s.height || 0)),
    );
    if (maxLoadedEdge > 0) {
      setExportMaxDim(maxLoadedEdge <= 1920 ? 1920 : 3840);
    }
  }, [visibleSlots]);

  // Invalidate cached export result whenever layout, HUD, or encoding options change
  useEffect(() => {
    setExportResult(null);
  }, [
    aspect,
    layout,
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

  // Live preview canvas pixel dimensions (720p/960p max edge for smooth 4-stream mobile GPU compositing)
  const previewCanvasDims = useMemo(() => {
    if (aspect === "9:16") return { width: 720, height: 1280 };
    if (aspect === "1:1") return { width: 960, height: 960 };
    return { width: 1280, height: 720 };
  }, [aspect]);

  const previewCells = useMemo(
    () =>
      computeCompareCellRects(
        previewCanvasDims.width,
        previewCanvasDims.height,
        slotCount,
        layout,
        4,
      ),
    [previewCanvasDims, slotCount, layout],
  );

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

  const handleChangeSlotCount = useCallback(
    (nextCount: 2 | 3 | 4) => {
      userPickedLayoutRef.current = true;
      setSlotCount(nextCount);
      if (activeSlotIdx >= nextCount) {
        setActiveSlotIdx(nextCount - 1);
      }
      if (!isLayoutValidForCount(layout, nextCount)) {
        setLayout(getDefaultCompareLayout(nextCount, aspect));
      }
    },
    [activeSlotIdx, layout, aspect],
  );

  const handleChangeAspect = useCallback(
    (nextAspect: CompareAspectPreset) => {
      userPickedLayoutRef.current = true;
      setAspect(nextAspect);
      setLayout(getDefaultCompareLayout(slotCount, nextAspect));
    },
    [slotCount],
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
    for (const v of videoRefs.current) {
      if (v) {
        if (!v.paused) v.pause();
        v.muted = true;
      }
    }
    setIsPlaying(false);
  }, []);

  const safeSeekVideo = useCallback(
    (v: HTMLVideoElement, slotIdx: number, targetSec: number, dur: number) => {
      const safeMax = dur > 0 ? Math.max(0, dur - 0.01) : targetSec;
      const clamped = Math.max(0, Math.min(safeMax, targetSec));
      if (Math.abs(v.currentTime - clamped) > 0.022) {
        lastSeekWallMsRef.current[slotIdx] = performance.now();
        v.currentTime = clamped;
      }
    },
    [],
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
      const objectUrl = URL.createObjectURL(file);
      const cleanName = (file.name || "")
        .replace(/\.[^.]+$/, "")
        .replace(/[_-]+/g, " ")
        .trim();

      hasDecodedSlotRef.current[index] = false;
      cellFrameCacheRef.current[index] = null;
      lastSeekWallMsRef.current[index] = 0;
      playInFlightRef.current[index] = false;
      setSlotErrors((prev) => prev.map((e, i) => (i === index ? null : e)));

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
        setActiveSlotIdx(index);
        setClipLocalSec(preset?.syncSec ?? 0);
      }
      setTransportMode("clip");
      setTrimInRelSec(null);
      setTrimOutRelSec(null);
      setIsPlaying(false);
      setExportResult(null);

      void probeVideoFile(file).then((meta) => {
        if (!meta) return;
        setSlots((prev) =>
          prev.map((slot, i) =>
            i === index && slot.file === file
              ? {
                  ...slot,
                  width: meta.width || slot.width,
                  height: meta.height || slot.height,
                  fps: meta.snappedFps,
                  durationSec:
                    meta.durationSec > 0 ? meta.durationSec : slot.durationSec,
                }
              : slot,
          ),
        );
      });
    },
    [],
  );

  const loadBatchFiles = useCallback(
    (files: File[]) => {
      const batch = files.slice(0, 4);
      if (batch.length === 0) return;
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
        if (!isLayoutValidForCount(layout, plan.nextSlotCount)) {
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
    [aspect, layout, loadFileIntoSlot],
  );

  // Hydrate multi-file selection from ASR Video Lab Hub
  useEffect(() => {
    if (!initialFiles || initialFiles.length === 0) return;
    const batch = initialFiles.slice(0, 4);
    const neededCount: 2 | 3 | 4 =
      batch.length >= 4 ? 4 : batch.length === 3 ? 3 : 2;
    setSlotCount(neededCount);
    setLayout(getDefaultCompareLayout(neededCount, aspect));
    batch.forEach((f, idx) => {
      loadFileIntoSlot(idx, f, undefined, idx > 0);
    });
    setActiveSlotIdx(0);
    onConsumeInitialFiles?.();
  }, [initialFiles, aspect, loadFileIntoSlot, onConsumeInitialFiles]);

  // Hydrate promoted clip from Stopwatch (keeps exact startSec & stopSec!)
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

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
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

  // Draw live composite canvas with zero-flicker per-slot frame caching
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
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return;

      ctx.fillStyle = "#09090b";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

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

        let cacheCanvas = cellFrameCacheRef.current[i];
        const hasValidCache = Boolean(
          slot.videoUrl &&
            !slotErr &&
            hasDecodedSlotRef.current[i] &&
            cacheCanvas &&
            cacheCanvas.width > 0 &&
            cacheCanvas.height > 0,
        );

        const canDrawLiveFrame = Boolean(
          slot.videoUrl &&
            !slotErr &&
            vEl &&
            vEl.readyState >= 2 &&
            (!vEl.seeking || !hasValidCache) &&
            vEl.videoWidth > 0 &&
            vEl.videoHeight > 0,
        );

        if (!slot.videoUrl || slotErr || (!canDrawLiveFrame && !hasValidCache)) {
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

        if (canDrawLiveFrame && vEl) {
          const srcW = vEl.videoWidth || slot.width;
          const srcH = vEl.videoHeight || slot.height;
          const { dx, dy, drawW, drawH } = computeCoverDrawPlacement(
            srcW,
            srcH,
            cell,
            slot.panX,
            slot.panY,
            slot.zoom,
          );

          ctx.save();
          ctx.beginPath();
          ctx.rect(cell.x, cell.y, cell.width, cell.height);
          ctx.clip();
          ctx.fillStyle = "#09090b";
          ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
          ctx.drawImage(vEl, dx, dy, drawW, drawH);
          ctx.restore();

          // Refresh per-cell decoded frame buffer so seeks never flash black
          if (!cacheCanvas) {
            cacheCanvas = document.createElement("canvas");
            cellFrameCacheRef.current[i] = cacheCanvas;
          }
          if (
            cacheCanvas.width !== cell.width ||
            cacheCanvas.height !== cell.height
          ) {
            cacheCanvas.width = cell.width;
            cacheCanvas.height = cell.height;
          }
          const cacheCtx = cacheCanvas.getContext("2d", { alpha: false });
          if (cacheCtx) {
            cacheCtx.fillStyle = "#09090b";
            cacheCtx.fillRect(0, 0, cell.width, cell.height);
            cacheCtx.drawImage(
              vEl,
              dx - cell.x,
              dy - cell.y,
              drawW,
              drawH,
            );
            hasDecodedSlotRef.current[i] = true;
          }
        } else if (cacheCanvas) {
          // Mid-seek fallback: hold previous decoded frame cleanly with zero flicker
          ctx.drawImage(
            cacheCanvas,
            cell.x,
            cell.y,
            cell.width,
            cell.height,
          );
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
    },
    [
      previewCanvasDims,
      transportMode,
      slotCount,
      previewCells,
      masterWindow.fastestRunSec,
      showTimers,
      hudScale,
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

  const seekMasterRel = useCallback(
    (targetRel: number, pause = false) => {
      if (pause) pauseAllVideos();
      const clampedRel = Math.max(
        fullMasterWindow.minRelSec,
        Math.min(fullMasterWindow.maxRelSec, targetRel),
      );
      masterRelSecRef.current = clampedRel;
      setMasterRelSec(clampedRel);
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
        safeSeekVideo(v, i, targetClipT, dur);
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
    ],
  );

  const seekActiveClipLocal = useCallback(
    (targetLocalSec: number, pause = false) => {
      if (pause) pauseAllVideos();
      const idx = activeSlotIdxRef.current;
      const v = videoRefs.current[idx];
      const slot = slotsRef.current[idx];
      if (!v || !slot?.videoUrl) return;
      const maxDur = getEffectiveDuration(slot, v);
      const clamped = Math.max(0, Math.min(maxDur, targetLocalSec));
      lastSeekWallMsRef.current[idx] = 0;
      safeSeekVideo(v, idx, clamped, maxDur);
      clipLocalSecRef.current = clamped;
      setClipLocalSec(clamped);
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
    [pauseAllVideos, safeSeekVideo, safePlayVideo, renderCompositeStage],
  );

  // Hardware-clock-anchored 60fps loop for Edit ("clip") and Race ("synced") modes
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    let virtualRel = masterRelSecRef.current;
    let seenSeekEpoch = seekEpochRef.current;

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
          setIsPlaying(false);
          return;
        }
        clipLocalSecRef.current = v.currentTime;
        setClipLocalSec(v.currentTime);
        renderCompositeStage();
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
          const clamped = Math.max(0, Math.min(Math.max(0, dur - 0.01), desired));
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

      masterRelSecRef.current = virtualRel;
      setMasterRelSec(virtualRel);
      renderCompositeStage(virtualRel);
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
          v.currentTime,
          deltaFrames,
          slot.fps || 60,
          dur,
        );
        seekActiveClipLocal(next, true);
      } else {
        const nextRel = Math.max(
          fullMasterWindow.minRelSec,
          Math.min(
            fullMasterWindow.maxRelSec,
            masterRelSecRef.current + deltaFrames / masterFps,
          ),
        );
        seekMasterRel(nextRel, true);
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
    const slot = slotsRef.current[idx];
    const v = videoRefs.current[idx];
    if (!slot?.videoUrl || !v) return;
    if (transportMode !== "clip") {
      switchToEditSlotAt(idx, v.currentTime, false);
    }
    const t = v.currentTime;
    if (t > slot.syncSec + 0.005) {
      updateSlot(idx, { startMarked: true, finishSec: t });
    } else if (Math.abs(t - slot.syncSec) <= 0.005) {
      const dur = getEffectiveDuration(slot, v);
      const frameStep = 1 / Math.max(24, slot.fps || 60);
      const upper = dur > 0 ? dur : slot.syncSec + frameStep;
      if (upper > slot.syncSec + 0.005) {
        updateSlot(idx, {
          startMarked: true,
          finishSec: Math.min(upper, slot.syncSec + frameStep),
        });
      }
    } else {
      updateSlot(idx, {
        syncSec: t,
        startMarked: true,
        finishSec: slot.syncSec,
      });
    }
  }, [transportMode, switchToEditSlotAt, updateSlot]);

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
    const srcW = Math.max(1, vEl?.videoWidth || activeSlot.width);
    const srcH = Math.max(1, vEl?.videoHeight || activeSlot.height);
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
      const url = URL.createObjectURL(res.blob);
      setExportResult({ result: res, url });
      const delivery = await deliverCompletedMp4Export(
        res.blob,
        res.filename,
        "APEX SPEED RUN Compare",
      );
      if (delivery === "auto-shared") {
        setShowExportModal(false);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setExportError(null);
      } else {
        setExportError(
          err instanceof Error ? err.message : "Could not export video.",
        );
      }
    } finally {
      setIsExporting(false);
      setExportProgress(null);
      exportAbortRef.current = null;
    }
  }, [
    loadedCount,
    isExporting,
    pauseAllVideos,
    visibleSlots,
    slots,
    slotCount,
    aspect,
    layout,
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

    const srcW = vEl?.videoWidth || slot.width;
    const srcH = vEl?.videoHeight || slot.height;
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

  const scrubTimelineFromClientX = (clientX: number) => {
    const track = scrubberRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));

    if (transportMode === "clip") {
      const dur = getEffectiveDuration(
        activeSlot,
        videoRefs.current[activeSlotIdx],
      );
      if (dur > 0) seekActiveClipLocal(pct * dur, false);
    } else if (fullMasterWindow.totalDurationSec > 0) {
      const targetRel =
        fullMasterWindow.minRelSec + pct * fullMasterWindow.totalDurationSec;
      seekMasterRel(targetRel, false);
    }
  };

  const layoutOptions = useMemo(
    () => getCompareLayoutsForCount(slotCount),
    [slotCount],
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

  const activeSlotCode = SHORT_SLOT_CODES[activeSlotIdx] || "A";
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
    const onPointerDown = (e: MouseEvent) => {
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
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showHudMenu]);

  const layoutSwitcherGroup = useMemo(
    () => (
      <div className="flex items-center gap-1.5 shrink-0">
        <div
          role="group"
          aria-label="Number of clips"
          className="flex rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden shrink-0"
        >
          {([2, 3, 4] as const).map((cnt) => (
            <button
              key={cnt}
              type="button"
              aria-label={`${cnt} clips`}
              onClick={() => handleChangeSlotCount(cnt)}
              className={cn(
                "h-7 px-2 text-xs font-mono font-medium transition-colors whitespace-nowrap cursor-pointer",
                slotCount === cnt
                  ? "bg-white text-zinc-950 font-semibold"
                  : "text-zinc-400 hover:text-white",
              )}
            >
              {cnt}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Canvas aspect ratio"
          className="flex rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden shrink-0"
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

        <div
          role="group"
          aria-label="Grid layout"
          className="flex rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden shrink-0"
        >
          {layoutOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                userPickedLayoutRef.current = true;
                setLayout(opt.id);
              }}
              className={cn(
                "h-7 px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
                layout === opt.id
                  ? "bg-white text-zinc-950 font-semibold"
                  : "text-zinc-400 hover:text-white",
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    ),
    [
      slotCount,
      aspect,
      layout,
      layoutOptions,
      handleChangeSlotCount,
      handleChangeAspect,
    ],
  );

  const handleTriggerMultiLoad = useCallback(() => {
    multiFileInputRef.current?.click();
  }, []);

  const handleOpenCompareExportSettings = useCallback(() => {
    pauseAllVideos();
    setExportResult(null);
    setShowExportModal(true);
  }, [pauseAllVideos]);

  const handleDirectCompareExport = useCallback(() => {
    pauseAllVideos();
    if (
      exportResult &&
      isIosMediaDevice() &&
      canShareMediaBlob(exportResult.result.blob, exportResult.result.filename)
    ) {
      setShowExportModal(true);
      void shareMediaBlob(
        exportResult.result.blob,
        exportResult.result.filename,
        "APEX SPEED RUN Compare",
      ).then((outcome) => {
        if (outcome === "shared") setShowExportModal(false);
      });
      return;
    }
    setShowExportModal(true);
    void handleExport();
  }, [pauseAllVideos, exportResult, handleExport]);

  const compareHeaderConfig = useMemo<VideoLabHeaderConfig>(
    () => ({
      centerContent: layoutSwitcherGroup,
      secondaryAction: {
        label: loadedCount === 0 ? "Load videos" : "Add",
        disabled: isExporting,
        onClick: handleTriggerMultiLoad,
      },
      primaryAction: {
        label: "Export",
        disabled: loadedCount < 2 || isExporting,
        onClick: handleDirectCompareExport,
        onOpenOptions: handleOpenCompareExportSettings,
        optionsAriaLabel: "Export settings",
      },
    }),
    [
      layoutSwitcherGroup,
      loadedCount,
      isExporting,
      handleTriggerMultiLoad,
      handleDirectCompareExport,
      handleOpenCompareExportSettings,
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
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-zinc-950 text-zinc-100 relative">
      {/* Always-mounted backing <video> decoders & file inputs */}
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
          <video
            ref={(el) => {
              videoRefs.current[idx] = el;
            }}
            src={slot.videoUrl || undefined}
            preload="auto"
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
            className={OFFSCREEN_DECODER_VIDEO_CLASS}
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
              setSlots((prev) =>
                prev.map((s, sIdx) =>
                  sIdx === idx
                    ? {
                        ...s,
                        durationSec: dur > 0 ? dur : s.durationSec,
                        width: v.videoWidth || s.width,
                        height: v.videoHeight || s.height,
                      }
                    : s,
                ),
              );
              // Smart initial layout: keep 2 portrait phone runs full-height side-by-side
              if (
                idx === 0 &&
                !userPickedLayoutRef.current &&
                slotCountRef.current === 2 &&
                v.videoHeight > v.videoWidth
              ) {
                setLayout("2-side");
              }
              primeVideoFirstFrame(v, slot.syncSec, dur);
              renderCompositeStage();
            }}
            onLoadedData={() => renderCompositeStage()}
            onCanPlay={() => renderCompositeStage()}
            onSeeked={() => renderCompositeStage()}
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
        </React.Fragment>
      ))}

      <input
        ref={multiFileInputRef}
        type="file"
        multiple
        accept="video/mp4,video/quicktime,video/webm,video/*"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []).slice(0, 4);
          if (files.length > 0) loadBatchFiles(files);
          e.target.value = "";
        }}
      />

      {/* Left: Mobile-only Compact Layout Strip + Maximized Composite Stage + Slim 1f Transport */}
      <div className="flex-1 lg:flex-[3] flex flex-col min-h-0 min-w-0 bg-black lg:border-r border-zinc-800">
        {/* Mobile-only layout strip (hoisted into 44px VideoLabHeader on md+) */}
        <div className="md:hidden pl-[max(0.625rem,env(safe-area-inset-left,0px))] pr-[max(0.625rem,env(safe-area-inset-right,0px))] py-1 border-b border-zinc-800 bg-zinc-950 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {layoutSwitcherGroup}
        </div>

        {/* Flexible Zero-Scroll Composite Canvas Stage */}
        <div
          onWheel={(e) => {
            if (loadedCount === 0) return;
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
            const files = Array.from(e.dataTransfer.files || []).slice(0, 4);
            if (files.length === 0) return;
            if (files.length >= 2) {
              loadBatchFiles(files);
              return;
            }
            const hit = hitTestCellIndex(e.clientX, e.clientY);
            loadFileIntoSlot(hit ? hit.idx : activeSlotIdx, files[0]);
          }}
          className={cn(
            "relative w-full flex-1 min-h-[140px] bg-black p-0.5 sm:p-1.5 flex items-center justify-center overflow-hidden select-none",
            isDraggingEmpty && "ring-2 ring-inset ring-white",
          )}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={() => {
              dragPanStateRef.current = null;
            }}
            className={cn(
              "max-w-full max-h-full w-auto h-auto object-contain rounded-lg border border-zinc-800 touch-none",
              loadedCount === 0
                ? "cursor-pointer"
                : "cursor-grab active:cursor-grabbing",
            )}
          />
        </div>

        {/* Readable DOM Codec Error Alert Banner (never tiny canvas text) */}
        {firstVisibleErrorIdx >= 0 && (
          <div className="px-2.5 py-1.5 border-t border-red-500/30 bg-red-950/50 flex items-center justify-between gap-2 text-xs text-red-200 shrink-0">
            <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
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

        {/* Slim Scrubber + Single-Line Mode, Trim & 1f Transport */}
        <div className="pl-[max(0.625rem,env(safe-area-inset-left,0px))] pr-[max(0.625rem,env(safe-area-inset-right,0px))] sm:px-3.5 pt-1.5 pb-1.5 lg:pb-[max(0.375rem,var(--safe-bottom))] border-t border-zinc-800 bg-zinc-950 flex flex-col gap-1 shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums text-xs text-zinc-300 w-11 shrink-0">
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
                e.currentTarget.setPointerCapture(e.pointerId);
                scrubTimelineFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) scrubTimelineFromClientX(e.clientX);
              }}
              onPointerUp={() => {
                isScrubbingRef.current = false;
              }}
              onPointerCancel={() => {
                isScrubbingRef.current = false;
              }}
              onLostPointerCapture={() => {
                isScrubbingRef.current = false;
              }}
              className="relative flex-1 h-5 flex items-center cursor-pointer touch-none"
            >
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
                    title={`In: ${formatAnnotatorTimer(masterWindow.minRelSec)}`}
                    className="absolute top-1 bottom-1 w-1 rounded-sm bg-zinc-200 -translate-x-1/2 pointer-events-none"
                    style={{ left: `${trimInPct}%` }}
                  />
                  <div
                    title={`Out: ${formatAnnotatorTimer(masterWindow.maxRelSec)}`}
                    className="absolute top-1 bottom-1 w-1 rounded-sm bg-zinc-200 -translate-x-1/2 pointer-events-none"
                    style={{ left: `${trimOutPct}%` }}
                  />
                </>
              )}

              {syncAnchorPct !== null && (
                <div
                  title="0.00 Start Sync"
                  className="absolute top-0.5 bottom-0.5 w-1 rounded-full bg-emerald-400 -translate-x-1/2 pointer-events-none"
                  style={{ left: `${syncAnchorPct}%` }}
                />
              )}
              {finishAnchorPct !== null && (
                <div
                  title="Stop"
                  className="absolute top-0.5 bottom-0.5 w-1 rounded-full bg-red-500 -translate-x-1/2 pointer-events-none"
                  style={{ left: `${finishAnchorPct}%` }}
                />
              )}
              <div
                className="absolute top-0 bottom-0 w-1 rounded-full bg-white shadow -translate-x-1/2 pointer-events-none"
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

          {/* Strictly Single-Line Transport: [Edit A | Race] [In|Out]   [< 1f] [Play] [1f >]   [1x] [Mute] */}
          <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar flex-nowrap">
            <div className="flex items-center gap-1 shrink-0">
              <div className="flex items-center h-10 sm:h-9 rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 shrink-0">
                <button
                  type="button"
                  title="Scrub active run individually (Key R)"
                  onClick={() => {
                    for (let i = 0; i < videoRefs.current.length; i++) {
                      const otherV = videoRefs.current[i];
                      if (otherV && i !== activeSlotIdx && !otherV.paused) {
                        otherV.pause();
                      }
                    }
                    setTransportMode("clip");
                    const v = videoRefs.current[activeSlotIdx];
                    if (v) {
                      clipLocalSecRef.current = v.currentTime;
                      setClipLocalSec(v.currentTime);
                      if (
                        isPlayingRef.current &&
                        v.paused &&
                        activeSlot?.videoUrl
                      ) {
                        safePlayVideo(v, activeSlotIdx, () =>
                          setIsPlaying(false),
                        );
                      }
                    }
                  }}
                  className={cn(
                    "h-full px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
                    transportMode === "clip"
                      ? "bg-white text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white",
                  )}
                >
                  Edit {activeSlotCode}
                </button>

                <button
                  type="button"
                  disabled={loadedCount < 2}
                  title="Lock all runs to 0.00 start touch (Key R)"
                  onClick={() => {
                    setTransportMode("synced");
                    seekMasterRel(0, false);
                  }}
                  className={cn(
                    "h-full px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
                    transportMode === "synced"
                      ? "bg-white text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white",
                  )}
                >
                  Race
                </button>
              </div>

              <div className="flex h-10 sm:h-9 rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden text-xs font-medium shrink-0">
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
                    "px-2 h-full transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35",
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
                    "px-2 h-full border-l border-zinc-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35",
                    trimOutRelSec !== null
                      ? "bg-zinc-800 text-white font-semibold"
                      : "text-zinc-300 hover:text-white",
                  )}
                >
                  Out
                </button>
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

            <div className="flex items-center gap-1 shrink-0">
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
                className="min-w-[42px] h-10 sm:h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
              >
                <ChevronLeft size={14} />
                <span>1f</span>
              </button>

              <button
                type="button"
                disabled={loadedCount === 0}
                onClick={handlePlayPause}
                aria-label={isPlaying ? "Pause" : "Play"}
                title="Play / Pause (Space)"
                className="min-w-[44px] h-10 sm:h-9 px-2.5 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-950 inline-flex items-center justify-center cursor-pointer shrink-0"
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
                className="min-w-[42px] h-10 sm:h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 disabled:opacity-35 disabled:cursor-not-allowed text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
              >
                <span>1f</span>
                <ChevronRight size={14} />
              </button>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPlaybackRate(cycleVideoLabSpeedRate)}
                title="Cycle speed (Key S)"
                className="min-w-[40px] h-10 sm:h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-mono tabular-nums text-zinc-200 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
              >
                {playbackRate}x
              </button>

              <button
                type="button"
                onClick={() => setIsPreviewMuted((m) => !m)}
                aria-label={isPreviewMuted ? "Unmute preview" : "Mute preview"}
                title={isPreviewMuted ? "Unmute preview" : "Mute preview"}
                className="min-w-[38px] h-10 sm:h-9 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                {isPreviewMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right / Bottom: Slim Flattened Inspector (Single-Line Run Tabs + Active Run Controls + HUD Popover) */}
      <aside className="w-full lg:w-[324px] xl:w-[344px] shrink-0 lg:overflow-y-auto pt-2 pb-[max(0.625rem,calc(var(--safe-bottom)+0.375rem))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-3 lg:p-3 lg:pb-[max(0.75rem,calc(var(--safe-bottom)+0.25rem))] flex flex-col gap-2 text-left bg-zinc-950 border-t lg:border-t-0 border-zinc-800">
        {/* Row 1: Compact Single-Line Run Slot Tabs */}
        <div
          className={cn(
            "grid gap-1",
            slotCount === 2
              ? "grid-cols-2"
              : slotCount === 3
                ? "grid-cols-3"
                : "grid-cols-4",
          )}
        >
          {visibleSlots.map((slot, idx) => {
            const isSelected = idx === activeSlotIdx;
            const runDur =
              slot.finishSec !== null && slot.finishSec > slot.syncSec
                ? slot.finishSec - slot.syncSec
                : null;
            const isFastest =
              runDur !== null &&
              masterWindow.fastestRunSec !== null &&
              loadedCount >= 2 &&
              runDur <= masterWindow.fastestRunSec + 0.004;
            return (
              <button
                key={slot.id}
                type="button"
                onClick={() => {
                  if (!slot.videoUrl) {
                    selectSlot(idx);
                    slotFileInputRefs.current[idx]?.click();
                    return;
                  }
                  selectSlot(idx);
                }}
                className={cn(
                  "h-9 px-2 rounded-lg border text-left flex items-center justify-between gap-1 transition-colors cursor-pointer min-w-0",
                  isSelected
                    ? "border-white bg-zinc-900 text-white"
                    : "border-zinc-800 bg-zinc-900/40 text-zinc-300 hover:border-zinc-700",
                )}
              >
                <span className="text-xs font-semibold truncate">
                  {slotCount >= 3 ? SHORT_SLOT_CODES[idx] : slot.label}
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
                          : "text-zinc-400",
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
        </div>

        {/* Row 2: Active Slot Label + Load/Replace + Trash + HUD Popover */}
        {activeSlot && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                aria-label="Run label"
                value={activeSlot.label}
                onChange={(e) =>
                  updateSlot(activeSlotIdx, { label: e.target.value })
                }
                placeholder={SLOT_LABELS[activeSlotIdx]}
                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 text-base font-semibold text-white placeholder:text-zinc-500 focus:border-zinc-500 outline-none"
              />

              <button
                type="button"
                onClick={() => slotFileInputRefs.current[activeSlotIdx]?.click()}
                className="h-9 px-2.5 rounded-lg border border-zinc-700 bg-zinc-900 hover:border-zinc-500 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
              >
                <Upload size={13} />
                <span>{activeSlot.videoUrl ? "Replace" : "Load"}</span>
              </button>

              {activeSlot.videoUrl && (
                <button
                  type="button"
                  aria-label="Remove clip from slot"
                  title="Remove clip"
                  onClick={() => {
                    if (activeSlot.videoUrl) {
                      try {
                        URL.revokeObjectURL(activeSlot.videoUrl);
                      } catch {
                        // Ignore
                      }
                    }
                    hasDecodedSlotRef.current[activeSlotIdx] = false;
                    cellFrameCacheRef.current[activeSlotIdx] = null;
                    setSlotErrors((prev) =>
                      prev.map((err, i) => (i === activeSlotIdx ? null : err)),
                    );
                    setSlots((prev) =>
                      prev.map((s, i) =>
                        i === activeSlotIdx ? createEmptySlot(i) : s,
                      ),
                    );
                  }}
                  className="w-9 h-9 rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-red-400 inline-flex items-center justify-center cursor-pointer shrink-0"
                >
                  <Trash2 size={14} />
                </button>
              )}

              <div ref={hudMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={showHudMenu}
                  aria-label="HUD timer settings"
                  onClick={() => setShowHudMenu((v) => !v)}
                  className={cn(
                    "h-9 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
                    showHudMenu
                      ? "border-white bg-white text-zinc-950 font-semibold"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                  )}
                >
                  HUD
                </button>

                {showHudMenu && (
                  <div className="absolute right-0 bottom-full mb-1.5 lg:bottom-auto lg:top-full lg:mt-1.5 lg:mb-0 w-60 rounded-xl border border-zinc-700 bg-zinc-900 p-2.5 shadow-2xl z-30 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-300">
                        Run timers
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowTimers((v) => !v)}
                        className={cn(
                          "h-7 px-2.5 rounded-md border text-xs font-medium transition-colors cursor-pointer",
                          showTimers
                            ? "border-white bg-white text-zinc-950 font-semibold"
                            : "border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-white",
                        )}
                      >
                        {showTimers ? "On" : "Off"}
                      </button>
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-xs text-zinc-400">
                        <span>Timer size</span>
                        <button
                          type="button"
                          disabled={!showTimers}
                          onClick={() => setHudScale(1)}
                          className="font-mono tabular-nums text-zinc-200 hover:text-white disabled:opacity-35 cursor-pointer"
                        >
                          {hudScale.toFixed(2)}×
                        </button>
                      </div>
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
                        className="w-full accent-white text-base cursor-pointer disabled:opacity-35"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {activeSlot.videoUrl ? (
              <>
                {/* Row 3: Unified 1-Row Start (Green Light) & Stop (Red Light) */}
                <div className="grid grid-cols-2 gap-1.5">
                  {!activeSlotHasStart ? (
                    <button
                      type="button"
                      onClick={handleMarkActiveStart}
                      title="Mark Start at current frame (Key 1)"
                      className="h-10 sm:h-9 px-2.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Timer size={14} />
                      <span>Start</span>
                    </button>
                  ) : (
                    <div className="flex items-stretch h-10 sm:h-9 rounded-lg border border-emerald-500/50 bg-emerald-500/15 overflow-hidden">
                      <button
                        type="button"
                        onClick={handleMarkActiveStart}
                        title="Update Start to current frame (Key 1)"
                        className="px-2 text-emerald-200 hover:bg-emerald-500/20 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                      >
                        Start
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          switchToEditSlotAt(activeSlotIdx, activeSlot.syncSec)
                        }
                        title="Jump to Start frame"
                        className="flex-1 px-1 border-l border-emerald-500/25 font-mono tabular-nums text-xs text-emerald-300 hover:text-white hover:bg-emerald-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                      >
                        {formatAnnotatorTimer(activeSlot.syncSec)}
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
                        className="w-7 border-l border-emerald-500/30 text-emerald-300 hover:text-white hover:bg-emerald-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}

                  {activeSlot.finishSec === null ? (
                    <button
                      type="button"
                      onClick={handleMarkActiveFinish}
                      title="Mark Stop at current frame (Key 2)"
                      className={cn(
                        "h-10 sm:h-9 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer",
                        activeSlotHasStart
                          ? "border-white bg-white text-zinc-950 hover:bg-zinc-200"
                          : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                      )}
                    >
                      <Flag size={14} />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <div className="flex items-stretch h-10 sm:h-9 rounded-lg border border-red-500/50 bg-red-500/15 overflow-hidden">
                      <button
                        type="button"
                        onClick={handleMarkActiveFinish}
                        title="Update Stop to current frame (Key 2)"
                        className="px-2 text-red-200 hover:bg-red-500/20 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                      >
                        Stop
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
                        className="flex-1 px-1 border-l border-red-500/25 font-mono tabular-nums text-xs text-red-300 hover:text-white hover:bg-red-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                      >
                        {formatAnnotatorTimer(activeSlot.finishSec)}
                      </button>
                      <button
                        type="button"
                        aria-label="Clear stop mark"
                        title="Clear stop mark"
                        onClick={() =>
                          updateSlot(activeSlotIdx, { finishSec: null })
                        }
                        className="w-7 border-l border-red-500/30 text-red-300 hover:text-white hover:bg-red-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Row 4: Compact 1-Line Sync Nudge (-1f / +1f) + Zoom / Fit Framing */}
                <div className="flex items-center gap-1.5">
                  <div
                    role="group"
                    aria-label="Nudge start sync by 1 frame"
                    className="flex items-center h-8 rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden shrink-0 text-xs font-mono"
                  >
                    <button
                      type="button"
                      onClick={() => nudgeActiveSyncFrames(-1)}
                      title="Shift Start sync 1 frame earlier"
                      className="px-2 h-full text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
                    >
                      -1f
                    </button>
                    <button
                      type="button"
                      onClick={() => nudgeActiveSyncFrames(1)}
                      title="Shift Start sync 1 frame later"
                      className="px-2 h-full border-l border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
                    >
                      +1f
                    </button>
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
                        zoom: Number(e.target.value),
                      })
                    }
                    className="flex-1 min-w-0 accent-white text-base cursor-pointer"
                  />

                  {activeFitZoom < 0.98 &&
                  Math.abs(activeSlot.zoom - activeFitZoom) > 0.03 ? (
                    <button
                      type="button"
                      onClick={() =>
                        updateSlot(activeSlotIdx, {
                          zoom: activeFitZoom,
                          panX: 0,
                          panY: 0,
                        })
                      }
                      title="Fit entire uncropped video inside cell"
                      className="h-8 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      Fit
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        updateSlot(activeSlotIdx, {
                          zoom: 1,
                          panX: 0,
                          panY: 0,
                        })
                      }
                      title="Reset crop and pan to 1.00× fill"
                      className="h-8 px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 font-mono tabular-nums text-xs text-zinc-200 hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {(Math.abs(activeSlot.panX) > 0.01 ||
                        Math.abs(activeSlot.panY) > 0.01) && (
                        <RotateCcw size={11} />
                      )}
                      <span>{activeSlot.zoom.toFixed(2)}×</span>
                    </button>
                  )}
                </div>
              </>
            ) : (
              sessionClip?.file && (
                <button
                  type="button"
                  onClick={() =>
                    loadFileIntoSlot(activeSlotIdx, sessionClip.file, {
                      label: sessionClip.label || SLOT_LABELS[activeSlotIdx],
                      durationSec: sessionClip.durationSec,
                      width: sessionClip.width,
                      height: sessionClip.height,
                      fps: sessionClip.fps,
                      syncSec: sessionClip.startSec ?? 0,
                      startMarked: sessionClip.startSec !== null,
                      finishSec: sessionClip.stopSec,
                    })
                  }
                  className="h-9 px-3 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center justify-center gap-1.5 truncate cursor-pointer"
                >
                  <span className="truncate">Use {sessionClip.filename}</span>
                </button>
              )
            )}
          </div>
        )}
      </aside>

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
          onChangeQuality={setQuality}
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
            onChange: (val) => setAudioMode(val as CompareAudioMode),
          }}
          toggles={[
            {
              id: "compare-watermark",
              label: "Watermark",
              checked: showWatermark,
              onChange: setShowWatermark,
            },
          ]}
          progress={exportProgress}
          error={exportError}
          result={exportResult}
          onClearResult={() => setExportResult(null)}
          onStartExport={handleExport}
          onCancelExport={() => exportAbortRef.current?.abort()}
          onClose={() => {
            if (!isExporting) setShowExportModal(false);
          }}
        />
      )}
    </div>
  );
}
