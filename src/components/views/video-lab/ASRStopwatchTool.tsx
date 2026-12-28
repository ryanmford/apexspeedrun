import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  Pause,
  Play,
  Settings,
  Timer,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { cn } from "../../../lib/asr-utils";
import {
  formatAnnotatorTimer,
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
  computeStopwatchClock,
  exportStopwatchMp4,
  renderStopwatchHudToCanvas,
  resolveNearestStopwatchHudPosition,
  resolveStopwatchCustomTrimWindow,
  type StopwatchHudBox,
  type StopwatchHudPosition,
  type VideoLabSharedClip,
} from "../../../lib/video-lab-export";
import {
  type VideoLabSpeedRate,
  VIDEO_LAB_EXPORT_PREFS_KEY,
  acquireVideoExportWakeLock,
  computeDualGearScrubDeltaSec,
  computePreviewCanvasDimensions,
  cycleVideoLabSpeedRate,
  hibernateHtmlVideoDecoders,
  isConstrainedMobileVideoDevice,
  isVideoHibernationRestoring,
  loadVideoLabExportPrefs,
  primeVideoFirstFrame,
  renderVideoLabAttributionWatermark,
  resolveDisplayVideoDimensions,
  resolveStopwatchEffectiveExportTrim,
  saveVideoLabExportPrefs,
  snapTimelineTimeToDetents,
  subscribeVideoFrames,
  triggerVideoLabTactileTick,
  useCoalescedVideoSeek,
  usePressHoldRepeat,
  validateLocalVideoFile,
} from "../../../lib/video-lab-shared";
import { useAppStore } from "../../../store/useAppStore";
import { VideoLabExportModal } from "./VideoLabExportModal";
import type { VideoLabHeaderConfig } from "./VideoLabHeader";

export interface ASRStopwatchToolProps {
  initialFile?: File | null;
  onConsumeInitialFile?: () => void;
  promotedClip?: VideoLabSharedClip | null;
  onConsumePromotedClip?: () => void;
  sessionClip?: VideoLabSharedClip | null;
  onSessionClipChange?: (clip: VideoLabSharedClip | null) => void;
  onRegisterHeaderConfig?: (config: VideoLabHeaderConfig | null) => void;
}

const HUD_POSITIONS: {
  id: StopwatchHudPosition;
  label: string;
  shortLabel: string;
}[] = [
  { id: "top-left", label: "Top left", shortLabel: "Top L" },
  { id: "top-center", label: "Top", shortLabel: "Top" },
  { id: "top-right", label: "Top right", shortLabel: "Top R" },
  { id: "bottom-left", label: "Bottom left", shortLabel: "Bot L" },
  { id: "bottom-center", label: "Bottom", shortLabel: "Bottom" },
  { id: "bottom-right", label: "Bottom right", shortLabel: "Bot R" },
];

const HUD_SCALE_MIN = 0.55;
const HUD_SCALE_MAX = 2.4;
const HUD_SCALE_STEP = 0.05;

function clampHudScale(v: number): number {
  const stepped = Math.round(v / HUD_SCALE_STEP) * HUD_SCALE_STEP;
  return Math.max(
    HUD_SCALE_MIN,
    Math.min(HUD_SCALE_MAX, Number(stepped.toFixed(2))),
  );
}

