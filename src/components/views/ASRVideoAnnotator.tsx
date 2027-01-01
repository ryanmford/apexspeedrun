import React, { useRef, useState, useEffect, useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { cn, createSlug } from "../../lib/asr-utils";
import {
  type AnnotatorKeyframe, type AnnotatorMask,
  type AnnotatorShape, type AnnotatorShapeType, type AnnotatorToolId,
  type Point2D, type VertexHit, DEFAULT_FREEZE_DURATION,
  SHAPE_PRESETS, TOOL_PRESETS,
  anchorTimestampToPresentedFrame,
  buildDefaultStampedShapePoints, buildSeededKeyframesFromTimingMarks,
  computeUntrimmedDeadAirSec, evaluateRulesQa, findCrossedKeyframe, findNearbyKeyframe,
  flipLaserShapeAndNote, formatAnnotatorTimer, getDefaultCaptionForTool,
  inferKeyframeLabel, isBlueLaserColor, isOrangeLaserColor,
  isStartAnchorKeyframe, isStopAnchorKeyframe, makeId,
  matchCourseNameFromFilename, mergeRuleCaption,
  parseExpectedCheckpointCount, removeOrphanedLaserCaption,
  renumberCheckpointLabels, resolveTrimBounds,
  shouldInterceptDirectExportForGuardrails, sortKeyframes,
  stepFrameTime, stepPresentedFrameTime,
} from "../../lib/annotator-utils";
import {
  type ExportMaxDimension,
  type ExportQualityPreset,
  type ProbedVideoMeta,
  deliverCompletedMp4Export,
  formatResolutionTag,
  playFreezeCuePreview, probeVideoFile,
} from "../../lib/annotator-export";
import { useLocalReceiptsSummary } from "../../hooks/useLocalReceiptsSummary";
import { matchesCourseReceipt } from "../../lib/submission-utils";
import { useDataStore } from "../../store/useDataStore";
import { AnnotatorStageToolbar, ZOOM_LEVELS, type ZoomLevel, type AnnotatorDrawingState } from "./annotator/AnnotatorStageToolbar";
import { AnnotatorTransportBar } from "./annotator/AnnotatorTransportBar";
import { AnnotatorSidebar } from "./annotator/AnnotatorSidebar";
import { AnnotatorExportModal } from "./annotator/AnnotatorExportModal";
import { AnnotatorTopBar } from "./annotator/AnnotatorTopBar";
import { InAppBrowserEscapeBanner } from "./video-lab/InAppBrowserEscapeBanner";
import { VideoLabGuideModal } from "./video-lab/VideoLabGuideModal";
import {
  AnnotatorEmptyStageOverlay,
  AnnotatorStageHudBadges,
} from "./annotator/AnnotatorStageChrome";
import { useAnnotatorCanvasInteractions } from "./annotator/useAnnotatorCanvasInteractions";
import { useAnnotatorDraftAndExports } from "./annotator/useAnnotatorDraftAndExports";
import { useAnnotatorHotkeys } from "./annotator/useAnnotatorHotkeys";
import { renderAnnotatorVectorOverlay } from "./annotator/renderAnnotatorStageOverlay";
import type { VideoLabSharedClip } from "../../lib/video-lab-export";
import {
  type VideoLabSpeedRate,
  getRecommendedPreviewMaxEdge,
  isConstrainedMobileVideoDevice,
  isVideoHibernationRestoring,
  primeVideoFirstFrame,
  renderVideoLabAttributionWatermark,
  resolveDisplayVideoDimensions,
  triggerVideoLabTactileTick,
  useCoalescedVideoSeek,
  validateLocalVideoFile,
} from "../../lib/video-lab-shared";

const MAX_HISTORY = 35;

interface HistorySnapshot {
  keyframes: AnnotatorKeyframe[];
  trimStart: number;
  trimEnd: number | null;
}

type DrawingState = AnnotatorDrawingState;

export function ASRVideoAnnotator(props: {
  onBackToVideoLabHub?: () => void;
  onSelectVideoLabTool?: (
    tool: "hub" | "timer" | "compare" | "checkpoints",
  ) => void;
  initialFile?: File | null;
  onConsumeInitialFile?: () => void;
  initialCourseOverride?: string;
  initialTimingMarks?: {
    startSec: number | null;
    stopSec: number | null;
  } | null;
  sessionClip?: VideoLabSharedClip | null;
  onSessionClipChange?: (clip: VideoLabSharedClip | null) => void;
}) {
  const cMet = useDataStore((s) => s.cMet);
  const submissionStatuses = useDataStore((s) => s.submissionStatuses);
  const { receipts: localReceipts } = useLocalReceiptsSummary();
  const [searchParams] = useSearchParams();
  const initialCourseParam =
    props.initialCourseOverride?.trim() ||
    searchParams.get("course")?.trim() ||
    "";

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageScrollRef = useRef<HTMLDivElement>(null);
  const scrubberTrackRef = useRef<HTMLDivElement>(null);
  const scrubberClockRef = useRef<HTMLSpanElement>(null);
  const scrubberInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbTimerRef = useRef<number | null>(null);
  const cleanLoupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cleanLoupeCacheKeyRef = useRef<string>("");
  const lastOverlaySigRef = useRef<string>("");
  const lastPlaybackVideoTimeRef = useRef<number>(-1);
  const lastReactTimeSyncMsRef = useRef<number>(0);
  const dragPendingSeekSecRef = useRef<number | null>(null);
  const presentedFrameRef = useRef<{ mediaTime: number; fresh: boolean } | null>(
    null,
  );
  const coalescedSeek = useCoalescedVideoSeek();

  // Source video state
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourceMeta, setSourceMeta] = useState<ProbedVideoMeta | null>(null);
  const [videoDims, setVideoDims] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [videoFilename, setVideoFilename] = useState<string>("video.mp4");
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [showNewVideoFramesPrompt, setShowNewVideoFramesPrompt] =
    useState(false);
  const probeRequestIdRef = useRef<number>(0);

  // Playback & trim state
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<VideoLabSpeedRate>(1);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [isTouchInput, setIsTouchInput] = useState<boolean>(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: coarse)").matches
      : false,
  );
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState<number | null>(null);
  const [fps, setFps] = useState<24 | 30 | 60>(60);
  const [zoom, setZoom] = useState<ZoomLevel>(1);
  const [scrubberHoverTime, setScrubberHoverTime] = useState<{
    time: number;
    pct: number;
  } | null>(null);

  // Project state (v2 keyframe-grouped)
  const [courseName, setCourseName] = useState<string>(initialCourseParam);
  const [showHudOverlay, setShowHudOverlay] = useState<boolean>(true);
  const [autoCaptions, setAutoCaptions] = useState<boolean>(true);
  const [showLiveTimer, setShowLiveTimer] = useState<boolean>(false);
  const [freezeSfx, setFreezeSfx] = useState<boolean>(true);
  const [showWatermark, setShowWatermark] = useState<boolean>(true);
  const [verticalSafeHud, setVerticalSafeHud] = useState<boolean>(false);
  const [referenceMarks, setReferenceMarks] = useState<{
    startSec: number | null;
    stopSec: number | null;
  }>(() => ({
    startSec: props.initialTimingMarks?.startSec ?? null,
    stopSec: props.initialTimingMarks?.stopSec ?? null,
  }));
  const pendingInitialSeekRef = useRef<number | null>(
    props.initialTimingMarks?.startSec ?? null,
  );
  const [defaultFreezeDuration, setDefaultFreezeDuration] = useState<number>(
    DEFAULT_FREEZE_DURATION,
  );
  const [keyframes, setKeyframes] = useState<AnnotatorKeyframe[]>([]);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(
    null,
  );
  const [activeFreezeLabel, setActiveFreezeLabel] = useState<string | null>(
    null,
  );
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Global Undo / Redo history stack
  const [historyPast, setHistoryPast] = useState<HistorySnapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<HistorySnapshot[]>([]);
  const keyframesRef = useRef<AnnotatorKeyframe[]>(keyframes);
  const trimStartRef = useRef<number>(trimStart);
  const trimEndRef = useRef<number | null>(trimEnd);
  useEffect(() => {
    keyframesRef.current = keyframes;
  }, [keyframes]);
  useEffect(() => {
    trimStartRef.current = trimStart;
  }, [trimStart]);
  useEffect(() => {
    trimEndRef.current = trimEnd;
  }, [trimEnd]);

  // Drawing, occlusion eraser (brush + polygon cutout + Alt restore), loupe & editing state
  const [drawingState, setDrawingState] = useState<DrawingState>({
    active: false,
    toolId: "start-block",
    shapeType: "start-block",
    points: [],
    color: TOOL_PRESETS["start-block"].color,
    strokeScale: 4,
    targetKeyframeId: null,
  });
  const [fastTwoPointLaser, setFastTwoPointLaser] = useState<boolean>(true);
  const [fastFourPointQuad, setFastFourPointQuad] = useState<boolean>(true);
  const [loupeEnabled, setLoupeEnabled] = useState<boolean>(true);
  const [eraserActive, setEraserActive] = useState<boolean>(false);
  const [eraserMode, setEraserMode] = useState<"brush" | "polygon">("brush");
  const [eraserRadiusScale, setEraserRadiusScale] = useState<number>(4);
  const [altKeyHeld, setAltKeyHeld] = useState<boolean>(false);
  const [activeEraserStroke, setActiveEraserStroke] =
    useState<AnnotatorMask | null>(null);
  const [draftMaskPolyPoints, setDraftMaskPolyPoints] = useState<Point2D[]>([]);
  const [panMode, setPanMode] = useState<boolean>(false);
  const [cursorPoint, setCursorPoint] = useState<Point2D | null>(null);
  const [hoveredVertex, setHoveredVertex] = useState<VertexHit | null>(null);
  const [hoveredArrowMidId, setHoveredArrowMidId] = useState<string | null>(
    null,
  );
  const [hoveredShapeId, setHoveredShapeId] = useState<string | null>(null);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);

  const draggingVertexRef = useRef<{
    keyframeId: string;
    shapeId: string;
    pointIndex: number;
  } | null>(null);
  const draggingShapeRef = useRef<{
    keyframeId: string;
    shapeId: string;
    startPt: Point2D;
    origPoints: Point2D[];
  } | null>(null);
  const dragDrawAnchorRef = useRef<{
    clientX: number;
    clientY: number;
    point: Point2D;
    hasDragged: boolean;
  } | null>(null);
  const activeEraserRef = useRef<{
    keyframeId: string;
    stroke: AnnotatorMask;
  } | null>(null);
  const draggingMarkerKfIdRef = useRef<string | null>(null);
  const draggingTrimHandleRef = useRef<"in" | "out" | null>(null);
  const lastPointerTypeRef = useRef<string>("mouse");

  // Playback animated freeze control refs
  const lastFrozenIdRef = useRef<string | null>(null);
  const activeFreezeRef = useRef<{
    kf: AnnotatorKeyframe;
    startedAtMs: number;
    durationMs: number;
  } | null>(null);
  const prevPlaybackTimeRef = useRef<number>(0);
  const freezeTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const isScrubbingRef = useRef<boolean>(false);
  const allowOutsideTrimEndRef = useRef<boolean>(false);
  const rafRef = useRef<number | undefined>(undefined);
  const [exportMaxDim, setExportMaxDim] = useState<ExportMaxDimension>(3840);
  const [exportQuality, setExportQuality] =
    useState<ExportQualityPreset>("master");

  // Build admin course picker list sorted with courses missing demoVideo first
  const courseOptions = useMemo(() => {
    const entries = Object.values(cMet || {});
    return entries
      .map((c) => ({
        name: c.name,
        hasRules: Boolean(c.demoVideo && c.demoVideo.trim()),
        checkpoints: c.checkpoints || "",
      }))
      .sort((a, b) => {
        if (a.hasRules !== b.hasRules) return a.hasRules ? 1 : -1;
        return a.name.localeCompare(b.name);
      });
  }, [cMet]);

  const missingCourses = useMemo(
    () => courseOptions.filter((c) => !c.hasRules),
    [courseOptions],
  );

  const selectedCourseMeta = useMemo(() => {
    const key = courseName.trim().toUpperCase();
    return key && cMet ? cMet[key] : undefined;
  }, [courseName, cMet]);

  const isAlreadySubmittedCourse = useMemo(() => {
    const trimmed = courseName.trim();
    if (!trimmed) return false;
    if (selectedCourseMeta) return true;
    return localReceipts.some(
      (r) =>
        r.kind === "course" &&
        matchesCourseReceipt(r, trimmed, submissionStatuses),
    );
  }, [courseName, selectedCourseMeta, localReceipts, submissionStatuses]);

  // Upgrade ?course=<slug-or-lowercase> query param to canonical course name when cMet loads
  useEffect(() => {
    if (!initialCourseParam || !cMet) return;
    const entries = Object.values(cMet);
    if (entries.length === 0) return;
    const targetSlug = createSlug(initialCourseParam);
    const matched = entries.find(
      (c) =>
        c.name.toLowerCase() === initialCourseParam.toLowerCase() ||
        createSlug(c.name) === targetSlug,
    );
    if (
      matched &&
      courseName.trim().toLowerCase() === initialCourseParam.toLowerCase() &&
      courseName !== matched.name
    ) {
      setCourseName(matched.name);
    }
  }, [initialCourseParam, cMet, courseName]);

  // Keep browser tab title synced with ASR Video Lab and active course
  useEffect(() => {
    const trimmed = courseName.trim();
    document.title = trimmed
      ? `${trimmed} — ASR Video Lab`
      : "ASR Video Lab — APEX SPEED RUN";
  }, [courseName]);

  // Protect active loaded video + checkpoints from accidental tab close/reload
  useEffect(() => {
    if (!videoSrc || keyframes.length === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [videoSrc, keyframes.length]);

  const expectedCheckpoints = useMemo(
    () => parseExpectedCheckpointCount(selectedCourseMeta?.checkpoints),
    [selectedCourseMeta],
  );

  // Use exact container frame rate (e.g. 29.97 / 59.94) when it belongs to the active
  // snapped FPS bucket so frame stepping & presented-frame anchoring never drift.
  const effectiveFps = useMemo(() => {
    if (
      sourceMeta &&
      Number.isFinite(sourceMeta.rawFps) &&
      sourceMeta.rawFps > 0 &&
      sourceMeta.snappedFps === fps
    ) {
      return sourceMeta.rawFps;
    }
    return fps;
  }, [sourceMeta, fps]);

  const resolvedTrim = useMemo(
    () => resolveTrimBounds(duration, trimStart, trimEnd),
    [duration, trimStart, trimEnd],
  );
  const isTrimmed =
    duration > 0 &&
    (resolvedTrim.startSec > 0.05 || resolvedTrim.endSec < duration - 0.05);

  const qa = useMemo(
    () =>
      evaluateRulesQa(keyframes, duration, {
        expectedCheckpoints,
        trimStart: resolvedTrim.startSec,
        trimEnd: trimEnd,
      }),
    [keyframes, duration, expectedCheckpoints, resolvedTrim.startSec, trimEnd],
  );

  const untrimmedDeadAirSec = useMemo(
    () => computeUntrimmedDeadAirSec(keyframes, duration, isTrimmed, referenceMarks),
    [isTrimmed, duration, keyframes, referenceMarks],
  );

  const nearbyKeyframe = useMemo(
    () => findNearbyKeyframe(keyframes, currentTime, 0.05),
    [keyframes, currentTime],
  );

  const selectedCanvasShape = useMemo(
    () =>
      nearbyKeyframe && selectedShapeId
        ? (nearbyKeyframe.shapes.find((s) => s.id === selectedShapeId) ?? null)
        : null,
    [nearbyKeyframe, selectedShapeId],
  );

  const { width: sourceWidth, height: sourceHeight } = useMemo(
    () => resolveDisplayVideoDimensions(videoDims, sourceMeta),
    [videoDims, sourceMeta],
  );
  const isPortraitVideo = sourceHeight > sourceWidth && sourceWidth > 0;
  const sourceResTag =
    sourceWidth > 0 && sourceHeight > 0
      ? formatResolutionTag(sourceWidth, sourceHeight)
      : (sourceMeta?.resolutionTag ?? "4K");
  const isSourceAbove1080p = Math.max(sourceWidth, sourceHeight) > 1920;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  // Push current state to global undo stack
  const pushHistory = useCallback(() => {
    const snap: HistorySnapshot = {
      keyframes: keyframesRef.current,
      trimStart: trimStartRef.current,
      trimEnd: trimEndRef.current,
    };
    setHistoryPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), snap]);
    setHistoryFuture([]);
  }, []);

  const handleGlobalUndo = useCallback(() => {
    setHistoryPast((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const curr: HistorySnapshot = {
        keyframes: keyframesRef.current,
        trimStart: trimStartRef.current,
        trimEnd: trimEndRef.current,
      };
      setHistoryFuture((f) => [curr, ...f.slice(0, MAX_HISTORY - 1)]);
      setKeyframes(last.keyframes);
      setTrimStart(last.trimStart);
      setTrimEnd(last.trimEnd);
      showToast("Undid last change.");
      return prev.slice(0, -1);
    });
  }, [showToast]);

  const handleGlobalRedo = useCallback(() => {
    setHistoryFuture((prev) => {
      if (prev.length === 0) return prev;
      const [next, ...rest] = prev;
      const curr: HistorySnapshot = {
        keyframes: keyframesRef.current,
        trimStart: trimStartRef.current,
        trimEnd: trimEndRef.current,
      };
      setHistoryPast((p) => [...p.slice(-(MAX_HISTORY - 1)), curr]);
      setKeyframes(next.keyframes);
      setTrimStart(next.trimStart);
      setTrimEnd(next.trimEnd);
      showToast("Redid change.");
      return rest;
    });
  }, [showToast]);

  const syncScrubberDom = useCallback((timeSec: number) => {
    if (scrubberInputRef.current) {
      scrubberInputRef.current.value = String(timeSec);
    }
    if (scrubberClockRef.current) {
      scrubberClockRef.current.textContent = formatAnnotatorTimer(timeSec);
    }
  }, []);

  // Capture crisp miniature sidebar thumbnail for the active keyframe (compositing video + vector overlay)
  const captureKeyframeThumbnail = useCallback((kfId: string) => {
    const video = videoRef.current;
    const srcCanvas = canvasRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0 || video.readyState < 2) return;
    try {
      if (!thumbCanvasRef.current) thumbCanvasRef.current = document.createElement("canvas");
      const tc = thumbCanvasRef.current;
      const disp = resolveDisplayVideoDimensions({ width: video.videoWidth, height: video.videoHeight }, sourceMeta);
      const dispW = disp.width || video.videoWidth;
      const dispH = disp.height || video.videoHeight;
      const tw = 128;
      const th = Math.max(48, Math.round((dispH / dispW) * tw));
      if (tc.width !== tw || tc.height !== th) {
        tc.width = tw;
        tc.height = th;
      }
      const tctx = tc.getContext("2d");
      if (!tctx) return;
      tctx.drawImage(video, 0, 0, tw, th);
      if (srcCanvas && srcCanvas.width > 0 && srcCanvas.height > 0) tctx.drawImage(srcCanvas, 0, 0, tw, th);
      const url = tc.toDataURL("image/jpeg", 0.72);
      setThumbnails((prev) => (prev[kfId] === url ? prev : { ...prev, [kfId]: url }));
    } catch {
      // Ignore canvas taint/quota errors
    }
  }, [sourceMeta]);

  // Track Alt modifier for Restore-mask visual feedback
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => setAltKeyHeld(e.altKey);
    const onBlur = () => setAltKeyHeld(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // Auto-reset 2-step Clear All confirm timer
  useEffect(() => {
    if (!confirmClearAll) return;
    const t = window.setTimeout(() => setConfirmClearAll(false), 3500);
    return () => window.clearTimeout(t);
  }, [confirmClearAll]);

  // Center-preserving zoom change helper
  const changeZoom = useCallback((nextZoom: ZoomLevel) => {
    const scroller = stageScrollRef.current;
    if (!scroller) {
      setZoom(nextZoom);
      return;
    }
    const prevW = scroller.scrollWidth || scroller.clientWidth;
    const prevH = scroller.scrollHeight || scroller.clientHeight;
    const centerRatioX =
      prevW > 0 ? (scroller.scrollLeft + scroller.clientWidth / 2) / prevW : 0.5;
    const centerRatioY =
      prevH > 0 ? (scroller.scrollTop + scroller.clientHeight / 2) / prevH : 0.5;

    setZoom(nextZoom);

    requestAnimationFrame(() => {
      const el = stageScrollRef.current;
      if (!el) return;
      if (nextZoom === 1) {
        el.scrollLeft = 0;
        el.scrollTop = 0;
      } else {
        el.scrollLeft = Math.max(
          0,
          centerRatioX * el.scrollWidth - el.clientWidth / 2,
        );
        el.scrollTop = Math.max(
          0,
          centerRatioY * el.scrollHeight - el.clientHeight / 2,
        );
      }
    });
  }, []);

  const stepZoom = useCallback(
    (dir: -1 | 1) => {
      const idx = ZOOM_LEVELS.indexOf(zoom);
      const nextIdx = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, idx + dir));
      changeZoom(ZOOM_LEVELS[nextIdx]);
    },
    [zoom, changeZoom],
  );

  const clearFreezeTimer = useCallback(() => {
    if (freezeTimerRef.current !== null) {
      window.clearTimeout(freezeTimerRef.current);
      freezeTimerRef.current = null;
    }
    activeFreezeRef.current = null;
    setActiveFreezeLabel(null);
  }, []);

  const clearToast = useCallback(() => setToastMessage(null), []);

  const preserveHydratedVerticalSafeRef = useRef<boolean>(false);
  const handleHydrateExplicitVerticalSafe = useCallback((explicit: boolean) => {
    preserveHydratedVerticalSafeRef.current = explicit;
  }, []);

  const {
    savedDraftAvailable, applyHydratedProject,
    showExportModal, setShowExportModal,
    exportIncludeAudio, setExportIncludeAudio,
    showMoreExportOptions, setShowMoreExportOptions,
    mp4Progress, mp4Error, setMp4Error, mp4Result, setMp4Result,
    isExportingGuide, isExportingCover, webCodecsSupported, exportTargetTag,
    handleImportJsonFile, handleRestoreDraft, handleDismissDraft,
    handleExportProjectJson, handleCopyDraftLink,
    handleStartMp4Export, handleCancelMp4Export, handleSetCourseFromAnnotator,
    handleExportGuideSheet, handleExportCoverPng, handleExportSingleStill,
  } = useAnnotatorDraftAndExports({
    videoRef, videoSrc, sourceFile, sourceMeta, videoFilename,
    courseName, setCourseName,
    initialCourseOverride: props.initialCourseOverride,
    draftQueryParam: searchParams.get("draft"),
    fps, setFps,
    defaultFreezeDuration, setDefaultFreezeDuration,
    showHudOverlay, setShowHudOverlay,
    autoCaptions, setAutoCaptions,
    showLiveTimer, setShowLiveTimer,
    freezeSfx, setFreezeSfx,
    showWatermark, setShowWatermark,
    verticalSafeHud, setVerticalSafeHud,
    keyframes, keyframesRef, setKeyframes, setSelectedKeyframeId,
    trimStart, setTrimStart, trimEnd, setTrimEnd,
    resolvedTrimStartSec: resolvedTrim.startSec,
    isSourceAbove1080p, sourceResTag,
    checkpointCount: qa.checkpointCount,
    isMuted, setIsPlaying, setShowNewVideoFramesPrompt,
    exportMaxDim, setExportMaxDim, exportQuality, setExportQuality,
    clearFreezeTimer, pushHistory, showToast, clearToast,
    onHydrateExplicitVerticalSafe: handleHydrateExplicitVerticalSafe,
  });

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      clearFreezeTimer();
    };
  }, [clearFreezeTimer]);

  // Revoke object URLs on replace/unmount
  useEffect(() => {
    return () => {
      if (videoSrc) {
        try {
          URL.revokeObjectURL(videoSrc);
        } catch {
          // Ignore
        }
      }
    };
  }, [videoSrc]);

  // Deterministically release hardware video decoder and offscreen canvas backing buffers on unmount
  useEffect(() => {
    const videoEl = videoRef.current;
    const overlayCanvasEl = canvasRef.current;
    return () => {
      if (thumbTimerRef.current !== null) {
        window.clearTimeout(thumbTimerRef.current);
        thumbTimerRef.current = null;
      }
      coalescedSeek.clear(videoEl);
      if (videoEl) {
        try {
          videoEl.pause();
          videoEl.removeAttribute("src");
          videoEl.load();
        } catch {
          // Ignore teardown errors
        }
      }
      if (overlayCanvasEl) {
        overlayCanvasEl.width = 0;
        overlayCanvasEl.height = 0;
      }
      if (thumbCanvasRef.current) {
        thumbCanvasRef.current.width = 0;
        thumbCanvasRef.current.height = 0;
        thumbCanvasRef.current = null;
      }
      if (cleanLoupeCanvasRef.current) {
        cleanLoupeCanvasRef.current.width = 0;
        cleanLoupeCanvasRef.current.height = 0;
        cleanLoupeCanvasRef.current = null;
      }
    };
  }, [coalescedSeek]);

  // Keep video playback rate & mute synced + listen to native non-bubbling <video> resize events on iOS WebKit
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = playbackRate;
    v.muted = isMuted || !isPlaying;
  }, [playbackRate, isMuted, isPlaying, videoSrc]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v || !videoSrc) return;
    const onResize = () => {
      if (!(v.videoWidth > 0 && v.videoHeight > 0)) return;
      const w = v.videoWidth;
      const h = v.videoHeight;
      setVideoDims((prev) => (prev && prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    v.addEventListener("resize", onResize);
    return () => v.removeEventListener("resize", onResize);
  }, [videoSrc]);

  // Track composited mediaTime via requestVideoFrameCallback to prevent pause clock overrun.
  useEffect(() => {
    type RvfcVideo = HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    const v = videoRef.current as RvfcVideo | null;
    if (!v || !videoSrc || typeof v.requestVideoFrameCallback !== "function") {
      presentedFrameRef.current = null;
      return;
    }
    let cancelled = false;
    let handle = 0;
    const onPresentedFrame = (_now: number, meta: { mediaTime: number }) => {
      if (cancelled) return;
      if (typeof meta?.mediaTime === "number" && Number.isFinite(meta.mediaTime) && meta.mediaTime >= 0) {
        presentedFrameRef.current = { mediaTime: meta.mediaTime, fresh: true };
      }
      if (typeof v.requestVideoFrameCallback === "function") handle = v.requestVideoFrameCallback(onPresentedFrame);
    };
    handle = v.requestVideoFrameCallback(onPresentedFrame);
    return () => {
      cancelled = true;
      if (handle && typeof v.cancelVideoFrameCallback === "function") v.cancelVideoFrameCallback(handle);
    };
  }, [videoSrc]);

  const loadVideoFile = useCallback(
    (
      file: File,
      timingMarksToSeed?: {
        startSec: number | null;
        stopSec: number | null;
      } | null,
    ) => {
      const validation = validateLocalVideoFile(file);
      if (!validation.valid) {
        setVideoError(validation.reason);
        return;
      }
      const hadPreviousVideo = Boolean(videoSrc);
      clearFreezeTimer();
      coalescedSeek.clear(videoRef.current);
      presentedFrameRef.current = null;
      cleanLoupeCacheKeyRef.current = "";
      lastOverlaySigRef.current = "";
      lastPlaybackVideoTimeRef.current = -1;
      const url = URL.createObjectURL(file);
      const reqId = ++probeRequestIdRef.current;
      setVideoError(null);
      setVideoSrc(url);
      setSourceFile(file);
      setSourceMeta(null);
      setVideoDims(null);
      setVideoFilename(file.name || "video.mp4");
      setDuration(0);
      setCurrentTime(0);
      setIsPlaying(false);
      setZoom(1);
      setExportMaxDim(isConstrainedMobileVideoDevice() ? 1920 : 3840);
      setMp4Result(null);
      setMp4Error(null);
      setThumbnails({});
      lastFrozenIdRef.current = null;
      prevPlaybackTimeRef.current = 0;

      // Auto-resume matching saved draft seamlessly when the same video file is loaded
      const matchingDraft =
        savedDraftAvailable &&
        keyframesRef.current.length === 0 &&
        savedDraftAvailable.sourceFilename.trim().toLowerCase() ===
          (file.name || "").trim().toLowerCase()
          ? savedDraftAvailable
          : null;

      if (matchingDraft) {
        applyHydratedProject(matchingDraft, false);
        setShowNewVideoFramesPrompt(false);
        showToast(
          `Resumed saved draft (${matchingDraft.keyframes.length} checkpoints).`,
        );
      } else {
        if (!hadPreviousVideo && keyframesRef.current.length > 0) {
          // User pre-restored a draft or JSON before loading the video — keep trim, verticalSafeHud & frames intact!
          setShowNewVideoFramesPrompt(false);
        } else {
          preserveHydratedVerticalSafeRef.current = false;
          setTrimStart(0);
          setTrimEnd(null);
          if (hadPreviousVideo && keyframesRef.current.length > 0) {
            setShowNewVideoFramesPrompt(true);
          } else if (keyframesRef.current.length === 0 && timingMarksToSeed) {
            const seeded = buildSeededKeyframesFromTimingMarks(
              timingMarksToSeed,
              defaultFreezeDuration,
            );
            if (seeded.length > 0) {
              const firstKf = seeded[0];
              const initialTool: AnnotatorToolId =
                firstKf.label === "TIME STOP" ? "stop-block" : "start-block";
              const preset = TOOL_PRESETS[initialTool];
              setKeyframes(seeded);
              setSelectedKeyframeId(firstKf.id);
              setDrawingState((prev) => ({
                active: true,
                toolId: initialTool,
                shapeType: preset.type,
                points: [],
                color: preset.color,
                strokeScale: prev.strokeScale,
                targetKeyframeId: firstKf.id,
              }));
              showToast(
                seeded.length === 2
                  ? "Seeded TIME START & TIME STOP from your timing marks — outline Start block."
                  : `Seeded ${firstKf.label} from your timing mark.`,
              );
            }
          }
        }

        // Auto-match course name from filename if field is blank
        if (!courseName.trim() && courseOptions.length > 0) {
          const matched = matchCourseNameFromFilename(
            file.name,
            courseOptions.map((c) => c.name),
          );
          if (matched) {
            setCourseName(matched);
            showToast(`Matched course: ${matched}`);
          }
        }
      }

      void probeVideoFile(file).then((meta) => {
        if (!meta || probeRequestIdRef.current !== reqId) return;
        setSourceMeta(meta);
        if (!matchingDraft) {
          setFps(meta.snappedFps);
          if (!preserveHydratedVerticalSafeRef.current) {
            const liveVid = videoRef.current;
            const liveDims =
              liveVid && liveVid.videoWidth > 0 && liveVid.videoHeight > 0
                ? { width: liveVid.videoWidth, height: liveVid.videoHeight }
                : null;
            const resolved = resolveDisplayVideoDimensions(liveDims, meta);
            if (resolved.width > 0 && resolved.height > 0) {
              setVerticalSafeHud(resolved.height > resolved.width);
            }
          }
        }
      });
    },
    [
      videoSrc,
      savedDraftAvailable,
      applyHydratedProject,
      coalescedSeek,
      setExportMaxDim,
      setMp4Error,
      setMp4Result,
      clearFreezeTimer,
      courseName,
      courseOptions,
      defaultFreezeDuration,
      showToast,
    ],
  );

  const {
    initialFile,
    initialCourseOverride,
    initialTimingMarks,
    onConsumeInitialFile,
  } = props;

  useEffect(() => {
    if (!initialFile) return;
    if (initialCourseOverride?.trim()) {
      setCourseName(initialCourseOverride.trim());
    }
    if (initialTimingMarks) {
      setReferenceMarks({
        startSec: initialTimingMarks.startSec,
        stopSec: initialTimingMarks.stopSec,
      });
      pendingInitialSeekRef.current = initialTimingMarks.startSec;
    } else {
      setReferenceMarks({ startSec: null, stopSec: null });
      pendingInitialSeekRef.current = null;
    }
    loadVideoFile(initialFile, initialTimingMarks);
    onConsumeInitialFile?.();
  }, [
    initialFile,
    initialCourseOverride,
    initialTimingMarks,
    onConsumeInitialFile,
    loadVideoFile,
  ]);

  const onSessionClipChange = props.onSessionClipChange;
  useEffect(() => {
    if (!onSessionClipChange || !sourceFile || !videoSrc) return;
    const startKf = keyframes.find((k) => k.label === "TIME START");
    const stopKf = keyframes.find((k) => k.label === "TIME STOP");
    onSessionClipChange({
      file: sourceFile,
      objectUrl: videoSrc,
      filename: videoFilename,
      meta: sourceMeta,
      durationSec: duration,
      width: sourceWidth || 1920,
      height: sourceHeight || 1080,
      fps,
      startSec: startKf ? startKf.time : referenceMarks.startSec,
      stopSec: stopKf ? stopKf.time : referenceMarks.stopSec,
      label: courseName.trim() || undefined,
      courseName: courseName.trim() || undefined,
    });
  }, [
    onSessionClipChange,
    sourceFile,
    videoSrc,
    videoFilename,
    sourceMeta,
    duration,
    sourceWidth,
    sourceHeight,
    fps,
    keyframes,
    referenceMarks,
    courseName,
  ]);

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.name.toLowerCase().endsWith(".json")) {
        void handleImportJsonFile(file);
      } else {
        loadVideoFile(file);
      }
    }
    e.target.value = "";
  };

  const handleJsonInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void handleImportJsonFile(file);
    }
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files: File[] = e.dataTransfer.files
      ? Array.from<File>(e.dataTransfer.files)
      : [];
    for (const file of files) {
      if (file.name.toLowerCase().endsWith(".json")) {
        void handleImportJsonFile(file);
      } else if (
        file.type.startsWith("video/") ||
        /\.(mp4|mov|webm|m4v)$/i.test(file.name)
      ) {
        loadVideoFile(file);
      }
    }
  };

  // Vector-only HUD & shape overlay draw over hardware-composited <video> (0 full-video blits during playback/scrubbing)
  const renderFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    if (
      video.videoWidth === 0 ||
      video.videoHeight === 0 ||
      video.readyState < 2
    ) {
      return;
    }

    const maxEdge = isConstrainedMobileVideoDevice()
      ? 854
      : getRecommendedPreviewMaxEdge();
    const dispDims = resolveDisplayVideoDimensions(
      { width: video.videoWidth, height: video.videoHeight },
      sourceMeta,
    );
    const dispW = dispDims.width || video.videoWidth;
    const dispH = dispDims.height || video.videoHeight;
    const scale = Math.min(1, maxEdge / Math.max(dispW, dispH));
    const targetW = Math.max(2, Math.round(dispW * scale));
    const targetH = Math.max(2, Math.round(dispH * scale));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      lastOverlaySigRef.current = "";
      cleanLoupeCacheKeyRef.current = "";
    }

    const time = video.currentTime;

    if (lastFrozenIdRef.current) {
      const frozenKf = keyframes.find((k) => k.id === lastFrozenIdRef.current);
      if (!frozenKf || Math.abs(time - frozenKf.time) > 0.15) {
        lastFrozenIdRef.current = null;
      }
    }

    if (!video.paused && !video.seeking) {
      const inWindowKeyframes =
        resolvedTrim.endSec > 0
          ? keyframes.filter((k) => k.time <= resolvedTrim.endSec + 0.02)
          : keyframes;
      const crossed = findCrossedKeyframe(
        inWindowKeyframes,
        prevPlaybackTimeRef.current,
        time,
        lastFrozenIdRef.current,
      );
      prevPlaybackTimeRef.current = time;

      if (allowOutsideTrimEndRef.current && time < resolvedTrim.endSec - 0.05) {
        allowOutsideTrimEndRef.current = false;
      }

      if (crossed) {
        video.pause();
        if (Math.abs(video.currentTime - crossed.time) > 0.002) {
          video.currentTime = crossed.time;
        }
        syncScrubberDom(crossed.time);
        setCurrentTime(crossed.time);
        lastFrozenIdRef.current = crossed.id;
        clearFreezeTimer();
        activeFreezeRef.current = {
          kf: crossed,
          startedAtMs: performance.now(),
          durationMs: crossed.freezeDuration * 1000,
        };
        setActiveFreezeLabel(
          `${crossed.label || "CP"} · ${crossed.freezeDuration.toFixed(2)}`,
        );
        playFreezeCuePreview(crossed, freezeSfx, isMuted);

        freezeTimerRef.current = window.setTimeout(() => {
          freezeTimerRef.current = null;
          activeFreezeRef.current = null;
          setActiveFreezeLabel(null);
          const v = videoRef.current;
          if (!isPlayingRef.current || !v) return;
          const maxEnd =
            resolvedTrim.endSec > 0
              ? resolvedTrim.endSec
              : duration || v.duration || 0;
          if (maxEnd > 0 && crossed.time >= maxEnd - 0.025) {
            const loopStart = resolvedTrim.startSec;
            lastFrozenIdRef.current = null;
            prevPlaybackTimeRef.current = loopStart;
            v.currentTime = loopStart;
            syncScrubberDom(loopStart);
            setCurrentTime(loopStart);
            v.play().catch(() => setIsPlaying(false));
          } else {
            prevPlaybackTimeRef.current = crossed.time + 0.001;
            v.play().catch(() => {});
          }
        }, crossed.freezeDuration * 1000);
      } else if (
        !isScrubbingRef.current &&
        !allowOutsideTrimEndRef.current &&
        resolvedTrim.endSec > 0 &&
        resolvedTrim.endSec > resolvedTrim.startSec + 0.02 &&
        time >= resolvedTrim.endSec - 0.015 &&
        resolvedTrim.endSec < (duration || video.duration) - 0.02
      ) {
        // Loop seamlessly back to trimStart when reaching custom trimEnd
        const loopStart = resolvedTrim.startSec;
        clearFreezeTimer();
        lastFrozenIdRef.current = null;
        prevPlaybackTimeRef.current = loopStart;
        video.currentTime = loopStart;
        syncScrubberDom(loopStart);
        setCurrentTime(loopStart);
        if (video.paused) {
          video.play().catch(() => setIsPlaying(false));
        }
      }
    }

    renderAnnotatorVectorOverlay({
      video,
      canvas,
      time,
      keyframes,
      activeLiveFreeze: activeFreezeRef.current,
      lastFrozenId: lastFrozenIdRef.current,
      showHudOverlay,
      courseName,
      showLiveTimer,
      showWatermark,
      verticalSafeHud,
      isPlaying,
      panMode,
      zoom,
      loupeEnabled,
      cursorPoint,
      drawingState,
      fastTwoPointLaser,
      hasDraggedDrawAnchor: Boolean(dragDrawAnchorRef.current?.hasDragged),
      isDraggingVertex: draggingVertexRef.current !== null,
      eraserActive,
      eraserMode,
      eraserRadiusScale,
      activeEraserStroke,
      draftMaskPolyPoints,
      altKeyHeld,
      selectedShapeId,
      hoveredVertex,
      hoveredArrowMidId,
      isTouchPointer: lastPointerTypeRef.current === "touch",
      lastOverlaySigRef,
      cleanLoupeCanvasRef,
      cleanLoupeCacheKeyRef,
      renderWatermark: (overlayCtx, w, h) =>
        renderVideoLabAttributionWatermark(overlayCtx, w, h, { courseName }),
    });
  }, [
    keyframes,
    showHudOverlay,
    courseName,
    showLiveTimer,
    showWatermark,
    verticalSafeHud,
    freezeSfx,
    isMuted,
    isPlaying,
    drawingState, fastTwoPointLaser,
    eraserActive,
    eraserMode,
    eraserRadiusScale,
    activeEraserStroke,
    draftMaskPolyPoints,
    altKeyHeld,
    panMode,
    cursorPoint,
    hoveredVertex,
    hoveredArrowMidId,
    selectedShapeId,
    loupeEnabled,
    zoom,
    resolvedTrim.startSec,
    resolvedTrim.endSec,
    duration,
    sourceMeta,
    clearFreezeTimer,
    syncScrubberDom,
  ]);

  // Run rAF loop ONLY while actively playing; skip duplicate 120Hz video timestamps and throttle React state sync
  useEffect(() => {
    if (!videoSrc) return;
    if (!isPlaying) {
      renderFrame();
      if (thumbTimerRef.current !== null) {
        window.clearTimeout(thumbTimerRef.current);
        thumbTimerRef.current = null;
      }
      if (
        nearbyKeyframe &&
        !drawingState.active &&
        !eraserActive &&
        !isScrubbingRef.current &&
        !draggingVertexRef.current &&
        !draggingShapeRef.current &&
        !activeEraserRef.current
      ) {
        const targetId = nearbyKeyframe.id;
        thumbTimerRef.current = window.setTimeout(() => {
          thumbTimerRef.current = null;
          if (
            !isPlayingRef.current &&
            !isScrubbingRef.current &&
            !draggingVertexRef.current &&
            !draggingShapeRef.current
          ) {
            captureKeyframeThumbnail(targetId);
          }
        }, 140);
      }
      return;
    }

    let active = true;
    const tick = () => {
      if (!active) return;
      const v = videoRef.current;
      const isAnimatingFreeze = activeFreezeRef.current !== null;
      if (
        v &&
        !isAnimatingFreeze &&
        !v.paused &&
        v.currentTime === lastPlaybackVideoTimeRef.current
      ) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      if (v && !v.paused) {
        lastPlaybackVideoTimeRef.current = v.currentTime;
      }
      renderFrame();
      if (v && !v.paused) {
        const t = v.currentTime;
        syncScrubberDom(t);
        const nowMs = performance.now();
        if (nowMs - lastReactTimeSyncMsRef.current >= 90) {
          lastReactTimeSyncMsRef.current = nowMs;
          setCurrentTime(t);
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      active = false;
      if (rafRef.current !== undefined) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = undefined;
      }
    };
  }, [
    renderFrame,
    videoSrc,
    isPlaying,
    nearbyKeyframe,
    drawingState.active,
    eraserActive,
    captureKeyframeThumbnail,
    syncScrubberDom,
  ]);

  const seekToTime = useCallback(
    (
      targetSec: number,
      pauseFirst = false,
      options?: { fast?: boolean },
    ) => {
      const video = videoRef.current;
      if (!video) return;
      clearFreezeTimer();
      lastFrozenIdRef.current = null;
      if (pauseFirst) {
        if (!video.paused) video.pause();
        if (isPlayingRef.current) setIsPlaying(false);
      }
      const maxDur = duration || video.duration || 0;
      const clamped = Math.max(
        0,
        Math.min(maxDur > 0 ? maxDur : targetSec, targetSec),
      );
      allowOutsideTrimEndRef.current =
        resolvedTrim.endSec > 0 &&
        maxDur > 0 &&
        resolvedTrim.endSec < maxDur - 0.04 &&
        clamped >= resolvedTrim.endSec - 0.02;
      if (
        presentedFrameRef.current &&
        Math.abs(video.currentTime - clamped) > 0.0005
      ) {
        presentedFrameRef.current.fresh = false;
      }
      coalescedSeek.seek(
        video,
        clamped,
        options?.fast ? { fast: true, minIntervalMs: 28 } : { fast: false },
      );
      prevPlaybackTimeRef.current = clamped;
      syncScrubberDom(clamped);
      if (!options?.fast) {
        setCurrentTime(clamped);
      } else {
        const nowMs = performance.now();
        if (nowMs - lastReactTimeSyncMsRef.current >= 70) {
          lastReactTimeSyncMsRef.current = nowMs;
          setCurrentTime(clamped);
        }
      }
      if (
        !pauseFirst &&
        isPlayingRef.current &&
        video.paused &&
        (maxDur <= 0 || clamped < maxDur - 0.015)
      ) {
        video.play().catch(() => setIsPlaying(false));
      }
    },
    [
      duration,
      resolvedTrim.endSec,
      clearFreezeTimer,
      coalescedSeek,
      syncScrubberDom,
    ],
  );

  const jumpRelativeKeyframe = useCallback(
    (dir: -1 | 1) => {
      if (keyframes.length === 0) return;
      const sorted = sortKeyframes(keyframes);
      if (dir === -1) {
        const prev = [...sorted]
          .reverse()
          .find((k) => k.time < currentTime - 0.04);
        const target = prev || sorted[sorted.length - 1];
        setSelectedKeyframeId(target.id);
        seekToTime(target.time, false);
      } else {
        const next = sorted.find((k) => k.time > currentTime + 0.04);
        const target = next || sorted[0];
        setSelectedKeyframeId(target.id);
        seekToTime(target.time, false);
      }
    },
    [keyframes, currentTime, seekToTime],
  );

  const pauseAndAnchorToPresentedFrame = useCallback((): number => {
    const video = videoRef.current;
    if (!video) return currentTime;
    clearFreezeTimer();
    if (!video.paused) video.pause();
    const rawTime = video.currentTime;
    const presented = presentedFrameRef.current?.fresh ? presentedFrameRef.current.mediaTime : null;
    const anchored = anchorTimestampToPresentedFrame(rawTime, presented, effectiveFps, duration || video.duration || 0);
    if (Math.abs(rawTime - anchored) > 0.0005) {
      try { video.currentTime = anchored; } catch { /* ignore mocked read-only currentTime */ }
    }
    prevPlaybackTimeRef.current = anchored;
    syncScrubberDom(anchored);
    setCurrentTime(anchored);
    setIsPlaying(false);
    return anchored;
  }, [currentTime, duration, effectiveFps, clearFreezeTimer, syncScrubberDom]);

  const handlePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video || !videoSrc) return;
    if (isPlaying) {
      pauseAndAnchorToPresentedFrame();
      video.muted = true;
    } else {
      if (drawingState.active) {
        setDrawingState((prev) => ({ ...prev, active: false, points: [] }));
      }
      if (eraserActive) {
        setEraserActive(false);
        setActiveEraserStroke(null);
        setDraftMaskPolyPoints([]);
        activeEraserRef.current = null;
      }
      if (panMode) setPanMode(false);
      if (
        resolvedTrim.endSec > 0 &&
        video.currentTime >= resolvedTrim.endSec - 0.04
      ) {
        video.currentTime = resolvedTrim.startSec;
        lastFrozenIdRef.current = null;
      } else if (video.currentTime < resolvedTrim.startSec - 0.02) {
        video.currentTime = resolvedTrim.startSec;
        lastFrozenIdRef.current = null;
      }
      prevPlaybackTimeRef.current = video.currentTime;
      video.muted = isMuted;
      video.play().catch(() => {
        video.muted = true;
      });
      setIsPlaying(true);
    }
  }, [
    videoSrc,
    isPlaying,
    isMuted,
    resolvedTrim.startSec,
    resolvedTrim.endSec,
    drawingState.active,
    eraserActive,
    panMode,
    pauseAndAnchorToPresentedFrame,
  ]);

  // Context preview: jump 1.0s before active/selected checkpoint and play through the freeze
  const handlePreviewCheckpointContext = useCallback(() => {
    const video = videoRef.current;
    if (!video || !videoSrc) return;
    const targetKf =
      keyframes.find((k) => k.id === selectedKeyframeId) || nearbyKeyframe;
    if (!targetKf) {
      handlePlayPause();
      return;
    }
    clearFreezeTimer();
    lastFrozenIdRef.current = null;
    if (drawingState.active) {
      setDrawingState((prev) => ({ ...prev, active: false, points: [] }));
    }
    if (eraserActive) {
      setEraserActive(false);
      setDraftMaskPolyPoints([]);
    }
    const leadStart = Math.max(resolvedTrim.startSec, targetKf.time - 1.0);
    video.currentTime = leadStart;
    prevPlaybackTimeRef.current = leadStart;
    setCurrentTime(leadStart);
    video.muted = isMuted;
    video.play().catch(() => {
      video.muted = true;
    });
    setIsPlaying(true);
  }, [
    videoSrc,
    isMuted,
    keyframes,
    selectedKeyframeId,
    nearbyKeyframe,
    handlePlayPause,
    clearFreezeTimer,
    drawingState.active,
    eraserActive,
    resolvedTrim.startSec,
  ]);

  // Full edit preview: watch entire trimmed rules video with animated freezes & SFX from start to finish
  const handlePlayFullPreview = useCallback(() => {
    const video = videoRef.current;
    if (!video || !videoSrc) return;
    clearFreezeTimer();
    lastFrozenIdRef.current = null;
    if (drawingState.active) {
      setDrawingState((prev) => ({ ...prev, active: false, points: [] }));
    }
    if (eraserActive) {
      setEraserActive(false);
      setActiveEraserStroke(null);
      setDraftMaskPolyPoints([]);
      activeEraserRef.current = null;
    }
    if (panMode) setPanMode(false);
    const startAt = resolvedTrim.startSec;
    video.currentTime = startAt;
    prevPlaybackTimeRef.current = Math.max(0, startAt - 0.001);
    setCurrentTime(startAt);
    video.muted = isMuted;
    video.play().catch(() => {
      video.muted = true;
    });
    setIsPlaying(true);
  }, [
    videoSrc,
    isMuted,
    clearFreezeTimer,
    drawingState.active,
    eraserActive,
    panMode,
    resolvedTrim.startSec,
  ]);

  const stepFrames = useCallback(
    (deltaFrames: number) => {
      const video = videoRef.current;
      if (!video) return;
      const baseTime = currentTime || video.currentTime;
      const presented = presentedFrameRef.current?.fresh
        ? presentedFrameRef.current.mediaTime
        : null;
      const nextTime = stepPresentedFrameTime(
        baseTime,
        presented,
        deltaFrames,
        effectiveFps,
        duration || video.duration || 0,
      );
      triggerVideoLabTactileTick("frame", !isMuted);
      seekToTime(nextTime, true);
    },
    [currentTime, effectiveFps, duration, isMuted, seekToTime],
  );

  // Slip an existing keyframe ±N frames and seek straight to it
  const slipKeyframeFrames = useCallback(
    (kfId: string, deltaFrames: number) => {
      const target = keyframesRef.current.find((k) => k.id === kfId);
      if (!target) return;
      pushHistory();
      const nextTime = stepFrameTime(
        target.time,
        deltaFrames,
        effectiveFps,
        duration,
      );
      setKeyframes((prev) =>
        renumberCheckpointLabels(
          prev.map((k) => (k.id === kfId ? { ...k, time: nextTime } : k)),
        ),
      );
      triggerVideoLabTactileTick("frame", !isMuted);
      seekToTime(nextTime, true);
    },
    [effectiveFps, duration, isMuted, pushHistory, seekToTime],
  );

  const startTool = useCallback(
    (toolId: AnnotatorToolId, explicitKeyframeId: string | null = null) => {
      if (!videoRef.current) return;
      if (!videoRef.current.paused || isPlayingRef.current) {
        pauseAndAnchorToPresentedFrame();
      }
      if (explicitKeyframeId) {
        const kf = keyframes.find((k) => k.id === explicitKeyframeId);
        if (kf) seekToTime(kf.time, true);
      }
      const preset = TOOL_PRESETS[toolId];
      setEraserActive(false);
      setActiveEraserStroke(null);
      setDraftMaskPolyPoints([]);
      activeEraserRef.current = null;
      setPanMode(false);
      setDrawingState((prev) => ({
        active: true,
        toolId,
        shapeType: preset.type,
        points: [],
        color: preset.color,
        strokeScale: prev.strokeScale,
        targetKeyframeId: explicitKeyframeId,
      }));
      setCursorPoint(null);
    },
    [keyframes, seekToTime, pauseAndAnchorToPresentedFrame],
  );

  const startEraser = useCallback(
    (explicitKeyframeId?: string) => {
      const video = videoRef.current;
      if (!video) return;
      let activeNearby = nearbyKeyframe;
      if (!video.paused || isPlayingRef.current) {
        const anchored = pauseAndAnchorToPresentedFrame();
        activeNearby = findNearbyKeyframe(keyframesRef.current, anchored, 0.05);
      }
      const target = explicitKeyframeId
        ? keyframes.find((k) => k.id === explicitKeyframeId)
        : activeNearby;

      if (!target || target.shapes.length === 0) {
        showToast(
          "Jump to a checkpoint with shapes first, then press E for Eraser.",
        );
        return;
      }

      if (explicitKeyframeId && Math.abs(video.currentTime - target.time) > 0.04) {
        seekToTime(target.time, true);
      }
      setSelectedKeyframeId(target.id);
      setDrawingState((prev) => ({
        ...prev,
        active: false,
        points: [],
        targetKeyframeId: null,
      }));
      setDraftMaskPolyPoints([]);
      setPanMode(false);
      setEraserActive(true);
    },
    [
      keyframes,
      nearbyKeyframe,
      seekToTime,
      pauseAndAnchorToPresentedFrame,
      showToast,
    ],
  );

  const undoLastMask = useCallback(
    (kfId: string) => {
      pushHistory();
      setKeyframes((prev) =>
        prev.map((kf) => {
          if (kf.id !== kfId || !kf.masks || kf.masks.length === 0) return kf;
          const nextMasks = kf.masks.slice(0, -1);
          return {
            ...kf,
            masks: nextMasks.length > 0 ? nextMasks : undefined,
          };
        }),
      );
    },
    [pushHistory],
  );

  const clearKeyframeMasks = useCallback(
    (kfId: string) => {
      pushHistory();
      setKeyframes((prev) =>
        prev.map((kf) => (kf.id === kfId ? { ...kf, masks: undefined } : kf)),
      );
    },
    [pushHistory],
  );

  const commitPolygonMask = useCallback(
    (kfId: string, points: Point2D[], isRestore: boolean) => {
      if (points.length < 3) return;
      pushHistory();
      const mask: AnnotatorMask = {
        id: makeId("mk"),
        points,
        radiusScale: eraserRadiusScale,
        mode: "polygon",
        ...(isRestore ? { restore: true } : {}),
      };
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id === kfId ? { ...kf, masks: [...(kf.masks || []), mask] } : kf,
        ),
      );
      setDraftMaskPolyPoints([]);
      showToast(isRestore ? "Restored masked region." : "Cut out polygon mask.");
    },
    [eraserRadiusScale, pushHistory, showToast],
  );

  const commitShapePoints = useCallback(
    (
      points: Point2D[],
      toolId: AnnotatorToolId,
      shapeType: AnnotatorShapeType,
      color: string,
      strokeScale: number,
      targetKeyframeId: string | null,
      selectCommittedShape = true,
    ) => {
      const preset = SHAPE_PRESETS[shapeType];
      if (points.length < preset.minPoints) return;

      pushHistory();
      const video = videoRef.current;
      const presented = presentedFrameRef.current?.fresh ? presentedFrameRef.current.mediaTime : null;
      const time = anchorTimestampToPresentedFrame(
        video ? video.currentTime : currentTime,
        presented,
        effectiveFps,
        duration || video?.duration || 0,
      );
      const newShape: AnnotatorShape = { id: makeId("sh"), type: shapeType, points, color, strokeScale };

      const defaultNote = autoCaptions ? getDefaultCaptionForTool(toolId) : "";
      const prev = keyframesRef.current;
      const target =
        (targetKeyframeId
          ? prev.find((k) => k.id === targetKeyframeId)
          : undefined) || findNearbyKeyframe(prev, time, 0.05);

      let nextSelectedId: string;
      let nextKeyframes: AnnotatorKeyframe[];

      if (target) {
        nextSelectedId = target.id;
        const shouldPromoteAnchorLabel =
          (shapeType === "start-block" || shapeType === "stop-block") &&
          /^(CP(\s+\d+)?|ARROW|NO-GO)$/i.test(target.label.trim());
        const promotedLabel =
          shapeType === "start-block"
            ? "TIME START"
            : shapeType === "stop-block"
              ? "TIME STOP"
              : target.label;
        const mapped = prev.map((kf) =>
          kf.id === target.id
            ? {
                ...kf,
                label: shouldPromoteAnchorLabel ? promotedLabel : kf.label,
                note:
                  autoCaptions && defaultNote
                    ? mergeRuleCaption(kf.note, defaultNote)
                    : kf.note,
                shapes: [...kf.shapes, newShape],
              }
            : kf,
        );
        nextKeyframes = shouldPromoteAnchorLabel
          ? renumberCheckpointLabels(mapped)
          : mapped;
      } else {
        const label = inferKeyframeLabel(prev, time, shapeType);
        const newKf: AnnotatorKeyframe = {
          id: makeId("kf"),
          time: Number(time.toFixed(6)),
          freezeDuration: defaultFreezeDuration,
          label,
          note: defaultNote,
          shapes: [newShape],
        };
        nextSelectedId = newKf.id;
        nextKeyframes = renumberCheckpointLabels([...prev, newKf]);
      }

      setKeyframes(nextKeyframes);

      setDrawingState((prevDraw) => ({
        ...prevDraw,
        active: false,
        points: [],
        targetKeyframeId: null,
      }));
      setSelectedShapeId(selectCommittedShape ? newShape.id : null);
      setCursorPoint(null);
      if (nextSelectedId) setSelectedKeyframeId(nextSelectedId);
    },
    [
      currentTime,
      duration,
      effectiveFps,
      defaultFreezeDuration,
      autoCaptions,
      pushHistory,
    ],
  );

  const handleStampDefaultShape = useCallback(() => {
    if (!drawingState.active) return;
    const stampedPts = buildDefaultStampedShapePoints(
      drawingState.shapeType,
      cursorPoint,
      drawingState.toolId,
    );
    triggerVideoLabTactileTick("snap", !isMuted);
    commitShapePoints(
      stampedPts,
      drawingState.toolId,
      drawingState.shapeType,
      drawingState.color,
      drawingState.strokeScale,
      drawingState.targetKeyframeId,
      true,
    );
  }, [drawingState, cursorPoint, isMuted, commitShapePoints]);

  const finalizeDraftShape = useCallback(() => {
    if (!drawingState.active) return;
    commitShapePoints(
      drawingState.points,
      drawingState.toolId,
      drawingState.shapeType,
      drawingState.color,
      drawingState.strokeScale,
      drawingState.targetKeyframeId,
    );
  }, [drawingState, commitShapePoints]);

  const undoLastPoint = useCallback(() => {
    setDrawingState((prev) =>
      prev.active && prev.points.length > 0
        ? { ...prev, points: prev.points.slice(0, -1) }
        : prev,
    );
  }, []);

  const cancelDrawing = useCallback(() => {
    setDrawingState((prev) => ({
      ...prev,
      active: false,
      points: [],
      targetKeyframeId: null,
    }));
    setCursorPoint(null);
  }, []);

  const exitActiveMode = useCallback(() => {
    if (drawingState.active) cancelDrawing();
    if (eraserActive) {
      setEraserActive(false);
      setActiveEraserStroke(null);
      setDraftMaskPolyPoints([]);
      activeEraserRef.current = null;
    }
    if (panMode) setPanMode(false);
  }, [drawingState.active, eraserActive, panMode, cancelDrawing]);

  const deleteShape = useCallback(
    (kfId: string, shapeId: string) => {
      pushHistory();
      setKeyframes((prev) => {
        const updated = prev
          .map((kf) => {
            if (kf.id !== kfId) return kf;
            const removedShape = kf.shapes.find((s) => s.id === shapeId);
            const remainingShapes = kf.shapes.filter((s) => s.id !== shapeId);
            const nextNote =
              autoCaptions && removedShape
                ? removeOrphanedLaserCaption(
                    kf.note,
                    remainingShapes,
                    removedShape,
                  )
                : kf.note;
            return { ...kf, note: nextNote, shapes: remainingShapes };
          })
          .filter((kf) => kf.shapes.length > 0);
        return renumberCheckpointLabels(updated);
      });
      setSelectedShapeId((prev) => (prev === shapeId ? null : prev));
    },
    [autoCaptions, pushHistory],
  );

  const handleFlipKeyframeLaser = useCallback(
    (kfId: string, explicitShapeId?: string) => {
      const targetKf = keyframesRef.current.find((k) => k.id === kfId);
      if (!targetKf) return;
      const targetShape =
        (explicitShapeId
          ? targetKf.shapes.find(
              (s) => s.id === explicitShapeId && s.type === "laser",
            )
          : undefined) || targetKf.shapes.find((s) => s.type === "laser");
      if (!targetShape) return;
      const isOverUnder =
        isOrangeLaserColor(targetShape.color) ||
        isBlueLaserColor(targetShape.color);
      pushHistory();
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id === targetKf.id
            ? flipLaserShapeAndNote(kf, targetShape.id)
            : kf,
        ),
      );
      setSelectedKeyframeId(targetKf.id);
      setSelectedShapeId(targetShape.id);
      if (Math.abs(currentTime - targetKf.time) > 0.05) {
        seekToTime(targetKf.time, true);
      }
      showToast(
        isOverUnder
          ? "Flipped line (GO OVER ↔ GO UNDER)."
          : "Flipped line (ON YOUR LEFT ↔ ON YOUR RIGHT).",
      );
    },
    [currentTime, pushHistory, seekToTime, showToast],
  );

  const handleFlipSelectedLaser = useCallback(() => {
    if (!nearbyKeyframe) return;
    handleFlipKeyframeLaser(nearbyKeyframe.id, selectedShapeId ?? undefined);
  }, [nearbyKeyframe, selectedShapeId, handleFlipKeyframeLaser]);

  // Custom Trim actions (no trimming by default)
  const handleSetTrimIn = useCallback(() => {
    if (!duration) return;
    pushHistory();
    const t = Number(currentTime.toFixed(3));
    setTrimStart(t);
    if (trimEnd !== null && trimEnd <= t + 0.1) {
      setTrimEnd(duration);
    }
    showToast(`Trim start ${t.toFixed(2)}.`);
  }, [currentTime, duration, trimEnd, pushHistory, showToast]);

  const handleSetTrimOut = useCallback(() => {
    if (!duration) return;
    pushHistory();
    const t = Number(currentTime.toFixed(3));
    if (t <= trimStart + 0.1) {
      setTrimStart(0);
    }
    setTrimEnd(t);
    showToast(`Trim end ${t.toFixed(2)}.`);
  }, [currentTime, duration, trimStart, pushHistory, showToast]);

  const handleResetTrim = useCallback(() => {
    pushHistory();
    setTrimStart(0);
    setTrimEnd(null);
    showToast("Trim cleared.");
  }, [pushHistory, showToast]);

  const handleAutoPadTrim = useCallback(() => {
    if (!duration) return;
    const startKf =
      keyframes.find((k) => k.shapes.some((s) => s.type === "start-block")) ||
      keyframes.find(isStartAnchorKeyframe);
    const stopKf =
      keyframes.find((k) => k.shapes.some((s) => s.type === "stop-block")) ||
      keyframes.find(isStopAnchorKeyframe);
    const anchorStart = startKf ? startKf.time : referenceMarks.startSec;
    const anchorStop = stopKf ? stopKf.time : referenceMarks.stopSec;
    if (
      anchorStart === null ||
      anchorStop === null ||
      anchorStop <= anchorStart
    ) {
      return;
    }
    pushHistory();
    const nextIn = Number(Math.max(0, anchorStart - 1).toFixed(3));
    const nextOut = Number(Math.min(duration, anchorStop + 1).toFixed(3));
    setTrimStart(nextIn);
    setTrimEnd(nextOut < duration - 0.02 ? nextOut : null);
    showToast("Auto-trimmed 1.00s around run.");
  }, [duration, keyframes, referenceMarks, pushHistory, showToast]);

  const handleAdvanceNextMissingCourse = useCallback(() => {
    if (missingCourses.length === 0) return;
    const currIdx = missingCourses.findIndex(
      (c) => c.name.toUpperCase() === courseName.trim().toUpperCase(),
    );
    const next = missingCourses[(currIdx + 1) % missingCourses.length];
    if (keyframes.length > 0) {
      pushHistory();
      setKeyframes([]);
      setSelectedKeyframeId(null);
      setThumbnails({});
      setTrimStart(0);
      setTrimEnd(null);
    }
    setCourseName(next.name);
    showToast(`Queued next missing course: ${next.name}`);
  }, [missingCourses, courseName, keyframes.length, pushHistory, showToast]);

  useAnnotatorHotkeys({
    videoSrc,
    playbackRate,
    setPlaybackRate,
    setShortcutsOpen,
    setLoupeEnabled,
    setFastTwoPointLaser,
    setFastFourPointQuad,
    setEraserActive,
    setEraserMode,
    setEraserRadiusScale,
    setDraftMaskPolyPoints,
    setSelectedShapeId,
    drawingState,
    eraserActive,
    eraserMode,
    draftMaskPolyPoints,
    panMode,
    nearbyKeyframe,
    selectedCanvasShape,
    selectedShapeId,
    handleGlobalUndo,
    handleGlobalRedo,
    handlePlayPause,
    handlePreviewCheckpointContext,
    handleSetTrimIn,
    handleSetTrimOut,
    handleFlipSelectedLaser,
    slipKeyframeFrames,
    stepFrames,
    jumpRelativeKeyframe,
    stepZoom,
    changeZoom,
    commitPolygonMask,
    deleteShape,
    showToast,
    undoLastPoint,
    undoLastMask,
    finalizeDraftShape,
    exitActiveMode,
    startTool,
    startEraser,
  });

  // Turn off pan mode automatically when returning to FIT (1x)
  useEffect(() => {
    if (zoom === 1 && panMode) {
      setPanMode(false);
    }
  }, [zoom, panMode]);

  const {
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    handleCanvasPointerUp,
    handleCanvasPointerCancel,
    handleCanvasPointerLeave,
    handleCanvasContextMenu,
    handleCanvasDoubleClick,
    handleStageWheel,
  } = useAnnotatorCanvasInteractions({
    canvasRef,
    videoRef,
    stageScrollRef,
    videoSrc,
    isPlaying,
    setIsPlaying,
    isMuted,
    isTouchInput,
    setIsTouchInput,
    currentTime,
    setCurrentTime,
    duration,
    fps,
    zoom,
    changeZoom,
    stepZoom,
    panMode,
    drawingState,
    setDrawingState,
    fastTwoPointLaser,
    fastFourPointQuad,
    eraserActive,
    eraserMode,
    eraserRadiusScale,
    setEraserRadiusScale,
    setActiveEraserStroke,
    draftMaskPolyPoints,
    setDraftMaskPolyPoints,
    nearbyKeyframe,
    selectedShapeId,
    setSelectedKeyframeId,
    setSelectedShapeId,
    setCursorPoint,
    hoveredVertex,
    setHoveredVertex,
    hoveredArrowMidId,
    setHoveredArrowMidId,
    hoveredShapeId,
    setHoveredShapeId,
    setKeyframes,
    clearFreezeTimer,
    pushHistory,
    showToast,
    seekToTime,
    handlePlayPause,
    pauseAndAnchorToPresentedFrame,
    finalizeDraftShape,
    commitPolygonMask,
    commitShapePoints,
    draggingVertexRef,
    draggingShapeRef,
    dragDrawAnchorRef,
    activeEraserRef,
    lastPointerTypeRef,
  });

  // Scrubber track pointer helpers (hover tooltip + draggable trim handles + draggable CP markers)
  const clientXToTimelineSec = useCallback(
    (clientX: number): { time: number; pct: number } | null => {
      const track = scrubberTrackRef.current;
      if (!track || duration <= 0) return null;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return { time: Number((pct * duration).toFixed(6)), pct: pct * 100 };
    },
    [duration],
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (draggingMarkerKfIdRef.current) {
        const res = clientXToTimelineSec(e.clientX);
        if (!res) return;
        const kfId = draggingMarkerKfIdRef.current;
        setKeyframes((prev) =>
          renumberCheckpointLabels(
            prev.map((k) => (k.id === kfId ? { ...k, time: res.time } : k)),
          ),
        );
        dragPendingSeekSecRef.current = res.time;
        seekToTime(res.time, false, { fast: true });
      } else if (draggingTrimHandleRef.current) {
        const res = clientXToTimelineSec(e.clientX);
        if (!res) return;
        if (draggingTrimHandleRef.current === "in") {
          const maxIn = Math.max(0, resolvedTrim.endSec - 0.15);
          const nextIn = Math.min(maxIn, res.time);
          setTrimStart(nextIn);
          dragPendingSeekSecRef.current = nextIn;
          seekToTime(nextIn, false, { fast: true });
        } else {
          const minOut = Math.min(duration, resolvedTrim.startSec + 0.15);
          const nextOut = Math.max(minOut, res.time);
          setTrimEnd(nextOut);
          dragPendingSeekSecRef.current = nextOut;
          seekToTime(nextOut, false, { fast: true });
        }
      }
    };
    const onUp = () => {
      const hadHandleDrag =
        draggingMarkerKfIdRef.current !== null ||
        draggingTrimHandleRef.current !== null;
      draggingMarkerKfIdRef.current = null;
      draggingTrimHandleRef.current = null;
      isScrubbingRef.current = false;
      if (hadHandleDrag && dragPendingSeekSecRef.current !== null) {
        const settleSec = dragPendingSeekSecRef.current;
        dragPendingSeekSecRef.current = null;
        seekToTime(settleSec, false, { fast: false });
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [clientXToTimelineSec, seekToTime, resolvedTrim.startSec, resolvedTrim.endSec, duration]);



  // Keyframe & shape editing mutations
  const updateKeyframe = (
    kfId: string,
    patch: Partial<AnnotatorKeyframe>,
    resort = false,
  ) => {
    setKeyframes((prev) => {
      const next = prev.map((k) => (k.id === kfId ? { ...k, ...patch } : k));
      return resort ? renumberCheckpointLabels(next) : next;
    });
  };

  const updateShape = (
    kfId: string,
    shapeId: string,
    patch: Partial<AnnotatorShape>,
  ) => {
    pushHistory();
    setKeyframes((prev) =>
      prev.map((kf) =>
        kf.id !== kfId
          ? kf
          : {
              ...kf,
              shapes: kf.shapes.map((sh) =>
                sh.id === shapeId ? { ...sh, ...patch } : sh,
              ),
            },
      ),
    );
  };

  const deleteKeyframe = (kfId: string) => {
    pushHistory();
    setKeyframes((prev) =>
      renumberCheckpointLabels(prev.filter((k) => k.id !== kfId)),
    );
    if (selectedKeyframeId === kfId) setSelectedKeyframeId(null);
  };

  const applyDefaultFreezeToAll = (val: number) => {
    pushHistory();
    setDefaultFreezeDuration(val);
    setKeyframes((prev) => prev.map((kf) => ({ ...kf, freezeDuration: val })));
    showToast(`Set freeze hold to ${val.toFixed(2)}.`);
  };

  const activeToolPreset = TOOL_PRESETS[drawingState.toolId];
  const isPolygonDrawing =
    drawingState.active && SHAPE_PRESETS[drawingState.shapeType].isPolygon;

  const trimInPct =
    duration > 0 ? Math.max(0, Math.min(100, (resolvedTrim.startSec / duration) * 100)) : 0;
  const trimOutPct =
    duration > 0 ? Math.max(0, Math.min(100, (resolvedTrim.endSec / duration) * 100)) : 100;

  return (
    <div
      data-asr-no-page-zoom="true"
      className="w-full h-dvh overflow-hidden flex flex-col bg-[#030303] text-zinc-100 [color-scheme:dark]"
    >
      <AnnotatorTopBar
        onBackToVideoLabHub={props.onBackToVideoLabHub} onSelectVideoLabTool={props.onSelectVideoLabTool}
        courseName={courseName} setCourseName={setCourseName} courseOptions={courseOptions}
        missingCoursesCount={missingCourses.length} handleAdvanceNextMissingCourse={handleAdvanceNextMissingCourse}
        jsonInputRef={jsonInputRef} handleJsonInputChange={handleJsonInputChange}
        canUndo={historyPast.length > 0} canRedo={historyFuture.length > 0}
        handleGlobalUndo={handleGlobalUndo} handleGlobalRedo={handleGlobalRedo}
        videoSrc={videoSrc} sourceResTag={sourceResTag} keyframesCount={keyframes.length}
        handleFileInputChange={handleFileInputChange}
        onOpenExportModal={() => {
          clearFreezeTimer();
          if (videoRef.current && !videoRef.current.paused) {
            videoRef.current.pause();
            videoRef.current.muted = true;
          }
          setIsPlaying(false);
          setShowExportModal(true);
        }}
        onDirectExport={() => {
          clearFreezeTimer();
          if (videoRef.current && !videoRef.current.paused) {
            videoRef.current.pause();
            videoRef.current.muted = true;
          }
          setIsPlaying(false);
          const shareTitle = courseName.trim() || "APEX SPEED RUN Course";
          if (mp4Result) {
            void deliverCompletedMp4Export(mp4Result.result.blob, mp4Result.result.filename, shareTitle).then((delivery) => {
              if (delivery === "needs-manual-save") {
                setShowExportModal(true);
              } else {
                setShowExportModal(false);
                showToast("Exported cached MP4.");
              }
            });
            return;
          }
          if (
            shouldInterceptDirectExportForGuardrails({
              courseName,
              isTrimmed,
              untrimmedDeadAirSec,
              showLiveTimer,
              qa,
              hasCachedResult: Boolean(mp4Result),
            })
          ) {
            setShowExportModal(true);
            return;
          }
          void handleStartMp4Export();
        }}
        exportProgressPercent={mp4Progress ? mp4Progress.percent : null} onCancelDirectExport={handleCancelMp4Export}
        savedDraftAvailable={savedDraftAvailable} handleRestoreDraft={handleRestoreDraft} handleDismissDraft={handleDismissDraft}
        showNewVideoFramesPrompt={showNewVideoFramesPrompt} videoFilename={videoFilename}
        onStartFreshNewVideo={() => {
          pushHistory(); setKeyframes([]); setSelectedKeyframeId(null); setThumbnails({});
          setTrimStart(0); setTrimEnd(null); setShowNewVideoFramesPrompt(false); handleDismissDraft();
        }}
        onKeepFramesNewVideo={() => setShowNewVideoFramesPrompt(false)}
        showHudOverlay={showHudOverlay} setShowHudOverlay={setShowHudOverlay}
        showLiveTimer={showLiveTimer} setShowLiveTimer={setShowLiveTimer}
        isPortraitVideo={isPortraitVideo} verticalSafeHud={verticalSafeHud} setVerticalSafeHud={setVerticalSafeHud}
        defaultFreezeDuration={defaultFreezeDuration} applyDefaultFreezeToAll={applyDefaultFreezeToAll}
        strokeScale={drawingState.strokeScale}
        onChangeStrokeScale={(scale) => setDrawingState((prev) => ({ ...prev, strokeScale: scale }))}
        shortcutsOpen={shortcutsOpen} setShortcutsOpen={setShortcutsOpen}
        onCopyDraftLink={handleCopyDraftLink}
        onOpenGuide={() => setGuideOpen(true)}
      />
      <InAppBrowserEscapeBanner />

      {/* Main Split Workspace — Zero Outer Page Scroll */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left: Flexible Fit-to-Screen Video Stage + Contextual Docked Bar + Slim Transport */}
        <div className="flex flex-col min-h-0 min-w-0 bg-black relative overflow-hidden flex-1 lg:flex-[3] min-h-[210px] lg:min-h-0 lg:border-r border-zinc-800">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={handleDrop}
            onWheel={handleStageWheel}
            className={cn(
              "relative w-full flex-1 min-h-0 min-w-0 bg-black overflow-hidden",
              isDraggingFile && "ring-2 ring-inset ring-white",
            )}
          >
            <AnnotatorEmptyStageOverlay
              videoSrc={videoSrc}
              videoError={videoError}
              isDraggingFile={isDraggingFile}
              dropzoneHint="Click container or drop MP4 / MOV"
              handleFileInputChange={handleFileInputChange}
              sessionClip={props.sessionClip}
              onUseSessionClip={() => {
                if (!props.sessionClip) return;
                if (props.sessionClip.courseName && !courseName.trim()) {
                  setCourseName(props.sessionClip.courseName);
                }
                const sessionMarks = {
                  startSec: props.sessionClip.startSec,
                  stopSec: props.sessionClip.stopSec,
                };
                setReferenceMarks(sessionMarks);
                pendingInitialSeekRef.current = props.sessionClip.startSec;
                loadVideoFile(props.sessionClip.file, sessionMarks);
              }}
              keyframesCount={keyframes.length}
              courseName={courseName}
              savedDraftAvailable={savedDraftAvailable}
              handleDismissDraft={handleDismissDraft}
            />

            {/* Hardware-composited <video> + vector-only overlay <canvas> in Fit-to-Screen / Zoomable Stage */}
            <div
              ref={stageScrollRef}
              className={cn(
                "absolute inset-0",
                !videoSrc && "invisible pointer-events-none",
                zoom > 1 ? "overflow-auto" : "overflow-hidden",
              )}
            >
              <div
                className="relative"
                style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}
              >
                <video
                  ref={videoRef}
                  src={videoSrc || undefined}
                  preload="metadata"
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
                  playsInline
                  muted={isMuted || !isPlaying}
                  controls={false}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    const dur = Number.isFinite(v.duration) ? v.duration : 0;
                    setDuration(dur);
                    setVideoError(null);
                    if (v.videoWidth === 0 || v.videoHeight === 0) {
                      setVideoError(
                        "Your browser cannot decode this video codec (likely HEVC/H.265). Try Safari or convert to H.264 MP4.",
                      );
                    } else if (isVideoHibernationRestoring(v)) {
                      // Post-export decoder restore already restores exact currentTime — keep user verticalSafeHud & playhead intact
                      renderFrame();
                    } else {
                      const nextDims = { width: v.videoWidth, height: v.videoHeight };
                      setVideoDims(nextDims);
                      if (!preserveHydratedVerticalSafeRef.current) {
                        const resolved = resolveDisplayVideoDimensions(nextDims, sourceMeta);
                        setVerticalSafeHud(resolved.height > resolved.width);
                      }
                      const pendingSeek = pendingInitialSeekRef.current;
                      pendingInitialSeekRef.current = null;
                      const targetInitialTime =
                        pendingSeek !== null &&
                        pendingSeek > 0 &&
                        pendingSeek <= dur &&
                        keyframesRef.current.length === 0
                          ? pendingSeek
                          : 0;
                      primeVideoFirstFrame(v, targetInitialTime, dur);
                      if (targetInitialTime > 0) {
                        syncScrubberDom(targetInitialTime);
                        setCurrentTime(targetInitialTime);
                      }
                      renderFrame();
                    }
                  }}
                  onLoadedData={(e) => {
                    const v = e.currentTarget;
                    if (v.videoWidth > 0 && v.videoHeight > 0) {
                      const w = v.videoWidth;
                      const h = v.videoHeight;
                      setVideoDims((prev) =>
                        prev && prev.width === w && prev.height === h
                          ? prev
                          : { width: w, height: h },
                      );
                      setVideoError(null);
                      renderFrame();
                    }
                  }}
                  onCanPlay={() => renderFrame()}
                  onError={() => {
                    if (!videoSrc) return;
                    setVideoError(
                      "Browser video decoder failed on this file. Use H.264 .mp4, .webm, or open .mov in Safari.",
                    );
                  }}
                  onSeeked={(e) => {
                    const v = e.currentTarget;
                    if (coalescedSeek.flush(v)) return;
                    syncScrubberDom(v.currentTime);
                    if (!isScrubbingRef.current) {
                      setCurrentTime(v.currentTime);
                    }
                    renderFrame();
                  }}
                  onEnded={(e) => {
                    allowOutsideTrimEndRef.current = false;
                    if (!isPlayingRef.current || isScrubbingRef.current) {
                      if (!isPlayingRef.current) {
                        clearFreezeTimer();
                        setIsPlaying(false);
                      }
                      return;
                    }
                    if (activeFreezeRef.current) {
                      // Let end-of-clip checkpoint freeze complete before wrapping around
                      return;
                    }
                    const v = e.currentTarget;
                    const loopStart = resolvedTrim.startSec;
                    clearFreezeTimer();
                    lastFrozenIdRef.current = null;
                    prevPlaybackTimeRef.current = loopStart;
                    v.currentTime = loopStart;
                    syncScrubberDom(loopStart);
                    setCurrentTime(loopStart);
                    v.play().catch(() => setIsPlaying(false));
                  }}
                />

                {videoSrc && (
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={handleCanvasPointerCancel}
                    onPointerLeave={handleCanvasPointerLeave}
                    onDoubleClick={handleCanvasDoubleClick}
                    onContextMenu={handleCanvasContextMenu}
                    className={cn(
                      "absolute inset-0 w-full h-full object-contain touch-none select-none",
                      panMode && zoom > 1 ? "cursor-grab active:cursor-grabbing"
                        : drawingState.active || eraserActive ? "cursor-crosshair"
                        : hoveredVertex || hoveredArrowMidId ? "cursor-grab active:cursor-grabbing"
                        : hoveredShapeId ? "cursor-move" : "cursor-pointer",
                    )}
                  />
                )}
              </div>
            </div>

            <AnnotatorStageHudBadges
              videoSrc={videoSrc}
              isPlaying={isPlaying}
              activeFreezeLabel={activeFreezeLabel}
              drawingActive={drawingState.active}
              eraserActive={eraserActive}
              cursorPoint={cursorPoint}
              zoom={zoom}
              loupeEnabled={loupeEnabled}
              setLoupeEnabled={setLoupeEnabled}
              panMode={panMode}
              setPanMode={setPanMode}
              stepZoom={stepZoom}
              changeZoom={changeZoom}
              toastMessage={toastMessage}
              hasMp4Result={Boolean(mp4Result)}
              isAlreadySubmittedCourse={isAlreadySubmittedCourse}
              onSetCourseFromAnnotator={handleSetCourseFromAnnotator}
            />

            {/* Floating Contextual Stage Action Bar (zero canvas resize/reflow when mounting or unmounting) */}
            {videoSrc &&
              (drawingState.active ||
                eraserActive ||
                Boolean(selectedCanvasShape && nearbyKeyframe) ||
                Boolean(nearbyKeyframe && !isPlaying)) && (
                <div className="pointer-events-none absolute bottom-2 left-2 right-2 z-20 flex justify-center">
                  <div className="pointer-events-auto max-w-full">
                    <AnnotatorStageToolbar
                      isPlaying={isPlaying} onResumePlayback={handlePlayPause} onPreviewCheckpoint={handlePreviewCheckpointContext}
                      drawingState={drawingState} activeToolPreset={activeToolPreset} isPolygonDrawing={isPolygonDrawing}
                      fastTwoPointLaser={fastTwoPointLaser} setFastTwoPointLaser={setFastTwoPointLaser}
                      fastFourPointQuad={fastFourPointQuad} setFastFourPointQuad={setFastFourPointQuad}
                      onStampDefaultShape={handleStampDefaultShape} onSlipKeyframeFrames={slipKeyframeFrames}
                      undoLastPoint={undoLastPoint} finalizeDraftShape={finalizeDraftShape} cancelDrawing={cancelDrawing}
                      eraserActive={eraserActive} setEraserActive={setEraserActive}
                      eraserMode={eraserMode} setEraserMode={setEraserMode}
                      eraserRadiusScale={eraserRadiusScale} setEraserRadiusScale={setEraserRadiusScale}
                      altKeyHeld={altKeyHeld} draftMaskPolyPoints={draftMaskPolyPoints} setDraftMaskPolyPoints={setDraftMaskPolyPoints}
                      nearbyKeyframe={nearbyKeyframe} commitPolygonMask={commitPolygonMask}
                      undoLastMask={undoLastMask} clearKeyframeMasks={clearKeyframeMasks}
                      selectedCanvasShape={selectedCanvasShape} setSelectedShapeId={setSelectedShapeId}
                      updateShape={updateShape} handleFlipSelectedLaser={handleFlipSelectedLaser}
                      startEraser={startEraser} deleteShape={deleteShape}
                      isTouchInput={isTouchInput}
                    />
                  </div>
                </div>
              )}
          </div>

          {/* Transport Bar with Trim Range & Draggable Checkpoint Markers */}
          <AnnotatorTransportBar
            scrubberTrackRef={scrubberTrackRef} scrubberClockRef={scrubberClockRef} scrubberInputRef={scrubberInputRef}
            isPlaying={isPlaying} handlePlayPause={handlePlayPause}
            currentTime={currentTime} duration={duration} fps={fps} sourceWidth={sourceWidth} sourceResTag={sourceResTag}
            isTrimmed={isTrimmed} resolvedTrim={resolvedTrim} trimInPct={trimInPct} trimOutPct={trimOutPct} qa={qa}
            scrubberHoverTime={scrubberHoverTime} setScrubberHoverTime={setScrubberHoverTime}
            clientXToTimelineSec={clientXToTimelineSec} pushHistory={pushHistory}
            onStartDragTrim={(handle) => {
              isScrubbingRef.current = true;
              draggingTrimHandleRef.current = handle;
            }}
            onStartDragMarker={(kfId, time) => {
              isScrubbingRef.current = true;
              setSelectedKeyframeId(kfId);
              seekToTime(time, false);
              draggingMarkerKfIdRef.current = kfId;
            }}
            onScrubStateChange={(scrubbing) => { isScrubbingRef.current = scrubbing; }}
            keyframes={keyframes} selectedKeyframeId={selectedKeyframeId} seekToTime={seekToTime} stepFrames={stepFrames}
            handleSetTrimIn={handleSetTrimIn} handleSetTrimOut={handleSetTrimOut} handleResetTrim={handleResetTrim}
            onAutoPadTrim={handleAutoPadTrim}
            referenceStartSec={referenceMarks.startSec} referenceStopSec={referenceMarks.stopSec}
            jumpRelativeKeyframe={jumpRelativeKeyframe} isMuted={isMuted} setIsMuted={setIsMuted}
            playbackRate={playbackRate} setPlaybackRate={setPlaybackRate}
          />
        </div>

        {/* Right Sidebar: Drawing Tool Palette & Checkpoints */}
        <AnnotatorSidebar
          videoSrc={videoSrc} currentTime={currentTime} duration={duration} nearbyKeyframe={nearbyKeyframe}
          drawingState={drawingState} activeToolPreset={activeToolPreset} startTool={startTool}
          eraserActive={eraserActive} startEraser={startEraser} keyframes={keyframes}
          confirmClearAll={confirmClearAll} setConfirmClearAll={setConfirmClearAll}
          onClearAllConfirmed={() => {
            pushHistory(); setKeyframes([]); setSelectedKeyframeId(null); setSelectedShapeId(null);
            setThumbnails({}); setConfirmClearAll(false); handleDismissDraft();
            showToast("Cleared all checkpoints (Cmd+Z to undo).");
          }}
          selectedKeyframeId={selectedKeyframeId} setSelectedKeyframeId={setSelectedKeyframeId}
          selectedShapeId={selectedShapeId} setSelectedShapeId={setSelectedShapeId}
          thumbnails={thumbnails} seekToTime={seekToTime} pushHistory={pushHistory}
          updateKeyframe={updateKeyframe} deleteKeyframe={deleteKeyframe} deleteShape={deleteShape}
          clearKeyframeMasks={clearKeyframeMasks} slipKeyframeFrames={slipKeyframeFrames}
          handleExportSingleStill={handleExportSingleStill} onPlayFullPreview={handlePlayFullPreview}
          onFlipKeyframeLaser={handleFlipKeyframeLaser}
          onOpenGuide={() => setGuideOpen(true)}
          qa={qa}
        />
      </div>

      {/* Export Modal */}
      {showExportModal && (
        <AnnotatorExportModal
          exportTargetTag={exportTargetTag} courseName={courseName} setCourseName={setCourseName} videoFilename={videoFilename}
          keyframesCount={keyframes.length} qa={qa} isTrimmed={isTrimmed} webCodecsSupported={webCodecsSupported}
          isSourceAbove1080p={isSourceAbove1080p} sourceResTag={sourceResTag}
          sourceWidth={sourceWidth} sourceHeight={sourceHeight}
          exportMaxDim={exportMaxDim} setExportMaxDim={setExportMaxDim}
          exportQuality={exportQuality} setExportQuality={setExportQuality}
          exportIncludeAudio={exportIncludeAudio} setExportIncludeAudio={setExportIncludeAudio}
          freezeSfx={freezeSfx} setFreezeSfx={setFreezeSfx}
          showWatermark={showWatermark} setShowWatermark={setShowWatermark}
          fps={fps} setFps={setFps} nativeFps={sourceMeta?.snappedFps ?? null}
          mp4Progress={mp4Progress} mp4Error={mp4Error} mp4Result={mp4Result}
          onClearMp4Result={() => setMp4Result(null)} missingCoursesCount={missingCourses.length}
          onNextMissingAfterExport={() => {
            setMp4Result(null); setShowExportModal(false); setVideoSrc(null);
            setSourceFile(null); setSourceMeta(null); setVideoDims(null);
            handleAdvanceNextMissingCourse();
          }}
          canSubmitCourse={Boolean(mp4Result || sourceFile)}
          isAlreadySubmittedCourse={isAlreadySubmittedCourse}
          onSubmitAsCourse={handleSetCourseFromAnnotator}
          showMoreExportOptions={showMoreExportOptions} setShowMoreExportOptions={setShowMoreExportOptions}
          isExportingCover={isExportingCover} isExportingGuide={isExportingGuide}
          onClose={() => { if (!mp4Progress) setShowExportModal(false); }}
          onStartMp4Export={handleStartMp4Export} onCancelMp4Export={handleCancelMp4Export}
          onExportCoverPng={handleExportCoverPng} onExportGuideSheet={handleExportGuideSheet}
          onExportProjectJson={handleExportProjectJson} onTriggerLoadJson={() => jsonInputRef.current?.click()}
          onCopyDraftLink={handleCopyDraftLink}
          untrimmedDeadAirSec={untrimmedDeadAirSec}
          onAutoPadTrim={handleAutoPadTrim}
          showLiveTimer={showLiveTimer}
          onDisableLiveTimer={() => setShowLiveTimer(false)}
        />
      )}

      <VideoLabGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
      />
    </div>
  );
}
