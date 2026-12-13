import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Crosshair,
  Download,
  Flag,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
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
  type ExportQualityPreset,
  isWebCodecsMp4Supported,
  type Mp4ExportProgress,
  type Mp4ExportResult,
  probeVideoFile,
  triggerBlobDownload,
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
  type StudioSharedClip,
} from "../../../lib/studio-export";

export interface ASRCompareToolProps {
  initialFiles?: File[] | null;
  onConsumeInitialFiles?: () => void;
  promotedClip?: StudioSharedClip | null;
  onConsumePromotedClip?: () => void;
  sessionClip?: StudioSharedClip | null;
  onSessionClipChange?: (clip: StudioSharedClip | null) => void;
  onPromoteToTimer?: (clip: StudioSharedClip) => void;
  onPromoteToCheckpoints?: (file: File, label?: string) => void;
  onRegisterExportTrigger?: (
    action: { label: string; disabled: boolean; onClick: () => void } | null,
  ) => void;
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

type StudioSpeedRate = 0.25 | 0.5 | 1 | 1.5;

function cycleSpeedRate(curr: StudioSpeedRate): StudioSpeedRate {
  if (curr === 1) return 0.5;
  if (curr === 0.5) return 0.25;
  if (curr === 0.25) return 1.5;
  return 1;
}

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
  onPromoteToTimer,
  onPromoteToCheckpoints,
  onRegisterExportTrigger,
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

  // Canvas layout & framing state (defaults to NO trimming; custom In/Out optional)
  const [aspect, setAspect] = useState<CompareAspectPreset>("9:16");
  const [layout, setLayout] = useState<CompareLayoutId>("2-stack");
  const [trimInRelSec, setTrimInRelSec] = useState<number | null>(null);
  const [trimOutRelSec, setTrimOutRelSec] = useState<number | null>(null);
  const [showTimers, setShowTimers] = useState<boolean>(true);
  const [hudScale, setHudScale] = useState<number>(1);
  const [audioMode, setAudioMode] = useState<CompareAudioMode>("clip-0");
  const [isPreviewMuted, setIsPreviewMuted] = useState<boolean>(false);
  const [quality, setQuality] = useState<ExportQualityPreset>("standard");
  const [mobileOptionsOpen, setMobileOptionsOpen] = useState(false);

  // Transport mode: "synced" (Race) locks all clips around t_rel = 0.00; "clip" (Edit) scrubs activeSlotIdx
  const [transportMode, setTransportMode] = useState<"clip" | "synced">("clip");
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<StudioSpeedRate>(1);
  const [masterRelSec, setMasterRelSec] = useState<number>(0);
  const [clipLocalSec, setClipLocalSec] = useState<number>(0);