export function ASRStopwatchTool({
  initialFile,
  onConsumeInitialFile,
  promotedClip,
  onConsumePromotedClip,
  sessionClip,
  onSessionClipChange,
  onRegisterHeaderConfig,
}: ASRStopwatchToolProps) {
  const [searchParams] = useSearchParams();
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const timelineClockRef = useRef<HTMLSpanElement>(null);
  const playheadBarRef = useRef<HTMLDivElement>(null);
  const scrubBubbleRef = useRef<HTMLDivElement>(null);
  const startHandleRef = useRef<HTMLDivElement>(null);
  const stopHandleRef = useRef<HTMLDivElement>(null);
  const runSpanBarRef = useRef<HTMLDivElement>(null);
  const trimInHandleRef = useRef<HTMLDivElement>(null);
  const trimOutHandleRef = useRef<HTMLDivElement>(null);
  const trimSpanBarRef = useRef<HTMLDivElement>(null);

  const probeReqRef = useRef(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const lastHudBoxRef = useRef<StopwatchHudBox | null>(null);
  const lastHudSignatureRef = useRef<string>("");
  const activeVideoUrlRef = useRef<string | null>(null);
  const inheritedMetaRef = useRef<{ label?: string; courseName?: string }>({});
  const scrubDragKindRef = useRef<
    "playhead" | "start" | "stop" | "trimIn" | "trimOut" | null
  >(null);
  const scrubDirtyHandleRef = useRef<
    "start" | "stop" | "trimIn" | "trimOut" | null
  >(null);
  const scrubGestureRef = useRef<{
    lastClientX: number;
    lastTsMs: number;
    virtualSec: number;
    lastSnappedDetent: number | null;
    lastFrameIndex: number;
  } | null>(null);
  const coalescedSeek = useCoalescedVideoSeek();
  const hudDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    lastScrubStepX: number;
    hitHud: boolean;
    moved: boolean;
  } | null>(null);
  const activeTouchesRef = useRef<Map<number, { x: number; y: number }>>(
    new Map(),
  );
  const pinchScaleRef = useRef<{
    startDist: number;
    startScale: number;
  } | null>(null);

  // Media state
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [filename, setFilename] = useState<string>("run.mp4");
  const [probedMeta, setProbedMeta] = useState<ProbedVideoMeta | null>(null);
  const [videoDims, setVideoDims] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [stageBounds, setStageBounds] = useState<{
    width: number;
    height: number;
  }>({ width: 0, height: 0 });
  const [duration, setDuration] = useState(0);
  const [fps, setFps] = useState<24 | 30 | 60>(60);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Playback, mark & optional custom trim state (defaults to NO trimming)
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  const isScrubbingRef = useRef(false);
  const allowOutsideTrimEndRef = useRef(false);
  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<VideoLabSpeedRate>(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [startSec, setStartSec] = useState<number | null>(null);
  const [stopSec, setStopSec] = useState<number | null>(null);
  const [trimInSec, setTrimInSec] = useState<number>(0);
  const [trimOutSec, setTrimOutSec] = useState<number | null>(null);
  const [activeCourseName, setActiveCourseName] = useState<string>(() =>
    (searchParams.get("course") || "").trim(),
  );

  // Live refs used during 60-120Hz playback & touch scrubbing so frame updates bypass React re-renders
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const liveStartSecRef = useRef<number | null>(null);
  const liveStopSecRef = useRef<number | null>(null);
  const liveTrimInSecRef = useRef<number>(0);
  const liveTrimOutSecRef = useRef<number | null>(null);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);
  useEffect(() => {
    if (!isScrubbingRef.current) {
      liveStartSecRef.current = startSec;
    }
  }, [startSec]);
  useEffect(() => {
    if (!isScrubbingRef.current) {
      liveStopSecRef.current = stopSec;
    }
  }, [stopSec]);
  useEffect(() => {
    if (!isScrubbingRef.current) {
      liveTrimInSecRef.current = trimInSec;
    }
  }, [trimInSec]);
  useEffect(() => {
    if (!isScrubbingRef.current) {
      liveTrimOutSecRef.current = trimOutSec;
    }
  }, [trimOutSec]);

  useEffect(() => {
    const paramCourse = (searchParams.get("course") || "").trim();
    if (paramCourse) {
      setActiveCourseName(paramCourse);
    }
  }, [searchParams]);

  // Overlay & export options (top-center default + continuous seamless scaling; 4K + High + native FPS default)
  const [hudPosition, setHudPosition] =
    useState<StopwatchHudPosition>("top-center");
  const [hudScale, setHudScale] = useState<number>(1);
  const [isHoveringHud, setIsHoveringHud] = useState(false);
  const [verticalSafeHud, setVerticalSafeHud] = useState<boolean>(true);
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);
  const [showWatermark, setShowWatermark] = useState<boolean>(true);
  const [autoTrimRun, setAutoTrimRun] = useState<boolean>(true);
  const [quality, setQuality] = useState<ExportQualityPreset>("master");
  const [maxDimension, setMaxDimension] = useState<ExportMaxDimension>(3840);
  const [showExportModal, setShowExportModal] = useState(false);

  // Export progress state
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
  const isConstrainedMobile = useMemo(
    () => isConstrainedMobileVideoDevice(),
    [],
  );

  // Hydrate saved non-clip-specific export preferences (defaulting constrained mobile devices to fast 1080p Standard when unconfigured)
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
      setMaxDimension(1920);
    }
    setIncludeAudio(prefs.includeAudio);
    setShowWatermark(prefs.showWatermark);
  }, [isConstrainedMobile]);

  useEffect(() => {
    if (!exportToast) return;
    const id = window.setTimeout(() => setExportToast(null), 3200);
    return () => window.clearTimeout(id);
  }, [exportToast]);

  // Measure stage viewport so the hardware <video> and transparent HUD <canvas> share pixel-identical bounds
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      setStageBounds((prev) =>
        Math.abs(prev.width - rect.width) < 1 &&
        Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reconcile HTMLVideoElement dimensions with demuxed QuickTime/ISO-BMFF rotation metadata
  // so iOS Safari Camera Roll `.MOV` streams (which often report unrotated coded naturalSize on videoWidth)
  // always fit a true 9:16 upright stage and 1:1 square-pixel HUD canvas.
  const { width: srcW, height: srcH } = useMemo(
    () => resolveDisplayVideoDimensions(videoDims, probedMeta),
    [videoDims, probedMeta],
  );
  const isPortrait = srcH > srcW && srcW > 0;
  const syncElementVideoDims = useCallback((v: HTMLVideoElement | null) => {
    if (!v || !(v.videoWidth > 0 && v.videoHeight > 0)) return;
    const w = v.videoWidth;
    const h = v.videoHeight;
    setVideoDims((prev) =>
      prev && prev.width === w && prev.height === h ? prev : { width: w, height: h },
    );
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    const onNativeResize = () => syncElementVideoDims(v);
    v.addEventListener("resize", onNativeResize);
    return () => v.removeEventListener("resize", onNativeResize);
  }, [videoUrl, syncElementVideoDims]);

  useEffect(() => {
    if (srcW > 0 && srcH > 0) {
      setVerticalSafeHud(srcH > srcW);
    }
  }, [srcW, srcH]);

  const fittedStageStyle = useMemo<React.CSSProperties | undefined>(() => {
    if (!(srcW > 0 && srcH > 0)) {
      return undefined;
    }
    if (!(stageBounds.width > 0 && stageBounds.height > 0)) {
      return { aspectRatio: `${srcW} / ${srcH}` };
    }
    const scale = Math.min(stageBounds.width / srcW, stageBounds.height / srcH);
    return {
      width: `${Math.max(2, Math.round(srcW * scale))}px`,
      height: `${Math.max(2, Math.round(srcH * scale))}px`,
    };
  }, [srcW, srcH, stageBounds.width, stageBounds.height]);

  const [hudMenuOpen, setHudMenuOpen] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const hudMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hudMenuOpen) return;
    const onDocDown = (e: PointerEvent) => {
      if (hudMenuRef.current && !hudMenuRef.current.contains(e.target as Node)) {
        setHudMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setHudMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [hudMenuOpen]);

  const resolvedTrim = useMemo(
    () => resolveStopwatchCustomTrimWindow(duration, trimInSec, trimOutSec),
    [duration, trimInSec, trimOutSec],
  );

  const isTrimmed = useMemo(
    () =>
      duration > 0 &&
      (resolvedTrim.startSec > 0.04 || resolvedTrim.endSec < duration - 0.04),
    [duration, resolvedTrim],
  );

  const effectiveExportTrim = useMemo(
    () =>
      resolveStopwatchEffectiveExportTrim({
        durationSec: duration,
        startSec,
        stopSec,
        trimInSec,
        trimOutSec,
        autoTrimRun,
      }),
    [duration, startSec, stopSec, trimInSec, trimOutSec, autoTrimRun],
  );

  const canOfferAutoTrimToggle = useMemo(
    () =>
      !isTrimmed &&
      startSec !== null &&
      stopSec !== null &&
      stopSec > startSec &&
      duration - (stopSec - startSec) >= 6,
    [isTrimmed, startSec, stopSec, duration],
  );

  // Deterministic cleanup of active export, ObjectURL, and hardware <video> decoder on unmount
  useEffect(() => {
    const videoEl = videoRef.current;
    return () => {
      exportAbortRef.current?.abort();
      if (videoEl) {
        try {
          videoEl.pause();
          videoEl.removeAttribute("src");
          videoEl.load();
        } catch {
          // Ignore unmount media cleanup errors
        }
      }
      if (activeVideoUrlRef.current) {
        try {
          URL.revokeObjectURL(activeVideoUrlRef.current);
        } catch {
          // Ignore
        }
        activeVideoUrlRef.current = null;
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

  // Invalidate cached render whenever HUD or export settings change
  useEffect(() => {
    setExportResult(null);
  }, [
    hudPosition,
    hudScale,
    verticalSafeHud,
    maxDimension,
    fps,
    quality,
    includeAudio,
    showWatermark,
    autoTrimRun,
    activeCourseName,
  ]);

  const loadFile = useCallback(
    (
      file: File,
      preset?: {
        startSec?: number | null;
        stopSec?: number | null;
        label?: string;
        courseName?: string;
      },
    ) => {
      const validation = validateLocalVideoFile(file);
      if (!validation.valid) {
        setVideoError(validation.reason);
        return;
      }

      const nextObjectUrl = URL.createObjectURL(file);
      if (activeVideoUrlRef.current) {
        try {
          URL.revokeObjectURL(activeVideoUrlRef.current);
        } catch {
          // Ignore
        }
      }
      activeVideoUrlRef.current = nextObjectUrl;
      setVideoUrl(nextObjectUrl);

      const paramCourse = (searchParams.get("course") || "").trim();
      const nextCourse = preset?.courseName || paramCourse || undefined;
      inheritedMetaRef.current = {
        label: preset?.label,
        courseName: nextCourse,
      };
      if (nextCourse) {
        setActiveCourseName(nextCourse);
      }
      const initialTime = preset?.startSec ?? 0;
      currentTimeRef.current = initialTime;
      liveStartSecRef.current = preset?.startSec ?? null;
      liveStopSecRef.current = preset?.stopSec ?? null;
      liveTrimInSecRef.current = 0;
      liveTrimOutSecRef.current = null;
      lastHudSignatureRef.current = "";

      setSourceFile(file);
      setFilename(file.name || "run.mp4");
      setProbedMeta(null);
      setVideoDims(null);
      setDuration(0);
      setCurrentTime(initialTime);
      setIsPlaying(false);
      setStartSec(preset?.startSec ?? null);
      setStopSec(preset?.stopSec ?? null);
      setTrimInSec(0);
      setTrimOutSec(null);
      setVideoError(null);
      setExportResult(null);
      setExportError(null);

      const reqId = ++probeReqRef.current;
      void probeVideoFile(file).then((meta) => {
        if (probeReqRef.current !== reqId || !meta) return;
        setProbedMeta(meta);
        setFps(meta.snappedFps);
      });
    },
    [searchParams],
  );

  useEffect(() => {
    if (initialFile) {
      loadFile(initialFile);
      onConsumeInitialFile?.();
    }
  }, [initialFile, loadFile, onConsumeInitialFile]);

  useEffect(() => {
    if (!promotedClip) return;
    loadFile(promotedClip.file, {
      startSec: promotedClip.startSec,
      stopSec: promotedClip.stopSec,
      label: promotedClip.label,
      courseName: promotedClip.courseName,
    });
    onConsumePromotedClip?.();
  }, [promotedClip, loadFile, onConsumePromotedClip]);

  const buildSharedClipPayload = useCallback((): VideoLabSharedClip | null => {
    if (!sourceFile || !videoUrl) return null;
    return {
      file: sourceFile,
      objectUrl: videoUrl,
      filename,
      meta: probedMeta,
      durationSec: duration,
      width: srcW || 1920,
      height: srcH || 1080,
      fps,
      startSec,
      stopSec,
      label: inheritedMetaRef.current.label,
      courseName: activeCourseName || inheritedMetaRef.current.courseName,
    };
  }, [
    sourceFile,
    videoUrl,
    filename,
    probedMeta,
    duration,
    srcW,
    srcH,
    fps,
    startSec,
    stopSec,
    activeCourseName,
  ]);

  useEffect(() => {
    if (!onSessionClipChange || !sourceFile || !videoUrl) return;
    onSessionClipChange(buildSharedClipPayload());
  }, [onSessionClipChange, sourceFile, videoUrl, buildSharedClipPayload]);

  /**
   * Zero-copy HUD overlay renderer:
   * `<video>` renders directly via the browser/iOS hardware compositor (`AVSampleBufferDisplayLayer`),
   * while this transparent overlay `<canvas>` draws ONLY the Stopwatch pill + optional attribution
   * watermark—and skips drawing entirely whenever the centisecond string & state have not changed.
   */
  const drawHudOverlay = useCallback(
    (overrideTime?: number, force = false) => {
      const canvas = canvasRef.current;
      const video = videoRef.current;
      const liveDims =
        video && video.videoWidth > 0 && video.videoHeight > 0
          ? { width: video.videoWidth, height: video.videoHeight }
          : null;
      const reconciled = resolveDisplayVideoDimensions(liveDims, probedMeta);
      const rawW = reconciled.width || srcW || 0;
      const rawH = reconciled.height || srcH || 0;
      if (!canvas || rawW <= 0 || rawH <= 0) return;

      const previewDims = computePreviewCanvasDimensions(
        rawW,
        rawH,
        isConstrainedMobile ? 720 : 1080,
      );
      const resized =
        canvas.width !== previewDims.width ||
        canvas.height !== previewDims.height;
      if (resized) {
        canvas.width = previewDims.width;
        canvas.height = previewDims.height;
      }

      const t =
        overrideTime ??
        (video ? video.currentTime : currentTimeRef.current);
      const activeStart = liveStartSecRef.current;
      const activeStop = liveStopSecRef.current;
      const clock = computeStopwatchClock(t, activeStart, activeStop);
      const timeText = formatAnnotatorTimer(clock.elapsedSec);
      const sig = `${previewDims.width}x${previewDims.height}|${clock.state}|${timeText}|${hudPosition}|${hudScale}|${verticalSafeHud ? 1 : 0}|${showWatermark ? 1 : 0}|${activeCourseName}`;
      if (!force && !resized && lastHudSignatureRef.current === sig) {
        return;
      }
      lastHudSignatureRef.current = sig;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      lastHudBoxRef.current = renderStopwatchHudToCanvas(
        ctx,
        canvas.width,
        canvas.height,
        {
          elapsedSec: clock.elapsedSec,
          state: clock.state,
          position: hudPosition,
          scale: hudScale,
          verticalSafeHud,
        },
      );

      if (showWatermark) {
        renderVideoLabAttributionWatermark(ctx, canvas.width, canvas.height, {
          courseName: activeCourseName || undefined,
          avoidCorner:
            hudPosition === "bottom-right" ? "bottom-right" : undefined,
        });
      }
    },
    [
      srcW,
      srcH,
      probedMeta,
      isConstrainedMobile,
      hudPosition,
      hudScale,
      verticalSafeHud,
      showWatermark,
      activeCourseName,
    ],
  );

  // Imperatively updates timeline clock, playhead bar, and HUD canvas without triggering a React re-render
  const syncLiveTimeUi = useCallback(
    (timeSec: number, forceHud = false) => {
      currentTimeRef.current = timeSec;
      if (timelineClockRef.current) {
        timelineClockRef.current.textContent = formatAnnotatorTimer(timeSec);
      }
      const dur = durationRef.current;
      if (playheadBarRef.current && dur > 0) {
        const pct = Math.max(0, Math.min(100, (timeSec / dur) * 100));
        playheadBarRef.current.style.left = `${pct}%`;
      }
      drawHudOverlay(timeSec, forceHud);
    },
    [drawHudOverlay],
  );

  useEffect(() => {
    syncLiveTimeUi(currentTime, true);
  }, [
    syncLiveTimeUi,
    currentTime,
    startSec,
    stopSec,
    hudPosition,
    hudScale,
    verticalSafeHud,
    showWatermark,
    srcW,
    srcH,
  ]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
    // Keep video muted whenever paused so iOS WebKit never suspends frame-0 decoding
    v.muted = isMuted || !isPlaying;
  }, [playbackRate, isMuted, isPlaying, videoUrl]);

  // Frame-synchronized playback loop via requestVideoFrameCallback (0 React re-renders/frame, 0 video canvas copies)
  useEffect(() => {
    if (!isPlaying) return;
    const v = videoRef.current;
    if (!v) return;
    return subscribeVideoFrames(v, (t) => {
      if (v.paused || v.ended) return;
      if (allowOutsideTrimEndRef.current && t < resolvedTrim.endSec - 0.05) {
        allowOutsideTrimEndRef.current = false;
      }
      if (
        isTrimmed &&
        !isScrubbingRef.current &&
        !allowOutsideTrimEndRef.current &&
        resolvedTrim.endSec > resolvedTrim.startSec + 0.02 &&
        t >= resolvedTrim.endSec - 0.01
      ) {
        const loopStart = resolvedTrim.startSec;
        v.currentTime = loopStart;
        syncLiveTimeUi(loopStart);
        setCurrentTime(loopStart);
        if (v.paused) {
          void v.play().catch(() => setIsPlaying(false));
        }
        return;
      }
      syncLiveTimeUi(t);
    });
  }, [
    isPlaying,
    syncLiveTimeUi,
    isTrimmed,
    resolvedTrim.startSec,
    resolvedTrim.endSec,
  ]);

  const seekTo = useCallback(
    (
      targetSec: number,
      pauseIfPlaying = false,
      options?: { fast?: boolean; skipReactState?: boolean },
    ) => {
      const v = videoRef.current;
      if (!v || duration <= 0) return;
      if (pauseIfPlaying) {
        if (!v.paused) v.pause();
        if (isPlayingRef.current) setIsPlaying(false);
      }
      const clamped = Math.max(0, Math.min(duration, targetSec));
      allowOutsideTrimEndRef.current =
        isTrimmed && clamped >= resolvedTrim.endSec - 0.02;
      coalescedSeek.seek(
        v,
        clamped,
        options?.fast ? { fast: true } : undefined,
      );
      syncLiveTimeUi(clamped);
      if (!options?.skipReactState) {
        setCurrentTime(clamped);
      }
      if (
        !pauseIfPlaying &&
        isPlayingRef.current &&
        v.paused &&
        clamped < duration - 0.015
      ) {
        void v.play().catch(() => setIsPlaying(false));
      }
    },
    [
      duration,
      isTrimmed,
      resolvedTrim.endSec,
      syncLiveTimeUi,
      coalescedSeek,
    ],
  );

  const handlePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    if (v.paused) {
      coalescedSeek.clear(v);
      const beginEdge = isTrimmed ? resolvedTrim.startSec : 0;
      const endEdge = isTrimmed ? resolvedTrim.endSec : duration;
      if (v.currentTime >= endEdge - 0.04 || v.currentTime < beginEdge - 0.04) {
        v.currentTime = beginEdge;
        syncLiveTimeUi(beginEdge);
        setCurrentTime(beginEdge);
      }
      v.muted = isMuted;
      void v
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          v.muted = true;
          setIsPlaying(false);
        });
    } else {
      v.pause();
      v.muted = true;
      syncLiveTimeUi(v.currentTime);
      setCurrentTime(v.currentTime);
      setIsPlaying(false);
    }
  }, [
    videoUrl,
    isTrimmed,
    resolvedTrim,
    duration,
    isMuted,
    coalescedSeek,
    syncLiveTimeUi,
  ]);

  const stepFrames = useCallback(
    (deltaFrames: number) => {
      const v = videoRef.current;
      if (!v || duration <= 0) return;
      if (!v.paused) {
        v.pause();
        setIsPlaying(false);
      }
      const baseTime = currentTimeRef.current;
      const next = stepFrameTime(baseTime, deltaFrames, fps, duration);
      coalescedSeek.seek(v, next);
      syncLiveTimeUi(next);
      setCurrentTime(next);
      triggerVideoLabTactileTick("frame", !isMuted);
    },
    [duration, fps, syncLiveTimeUi, coalescedSeek, isMuted],
  );

  const handleSetTrimIn = useCallback(() => {
    if (duration <= 0) return;
    const t = Number(currentTimeRef.current.toFixed(3));
    liveTrimInSecRef.current = t;
    setTrimInSec(t);
    if (trimOutSec !== null && trimOutSec <= t + 0.1) {
      liveTrimOutSecRef.current = null;
      setTrimOutSec(null);
    }
    setExportResult(null);
  }, [duration, trimOutSec]);

  const handleSetTrimOut = useCallback(() => {
    if (duration <= 0) return;
    const t = Number(currentTimeRef.current.toFixed(3));
    if (t <= trimInSec + 0.1) {
      liveTrimInSecRef.current = 0;
      setTrimInSec(0);
    }
    liveTrimOutSecRef.current = t;
    setTrimOutSec(t);
    setExportResult(null);
  }, [duration, trimInSec]);

  const handleResetTrim = useCallback(() => {
    liveTrimInSecRef.current = 0;
    liveTrimOutSecRef.current = null;
    setTrimInSec(0);
    setTrimOutSec(null);
    setExportResult(null);
  }, []);

  const handleAutoPadTrim = useCallback(() => {
    if (
      duration <= 0 ||
      startSec === null ||
      stopSec === null ||
      stopSec <= startSec
    ) {
      return;
    }
    const nextIn = Number(Math.max(0, startSec - 1).toFixed(3));
    const nextOut = Number(Math.min(duration, stopSec + 1).toFixed(3));
    const cleanOut = nextOut < duration - 0.02 ? nextOut : null;
    liveTrimInSecRef.current = nextIn;
    liveTrimOutSecRef.current = cleanOut;
    setTrimInSec(nextIn);
    setTrimOutSec(cleanOut);
    setExportResult(null);
  }, [duration, startSec, stopSec]);

  const nudgeStartFrames = useCallback(
    (deltaFrames: -1 | 1) => {
      if (startSec === null || duration <= 0) return;
      let next = stepFrameTime(startSec, deltaFrames, fps, duration);
      if (stopSec !== null && next >= stopSec - 0.004) {
        next = Math.max(0, stopSec - 1 / Math.max(24, fps));
      }
      liveStartSecRef.current = next;
      setStartSec(next);
      setExportResult(null);
      seekTo(next, true);
    },
    [startSec, stopSec, duration, fps, seekTo],
  );

  const nudgeStopFrames = useCallback(
    (deltaFrames: -1 | 1) => {
      if (stopSec === null || duration <= 0) return;
      let next = stepFrameTime(stopSec, deltaFrames, fps, duration);
      if (startSec !== null && next <= startSec + 0.004) {
        next = Math.min(duration, startSec + 1 / Math.max(24, fps));
      }
      liveStopSecRef.current = next;
      setStopSec(next);
      setExportResult(null);
      seekTo(next, true);
    },
    [stopSec, startSec, duration, fps, seekTo],
  );

  // Hit-test HUD timer card on overlay canvas for direct drag-to-snap repositioning & wheel scaling
  const resolveCanvasHit = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const normY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const cx = normX * canvas.width;
    const cy = normY * canvas.height;
    const box = lastHudBoxRef.current;
    const halo = Math.max(14, (canvas.width / rect.width) * 10);
    const hitHud = Boolean(
      box &&
        cx >= box.x - halo &&
        cx <= box.x + box.width + halo &&
        cy >= box.y - halo &&
        cy <= box.y + box.height + halo,
    );
    return { normX, normY, hitHud };
  }, []);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      activeTouchesRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (activeTouchesRef.current.size === 2) {
        hudDragRef.current = null;
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (dist > 8) {
          pinchScaleRef.current = {
            startDist: dist,
            startScale: hudScale,
          };
        }
        return;
      }
    }

    if (e.button !== 0) return;
    const hit = resolveCanvasHit(e.clientX, e.clientY);
    hudDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastScrubStepX: e.clientX,
      hitHud: Boolean(hit?.hitHud),
      moved: false,
    };
    if (hit?.hitHud || (!isPlayingRef.current && duration > 0)) {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch" && activeTouchesRef.current.has(e.pointerId)) {
      activeTouchesRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (activeTouchesRef.current.size >= 2 && pinchScaleRef.current) {
        const pts = Array.from(activeTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (dist > 8 && pinchScaleRef.current.startDist > 8) {
          const nextScale = clampHudScale(
            pinchScaleRef.current.startScale *
              (dist / pinchScaleRef.current.startDist),
          );
          setHudScale(nextScale);
        }
        return;
      }
    }

    const drag = hudDragRef.current;
    const hit = resolveCanvasHit(e.clientX, e.clientY);
    if (!drag) {
      setIsHoveringHud(Boolean(hit?.hitHud));
      return;
    }
    if (!drag.hitHud) {
      if (!isPlayingRef.current && duration > 0) {
        const dx = e.clientX - drag.startClientX;
        const dy = e.clientY - drag.startClientY;
        if (!drag.moved && Math.abs(dx) >= 8 && Math.abs(dx) > Math.abs(dy)) {
          drag.moved = true;
          drag.lastScrubStepX = e.clientX;
        }
        if (drag.moved) {
          const stepPx = 12;
          const deltaSteps = Math.trunc(
            (e.clientX - drag.lastScrubStepX) / stepPx,
          );
          if (deltaSteps !== 0) {
            drag.lastScrubStepX += deltaSteps * stepPx;
            stepFrames(deltaSteps);
          }
        }
      }
      return;
    }
    const dist = Math.hypot(
      e.clientX - drag.startClientX,
      e.clientY - drag.startClientY,
    );
    if (dist > 5) {
      drag.moved = true;
    }
    if (drag.moved && hit) {
      const snapped = resolveNearestStopwatchHudPosition(hit.normX, hit.normY);
      setHudPosition((prev) => (prev === snapped ? prev : snapped));
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === "touch") {
      activeTouchesRef.current.delete(e.pointerId);
      if (activeTouchesRef.current.size < 2 && pinchScaleRef.current) {
        pinchScaleRef.current = null;
        hudDragRef.current = null;
        return;
      }
    }

    const drag = hudDragRef.current;
    hudDragRef.current = null;
    if (drag && e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    if (!drag || !drag.moved) {
      handlePlayPause();
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!videoUrl || duration <= 0) return;
    const hit = resolveCanvasHit(e.clientX, e.clientY);
    if (hit?.hitHud || e.altKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? HUD_SCALE_STEP : -HUD_SCALE_STEP;
      setHudScale((prev) => clampHudScale(prev + delta));
      return;
    }
    if (Math.abs(e.deltaY) > 2) {
      e.preventDefault();
      stepFrames(e.deltaY > 0 ? 1 : -1);
    }
  };

  const { startHoldPointerDown, stopHold, handleClickFallback } =
    usePressHoldRepeat(stepFrames);

  const handleMarkStart = useCallback(() => {
    if (!videoUrl) return;
    const t = currentTimeRef.current;
    liveStartSecRef.current = t;
    setStartSec(t);
    if (stopSec !== null && stopSec <= t + 0.01) {
      liveStopSecRef.current = null;
      setStopSec(null);
    }
    setExportResult(null);
  }, [videoUrl, stopSec]);

  const handleMarkFinish = useCallback(() => {
    if (!videoUrl) return;
    const t = currentTimeRef.current;
    if (startSec === null) {
      liveStartSecRef.current = 0;
      setStartSec(0);
      if (t > 0.01) {
        liveStopSecRef.current = t;
        setStopSec(t);
      }
    } else if (t > startSec + 0.005) {
      liveStopSecRef.current = t;
      setStopSec(t);
    } else if (Math.abs(t - startSec) <= 0.005) {
      const frameStep = 1 / Math.max(24, fps);
      const upper = duration > 0 ? duration : startSec + frameStep;
      if (upper > startSec + 0.005) {
        const nextStop = Math.min(upper, startSec + frameStep);
        liveStopSecRef.current = nextStop;
        setStopSec(nextStop);
      }
    } else {
      liveStopSecRef.current = startSec;
      liveStartSecRef.current = t;
      setStopSec(startSec);
      setStartSec(t);
    }
    setExportResult(null);
  }, [videoUrl, startSec, fps, duration]);

  // Unified keyboard shortcuts across ASR Video Lab tools: 1=Start, 2=Stop, I=Trim In, O=Trim Out
  useEffect(() => {
    if (!videoUrl) return;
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
        handleMarkStart();
      } else if (e.key === "2") {
        e.preventDefault();
        handleMarkFinish();
      } else if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        handleSetTrimIn();
      } else if (e.key === "o" || e.key === "O") {
        e.preventDefault();
        handleSetTrimOut();
      } else if (e.key === "s" || e.key === "S") {
        e.preventDefault();
        setPlaybackRate(cycleVideoLabSpeedRate);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setHudScale((prev) => clampHudScale(prev + 0.1));
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        setHudScale((prev) => clampHudScale(prev - 0.1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    videoUrl,
    handlePlayPause,
    stepFrames,
    handleMarkStart,
    handleMarkFinish,
    handleSetTrimIn,
    handleSetTrimOut,
  ]);

  const pauseActivePreview = useCallback(() => {
    const v = videoRef.current;
    if (v && !v.paused) {
      v.pause();
      v.muted = true;
      setCurrentTime(v.currentTime);
    }
    setIsPlaying(false);
  }, []);

  const handleExport = useCallback(async () => {
    if (!videoUrl || startSec === null || isExporting) return;
    if (!isWebCodecsMp4Supported()) {
      setExportError(
        "This browser does not support video export. Open in Chrome, Safari 16.4+, or Edge.",
      );
      setShowExportModal(true);
      return;
    }

    pauseActivePreview();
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
    // Free live stage <video> hardware VideoToolbox/MediaCodec slot while WebCodecs encodes
    const hibernated = hibernateHtmlVideoDecoders([videoRef.current]);

    try {
      const resolvedCourse =
        activeCourseName ||
        inheritedMetaRef.current.courseName ||
        inheritedMetaRef.current.label ||
        undefined;
      const res = await exportStopwatchMp4({
        videoUrl,
        sourceFile,
        startSec,
        stopSec,
        courseName: resolvedCourse,
        trimPad: "full",
        trimInSec: effectiveExportTrim.startSec,
        trimOutSec: effectiveExportTrim.isTrimmed
          ? effectiveExportTrim.endSec
          : null,
        hudPosition,
        hudScale,
        showWatermark,
        verticalSafeHud,
        maxDimension,
        quality,
        includeAudio,
        fps,
        signal: abort.signal,
        onProgress: setExportProgress,
      });
      const delivery = await deliverCompletedMp4Export(
        res.blob,
        res.filename,
        resolvedCourse
          ? `APEX SPEED RUN · ${resolvedCourse}`
          : "APEX SPEED RUN",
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
      await hibernated.restore();
      await releaseWakeLock();
      setIsExporting(false);
      setExportProgress(null);
      exportAbortRef.current = null;
    }
  }, [
    videoUrl,
    sourceFile,
    startSec,
    stopSec,
    activeCourseName,
    effectiveExportTrim,
    hudPosition,
    hudScale,
    showWatermark,
    verticalSafeHud,
    maxDimension,
    quality,
    includeAudio,
    fps,
    isExporting,
    isConstrainedMobile,
    pauseActivePreview,
  ]);

  const handleOpenExportSettings = useCallback(() => {
    pauseActivePreview();
    setShowExportModal(true);
  }, [pauseActivePreview]);

  const handleDirectExport = useCallback(() => {
    pauseActivePreview();
    if (exportResult) {
      void deliverCompletedMp4Export(
        exportResult.result.blob,
        exportResult.result.filename,
        "APEX SPEED RUN",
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
  }, [pauseActivePreview, exportResult, handleExport]);

  const handleCancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const handleTriggerReplaceFile = useCallback(() => {
    replaceInputRef.current?.click();
  }, []);

  const stopwatchHeaderConfig = useMemo<VideoLabHeaderConfig>(
    () => ({
      secondaryAction: {
        label: videoUrl ? "Replace" : "Load",
        disabled: isExporting,
        onClick: handleTriggerReplaceFile,
      },
      primaryAction: {
        label: "Export",
        disabled: !videoUrl || startSec === null || isExporting,
        onClick: handleDirectExport,
        onOpenOptions: handleOpenExportSettings,
        optionsAriaLabel: "Export settings",
        progressPercent: isExporting ? (exportProgress?.percent ?? 2) : null,
        onCancelProgress: handleCancelExport,
      },
    }),
    [
      videoUrl,
      isExporting,
      exportProgress?.percent,
      startSec,
      handleTriggerReplaceFile,
      handleDirectExport,
      handleOpenExportSettings,
      handleCancelExport,
    ],
  );

  // Register unified top-bar Load/Replace + Export actions
  useEffect(() => {
    onRegisterHeaderConfig?.(stopwatchHeaderConfig);
  }, [onRegisterHeaderConfig, stopwatchHeaderConfig]);

  useEffect(() => {
    return () => {
      onRegisterHeaderConfig?.(null);
    };
  }, [onRegisterHeaderConfig]);

  const showScrubPreviewDom = (sec: number | null) => {
    const bubble = scrubBubbleRef.current;
    if (!bubble) return;
    if (sec === null || !(duration > 0)) {
      bubble.style.display = "none";
      return;
    }
    const pct = Math.max(2, Math.min(98, (sec / duration) * 100));
    bubble.style.display = "block";
    bubble.style.left = `${pct}%`;
    bubble.textContent = formatAnnotatorTimer(sec);
  };

  const syncRunSpanDom = (nextStart: number | null, nextStop: number | null) => {
    if (startHandleRef.current && nextStart !== null && duration > 0) {
      startHandleRef.current.style.left = `${Math.max(0, Math.min(100, (nextStart / duration) * 100))}%`;
    }
    if (stopHandleRef.current && nextStop !== null && duration > 0) {
      stopHandleRef.current.style.left = `${Math.max(0, Math.min(100, (nextStop / duration) * 100))}%`;
    }
    if (
      runSpanBarRef.current &&
      nextStart !== null &&
      nextStop !== null &&
      nextStop > nextStart &&
      duration > 0
    ) {
      const sPct = Math.max(0, Math.min(100, (nextStart / duration) * 100));
      const ePct = Math.max(0, Math.min(100, (nextStop / duration) * 100));
      runSpanBarRef.current.style.left = `${sPct}%`;
      runSpanBarRef.current.style.width = `${Math.max(0, ePct - sPct)}%`;
    }
  };

  const syncTrimSpanDom = (nextTrimIn: number, nextTrimOut: number | null) => {
    if (!(duration > 0)) return;
    const win = resolveStopwatchCustomTrimWindow(
      duration,
      nextTrimIn,
      nextTrimOut,
    );
    const inPct = Math.max(0, Math.min(100, (win.startSec / duration) * 100));
    const outPct = Math.max(0, Math.min(100, (win.endSec / duration) * 100));
    if (trimInHandleRef.current) {
      trimInHandleRef.current.style.left = `${inPct}%`;
    }
    if (trimOutHandleRef.current) {
      trimOutHandleRef.current.style.left = `${outPct}%`;
    }
    if (trimSpanBarRef.current) {
      trimSpanBarRef.current.style.left = `${inPct}%`;
      trimSpanBarRef.current.style.width = `${Math.max(0, outPct - inPct)}%`;
    }
  };

  const resolvePctFromClientX = (clientX: number): number | null => {
    const track = scrubberRef.current;
    if (!track || duration <= 0) return null;
    const rect = track.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const applyTimelineDrag = (clientX: number, isMove = false) => {
    const track = scrubberRef.current;
    const pct = resolvePctFromClientX(clientX);
    if (pct === null || !track) return;
    const rect = track.getBoundingClientRect();
    const nowMs = performance.now();
    const rawSec = pct * duration;
    const kind = scrubDragKindRef.current || "playhead";
    const frameStep = 1 / Math.max(24, fps);

    if (kind === "start") {
      const curStop = liveStopSecRef.current;
      const maxStart =
        curStop !== null ? Math.max(0, curStop - frameStep) : duration;
      const clamped = Math.max(0, Math.min(maxStart, rawSec));
      liveStartSecRef.current = clamped;
      scrubDirtyHandleRef.current = "start";
      syncRunSpanDom(clamped, curStop);
      showScrubPreviewDom(clamped);
      seekTo(clamped, true, { fast: isMove, skipReactState: isMove });
      return;
    }
    if (kind === "stop") {
      const curStart = liveStartSecRef.current;
      const minStop =
        curStart !== null
          ? Math.min(duration, curStart + frameStep)
          : frameStep;
      const clamped = Math.max(minStop, Math.min(duration, rawSec));
      liveStopSecRef.current = clamped;
      scrubDirtyHandleRef.current = "stop";
      syncRunSpanDom(curStart, clamped);
      showScrubPreviewDom(clamped);
      seekTo(clamped, true, { fast: isMove, skipReactState: isMove });
      return;
    }
    if (kind === "trimIn") {
      const curWin = resolveStopwatchCustomTrimWindow(
        duration,
        liveTrimInSecRef.current,
        liveTrimOutSecRef.current,
      );
      const maxIn = Math.max(0, curWin.endSec - 0.1);
      const clamped = Number(Math.max(0, Math.min(maxIn, rawSec)).toFixed(3));
      liveTrimInSecRef.current = clamped;
      scrubDirtyHandleRef.current = "trimIn";
      syncTrimSpanDom(clamped, liveTrimOutSecRef.current);
      showScrubPreviewDom(clamped);
      seekTo(clamped, true, { fast: isMove, skipReactState: isMove });
      return;
    }
    if (kind === "trimOut") {
      const curWin = resolveStopwatchCustomTrimWindow(
        duration,
        liveTrimInSecRef.current,
        liveTrimOutSecRef.current,
      );
      const minOut = Math.min(duration, curWin.startSec + 0.1);
      const clamped = Number(
        Math.max(minOut, Math.min(duration, rawSec)).toFixed(3),
      );
      const cleanOut = clamped < duration - 0.02 ? clamped : null;
      liveTrimOutSecRef.current = cleanOut;
      scrubDirtyHandleRef.current = "trimOut";
      syncTrimSpanDom(liveTrimInSecRef.current, cleanOut);
      showScrubPreviewDom(clamped);
      seekTo(clamped, true, { fast: isMove, skipReactState: isMove });
      return;
    }

    const detents = [
      liveStartSecRef.current,
      liveStopSecRef.current,
      isTrimmed ? resolvedTrim.startSec : null,
      isTrimmed ? resolvedTrim.endSec : null,
    ];

    let candidateSec = rawSec;
    let isFineGear = false;
    const prevGesture = scrubGestureRef.current;
    if (isMove && prevGesture) {
      const dx = clientX - prevGesture.lastClientX;
      const dtMs = Math.max(1, nowMs - prevGesture.lastTsMs);
      const velocity = dx / dtMs;
      const geared = computeDualGearScrubDeltaSec(
        dx,
        velocity,
        fps,
        rect.width,
        duration,
      );
      if (geared.gear === "fine" || geared.gear === "glide") {
        isFineGear = geared.gear === "fine";
        candidateSec = Math.max(
          0,
          Math.min(duration, prevGesture.virtualSec + geared.deltaSec),
        );
      }
    }

    const snap = snapTimelineTimeToDetents(
      candidateSec,
      duration,
      rect.width,
      detents,
      isFineGear ? 5 : 8,
    );

    const frameIdx = Math.round(snap.timeSec * Math.max(24, fps));
    if (
      snap.snapped &&
      snap.snappedDetentSec !== prevGesture?.lastSnappedDetent
    ) {
      triggerVideoLabTactileTick("snap", !isMuted);
    } else if (
      isFineGear &&
      prevGesture &&
      frameIdx !== prevGesture.lastFrameIndex
    ) {
      triggerVideoLabTactileTick("frame", !isMuted);
    }

    scrubGestureRef.current = {
      lastClientX: clientX,
      lastTsMs: nowMs,
      virtualSec: candidateSec,
      lastSnappedDetent: snap.snappedDetentSec,
      lastFrameIndex: frameIdx,
    };

    if (snap.snapped || isMove) {
      showScrubPreviewDom(snap.timeSec);
      seekTo(snap.timeSec, false, {
        fast: isMove && !isFineGear && !snap.snapped,
        skipReactState: isMove,
      });
      return;
    }

    showScrubPreviewDom(pct * duration);
    seekTo(pct * duration, false);
  };

  const finishTimelineDrag = () => {
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    scrubDragKindRef.current = null;
    scrubGestureRef.current = null;
    showScrubPreviewDom(null);

    const dirty = scrubDirtyHandleRef.current;
    scrubDirtyHandleRef.current = null;
    if (dirty === "start") {
      setStartSec(liveStartSecRef.current);
      setExportResult(null);
    } else if (dirty === "stop") {
      setStopSec(liveStopSecRef.current);
      setExportResult(null);
    } else if (dirty === "trimIn") {
      setTrimInSec(liveTrimInSecRef.current);
      setExportResult(null);
    } else if (dirty === "trimOut") {
      setTrimOutSec(liveTrimOutSecRef.current);
      setExportResult(null);
    }

    const settledSec = currentTimeRef.current;
    setCurrentTime(settledSec);
    if (videoRef.current && duration > 0) {
      // Guarantee frame-exact settle after any keyframe fastSeek glide
      coalescedSeek.seek(videoRef.current, settledSec, { fast: false });
    }
  };

  const playheadPct =
    duration > 0 ? Math.max(0, Math.min(100, (currentTime / duration) * 100)) : 0;
  const startPct =
    duration > 0 && startSec !== null
      ? Math.max(0, Math.min(100, (startSec / duration) * 100))
      : null;
  const stopPct =
    duration > 0 && stopSec !== null
      ? Math.max(0, Math.min(100, (stopSec / duration) * 100))
      : null;
  const trimInPct =
    duration > 0
      ? Math.max(0, Math.min(100, (resolvedTrim.startSec / duration) * 100))
      : 0;
  const trimOutPct =
    duration > 0
      ? Math.max(0, Math.min(100, (resolvedTrim.endSec / duration) * 100))
      : 100;
  const netRunSec =
    startSec !== null && stopSec !== null && stopSec > startSec
      ? stopSec - startSec
      : null;

  const handleLogTimedRun = useCallback(() => {
    if (netRunSec === null) return;
    pauseActivePreview();
    setShowExportModal(false);
    setExportToast(null);
    const store = useAppStore.getState();
    store.setSubmitDraft({
      courseName:
        activeCourseName || inheritedMetaRef.current.courseName || undefined,
      runTimeSec: Number(netRunSec.toFixed(2)),
      filename,
      fps,
      videoFile: sourceFile,
    });
    store.setIsSubmitModalOpen(true);
  }, [netRunSec, pauseActivePreview, activeCourseName, filename, fps, sourceFile]);

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-zinc-950 text-zinc-100 [color-scheme:dark]">
      <input
        ref={replaceInputRef}
        type="file"
        accept="video/mp4,video/quicktime,video/webm,video/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadFile(f);
          e.target.value = "";
        }}
      />

      {/* Full-Bleed Zero-Scroll Hardware Video Stage */}
      <div
        ref={stageContainerRef}
        onWheel={handleStageWheel}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFile(true);
        }}
        onDragLeave={() => setIsDraggingFile(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFile(false);
          const f = e.dataTransfer.files?.[0];
          if (f) loadFile(f);
        }}
        onClick={(e) => {
          if (videoUrl && e.target === e.currentTarget) {
            handlePlayPause();
          }
        }}
        className={cn(
          "relative w-full flex-1 min-h-[140px] bg-black flex items-center justify-center overflow-hidden select-none",
          videoUrl && "cursor-pointer",
          isDraggingFile && "ring-2 ring-inset ring-white",
        )}
      >
        {videoUrl ? (
          <div
            style={fittedStageStyle}
            className={cn(
              "relative max-w-full max-h-full flex items-center justify-center overflow-hidden",
              !fittedStageStyle && "w-full h-full",
            )}
          >
            <video
              ref={videoRef}
              src={videoUrl || undefined}
              preload="metadata"
              playsInline
              muted={isMuted || !isPlaying}
              controls={false}
              className="w-full h-full object-contain pointer-events-none"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                const dur = Number.isFinite(v.duration) ? v.duration : 0;
                durationRef.current = dur;
                setDuration(dur);
                if (v.videoWidth > 0 && v.videoHeight > 0) {
                  syncElementVideoDims(v);
                  setVideoError(null);
                  if (!isVideoHibernationRestoring(v)) {
                    primeVideoFirstFrame(v, liveStartSecRef.current ?? 0, dur);
                  }
                  syncLiveTimeUi(v.currentTime, true);
                } else {
                  setVideoError(
                    "Browser could not decode this video codec. Open in Safari or use standard H.264.",
                  );
                }
              }}
              onLoadedData={(e) => {
                syncElementVideoDims(e.currentTarget);
                syncLiveTimeUi(e.currentTarget.currentTime, true);
              }}
              onCanPlay={(e) => {
                syncElementVideoDims(e.currentTarget);
                syncLiveTimeUi(e.currentTarget.currentTime, true);
              }}
              onSeeked={(e) => {
                const v = e.currentTarget;
                syncElementVideoDims(v);
                if (coalescedSeek.flush(v)) return;
                syncLiveTimeUi(v.currentTime);
                if (!isScrubbingRef.current && !isPlayingRef.current) {
                  setCurrentTime(v.currentTime);
                }
              }}
              onEnded={(e) => {
                allowOutsideTrimEndRef.current = false;
                if (!isPlayingRef.current || isScrubbingRef.current) {
                  if (!isPlayingRef.current) setIsPlaying(false);
                  return;
                }
                const v = e.currentTarget;
                const loopStart = isTrimmed ? resolvedTrim.startSec : 0;
                v.currentTime = loopStart;
                syncLiveTimeUi(loopStart);
                setCurrentTime(loopStart);
                void v.play().catch(() => setIsPlaying(false));
              }}
              onError={() => {
                if (!videoUrl) return;
                setVideoError(
                  "Browser could not decode this video file. Try Safari or another clip.",
                );
              }}
            />

            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={(e) => {
                activeTouchesRef.current.delete(e.pointerId);
                pinchScaleRef.current = null;
                hudDragRef.current = null;
              }}
              onDoubleClick={(e) => {
                const hit = resolveCanvasHit(e.clientX, e.clientY);
                if (hit?.hitHud) {
                  e.stopPropagation();
                  setHudScale(1);
                }
              }}
              onPointerLeave={() => setIsHoveringHud(false)}
              className={cn(
                "absolute inset-0 w-full h-full touch-none",
                isHoveringHud ? "cursor-move" : "cursor-pointer",
              )}
            />
          </div>
        ) : (
          <div className="absolute inset-0 p-2.5 sm:p-4 flex flex-col items-center justify-center gap-2.5">
            <label
              className={cn(
                "group w-full h-full rounded-xl border border-dashed flex flex-col items-center justify-center gap-2 p-4 text-center transition-colors cursor-pointer",
                "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white",
                isDraggingFile
                  ? "border-white bg-zinc-900/80"
                  : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-600 hover:bg-zinc-900/40",
              )}
            >
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) loadFile(f);
                  e.target.value = "";
                }}
              />
              <span className="w-10 h-10 rounded-xl border border-zinc-800 bg-zinc-900 group-hover:border-zinc-600 text-zinc-200 group-hover:text-white inline-flex items-center justify-center transition-colors">
                <Upload size={18} />
              </span>
              <span className="text-sm font-semibold text-white">
                Add video
              </span>
              <span className="text-xs text-zinc-500 group-hover:text-zinc-300 transition-colors">
                Click container or drop MP4 / MOV
              </span>
            </label>

            {sessionClip?.file && (
              <button
                type="button"
                onClick={() =>
                  loadFile(sessionClip.file, {
                    startSec: sessionClip.startSec,
                    stopSec: sessionClip.stopSec,
                    label: sessionClip.label,
                    courseName: sessionClip.courseName,
                  })
                }
                className="min-h-[38px] px-3.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-2 transition-colors min-w-0 overflow-hidden max-w-full cursor-pointer shrink-0"
              >
                <span className="truncate">Use {sessionClip.filename}</span>
              </button>
            )}
          </div>
        )}

        {exportToast && (
          <div
            role="status"
            aria-live="polite"
            className="absolute top-3 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-2 px-3 h-8 rounded-lg border border-emerald-500/40 bg-zinc-950/95 text-xs font-semibold text-emerald-300 shadow-xl whitespace-nowrap"
          >
            <Check size={13} className="text-emerald-400 shrink-0" />
            <span>{exportToast}</span>
            {netRunSec !== null && (
              <button
                type="button"
                onClick={handleLogTimedRun}
                className="ml-1 pl-2 border-l border-emerald-500/30 text-white hover:text-emerald-200 inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>Log {formatAnnotatorTimer(netRunSec)}s</span>
                <ArrowUpRight size={12} />
              </button>
            )}
          </div>
        )}

        {videoError && (
          <div className="absolute inset-0 z-20 bg-black/90 p-5 flex flex-col items-center justify-center gap-2 text-left max-w-md mx-auto">
            <AlertTriangle size={22} className="text-red-400 self-start" />
            <p className="text-sm font-semibold text-red-300">
              Unable to decode video
            </p>
            <p className="text-xs text-zinc-300 leading-relaxed">
              {videoError}
            </p>
          </div>
        )}
      </div>

      {/* Unified Compact Bottom Dock: Scrubber + Transport (with inline HUD Settings icon) + Start/Stop */}
      <div className="pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-3.5 lg:px-5 pt-2 pb-[max(0.625rem,calc(var(--safe-bottom)+0.375rem))] border-t border-zinc-800 bg-zinc-950 shrink-0">
        <div className="w-full max-w-6xl mx-auto flex flex-col gap-1.5">
          {/* Timeline Scrubber */}
          <div className="flex items-center gap-2">
            <span
              ref={timelineClockRef}
              className="font-mono tabular-nums text-xs text-zinc-300 w-10 shrink-0"
            >
              {formatAnnotatorTimer(currentTime)}
            </span>

            <div
              ref={scrubberRef}
              role="slider"
              tabIndex={0}
              aria-label="Video timeline"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration * 100) / 100}
              aria-valuenow={Math.round(currentTime * 100) / 100}
              onPointerDown={(e) => {
                isScrubbingRef.current = true;
                if (!scrubDragKindRef.current) {
                  scrubDragKindRef.current = "playhead";
                }
                e.currentTarget.setPointerCapture(e.pointerId);
                applyTimelineDrag(e.clientX, false);
              }}
              onPointerMove={(e) => {
                if (isScrubbingRef.current) applyTimelineDrag(e.clientX, true);
              }}
              onPointerUp={finishTimelineDrag}
              onPointerCancel={finishTimelineDrag}
              onLostPointerCapture={finishTimelineDrag}
              className="relative flex-1 h-8 sm:h-6 flex items-center cursor-pointer touch-none"
            >
              <div
                ref={scrubBubbleRef}
                style={{ display: "none", left: "0%" }}
                className="pointer-events-none absolute -top-6 -translate-x-1/2 z-30 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono tabular-nums text-[10px] font-semibold text-white shadow-lg whitespace-nowrap"
              />

              <div className="relative w-full h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                {isTrimmed && (
                  <div
                    ref={trimSpanBarRef}
                    className="absolute top-0 bottom-0 bg-white/30"
                    style={{
                      left: `${trimInPct}%`,
                      width: `${Math.max(0, trimOutPct - trimInPct)}%`,
                    }}
                  />
                )}
                {startPct !== null && stopPct !== null && stopPct > startPct && (
                  <div
                    ref={runSpanBarRef}
                    className="absolute top-0 bottom-0 bg-emerald-500/45"
                    style={{
                      left: `${startPct}%`,
                      width: `${stopPct - startPct}%`,
                    }}
                  />
                )}
              </div>

              {isTrimmed && (
                <>
                  <div
                    ref={trimInHandleRef}
                    role="slider"
                    aria-label="Trim start handle"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration * 100) / 100}
                    aria-valuenow={Math.round(resolvedTrim.startSec * 100) / 100}
                    title={`Drag In: ${formatAnnotatorTimer(resolvedTrim.startSec)}`}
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
                    ref={trimOutHandleRef}
                    role="slider"
                    aria-label="Trim end handle"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration * 100) / 100}
                    aria-valuenow={Math.round(resolvedTrim.endSec * 100) / 100}
                    title={`Drag Out: ${formatAnnotatorTimer(resolvedTrim.endSec)}`}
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

              {startPct !== null && (
                <div
                  ref={startHandleRef}
                  role="slider"
                  aria-label="Start mark handle"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration * 100) / 100}
                  aria-valuenow={Math.round((startSec ?? 0) * 100) / 100}
                  title={`Drag Start: ${formatAnnotatorTimer(startSec ?? 0)}`}
                  onPointerDown={(e) => {
                    scrubDragKindRef.current = "start";
                    isScrubbingRef.current = true;
                    scrubberRef.current?.setPointerCapture(e.pointerId);
                    e.stopPropagation();
                  }}
                  className="absolute top-0 bottom-0 w-1.5 rounded-full bg-emerald-400 -translate-x-1/2 z-20 cursor-ew-resize after:content-[''] after:absolute after:-inset-2"
                  style={{ left: `${startPct}%` }}
                />
              )}
              {stopPct !== null && (
                <div
                  ref={stopHandleRef}
                  role="slider"
                  aria-label="Stop mark handle"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration * 100) / 100}
                  aria-valuenow={Math.round((stopSec ?? 0) * 100) / 100}
                  title={`Drag Stop: ${formatAnnotatorTimer(stopSec ?? 0)}`}
                  onPointerDown={(e) => {
                    scrubDragKindRef.current = "stop";
                    isScrubbingRef.current = true;
                    scrubberRef.current?.setPointerCapture(e.pointerId);
                    e.stopPropagation();
                  }}
                  className="absolute top-0 bottom-0 w-1.5 rounded-full bg-red-500 -translate-x-1/2 z-20 cursor-ew-resize after:content-[''] after:absolute after:-inset-2"
                  style={{ left: `${stopPct}%` }}
                />
              )}

              <div
                ref={playheadBarRef}
                className="absolute top-0 bottom-0 w-1 rounded-full bg-white shadow -translate-x-1/2 z-30 pointer-events-none"
                style={{ left: `${playheadPct}%` }}
              />
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {netRunSec !== null && (
                <div className="inline-flex items-stretch h-7 rounded-lg border border-emerald-500/40 bg-emerald-500/15 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      if (stopSec !== null) seekTo(stopSec, false);
                    }}
                    title="Net elapsed run time (Start to Stop) — click to jump to Stop"
                    className="px-2 font-mono tabular-nums text-xs font-bold text-emerald-300 hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    {formatAnnotatorTimer(netRunSec)}
                  </button>
                  <button
                    type="button"
                    onClick={handleLogTimedRun}
                    aria-label="Log timed run"
                    title="Send exact run time & video clip to Log a Run"
                    className="px-2 bg-orange-600 hover:bg-orange-500 text-[11px] font-mono font-black uppercase tracking-wider text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <span>Log Run</span>
                    <ArrowUpRight size={11} />
                  </button>
                </div>
              )}
              <span className="font-mono tabular-nums text-xs text-zinc-500 w-10 text-right shrink-0">
                {formatAnnotatorTimer(
                  isTrimmed
                    ? resolvedTrim.endSec - resolvedTrim.startSec
                    : duration,
                )}
              </span>
            </div>
          </div>

          {/* Transport + Timing Grid: 2 rows on mobile (Transport line + Start/Stop line), 1 unified row on desktop */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[1fr_minmax(320px,410px)_1fr] items-center gap-x-1 gap-y-1.5">
            {/* Left Transport: [< 1f] [Play] [1f >] [In | Out] */}
            <div className="min-w-0 overflow-x-auto no-scrollbar flex items-center gap-1 flex-nowrap">
              <button
                type="button"
                disabled={!videoUrl}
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
                disabled={!videoUrl}
                onClick={handlePlayPause}
                aria-label={isPlaying ? "Pause" : "Play"}
                title="Play / Pause (Space)"
                className="min-w-[40px] h-9 px-2.5 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-950 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                {isPlaying ? <Pause size={15} /> : <Play size={15} />}
              </button>

              <button
                type="button"
                disabled={!videoUrl}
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

              {/* Optional Custom Trim In / Out (defaults to untrimmed) */}
              <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 overflow-hidden h-9 text-xs font-medium shrink-0">
                <button
                  type="button"
                  disabled={!videoUrl}
                  onClick={handleSetTrimIn}
                  title="Set trim start at current frame (Key I)"
                  className={cn(
                    "px-1.5 sm:px-2 h-full cursor-pointer transition-colors whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed",
                    resolvedTrim.startSec > 0.04
                      ? "bg-zinc-800 text-white font-semibold"
                      : "text-zinc-300 hover:text-white",
                  )}
                >
                  In
                </button>
                <button
                  type="button"
                  disabled={!videoUrl}
                  onClick={handleSetTrimOut}
                  title="Set trim end at current frame (Key O)"
                  className={cn(
                    "px-1.5 sm:px-2 h-full border-l border-zinc-800 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed",
                    duration > 0 && resolvedTrim.endSec < duration - 0.04
                      ? "bg-zinc-800 text-white font-semibold"
                      : "text-zinc-300 hover:text-white",
                  )}
                >
                  Out
                </button>
                {netRunSec !== null && (
                  <button
                    type="button"
                    onClick={handleAutoPadTrim}
                    title="Auto-trim 1s before Start and 1s after Stop"
                    className="px-1.5 sm:px-2 h-full border-l border-zinc-800 text-zinc-300 hover:text-white cursor-pointer transition-colors whitespace-nowrap"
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
                    className="px-1.5 h-full border-l border-zinc-800 text-zinc-400 hover:text-white cursor-pointer inline-flex items-center justify-center"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>

            {/* Start (Green Light) & Stop (Red Light): dedicated 2nd row on mobile, centered inline on lg+ */}
            <div className="col-span-2 row-start-2 lg:col-span-1 lg:col-start-2 lg:row-start-1 grid grid-cols-2 gap-1.5">
              {startSec === null ? (
                <button
                  type="button"
                  disabled={!videoUrl}
                  onClick={handleMarkStart}
                  title="Mark Start at current frame (Key 1)"
                  className="h-10 sm:h-9 px-3 rounded-lg bg-white hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Timer size={13} />
                  <span>Start</span>
                </button>
              ) : (
                <div className="flex items-stretch h-10 sm:h-9 rounded-lg border border-emerald-500/50 bg-emerald-500/15 overflow-hidden min-w-0">
                  <button
                    type="button"
                    onClick={handleMarkStart}
                    title="Update Start to current frame (Key 1)"
                    className="px-1.5 text-emerald-200 hover:bg-emerald-500/20 text-[11px] font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Start
                  </button>
                  <button
                    type="button"
                    aria-label="Nudge Start back 1 frame"
                    title="Nudge Start back 1 frame"
                    onClick={() => nudgeStartFrames(-1)}
                    className="px-1 border-l border-emerald-500/25 font-mono text-[11px] font-semibold text-emerald-200 hover:text-white hover:bg-emerald-500/25 inline-flex items-center justify-center whitespace-nowrap cursor-pointer shrink-0"
                  >
                    -1f
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(startSec, false)}
                    title="Jump to Start frame"
                    className="flex-1 min-w-0 px-1 border-l border-emerald-500/25 font-mono tabular-nums text-xs text-emerald-300 hover:text-white hover:bg-emerald-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                  >
                    {formatAnnotatorTimer(startSec)}
                  </button>
                  <button
                    type="button"
                    aria-label="Nudge Start forward 1 frame"
                    title="Nudge Start forward 1 frame"
                    onClick={() => nudgeStartFrames(1)}
                    className="px-1 border-l border-emerald-500/25 font-mono text-[11px] font-semibold text-emerald-200 hover:text-white hover:bg-emerald-500/25 inline-flex items-center justify-center whitespace-nowrap cursor-pointer shrink-0"
                  >
                    +1f
                  </button>
                  <button
                    type="button"
                    aria-label="Clear start mark"
                    title="Clear start mark"
                    onClick={() => {
                      liveStartSecRef.current = null;
                      setStartSec(null);
                      setExportResult(null);
                    }}
                    className="w-6 border-l border-emerald-500/30 text-emerald-300 hover:text-white hover:bg-emerald-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X size={11} />
                  </button>
                </div>
              )}

              {stopSec === null ? (
                <button
                  type="button"
                  disabled={!videoUrl}
                  onClick={handleMarkFinish}
                  title="Mark Stop at current frame (Key 2)"
                  className={cn(
                    "h-10 sm:h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed",
                    startSec !== null
                      ? "border-white bg-white text-zinc-950 hover:bg-zinc-200"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                  )}
                >
                  <Flag size={13} />
                  <span>Stop</span>
                </button>
              ) : (
                <div className="flex items-stretch h-10 sm:h-9 rounded-lg border border-red-500/50 bg-red-500/15 overflow-hidden min-w-0">
                  <button
                    type="button"
                    onClick={handleMarkFinish}
                    title="Update Stop to current frame (Key 2)"
                    className="px-1.5 text-red-200 hover:bg-red-500/20 text-[11px] font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Stop
                  </button>
                  <button
                    type="button"
                    aria-label="Nudge Stop back 1 frame"
                    title="Nudge Stop back 1 frame"
                    onClick={() => nudgeStopFrames(-1)}
                    className="px-1 border-l border-red-500/25 font-mono text-[11px] font-semibold text-red-200 hover:text-white hover:bg-red-500/25 inline-flex items-center justify-center whitespace-nowrap cursor-pointer shrink-0"
                  >
                    -1f
                  </button>
                  <button
                    type="button"
                    onClick={() => seekTo(stopSec, false)}
                    title="Jump to Stop frame"
                    className="flex-1 min-w-0 px-1 border-l border-red-500/25 font-mono tabular-nums text-xs text-red-300 hover:text-white hover:bg-red-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                  >
                    {formatAnnotatorTimer(stopSec)}
                  </button>
                  <button
                    type="button"
                    aria-label="Nudge Stop forward 1 frame"
                    title="Nudge Stop forward 1 frame"
                    onClick={() => nudgeStopFrames(1)}
                    className="px-1 border-l border-red-500/25 font-mono text-[11px] font-semibold text-red-200 hover:text-white hover:bg-red-500/25 inline-flex items-center justify-center whitespace-nowrap cursor-pointer shrink-0"
                  >
                    +1f
                  </button>
                  <button
                    type="button"
                    aria-label="Clear stop mark"
                    title="Clear stop mark"
                    onClick={() => {
                      liveStopSecRef.current = null;
                      setStopSec(null);
                      setExportResult(null);
                    }}
                    className="w-6 border-l border-red-500/30 text-red-300 hover:text-white hover:bg-red-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <X size={11} />
                  </button>
                </div>
              )}
            </div>

            {/* Right Utilities (outside overflow-x-auto so HUD popover never clips): [1x] [Mute] [HUD Settings] */}
            <div className="col-start-2 row-start-1 lg:col-start-3 flex items-center justify-end gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPlaybackRate(cycleVideoLabSpeedRate)}
                title="Cycle speed (S)"
                className="min-w-[36px] h-9 px-1.5 sm:px-2 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-mono tabular-nums text-zinc-200 hover:text-white cursor-pointer whitespace-nowrap"
              >
                {playbackRate}x
              </button>

              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? "Unmute preview" : "Mute preview"}
                className="hidden sm:inline-flex w-9 h-9 rounded-lg border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white items-center justify-center cursor-pointer"
              >
                {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>

              <div ref={hudMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setHudMenuOpen((v) => !v)}
                  aria-label="Stopwatch options"
                  aria-expanded={hudMenuOpen}
                  title={`Stopwatch HUD options (${hudScale.toFixed(2)}×)`}
                  className={cn(
                    "w-9 h-9 rounded-lg border inline-flex items-center justify-center transition-colors cursor-pointer",
                    hudMenuOpen
                      ? "border-white bg-zinc-800 text-white"
                      : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                  )}
                >
                  <Settings size={14} />
                </button>

                {hudMenuOpen && (
                  <div className="absolute right-0 bottom-full mb-1.5 z-50 w-60 sm:w-64 rounded-xl border border-zinc-800 bg-zinc-950 p-3 shadow-2xl flex flex-col gap-2.5 text-xs text-zinc-200">
                    <div className="flex flex-col gap-1.5">
                      <span className="text-zinc-300">Position</span>
                      <div
                        role="radiogroup"
                        aria-label="Timer position"
                        className="grid grid-cols-3 gap-1"
                      >
                        {HUD_POSITIONS.map((pos) => {
                          const isCurrentPos = hudPosition === pos.id;
                          return (
                            <button
                              key={pos.id}
                              type="button"
                              role="radio"
                              aria-checked={isCurrentPos}
                              aria-label={pos.label}
                              onClick={() => setHudPosition(pos.id)}
                              className={cn(
                                "h-7 px-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap",
                                isCurrentPos
                                  ? "border-white bg-white text-zinc-950 font-semibold"
                                  : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                              )}
                            >
                              {pos.shortLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-zinc-300 shrink-0">Size</span>
                      <input
                        type="range"
                        aria-label="Timer size"
                        min={HUD_SCALE_MIN}
                        max={HUD_SCALE_MAX}
                        step={HUD_SCALE_STEP}
                        value={hudScale}
                        onChange={(e) =>
                          setHudScale(clampHudScale(Number(e.target.value)))
                        }
                        className="flex-1 min-w-0 accent-white text-base cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() => setHudScale(1)}
                        title="Reset timer size to 1.00×"
                        className="h-7 px-1.5 rounded-md border border-zinc-800 bg-zinc-900 hover:border-zinc-600 font-mono tabular-nums text-[11px] text-zinc-200 hover:text-white cursor-pointer shrink-0"
                      >
                        {hudScale.toFixed(2)}×
                      </button>
                    </div>

                    {isPortrait && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-zinc-300">Safe area</span>
                        <button
                          type="button"
                          onClick={() => setVerticalSafeHud((v) => !v)}
                          className={cn(
                            "px-2.5 h-7 rounded-md border font-medium cursor-pointer transition-colors",
                            verticalSafeHud
                              ? "bg-white text-zinc-950 border-white font-semibold"
                              : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200",
                          )}
                        >
                          {verticalSafeHud ? "On" : "Off"}
                        </button>
                      </div>
                    )}

                    <div className="sm:hidden flex items-center justify-between gap-2 pt-0.5 border-t border-zinc-900">
                      <span className="text-zinc-300">Preview sound</span>
                      <button
                        type="button"
                        onClick={() => setIsMuted((m) => !m)}
                        className={cn(
                          "px-2.5 h-7 rounded-md border font-medium cursor-pointer transition-colors",
                          !isMuted
                            ? "bg-white text-zinc-950 border-white font-semibold"
                            : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200",
                        )}
                      >
                        {isMuted ? "Muted" : "On"}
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
                          <kbd className="font-mono text-zinc-200">I / O</kbd>
                          <span>Trim In / Out</span>
                          <kbd className="font-mono text-zinc-200">S</kbd>
                          <span>Cycle playback speed</span>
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
          subtitle={`${filename} · ${(effectiveExportTrim.isTrimmed
            ? effectiveExportTrim.endSec - effectiveExportTrim.startSec
            : duration
          ).toFixed(2)}s${
            effectiveExportTrim.mode === "auto-run"
              ? " (auto-trimmed run)"
              : effectiveExportTrim.isTrimmed
                ? " (trimmed)"
                : ""
          }`}
          shareTitle="APEX SPEED RUN"
          webCodecsSupported={webCodecsSupported}
          canvasWidth={srcW}
          canvasHeight={srcH}
          outputDurationSec={
            effectiveExportTrim.isTrimmed
              ? effectiveExportTrim.endSec - effectiveExportTrim.startSec
              : duration
          }
          nativeFps={probedMeta?.snappedFps ?? null}
          maxDimension={maxDimension}
          onChangeMaxDimension={setMaxDimension}
          fps={fps}
          onChangeFps={setFps}
          quality={quality}
          onChangeQuality={(nextQ) => {
            setQuality(nextQ);
            saveVideoLabExportPrefs({ quality: nextQ });
          }}
          toggles={[
            ...(canOfferAutoTrimToggle
              ? [
                  {
                    id: "stopwatch-autotrim",
                    label: "Auto-trim run",
                    checked: autoTrimRun,
                    onChange: setAutoTrimRun,
                  },
                ]
              : []),
            {
              id: "stopwatch-audio",
              label: "Audio",
              checked: includeAudio,
              onChange: (nextAudio) => {
                setIncludeAudio(nextAudio);
                saveVideoLabExportPrefs({ includeAudio: nextAudio });
              },
            },
            {
              id: "stopwatch-watermark",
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
          onCancelExport={handleCancelExport}
          onClose={() => {
            if (!isExporting) setShowExportModal(false);
          }}
          extraFinishedAction={
            netRunSec !== null ? (
              <button
                type="button"
                onClick={handleLogTimedRun}
                className="w-full min-h-[38px] px-3 rounded-xl border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 hover:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Log {formatAnnotatorTimer(netRunSec)}s run</span>
                <ArrowUpRight size={13} />
              </button>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
