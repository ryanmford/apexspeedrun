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
  ChevronLeft,
  ChevronRight,
  Download,
  Flag,
  Pause,
  Play,
  Timer,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { cn, createSlug } from "../../../lib/asr-utils";
import {
  formatAnnotatorTimer,
  matchCourseNameFromFilename,
  stepFrameTime,
} from "../../../lib/annotator-utils";
import {
  type ExportMaxDimension,
  type ExportQualityPreset,
  formatResolutionTag,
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
  computeStopwatchCourseBenchmark,
  type VideoLabSpeedRate,
  cycleVideoLabSpeedRate,
  OFFSCREEN_DECODER_VIDEO_CLASS,
  usePressHoldRepeat,
} from "../../../lib/video-lab-shared";
import { useAppStore } from "../../../store/useAppStore";
import { useDataStore } from "../../../store/useDataStore";
import { VideoLabExportModal } from "./VideoLabExportModal";

export interface ASRStopwatchToolProps {
  initialFile?: File | null;
  onConsumeInitialFile?: () => void;
  promotedClip?: VideoLabSharedClip | null;
  onConsumePromotedClip?: () => void;
  sessionClip?: VideoLabSharedClip | null;
  onSessionClipChange?: (clip: VideoLabSharedClip | null) => void;
  onRegisterReplaceTrigger?: (
    action: { label: string; disabled?: boolean; onClick: () => void } | null,
  ) => void;
}