  // Export progress
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] =
    useState<Mp4ExportProgress | null>(null);
  const [exportResult, setExportResult] = useState<Mp4ExportResult | null>(
    null,
  );
  const [exportError, setExportError] = useState<string | null>(null);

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

  const handleChangeSlotCount = (nextCount: 2 | 3 | 4) => {
    userPickedLayoutRef.current = true;
    setSlotCount(nextCount);
    if (activeSlotIdx >= nextCount) {
      setActiveSlotIdx(nextCount - 1);
    }
    if (!isLayoutValidForCount(layout, nextCount)) {
      setLayout(getDefaultCompareLayout(nextCount, aspect));
    }
  };

  const handleChangeAspect = (nextAspect: CompareAspectPreset) => {
    userPickedLayoutRef.current = true;
    setAspect(nextAspect);
    setLayout(getDefaultCompareLayout(slotCount, nextAspect));
  };

  const updateSlot = useCallback(
    (index: number, patch: Partial<CompareClipSpec>) => {
      setSlots((prev) =>
        prev.map((slot, i) => (i === index ? { ...slot, ...patch } : slot)),
      );
      setExportResult(null);
    },
    [],
  );

  const pauseAllVideos = useCallback(() => {
    for (const v of videoRefs.current) {
      if (v && !v.paused) v.pause();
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
      if (idx === activeSlotIdxRef.current) return;
      if (transportMode === "clip") {
        pauseAllVideos();
        const nextSlot = slotsRef.current[idx];
        const nextV = videoRefs.current[idx];
        setClipLocalSec(nextV?.currentTime ?? nextSlot?.syncSec ?? 0);
      }
      setActiveSlotIdx(idx);
    },
    [transportMode, pauseAllVideos],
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
      const currentVisibleEmpty = slotsRef.current
        .slice(0, slotCountRef.current)
        .findIndex((s) => !s.videoUrl);

      if (batch.length === 1 && currentVisibleEmpty >= 0) {
        loadFileIntoSlot(currentVisibleEmpty, batch[0]);
        return;
      }

      const neededCount: 2 | 3 | 4 =
        batch.length >= 4
          ? 4
          : batch.length === 3
            ? 3
            : Math.max(2, slotCountRef.current) as 2 | 3 | 4;
      if (neededCount !== slotCountRef.current) {
        setSlotCount(neededCount);
        setLayout(getDefaultCompareLayout(neededCount, aspect));
      }
      batch.forEach((f, idx) => {
        loadFileIntoSlot(idx, f, undefined, idx > 0);
      });
      setActiveSlotIdx(0);
      setClipLocalSec(0);
    },
    [aspect, loadFileIntoSlot],
  );

  // Hydrate multi-file selection from Studio Hub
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

  const buildActiveSharedClip = useCallback((): StudioSharedClip | null => {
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

        const canDrawLiveFrame = Boolean(
          slot.videoUrl &&
            !slotErr &&
            vEl &&
            vEl.readyState >= 2 &&
            !vEl.seeking &&
            vEl.videoWidth > 0 &&
            vEl.videoHeight > 0,
        );

        let cacheCanvas = cellFrameCacheRef.current[i];
        const hasValidCache = Boolean(
          slot.videoUrl &&
            !slotErr &&
            hasDecodedSlotRef.current[i] &&
            cacheCanvas &&
            cacheCanvas.width > 0 &&
            cacheCanvas.height > 0,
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

  // Keep <video> mute & playbackRate states synced
  useEffect(() => {
    for (let i = 0; i < 4; i++) {
      const v = videoRefs.current[i];
      if (!v) continue;
      v.playbackRate = playbackRate;
      if (isPreviewMuted || audioMode === "mute") {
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
    playbackRate,
    transportMode,
    activeSlotIdx,
    audioMode,
    isPreviewMuted,
    slotCount,
    slots,
  ]);

  const seekMasterRel = useCallback(
    (targetRel: number, pause = true) => {
      if (pause) pauseAllVideos();
      const clampedRel = Math.max(
        fullMasterWindow.minRelSec,
        Math.min(fullMasterWindow.maxRelSec, targetRel),
      );
      masterRelSecRef.current = clampedRel;
      setMasterRelSec(clampedRel);

      for (let i = 0; i < slotCount; i++) {
        const slot = slotsRef.current[i];
        const v = videoRefs.current[i];
        const dur = getEffectiveDuration(slot, v);
        if (!slot?.videoUrl || !v || dur <= 0) continue;
        const targetClipT = mapRelTimeToClipTime(
          { syncSec: slot.syncSec, durationSec: dur },
          clampedRel,
        );
        safeSeekVideo(v, i, targetClipT, dur);
      }
      renderCompositeStage(clampedRel);
    },
    [fullMasterWindow, pauseAllVideos, slotCount, safeSeekVideo, renderCompositeStage],
  );

  const seekActiveClipLocal = useCallback(
    (targetLocalSec: number, pause = true) => {
      if (pause) pauseAllVideos();
      const idx = activeSlotIdxRef.current;
      const v = videoRefs.current[idx];
      const slot = slotsRef.current[idx];
      if (!v || !slot?.videoUrl) return;
      const maxDur = getEffectiveDuration(slot, v);
      const clamped = Math.max(0, Math.min(maxDur, targetLocalSec));
      safeSeekVideo(v, idx, clamped, maxDur);
      clipLocalSecRef.current = clamped;
      setClipLocalSec(clamped);
      renderCompositeStage();
    },
    [pauseAllVideos, safeSeekVideo, renderCompositeStage],
  );

  // Hardware-clock-anchored 60fps loop for Edit ("clip") and Race ("synced") modes
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    let virtualRel = masterRelSecRef.current;

    const tick = (now: number) => {
      const dt = Math.min(0.08, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      if (transportMode === "clip") {
        const idx = activeSlotIdxRef.current;
        const v = videoRefs.current[idx];
        if (!v || (v.paused && !playInFlightRef.current[idx]) || v.ended) {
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

      if (virtualRel >= win.maxRelSec) {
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
  }, [isPlaying, transportMode, renderCompositeStage, safeSeekVideo, safePlayVideo]);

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
      playbackStartMsRef.current = performance.now();
      setIsPlaying(true);
      safePlayVideo(v, idx, () => setIsPlaying(false));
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

      if (desired >= -0.01 && desired < dur - 0.03) {
        safePlayVideo(v, i);
      } else if (desired < -0.01 && v.paused) {
        // Unlock gesture playback permission on mobile for pre-roll streams
        const prevMuted = v.muted;
        v.muted = true;
        const unlock = v.play();
        if (unlock) {
          void unlock
            .then(() => {
              if (masterRelSecRef.current + slot.syncSec < -0.01) {
                v.pause();
              }
              v.muted = prevMuted;
            })
            .catch(() => {
              v.muted = prevMuted;
            });
        } else {
          v.muted = prevMuted;
        }
      }
    }
    setIsPlaying(true);
  }, [isPlaying, pauseAllVideos, transportMode, safeSeekVideo, safePlayVideo]);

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

  // Press-and-hold 1f stepping with smooth long-hold acceleration
  const holdTimeoutRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);
  const holdStartedAtRef = useRef<number>(0);
  const pointerSteppedRef = useRef(false);
  const stepFramesRef = useRef(stepFrames);
  stepFramesRef.current = stepFrames;

  const stopHoldStep = useCallback(() => {
    if (holdTimeoutRef.current !== null) {
      window.clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  useEffect(() => stopHoldStep, [stopHoldStep]);

  const startHoldStep = useCallback(
    (dir: -1 | 1, e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      pointerSteppedRef.current = true;
      stopHoldStep();
      holdStartedAtRef.current = performance.now();
      stepFramesRef.current(dir);
      holdTimeoutRef.current = window.setTimeout(() => {
        holdIntervalRef.current = window.setInterval(() => {
          const heldMs = performance.now() - holdStartedAtRef.current;
          const mult = heldMs > 1200 ? 3 : 1;
          stepFramesRef.current(dir * mult);
        }, 55);
      }, 260);
    },
    [stopHoldStep],
  );

  const switchToEditSlotAt = useCallback(
    (slotIdx: number, targetSec: number) => {
      pauseAllVideos();
      setActiveSlotIdx(slotIdx);
      setTransportMode("clip");
      const v = videoRefs.current[slotIdx];
      const slot = slotsRef.current[slotIdx];
      if (v && slot?.videoUrl) {
        const dur = getEffectiveDuration(slot, v);
        const clamped = Math.max(0, Math.min(dur, targetSec));
        safeSeekVideo(v, slotIdx, clamped, dur);
        clipLocalSecRef.current = clamped;
        setClipLocalSec(clamped);
      }
    },
    [pauseAllVideos, safeSeekVideo],
  );

  const handleMarkActiveStart = useCallback(() => {
    const idx = activeSlotIdxRef.current;
    const slot = slotsRef.current[idx];
    const v = videoRefs.current[idx];
    if (!slot?.videoUrl || !v) return;
    if (transportMode !== "clip") {
      switchToEditSlotAt(idx, v.currentTime);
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
      switchToEditSlotAt(idx, v.currentTime);
    }
    const t = v.currentTime;
    if (t > slot.syncSec + 0.005) {
      updateSlot(idx, { startMarked: true, finishSec: t });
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
      pauseAllVideos();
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

      if (transportMode === "synced") {
        const targetClipT = Math.max(
          0,
          Math.min(Math.max(0, dur - 0.01), nextSync + masterRelSecRef.current),
        );
        safeSeekVideo(v, idx, targetClipT, dur);
        renderCompositeStage(masterRelSecRef.current);
      } else {
        safeSeekVideo(v, idx, nextSync, dur);
        clipLocalSecRef.current = nextSync;
        setClipLocalSec(nextSync);
        renderCompositeStage();
      }
    },
    [
      pauseAllVideos,
      updateSlot,
      transportMode,
      safeSeekVideo,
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
      pauseAllVideos();
      setTransportMode("clip");
      const v = videoRefs.current[activeSlotIdxRef.current];
      if (v) {
        clipLocalSecRef.current = v.currentTime;
        setClipLocalSec(v.currentTime);
      }
    } else if (loadedCount >= 2) {
      setTransportMode("synced");
      seekMasterRel(0, true);
    }
  }, [transportMode, pauseAllVideos, loadedCount, seekMasterRel]);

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
    return Math.max(0.45, Math.min(1, Number((containScale / coverScale).toFixed(2))));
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
        setPlaybackRate(cycleSpeedRate);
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
        hudScale,
        audioMode,
        maxDimension: quality === "master" ? 3840 : 1920,
        quality,
        fps: masterFps,
        titleSlug,
        signal: abort.signal,
        onProgress: setExportProgress,
      });
      setExportResult(res);
      triggerBlobDownload(res.blob, res.filename);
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
    hudScale,
    audioMode,
    quality,
    masterFps,
  ]);

  useEffect(() => {
    if (!onRegisterExportTrigger) return;
    if (loadedCount === 0) {
      onRegisterExportTrigger(null);
      return;
    }
    onRegisterExportTrigger({
      label: isExporting ? "Exporting..." : "Export",
      disabled: loadedCount < 2 || isExporting,
      onClick: () => {
        void handleExport();
      },
    });
    return () => onRegisterExportTrigger(null);
  }, [onRegisterExportTrigger, loadedCount, isExporting, handleExport]);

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
      if (dur > 0) seekActiveClipLocal(pct * dur, true);
    } else if (fullMasterWindow.totalDurationSec > 0) {
      const targetRel =
        fullMasterWindow.minRelSec + pct * fullMasterWindow.totalDurationSec;
      seekMasterRel(targetRel, true);
    }
  };

  const layoutOptions = getCompareLayoutsForCount(slotCount);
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
  const activeRunSplit =
    activeSlot &&
    activeSlot.finishSec !== null &&
    activeSlot.finishSec > activeSlot.syncSec
      ? activeSlot.finishSec - activeSlot.syncSec
      : null;

  const firstVisibleErrorIdx = visibleSlots.findIndex((_, i) =>
    Boolean(slotErrors[i]),
  );

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 bg-zinc-950 text-zinc-100 lg:overflow-hidden relative">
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
            controls={false}
            className="fixed -left-[9999px] top-0 w-16 h-16 opacity-[0.01] pointer-events-none"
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

      {loadedCount === 0 ? (
        /* Clean Unified Empty-State Arrival Card (matching Stopwatch & Checkpoints) */
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingEmpty(true);
          }}
          onDragLeave={() => setIsDraggingEmpty(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingEmpty(false);
            const files = Array.from(e.dataTransfer.files || []).slice(0, 4);
            if (files.length > 0) loadBatchFiles(files);
          }}
          className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8 bg-zinc-950 text-zinc-100"
        >
          <div
            className={cn(
              "w-full max-w-xl rounded-2xl border border-dashed p-5 sm:p-9 bg-zinc-900/40 flex flex-col items-start gap-5 text-left transition-colors",
              isDraggingEmpty
                ? "border-white bg-zinc-900"
                : "border-zinc-800 hover:border-zinc-700",
            )}
          >
            <div className="w-10 h-10 rounded-xl border border-zinc-800 bg-zinc-950 flex items-center justify-center text-white">
              <Columns2 size={19} />
            </div>

            <div className="space-y-1.5">
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
                Compare
              </h1>
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                Select 2 to 4 runs to sync start touches at 0.00 across stacked,
                split, or 2×2 layouts.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full">
              <button
                type="button"
                onClick={() => multiFileInputRef.current?.click()}
                className="min-h-[44px] px-5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload size={16} />
                <span>Load videos</span>
              </button>

              {sessionClip?.file && (
                <button
                  type="button"
                  onClick={() =>
                    loadFileIntoSlot(0, sessionClip.file, {
                      label: sessionClip.label || "Run A",
                      durationSec: sessionClip.durationSec,
                      width: sessionClip.width,
                      height: sessionClip.height,
                      fps: sessionClip.fps,
                      syncSec: sessionClip.startSec ?? 0,
                      startMarked: sessionClip.startSec !== null,
                      finishSec: sessionClip.stopSec,
                    })
                  }
                  className="min-h-[44px] px-4 rounded-xl border border-zinc-800 bg-zinc-950 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-2 transition-colors truncate max-w-full cursor-pointer"
                >
                  <span className="truncate">Use {sessionClip.filename}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Left: Single-Line Top Layout Rail + Composite Stage + Single-Line 1f Transport */}
          <div className="flex-[3] flex flex-col min-h-0 min-w-0 bg-black lg:border-r border-zinc-800">
            {/* Strictly 1-Line Horizontal Layout Bar */}
            <div className="px-3 sm:px-4 py-1.5 border-b border-zinc-800 bg-zinc-950 flex items-center justify-between gap-1.5 overflow-x-auto no-scrollbar shrink-0">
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
                        "min-h-[36px] px-2.5 text-xs font-mono font-medium transition-colors whitespace-nowrap cursor-pointer",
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
                        "min-h-[36px] px-2.5 text-xs font-mono font-medium transition-colors whitespace-nowrap cursor-pointer",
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
                        "min-h-[36px] px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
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

              <button
                type="button"
                onClick={() => multiFileInputRef.current?.click()}
                className="min-h-[36px] px-2.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload size={13} />
                <span>Add</span>
              </button>
            </div>

            {/* Composite Canvas Stage (38dvh mobile parity with Stopwatch & Checkpoints) */}
            <div
              onWheel={(e) => {
                if (loadedCount === 0) return;
                if (Math.abs(e.deltaY) > 2) {
                  e.preventDefault();
                  stepFrames(e.deltaY > 0 ? 1 : -1);
                }
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const files = Array.from(e.dataTransfer.files || []);
                if (files.length === 0) return;
                if (files.length >= 2) {
                  loadBatchFiles(files);
                  return;
                }
                const hit = hitTestCellIndex(e.clientX, e.clientY);
                loadFileIntoSlot(hit ? hit.idx : activeSlotIdx, files[0]);
              }}
              className="relative w-full h-[38dvh] sm:h-[48dvh] lg:h-auto lg:flex-1 min-h-0 bg-black p-1.5 sm:p-3 flex items-center justify-center overflow-hidden select-none"
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={() => {
                  dragPanStateRef.current = null;
                }}
                className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg border border-zinc-800 cursor-grab active:cursor-grabbing touch-none"
              />
            </div>

            {/* Readable DOM Codec Error Alert Banner (never tiny canvas text) */}
            {firstVisibleErrorIdx >= 0 && (
              <div className="px-3 py-2 border-t border-red-500/30 bg-red-950/50 flex items-center justify-between gap-2 text-xs text-red-200 shrink-0">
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

            {/* Compact Scrubber + Strictly Single-Line Mode & 1f Transport */}
            <div className="px-3 sm:px-4 py-2 border-t border-zinc-800 bg-zinc-950 flex flex-col gap-1.5 shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="font-mono tabular-nums text-xs text-zinc-300 w-12 shrink-0">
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
                    e.currentTarget.setPointerCapture(e.pointerId);
                    scrubTimelineFromClientX(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (e.buttons === 1) scrubTimelineFromClientX(e.clientX);
                  }}
                  className="relative flex-1 h-8 flex items-center cursor-pointer touch-none"
                >
                  <div className="relative w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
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
                        className="absolute top-1.5 bottom-1.5 w-1 rounded-sm bg-zinc-200 -translate-x-1/2 pointer-events-none"
                        style={{ left: `${trimInPct}%` }}
                      />
                      <div
                        title={`Out: ${formatAnnotatorTimer(masterWindow.maxRelSec)}`}
                        className="absolute top-1.5 bottom-1.5 w-1 rounded-sm bg-zinc-200 -translate-x-1/2 pointer-events-none"
                        style={{ left: `${trimOutPct}%` }}
                      />
                    </>
                  )}

                  {syncAnchorPct !== null && (
                    <div
                      title="0.00 Start Sync"
                      className="absolute top-1 bottom-1 w-1 rounded-full bg-emerald-400 -translate-x-1/2 pointer-events-none"
                      style={{ left: `${syncAnchorPct}%` }}
                    />
                  )}
                  {finishAnchorPct !== null && (
                    <div
                      title="Stop"
                      className="absolute top-1 bottom-1 w-1 rounded-full bg-red-500 -translate-x-1/2 pointer-events-none"
                      style={{ left: `${finishAnchorPct}%` }}
                    />
                  )}
                  <div
                    className="absolute top-0.5 bottom-0.5 w-1 rounded-full bg-white shadow -translate-x-1/2 pointer-events-none"
                    style={{ left: `${playheadPct}%` }}
                  />
                </div>

                {transportMode === "synced" ? (
                  <button
                    type="button"
                    onClick={() => seekMasterRel(0, true)}
                    title="Jump to 0.00 start touch"
                    className="font-mono tabular-nums text-xs text-emerald-400 hover:text-white shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    @0.00
                  </button>
                ) : (
                  <span className="font-mono tabular-nums text-xs text-zinc-500 w-11 text-right shrink-0">
                    {formatAnnotatorTimer(activeDuration)}
                  </span>
                )}
              </div>

              {/* Strictly Single-Line Transport: [Edit A | Race]  [< 1f] [Play] [1f >]  [1x] [Mute] [Options] */}
              <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar flex-nowrap">
                <div className="flex items-center rounded-xl border border-zinc-800 bg-zinc-900 p-0.5 shrink-0">
                  <button
                    type="button"
                    title="Scrub active run individually (Key R)"
                    onClick={() => {
                      pauseAllVideos();
                      setTransportMode("clip");
                      const v = videoRefs.current[activeSlotIdx];
                      if (v) {
                        clipLocalSecRef.current = v.currentTime;
                        setClipLocalSec(v.currentTime);
                      }
                    }}
                    className={cn(
                      "min-h-[40px] px-2 sm:px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer",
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
                      seekMasterRel(0, true);
                    }}
                    className={cn(
                      "min-h-[40px] px-2 sm:px-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
                      transportMode === "synced"
                        ? "bg-white text-zinc-950 font-semibold"
                        : "text-zinc-400 hover:text-white",
                    )}
                  >
                    Race
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-label="Back 1 frame"
                    title="Back 1 frame — hold to scrub (Left arrow)"
                    onPointerDown={(e) => startHoldStep(-1, e)}
                    onPointerUp={stopHoldStep}
                    onPointerLeave={stopHoldStep}
                    onPointerCancel={stopHoldStep}
                    onClick={() => {
                      if (pointerSteppedRef.current) {
                        pointerSteppedRef.current = false;
                        return;
                      }
                      stepFrames(-1);
                    }}
                    className="min-w-[44px] min-h-[44px] px-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
                  >
                    <ChevronLeft size={14} />
                    <span>1f</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePlayPause}
                    aria-label={isPlaying ? "Pause" : "Play"}
                    title="Play / Pause (Space)"
                    className="min-w-[46px] min-h-[44px] px-3 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 inline-flex items-center justify-center cursor-pointer shrink-0"
                  >
                    {isPlaying ? <Pause size={16} /> : <Play size={16} />}
                  </button>

                  <button
                    type="button"
                    aria-label="Forward 1 frame"
                    title="Forward 1 frame — hold to scrub (Right arrow)"
                    onPointerDown={(e) => startHoldStep(1, e)}
                    onPointerUp={stopHoldStep}
                    onPointerLeave={stopHoldStep}
                    onPointerCancel={stopHoldStep}
                    onClick={() => {
                      if (pointerSteppedRef.current) {
                        pointerSteppedRef.current = false;
                        return;
                      }
                      stepFrames(1);
                    }}
                    className="min-w-[44px] min-h-[44px] px-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
                  >
                    <span>1f</span>
                    <ChevronRight size={14} />
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPlaybackRate(cycleSpeedRate)}
                    title="Cycle speed (Key S)"
                    className="min-w-[42px] min-h-[44px] px-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-mono tabular-nums text-zinc-200 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {playbackRate}x
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsPreviewMuted((m) => !m)}
                    aria-label={
                      isPreviewMuted ? "Unmute preview" : "Mute preview"
                    }
                    title={isPreviewMuted ? "Unmute preview" : "Mute preview"}
                    className="min-w-[42px] min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white inline-flex items-center justify-center cursor-pointer shrink-0"
                  >
                    {isPreviewMuted ? (
                      <VolumeX size={15} />
                    ) : (
                      <Volume2 size={15} />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setMobileOptionsOpen((v) => !v)}
                    aria-expanded={mobileOptionsOpen}
                    aria-label="Toggle options"
                    className={cn(
                      "lg:hidden min-w-[42px] min-h-[44px] rounded-xl border inline-flex items-center justify-center cursor-pointer transition-colors shrink-0",
                      mobileOptionsOpen
                        ? "border-white bg-white text-zinc-950"
                        : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white",
                    )}
                  >
                    <SlidersHorizontal size={15} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Right / Bottom: 1-Row Run Slot Tabs, Unified Start/Stop + Live Sync Nudge Card & Export */}
          <aside className="w-full lg:w-[390px] xl:w-[420px] shrink-0 lg:overflow-y-auto p-3 sm:p-4 flex flex-col gap-3 text-left bg-zinc-950">
            {/* 1-Row Run Slot Tabs */}
            <div
              className={cn(
                "grid gap-1.5",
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
                      "min-h-[44px] px-2.5 py-1.5 rounded-xl border text-left flex flex-col justify-center transition-colors cursor-pointer min-w-0",
                      isSelected
                        ? "border-white bg-zinc-900 text-white"
                        : "border-zinc-800 bg-zinc-900/40 text-zinc-300 hover:border-zinc-700",
                    )}
                  >
                    <span className="text-xs font-semibold truncate w-full">
                      {slotCount === 4 ? SHORT_SLOT_CODES[idx] : slot.label}
                    </span>
                    <span
                      className={cn(
                        "font-mono tabular-nums text-[11px] truncate w-full",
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
                        ? "+ Load"
                        : runDur !== null
                          ? formatAnnotatorTimer(runDur)
                          : `@${formatAnnotatorTimer(slot.syncSec)}`}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Active Slot Sync & Framing Card (100% unified with Stopwatch Start/Stop controls) */}
            {activeSlot && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 flex flex-col gap-2.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    aria-label="Run label"
                    value={activeSlot.label}
                    onChange={(e) =>
                      updateSlot(activeSlotIdx, { label: e.target.value })
                    }
                    placeholder={SLOT_LABELS[activeSlotIdx]}
                    className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-zinc-800 bg-zinc-950 text-base font-semibold text-white placeholder:text-zinc-500 focus:border-zinc-500 outline-none"
                  />

                  {activeRunSplit !== null && (
                    <span className="font-mono tabular-nums text-xs font-semibold text-zinc-200 px-2 shrink-0">
                      {formatAnnotatorTimer(activeRunSplit)}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      slotFileInputRefs.current[activeSlotIdx]?.click()
                    }
                    className="min-h-[40px] px-3 rounded-xl border border-zinc-700 bg-zinc-950 hover:border-zinc-500 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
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
                          prev.map((err, i) =>
                            i === activeSlotIdx ? null : err,
                          ),
                        );
                        setSlots((prev) =>
                          prev.map((s, i) =>
                            i === activeSlotIdx ? createEmptySlot(i) : s,
                          ),
                        );
                      }}
                      className="min-w-[40px] min-h-[40px] rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-red-400 inline-flex items-center justify-center cursor-pointer shrink-0"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>

                {activeSlot.videoUrl ? (
                  <>
                    {/* Unified 1-Row Start (Green Light) & Stop (Red Light) — update, @jump, and clear */}
                    <div className="grid grid-cols-2 gap-2">
                      {!activeSlotHasStart ? (
                        <button
                          type="button"
                          onClick={handleMarkActiveStart}
                          className="min-h-[44px] px-3 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Timer size={14} />
                          <span>1 · Start</span>
                        </button>
                      ) : (
                        <div className="flex items-stretch min-h-[44px] rounded-xl border border-emerald-500/50 bg-emerald-500/15 overflow-hidden">
                          <button
                            type="button"
                            onClick={handleMarkActiveStart}
                            title="Update Start to current frame (1)"
                            className="px-2 text-emerald-200 hover:bg-emerald-500/20 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                          >
                            Start
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              switchToEditSlotAt(
                                activeSlotIdx,
                                activeSlot.syncSec,
                              )
                            }
                            title="Jump to Start frame"
                            className="flex-1 px-1.5 border-l border-emerald-500/25 font-mono tabular-nums text-xs text-emerald-300 hover:text-white hover:bg-emerald-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                          >
                            @{formatAnnotatorTimer(activeSlot.syncSec)}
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
                            className="w-8 border-l border-emerald-500/30 text-emerald-300 hover:text-white hover:bg-emerald-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      )}

                      {activeSlot.finishSec === null ? (
                        <button
                          type="button"
                          onClick={handleMarkActiveFinish}
                          className={cn(
                            "min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer",
                            activeSlotHasStart
                              ? "border-white bg-white text-zinc-950 hover:bg-zinc-200"
                              : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:text-white hover:border-zinc-600",
                          )}
                        >
                          <Flag size={14} />
                          <span>2 · Stop</span>
                        </button>
                      ) : (
                        <div className="flex items-stretch min-h-[44px] rounded-xl border border-red-500/50 bg-red-500/15 overflow-hidden">
                          <button
                            type="button"
                            onClick={handleMarkActiveFinish}
                            title="Update Stop to current frame (2)"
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
                            className="flex-1 px-1.5 border-l border-red-500/25 font-mono tabular-nums text-xs text-red-300 hover:text-white hover:bg-red-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                          >
                            @{formatAnnotatorTimer(activeSlot.finishSec)}
                          </button>
                          <button
                            type="button"
                            aria-label="Clear stop mark"
                            title="Clear stop mark"
                            onClick={() =>
                              updateSlot(activeSlotIdx, { finishSec: null })
                            }
                            className="w-8 border-l border-red-500/30 text-red-300 hover:text-white hover:bg-red-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 1-Line Live Sync Nudge (-1f / +1f) + Zoom / Fit Framing */}
                    <div className="flex items-center gap-2 pt-1 border-t border-zinc-800/80">
                      <div
                        role="group"
                        aria-label="Nudge start sync by 1 frame"
                        className="flex items-center h-9 rounded-xl border border-zinc-800 bg-zinc-950 overflow-hidden shrink-0 text-xs font-mono"
                      >
                        <button
                          type="button"
                          onClick={() => nudgeActiveSyncFrames(-1)}
                          title="Shift Start sync 1 frame earlier"
                          className="px-2 h-full text-zinc-300 hover:text-white hover:bg-zinc-900 cursor-pointer whitespace-nowrap"
                        >
                          -1f
                        </button>
                        <button
                          type="button"
                          onClick={() => nudgeActiveSyncFrames(1)}
                          title="Shift Start sync 1 frame later"
                          className="px-2 h-full border-l border-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-900 cursor-pointer whitespace-nowrap"
                        >
                          +1f
                        </button>
                      </div>

                      <input
                        type="range"
                        aria-label="Zoom clip"
                        min={0.5}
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
                          className="h-9 px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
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
                          className="h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-zinc-600 font-mono tabular-nums text-xs text-zinc-200 hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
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
                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-zinc-400 leading-snug">
                      Tap cell or Load to add {activeSlot.label}.
                    </p>
                    {sessionClip?.file && (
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
                        className="min-h-[40px] px-3 rounded-xl border border-zinc-800 bg-zinc-950 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center justify-center gap-1.5 truncate cursor-pointer"
                      >
                        <span className="truncate">
                          Use {sessionClip.filename}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Concise Primary Export CTA */}
            <div className="space-y-2">
              {isExporting && exportProgress ? (
                <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white truncate">
                      {exportProgress.detail}
                    </span>
                    <span className="font-mono tabular-nums text-zinc-400">
                      {exportProgress.percent}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-white transition-all"
                      style={{ width: `${exportProgress.percent}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => exportAbortRef.current?.abort()}
                    className="w-full min-h-[36px] rounded-lg border border-zinc-700 text-xs text-zinc-300 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={loadedCount < 2}
                  onClick={() => {
                    void handleExport();
                  }}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download size={15} />
                  <span>Export</span>
                </button>
              )}

              {exportError && (
                <p className="text-xs text-red-400 leading-relaxed">
                  {exportError}
                </p>
              )}

              {exportResult && !isExporting && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 flex items-center justify-between gap-2 text-xs text-emerald-200">
                  <span className="truncate font-mono tabular-nums">
                    {exportResult.width}×{exportResult.height} ·{" "}
                    {exportResult.durationSec.toFixed(2)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      triggerBlobDownload(
                        exportResult.blob,
                        exportResult.filename,
                      )
                    }
                    className="px-2.5 min-h-[32px] rounded-lg bg-white text-zinc-950 font-semibold cursor-pointer shrink-0"
                  >
                    Download
                  </button>
                </div>
              )}
            </div>

            {/* Mobile 1-Line Options Disclosure */}
            <button
              type="button"
              onClick={() => setMobileOptionsOpen((v) => !v)}
              aria-expanded={mobileOptionsOpen}
              className="lg:hidden min-h-[40px] px-3 rounded-xl border border-zinc-800 bg-zinc-900/50 text-xs text-zinc-300 flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="truncate">
                Options · {isTrimmed ? "Trimmed" : "Full"} ·{" "}
                {showTimers ? "Timers" : "No timers"} ·{" "}
                {quality === "master" ? "4K" : "1080p"}
              </span>
              <ChevronDown
                size={14}
                className={cn(
                  "shrink-0 text-zinc-400 transition-transform",
                  mobileOptionsOpen && "rotate-180",
                )}
              />
            </button>

            {/* Compact Global Comparison Options (Collapsible on mobile, always open on desktop) */}
            <div
              className={cn(
                "flex-col gap-2.5 pt-1 lg:pt-2 lg:border-t lg:border-zinc-900",
                mobileOptionsOpen ? "flex" : "hidden lg:flex",
              )}
            >
              {/* 1-Line Audio Select (16px zoom-safe) + Quality */}
              <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
                <div className="space-y-1">
                  <label
                    htmlFor="compare-audio-select"
                    className="text-xs font-medium text-zinc-400 block"
                  >
                    Audio
                  </label>
                  <select
                    id="compare-audio-select"
                    value={audioMode}
                    onChange={(e) =>
                      setAudioMode(e.target.value as CompareAudioMode)
                    }
                    className="w-full h-10 px-2.5 rounded-xl border border-zinc-800 bg-zinc-900 text-base text-white outline-none focus:border-zinc-500 cursor-pointer"
                  >
                    {visibleSlots.map((slot, idx) => (
                      <option key={slot.id} value={`clip-${idx}`}>
                        {slot.label}
                      </option>
                    ))}
                    <option value="mix">Mix all</option>
                    <option value="mute">Mute</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-medium text-zinc-400 block">
                    Quality
                  </span>
                  <div className="flex h-10 rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setQuality("standard")}
                      className={cn(
                        "px-3 h-full text-xs transition-colors whitespace-nowrap cursor-pointer",
                        quality === "standard"
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      1080p
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuality("master")}
                      className={cn(
                        "px-3 h-full text-xs transition-colors whitespace-nowrap cursor-pointer",
                        quality === "master"
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      4K
                    </button>
                  </div>
                </div>
              </div>

              {/* 1-Line Custom Trim [In | Out] + Run Timers Toggle */}
              <div className="flex items-center gap-2">
                <div className="flex-1 flex h-9 rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden text-xs font-medium">
                  <button
                    type="button"
                    disabled={loadedCount === 0}
                    onClick={handleSetTrimIn}
                    title="Set trim start at current frame (Key I)"
                    className={cn(
                      "flex-1 h-full transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35",
                      trimInRelSec !== null
                        ? "bg-zinc-800 text-white font-semibold"
                        : "text-zinc-300 hover:text-white",
                    )}
                  >
                    {trimInRelSec !== null
                      ? `In ${trimInRelSec < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(trimInRelSec))}`
                      : "In"}
                  </button>
                  <button
                    type="button"
                    disabled={loadedCount === 0}
                    onClick={handleSetTrimOut}
                    title="Set trim end at current frame (Key O)"
                    className={cn(
                      "flex-1 h-full border-l border-zinc-800 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35",
                      trimOutRelSec !== null
                        ? "bg-zinc-800 text-white font-semibold"
                        : "text-zinc-300 hover:text-white",
                    )}
                  >
                    {trimOutRelSec !== null
                      ? `Out ${trimOutRelSec < -0.004 ? "-" : ""}${formatAnnotatorTimer(Math.abs(trimOutRelSec))}`
                      : "Out"}
                  </button>
                  {isTrimmed && (
                    <button
                      type="button"
                      onClick={handleResetTrim}
                      title="Clear custom trim"
                      aria-label="Reset trim"
                      className="px-2.5 h-full border-l border-zinc-800 text-zinc-400 hover:text-white inline-flex items-center justify-center cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowTimers((v) => !v)}
                  className={cn(
                    "h-9 px-3 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer shrink-0",
                    showTimers
                      ? "border-zinc-700 bg-zinc-900 text-white"
                      : "border-zinc-800 bg-zinc-950 text-zinc-500",
                  )}
                >
                  {showTimers ? "Timers" : "No timers"}
                </button>
              </div>

              {/* Seamless Per-Cell HUD & Timer Size Slider */}
              <div className="flex items-center gap-2">
                <span className="text-xs text-zinc-400 shrink-0">
                  Timer size
                </span>
                <input
                  type="range"
                  aria-label="Timer size"
                  min={0.65}
                  max={1.85}
                  step={0.05}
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
                  className="flex-1 min-w-0 accent-white text-base cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => setHudScale(1)}
                  title="Reset timer size to 1.00×"
                  className="h-8 px-2 rounded-lg border border-zinc-800 bg-zinc-950 hover:border-zinc-600 font-mono tabular-nums text-xs text-zinc-200 hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
                >
                  {hudScale.toFixed(2)}×
                </button>
              </div>

              {/* Quick Cross-Tool Handoff of Active Slot Clip */}
              {activeSlot?.file &&
                (onPromoteToTimer || onPromoteToCheckpoints) && (
                  <div className="pt-1.5 border-t border-zinc-900 grid grid-cols-2 gap-1.5">
                    {onPromoteToTimer && (
                      <button
                        type="button"
                        onClick={() => {
                          const clip = buildActiveSharedClip();
                          if (clip) onPromoteToTimer(clip);
                        }}
                        className="min-h-[38px] px-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Timer size={13} />
                        <span>Stopwatch {activeSlotCode}</span>
                      </button>
                    )}
                    {onPromoteToCheckpoints && (
                      <button
                        type="button"
                        onClick={() => {
                          if (activeSlot.file) {
                            onPromoteToCheckpoints(
                              activeSlot.file,
                              activeSlot.label,
                            );
                          }
                        }}
                        className="min-h-[38px] px-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Crosshair size={13} />
                        <span>Checkpoints {activeSlotCode}</span>
                      </button>
                    )}
                  </div>
                )}
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