const HUD_POSITIONS: { id: StopwatchHudPosition; label: string }[] = [
  { id: "top-center", label: "Top" },
  { id: "top-left", label: "Top left" },
  { id: "top-right", label: "Top right" },
  { id: "bottom-center", label: "Bottom" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "bottom-right", label: "Bottom right" },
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
  onRegisterReplaceTrigger,
}: ASRStopwatchToolProps) {
  const cMet = useDataStore((s) => s.cMet);
  const atMet = useDataStore((s) => s.atMet);
  const pinnedPlayerKey = useAppStore((s) => s.pinnedPlayerKey);
  const gen = useAppStore((s) => s.gen);
  const [searchParams] = useSearchParams();
  const initialCourseParam = searchParams.get("course")?.trim() || "";
  const [division, setDivision] = useState<"M" | "F">(() =>
    pinnedPlayerKey && atMet?.[pinnedPlayerKey]?.gender === "F" ? "F" : gen,
  );

  useEffect(() => {
    const pinnedGender = pinnedPlayerKey
      ? atMet?.[pinnedPlayerKey]?.gender
      : undefined;
    if (pinnedGender === "M" || pinnedGender === "F") {
      setDivision(pinnedGender);
    }
  }, [pinnedPlayerKey, atMet]);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const probeReqRef = useRef(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const lastHudBoxRef = useRef<StopwatchHudBox | null>(null);
  const hudDragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    hitHud: boolean;
    moved: boolean;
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

  // Overlay & export options (top-center default + continuous seamless scaling; 4K + High + native FPS default)
  const [labelText, setLabelText] = useState<string>(initialCourseParam);
  const [showOverlayLabel, setShowOverlayLabel] = useState<boolean>(true);
  const [hudPosition, setHudPosition] =
    useState<StopwatchHudPosition>("top-center");
  const [hudScale, setHudScale] = useState<number>(1);
  const [isHoveringHud, setIsHoveringHud] = useState(false);
  const [verticalSafeHud, setVerticalSafeHud] = useState<boolean>(true);
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);
  const [showWatermark, setShowWatermark] = useState<boolean>(true);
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
  const webCodecsSupported = useMemo(() => isWebCodecsMp4Supported(), []);

  // Course lookup for optional instant LQ
  const courseList = useMemo(() => Object.values(cMet || {}), [cMet]);
  const matchedCourse = useMemo(() => {
    const q = labelText.trim().toLowerCase();
    if (!q) return null;
    const qSlug = createSlug(q);
    return (
      courseList.find(
        (c) =>
          c.name.toLowerCase() === q ||
          (qSlug.length > 0 && createSlug(c.name) === qSlug),
      ) ?? null
    );
  }, [labelText, courseList]);

  useEffect(() => {
    if (!initialCourseParam || courseList.length === 0) return;
    setLabelText((prev) => {
      if (prev.trim() && prev.trim() !== initialCourseParam) return prev;
      const paramSlug = createSlug(initialCourseParam);
      const found = courseList.find(
        (c) =>
          c.name.toLowerCase() === initialCourseParam.toLowerCase() ||
          (paramSlug.length > 0 && createSlug(c.name) === paramSlug),
      );
      return found ? found.name : prev || initialCourseParam;
    });
  }, [initialCourseParam, courseList]);

  const srcW = probedMeta?.width ?? videoDims?.width ?? 0;
  const srcH = probedMeta?.height ?? videoDims?.height ?? 0;
  const isPortrait = srcH > srcW && srcW > 0;
  const resTag =
    probedMeta?.resolutionTag ??
    (srcW > 0 && srcH > 0 ? formatResolutionTag(srcW, srcH) : "");

  const clockState = useMemo(
    () => computeStopwatchClock(currentTime, startSec, stopSec),
    [currentTime, startSec, stopSec],
  );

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

  const { courseRecordSec, predictedLq, beatsCr, crDeltaSec } = useMemo(
    () =>
      computeStopwatchCourseBenchmark(
        matchedCourse,
        division,
        clockState.finalSec,
      ),
    [matchedCourse, division, clockState.finalSec],
  );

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

  const loadFile = useCallback(
    (
      file: File,
      preset?: {
        startSec?: number | null;
        stopSec?: number | null;
        label?: string;
      },
    ) => {
      setVideoUrl((prev) => {
        if (prev) {
          try {
            URL.revokeObjectURL(prev);
          } catch {
            // Ignore
          }
        }
        return URL.createObjectURL(file);
      });
      setSourceFile(file);
      setFilename(file.name || "run.mp4");
      setProbedMeta(null);
      setVideoDims(null);
      setDuration(0);
      setCurrentTime(preset?.startSec ?? 0);
      setIsPlaying(false);
      setStartSec(preset?.startSec ?? null);
      setStopSec(preset?.stopSec ?? null);
      setTrimInSec(0);
      setTrimOutSec(null);
      setVideoError(null);
      setExportResult(null);
      setExportError(null);

      if (preset?.label) {
        setLabelText(preset.label);
      } else if (!initialCourseParam && courseList.length > 0) {
        const autoCourse = matchCourseNameFromFilename(
          file.name,
          courseList.map((c) => c.name),
        );
        if (autoCourse) {
          setLabelText(autoCourse);
        }
      }

      const reqId = ++probeReqRef.current;
      void probeVideoFile(file).then((meta) => {
        if (probeReqRef.current !== reqId || !meta) return;
        setProbedMeta(meta);
        setFps(meta.snappedFps);
        setVerticalSafeHud(meta.height > meta.width);
      });
    },
    [courseList, initialCourseParam],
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
      label: labelText.trim() || undefined,
      courseName: matchedCourse?.name || labelText.trim() || undefined,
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
    labelText,
    matchedCourse,
  ]);

  useEffect(() => {
    if (!onSessionClipChange || !sourceFile || !videoUrl) return;
    onSessionClipChange(buildSharedClipPayload());
  }, [onSessionClipChange, sourceFile, videoUrl, buildSharedClipPayload]);

  const drawCanvasFrame = useCallback(
    (overrideTime?: number) => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (
        !video ||
        !canvas ||
        video.readyState < 2 ||
        video.videoWidth <= 0 ||
        video.videoHeight <= 0
      ) {
        return;
      }

      if (
        canvas.width !== video.videoWidth ||
        canvas.height !== video.videoHeight
      ) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
      }

      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) return;

      const t = overrideTime ?? video.currentTime;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const clock = computeStopwatchClock(t, startSec, stopSec);
      lastHudBoxRef.current = renderStopwatchHudToCanvas(
        ctx,
        canvas.width,
        canvas.height,
        {
          elapsedSec: clock.elapsedSec,
          state: clock.state,
          position: hudPosition,
          scale: hudScale,
          label: showOverlayLabel ? labelText : undefined,
          verticalSafeHud,
        },
      );
    },
    [
      startSec,
      stopSec,
      hudPosition,
      hudScale,
      showOverlayLabel,
      labelText,
      verticalSafeHud,
    ],
  );

  useEffect(() => {
    drawCanvasFrame();
  }, [drawCanvasFrame, currentTime]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
    v.muted = isMuted;
  }, [playbackRate, isMuted, videoUrl]);

  // Smooth 60fps canvas loop while playing (loops seamlessly back to trim In or 0:00)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v && !v.paused && !v.ended) {
        const t = v.currentTime;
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
          setCurrentTime(loopStart);
          drawCanvasFrame(loopStart);
          if (v.paused) {
            void v.play().catch(() => setIsPlaying(false));
          }
          rafId = requestAnimationFrame(tick);
          return;
        }
        setCurrentTime(t);
        drawCanvasFrame(t);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    isPlaying,
    drawCanvasFrame,
    isTrimmed,
    resolvedTrim.startSec,
    resolvedTrim.endSec,
  ]);

  const seekTo = useCallback(
    (targetSec: number, pauseIfPlaying = false) => {
      const v = videoRef.current;
      if (!v || duration <= 0) return;
      if (pauseIfPlaying) {
        if (!v.paused) v.pause();
        if (isPlayingRef.current) setIsPlaying(false);
      }
      const clamped = Math.max(0, Math.min(duration, targetSec));
      allowOutsideTrimEndRef.current =
        isTrimmed && clamped >= resolvedTrim.endSec - 0.02;
      v.currentTime = clamped;
      setCurrentTime(clamped);
      drawCanvasFrame(clamped);
      if (
        !pauseIfPlaying &&
        isPlayingRef.current &&
        v.paused &&
        clamped < duration - 0.015
      ) {
        void v.play().catch(() => setIsPlaying(false));
      }
    },
    [duration, isTrimmed, resolvedTrim.endSec, drawCanvasFrame],
  );

  const handlePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (!v || !videoUrl) return;
    if (v.paused) {
      const beginEdge = isTrimmed ? resolvedTrim.startSec : 0;
      const endEdge = isTrimmed ? resolvedTrim.endSec : duration;
      if (v.currentTime >= endEdge - 0.04 || v.currentTime < beginEdge - 0.04) {
        v.currentTime = beginEdge;
        setCurrentTime(beginEdge);
      }
      void v
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    } else {
      v.pause();
      setIsPlaying(false);
    }
  }, [videoUrl, isTrimmed, resolvedTrim, duration]);

  const stepFrames = useCallback(
    (deltaFrames: number) => {
      const v = videoRef.current;
      if (!v || duration <= 0) return;
      if (!v.paused) {
        v.pause();
        setIsPlaying(false);
      }
      const next = stepFrameTime(v.currentTime, deltaFrames, fps, duration);
      v.currentTime = next;
      setCurrentTime(next);
      drawCanvasFrame(next);
    },
    [duration, fps, drawCanvasFrame],
  );

  const handleSetTrimIn = useCallback(() => {
    if (duration <= 0) return;
    const t = Number(currentTime.toFixed(3));
    setTrimInSec(t);
    if (trimOutSec !== null && trimOutSec <= t + 0.1) {
      setTrimOutSec(null);
    }
    setExportResult(null);
  }, [duration, currentTime, trimOutSec]);

  const handleSetTrimOut = useCallback(() => {
    if (duration <= 0) return;
    const t = Number(currentTime.toFixed(3));
    if (t <= trimInSec + 0.1) {
      setTrimInSec(0);
    }
    setTrimOutSec(t);
    setExportResult(null);
  }, [duration, currentTime, trimInSec]);

  const handleResetTrim = useCallback(() => {
    setTrimInSec(0);
    setTrimOutSec(null);
    setExportResult(null);
  }, []);

  // Hit-test HUD timer card on canvas for direct drag-to-snap repositioning & wheel scaling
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
    if (e.button !== 0) return;
    const hit = resolveCanvasHit(e.clientX, e.clientY);
    hudDragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      hitHud: Boolean(hit?.hitHud),
      moved: false,
    };
    if (hit?.hitHud) {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = hudDragRef.current;
    const hit = resolveCanvasHit(e.clientX, e.clientY);
    if (!drag) {
      setIsHoveringHud(Boolean(hit?.hitHud));
      return;
    }
    if (!drag.hitHud) return;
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
    const drag = hudDragRef.current;
    hudDragRef.current = null;
    if (drag?.hitHud && e.currentTarget.hasPointerCapture(e.pointerId)) {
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
    const t = currentTime;
    setStartSec(t);
    if (stopSec !== null && stopSec <= t + 0.01) {
      setStopSec(null);
    }
    setExportResult(null);
  }, [videoUrl, currentTime, stopSec]);

  const handleMarkFinish = useCallback(() => {
    if (!videoUrl) return;
    const t = currentTime;
    if (startSec === null) {
      setStartSec(0);
      if (t > 0.01) setStopSec(t);
    } else if (t > startSec + 0.005) {
      setStopSec(t);
    } else if (Math.abs(t - startSec) <= 0.005) {
      const frameStep = 1 / Math.max(24, fps);
      const upper = duration > 0 ? duration : startSec + frameStep;
      if (upper > startSec + 0.005) {
        setStopSec(Math.min(upper, startSec + frameStep));
      }
    } else {
      setStopSec(startSec);
      setStartSec(t);
    }
    setExportResult(null);
  }, [videoUrl, currentTime, startSec, fps, duration]);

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

  const handleExport = useCallback(async () => {
    if (!videoUrl || startSec === null || isExporting) return;
    if (!isWebCodecsMp4Supported()) {
      setExportError(
        "This browser does not support video export. Open in Chrome, Safari 16.4+, or Edge.",
      );
      return;
    }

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
      const res = await exportStopwatchMp4({
        videoUrl,
        sourceFile,
        startSec,
        stopSec,
        trimPad: "full",
        trimInSec: resolvedTrim.startSec,
        trimOutSec: isTrimmed ? resolvedTrim.endSec : null,
        hudPosition,
        hudScale,
        label: showOverlayLabel ? labelText : undefined,
        showWatermark,
        verticalSafeHud,
        maxDimension,
        quality,
        includeAudio,
        fps,
        signal: abort.signal,
        onProgress: setExportProgress,
      });
      const url = URL.createObjectURL(res.blob);
      setExportResult({ result: res, url });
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
    videoUrl,
    sourceFile,
    startSec,
    stopSec,
    resolvedTrim,
    isTrimmed,
    hudPosition,
    hudScale,
    showOverlayLabel,
    labelText,
    showWatermark,
    verticalSafeHud,
    maxDimension,
    quality,
    includeAudio,
    fps,
    isExporting,
  ]);

  // Register clean top-bar Replace action while clip is loaded
  useEffect(() => {
    if (!onRegisterReplaceTrigger) return;
    if (!videoUrl) {
      onRegisterReplaceTrigger(null);
      return;
    }
    onRegisterReplaceTrigger({
      label: "Replace",
      disabled: isExporting,
      onClick: () => {
        replaceInputRef.current?.click();
      },
    });
    return () => onRegisterReplaceTrigger(null);
  }, [onRegisterReplaceTrigger, videoUrl, isExporting]);

  const scrubFromClientX = (clientX: number) => {
    const track = scrubberRef.current;
    if (!track || duration <= 0) return;
    const rect = track.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    seekTo(pct * duration, false);
  };

  if (!videoUrl) {
    return (
      <div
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
        className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8 bg-zinc-950 text-zinc-100"
      >
        <div
          className={cn(
            "w-full max-w-md rounded-2xl border border-dashed p-5 sm:p-7 bg-zinc-900/40 flex flex-col items-start gap-4 text-left transition-colors",
            isDraggingFile
              ? "border-white bg-zinc-900"
              : "border-zinc-800 hover:border-zinc-700",
          )}
        >
          <div className="flex items-center gap-3 min-w-0 w-full">
            <div className="w-10 h-10 rounded-xl border border-zinc-800 bg-zinc-950 flex items-center justify-center text-white shrink-0">
              <Timer size={19} />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-bold text-white truncate">
                Stopwatch
              </h1>
              {labelText.trim() && (
                <p className="text-xs text-zinc-400 truncate">
                  {matchedCourse?.name || labelText.trim()}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full">
            <label className="min-h-[44px] px-5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer">
              <Upload size={16} />
              <span>Load video</span>
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm,video/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) loadFile(f);
                  e.target.value = "";
                }}
              />
            </label>

            {sessionClip?.file && (
              <button
                type="button"
                onClick={() =>
                  loadFile(sessionClip.file, {
                    startSec: sessionClip.startSec,
                    stopSec: sessionClip.stopSec,
                    label: sessionClip.label,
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
    );
  }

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

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden bg-zinc-950 text-zinc-100">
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

      {/* Left: Flexible Zero-Scroll Video Stage + Scrubber + Single-Line 1f Transport */}
      <div className="flex-1 lg:flex-[3] flex flex-col min-h-0 min-w-0 bg-black lg:border-r border-zinc-800">
        <div
          onWheel={handleStageWheel}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              handlePlayPause();
            }
          }}
          className="relative w-full flex-1 min-h-[130px] bg-black flex items-center justify-center overflow-hidden cursor-pointer select-none"
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={() => {
              hudDragRef.current = null;
            }}
            onPointerLeave={() => setIsHoveringHud(false)}
            className={cn(
              "max-w-full max-h-full w-auto h-auto object-contain touch-none",
              isHoveringHud ? "cursor-move" : "cursor-pointer",
            )}
          />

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

          <video
            ref={videoRef}
            src={videoUrl}
            preload="auto"
            playsInline
            muted={isMuted}
            controls={false}
            className={OFFSCREEN_DECODER_VIDEO_CLASS}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              const dur = Number.isFinite(v.duration) ? v.duration : 0;
              setDuration(dur);
              if (v.videoWidth > 0 && v.videoHeight > 0) {
                setVideoDims({ width: v.videoWidth, height: v.videoHeight });
                setVerticalSafeHud(v.videoHeight > v.videoWidth);
                setVideoError(null);
                drawCanvasFrame(v.currentTime);
              } else {
                setVideoError(
                  "Browser could not decode this video codec. Open in Safari or use standard H.264.",
                );
              }
            }}
            onLoadedData={() => drawCanvasFrame()}
            onCanPlay={() => drawCanvasFrame()}
            onSeeked={(e) => {
              setCurrentTime(e.currentTarget.currentTime);
              drawCanvasFrame(e.currentTarget.currentTime);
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
              setCurrentTime(loopStart);
              drawCanvasFrame(loopStart);
              void v.play().catch(() => setIsPlaying(false));
            }}
            onError={() =>
              setVideoError(
                "Browser could not decode this video file. Try Safari or another clip.",
              )
            }
          />
        </div>

        {/* Compact Scrubber + Single-Line 1f & Custom Trim Transport */}
        <div className="px-3 sm:px-4 py-2 border-t border-zinc-800 bg-zinc-950 flex flex-col gap-1.5 shrink-0">
          {/* Timeline Scrubber */}
          <div className="flex items-center gap-2.5">
            <span className="font-mono tabular-nums text-xs text-zinc-300 w-11 shrink-0">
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
                e.currentTarget.setPointerCapture(e.pointerId);
                scrubFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) scrubFromClientX(e.clientX);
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
              className="relative flex-1 h-8 flex items-center cursor-pointer touch-none"
            >
              <div className="relative w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                {isTrimmed && (
                  <div
                    className="absolute top-0 bottom-0 bg-white/30"
                    style={{
                      left: `${trimInPct}%`,
                      width: `${Math.max(0, trimOutPct - trimInPct)}%`,
                    }}
                  />
                )}
                {startPct !== null && stopPct !== null && stopPct > startPct && (
                  <div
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
                    title={`In: ${formatAnnotatorTimer(resolvedTrim.startSec)}`}
                    className="absolute top-1.5 bottom-1.5 w-1 rounded-sm bg-zinc-200 -translate-x-1/2 pointer-events-none"
                    style={{ left: `${trimInPct}%` }}
                  />
                  <div
                    title={`Out: ${formatAnnotatorTimer(resolvedTrim.endSec)}`}
                    className="absolute top-1.5 bottom-1.5 w-1 rounded-sm bg-zinc-200 -translate-x-1/2 pointer-events-none"
                    style={{ left: `${trimOutPct}%` }}
                  />
                </>
              )}

              {startPct !== null && (
                <div
                  title={`Start: ${formatAnnotatorTimer(startSec ?? 0)}`}
                  className="absolute top-1 bottom-1 w-1 rounded-full bg-emerald-400 -translate-x-1/2 pointer-events-none"
                  style={{ left: `${startPct}%` }}
                />
              )}
              {stopPct !== null && (
                <div
                  title={`Stop: ${formatAnnotatorTimer(stopSec ?? 0)}`}
                  className="absolute top-1 bottom-1 w-1 rounded-full bg-red-500 -translate-x-1/2 pointer-events-none"
                  style={{ left: `${stopPct}%` }}
                />
              )}

              <div
                className="absolute top-0.5 bottom-0.5 w-1 rounded-full bg-white shadow -translate-x-1/2 pointer-events-none"
                style={{ left: `${playheadPct}%` }}
              />
            </div>

            <span className="font-mono tabular-nums text-xs text-zinc-500 w-11 text-right shrink-0">
              {formatAnnotatorTimer(
                isTrimmed
                  ? resolvedTrim.endSec - resolvedTrim.startSec
                  : duration,
              )}
            </span>
          </div>

          {/* Strictly Single-Line Transport: [< 1f] [Play] [1f >] [In | Out] --- [1x] [Audio] [Options] */}
          <div className="flex items-center justify-between gap-1 overflow-x-auto no-scrollbar flex-nowrap">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                aria-label="Back 1 frame"
                title="Back 1 frame — hold to scrub (Left arrow)"
                onPointerDown={(e) => startHoldPointerDown(-1, e)}
                onPointerUp={stopHold}
                onPointerLeave={stopHold}
                onPointerCancel={stopHold}
                onClick={() => handleClickFallback(-1)}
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
                onPointerDown={(e) => startHoldPointerDown(1, e)}
                onPointerUp={stopHold}
                onPointerLeave={stopHold}
                onPointerCancel={stopHold}
                onClick={() => handleClickFallback(1)}
                className="min-w-[44px] min-h-[44px] px-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-white text-xs font-mono font-semibold inline-flex items-center justify-center gap-0.5 cursor-pointer select-none whitespace-nowrap"
              >
                <span>1f</span>
                <ChevronRight size={14} />
              </button>

              {/* Optional Custom Trim In / Out (defaults to untrimmed) */}
              <div className="flex items-center rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden min-h-[44px] text-xs font-medium shrink-0">
                <button
                  type="button"
                  onClick={handleSetTrimIn}
                  title="Set trim start at current frame (Key I)"
                  className={cn(
                    "px-2.5 min-h-[44px] cursor-pointer transition-colors whitespace-nowrap",
                    resolvedTrim.startSec > 0.04
                      ? "bg-zinc-800 text-white font-semibold"
                      : "text-zinc-300 hover:text-white",
                  )}
                >
                  In
                </button>
                <button
                  type="button"
                  onClick={handleSetTrimOut}
                  title="Set trim end at current frame (Key O)"
                  className={cn(
                    "px-2.5 min-h-[44px] border-l border-zinc-800 cursor-pointer transition-colors whitespace-nowrap",
                    duration > 0 && resolvedTrim.endSec < duration - 0.04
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
                    className="px-2 min-h-[44px] border-l border-zinc-800 text-zinc-400 hover:text-white cursor-pointer inline-flex items-center justify-center"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPlaybackRate(cycleVideoLabSpeedRate)}
                title="Cycle speed (S)"
                className="min-w-[42px] min-h-[44px] px-2 rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-xs font-mono tabular-nums text-zinc-200 hover:text-white cursor-pointer whitespace-nowrap"
              >
                {playbackRate}x
              </button>

              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? "Unmute preview" : "Mute preview"}
                className="min-w-[42px] min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300 hover:text-white inline-flex items-center justify-center cursor-pointer"
              >
                {isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right / Bottom: Zero-Scroll Timing, Start/Stop, Visible Title & HUD Controls + Export Popout Trigger */}
      <aside className="w-full lg:w-[380px] xl:w-[410px] shrink-0 lg:overflow-y-auto p-2.5 sm:p-3.5 lg:p-4 flex flex-col gap-2.5 text-left bg-zinc-950 border-t lg:border-t-0 border-zinc-800">
        <div
          className={cn(
            "rounded-2xl border bg-zinc-900/60 p-2.5 sm:p-3.5 flex flex-col gap-2 transition-colors",
            clockState.state === "finished"
              ? "border-red-500/45"
              : clockState.state === "running"
                ? "border-emerald-500/45"
                : "border-zinc-800",
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono tabular-nums text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {formatAnnotatorTimer(clockState.elapsedSec)}
            </span>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
              {matchedCourse && (
                <div
                  role="group"
                  aria-label="Course record division"
                  className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 overflow-hidden h-8 font-mono text-[11px] font-semibold"
                >
                  <button
                    type="button"
                    onClick={() => setDivision("M")}
                    aria-pressed={division === "M"}
                    title={
                      division === "M" && courseRecordSec !== null
                        ? `Men's CR: ${courseRecordSec.toFixed(2)}s`
                        : "Grade against Men's Course Record"
                    }
                    className={cn(
                      "px-2 h-full cursor-pointer transition-colors",
                      division === "M"
                        ? "bg-white text-zinc-950"
                        : "text-zinc-400 hover:text-white",
                    )}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    onClick={() => setDivision("F")}
                    aria-pressed={division === "F"}
                    title={
                      division === "F" && courseRecordSec !== null
                        ? `Women's CR: ${courseRecordSec.toFixed(2)}s`
                        : "Grade against Women's Course Record"
                    }
                    className={cn(
                      "px-2 h-full border-l border-zinc-800 cursor-pointer transition-colors",
                      division === "F"
                        ? "bg-white text-zinc-950"
                        : "text-zinc-400 hover:text-white",
                    )}
                  >
                    F
                  </button>
                </div>
              )}

              {predictedLq !== null ? (
                <span
                  className={cn(
                    "font-mono tabular-nums text-xs font-semibold shrink-0",
                    beatsCr ? "text-amber-300" : "text-emerald-400",
                  )}
                >
                  {predictedLq.toFixed(2)} LQ
                  {beatsCr
                    ? crDeltaSec !== null
                      ? ` · NEW CR (${crDeltaSec.toFixed(2)}s)`
                      : " · NEW CR"
                    : ""}
                </span>
              ) : (
                resTag && (
                  <span className="font-mono tabular-nums text-xs text-zinc-500 shrink-0">
                    {resTag} · {fps}fps
                  </span>
                )
              )}
            </div>
          </div>

          {/* 1-Row Start (Green Light) & Stop (Red Light) */}
          <div className="grid grid-cols-2 gap-2">
            {startSec === null ? (
              <button
                type="button"
                onClick={handleMarkStart}
                title="Mark Start at current frame (Key 1)"
                className="min-h-[44px] px-3 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Timer size={14} />
                <span>Start</span>
              </button>
            ) : (
              <div className="flex items-stretch min-h-[44px] rounded-xl border border-emerald-500/50 bg-emerald-500/15 overflow-hidden">
                <button
                  type="button"
                  onClick={handleMarkStart}
                  title="Update Start to current frame (Key 1)"
                  className="px-2.5 text-emerald-200 hover:bg-emerald-500/20 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                >
                  Start
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(startSec, false)}
                  title="Jump to Start frame"
                  className="flex-1 px-1.5 border-l border-emerald-500/25 font-mono tabular-nums text-xs text-emerald-300 hover:text-white hover:bg-emerald-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                >
                  {formatAnnotatorTimer(startSec)}
                </button>
                <button
                  type="button"
                  aria-label="Clear start mark"
                  title="Clear start mark"
                  onClick={() => {
                    setStartSec(null);
                    setStopSec(null);
                  }}
                  className="w-8 border-l border-emerald-500/30 text-emerald-300 hover:text-white hover:bg-emerald-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {stopSec === null ? (
              <button
                type="button"
                onClick={handleMarkFinish}
                title="Mark Stop at current frame (Key 2)"
                className={cn(
                  "min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer",
                  startSec !== null
                    ? "border-white bg-white text-zinc-950 hover:bg-zinc-200"
                    : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600",
                )}
              >
                <Flag size={14} />
                <span>Stop</span>
              </button>
            ) : (
              <div className="flex items-stretch min-h-[44px] rounded-xl border border-red-500/50 bg-red-500/15 overflow-hidden">
                <button
                  type="button"
                  onClick={handleMarkFinish}
                  title="Update Stop to current frame (Key 2)"
                  className="px-2.5 text-red-200 hover:bg-red-500/20 text-xs font-semibold inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                >
                  Stop
                </button>
                <button
                  type="button"
                  onClick={() => seekTo(stopSec, false)}
                  title="Jump to Stop frame"
                  className="flex-1 px-1.5 border-l border-red-500/25 font-mono tabular-nums text-xs text-red-300 hover:text-white hover:bg-red-500/20 inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
                >
                  {formatAnnotatorTimer(stopSec)}
                </button>
                <button
                  type="button"
                  aria-label="Clear stop mark"
                  title="Clear stop mark"
                  onClick={() => setStopSec(null)}
                  className="w-8 border-l border-red-500/30 text-red-300 hover:text-white hover:bg-red-500/25 inline-flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X size={13} />
                </button>
              </div>
            )}
          </div>

          {/* Visible 1-Row Overlay Course / Title Input (16px text-base prevents iOS Safari zoom) */}
          <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-800/80">
            <input
              id="stopwatch-label-input"
              aria-label="Course or overlay title"
              type="text"
              list="asr-stopwatch-courses"
              value={labelText}
              onChange={(e) => setLabelText(e.target.value)}
              placeholder="Course or title..."
              className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-zinc-800 bg-zinc-950 text-base text-white placeholder:text-zinc-500 focus:border-zinc-500 outline-none"
            />
            <datalist id="asr-stopwatch-courses">
              {courseList.map((c) => (
                <option key={c.name} value={c.name} />
              ))}
            </datalist>
            <button
              type="button"
              onClick={() => setShowOverlayLabel((v) => !v)}
              title="Toggle title on video overlay"
              className={cn(
                "h-9 px-2.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer shrink-0",
                showOverlayLabel
                  ? "border-zinc-700 bg-zinc-950 text-zinc-200 hover:text-white"
                  : "border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300",
              )}
            >
              {showOverlayLabel ? "Title on" : "Title off"}
            </button>
          </div>

          {/* 1-Line Timer Position + Seamless Continuous Size Slider + Portrait Safe Area */}
          <div className="flex items-center gap-1.5">
            <select
              id="stopwatch-corner-select"
              aria-label="Timer position"
              title="Timer position (or drag timer directly on video)"
              value={hudPosition}
              onChange={(e) =>
                setHudPosition(e.target.value as StopwatchHudPosition)
              }
              className="h-9 px-2.5 rounded-xl border border-zinc-800 bg-zinc-950 text-base text-white [color-scheme:dark] outline-none focus:border-zinc-500 cursor-pointer shrink-0"
            >
              {HUD_POSITIONS.map((pos) => (
                <option
                  key={pos.id}
                  value={pos.id}
                  className="bg-zinc-950 text-zinc-100"
                >
                  {pos.label}
                </option>
              ))}
            </select>

            <input
              type="range"
              aria-label="Timer size"
              title="Scale timer size (+ / - keys)"
              min={HUD_SCALE_MIN}
              max={HUD_SCALE_MAX}
              step={HUD_SCALE_STEP}
              value={hudScale}
              onChange={(e) => setHudScale(clampHudScale(Number(e.target.value)))}
              className="flex-1 min-w-0 accent-white text-base cursor-pointer"
            />

            <button
              type="button"
              onClick={() => setHudScale(1)}
              title="Reset timer size to 1.00×"
              className="h-9 px-2 rounded-xl border border-zinc-800 bg-zinc-950 hover:border-zinc-600 font-mono tabular-nums text-xs text-zinc-200 hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
            >
              {hudScale.toFixed(2)}×
            </button>

            {isPortrait && (
              <button
                type="button"
                onClick={() => setVerticalSafeHud((v) => !v)}
                title="Keep timer clear of vertical Reels/Shorts chrome"
                className={cn(
                  "h-9 px-2.5 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer shrink-0",
                  verticalSafeHud
                    ? "border-zinc-700 bg-zinc-950 text-zinc-200 hover:text-white"
                    : "border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300",
                )}
              >
                Safe
              </button>
            )}
          </div>
        </div>

        {/* Primary Export Button -> Opens Unified 4K Native-FPS Export Popout */}
        <button
          type="button"
          disabled={startSec === null}
          onClick={() => {
            if (videoRef.current && !videoRef.current.paused) {
              videoRef.current.pause();
            }
            setIsPlaying(false);
            setShowExportModal(true);
          }}
          className="w-full min-h-[44px] px-4 rounded-xl bg-white hover:bg-zinc-200 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download size={15} />
          <span>Export</span>
        </button>
      </aside>

      {showExportModal && (
        <VideoLabExportModal
          subtitle={`${
            matchedCourse?.name || labelText.trim() || filename
          } · ${(isTrimmed
            ? resolvedTrim.endSec - resolvedTrim.startSec
            : duration
          ).toFixed(2)}s${isTrimmed ? " (trimmed)" : ""}`}
          shareTitle={
            matchedCourse?.name || labelText.trim() || "APEX SPEED RUN"
          }
          webCodecsSupported={webCodecsSupported}
          canvasWidth={srcW}
          canvasHeight={srcH}
          outputDurationSec={
            isTrimmed ? resolvedTrim.endSec - resolvedTrim.startSec : duration
          }
          nativeFps={probedMeta?.snappedFps ?? null}
          maxDimension={maxDimension}
          onChangeMaxDimension={setMaxDimension}
          fps={fps}
          onChangeFps={setFps}
          quality={quality}
          onChangeQuality={setQuality}
          toggles={[
            {
              id: "stopwatch-audio",
              label: "Audio",
              checked: includeAudio,
              onChange: setIncludeAudio,
            },
            {
              id: "stopwatch-watermark",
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
