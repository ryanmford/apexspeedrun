import React, { useRef, useState, useEffect, useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Hand, ScanSearch, Upload, ZoomIn, ZoomOut } from "lucide-react";
import { cn, createSlug } from "../../lib/asr-utils";
import {
  type AnnotatorKeyframe, type AnnotatorMask, type AnnotatorProjectV2,
  type AnnotatorShape, type AnnotatorShapeType, type AnnotatorToolId,
  type Point2D, type VertexHit, DEFAULT_FREEZE_DURATION,
  SHAPE_PRESETS, TOOL_PRESETS, buildAxisAlignedQuad, clampPoint,
  clientToNormalizedPoint, computeFreezeAnimState,
  computeLiveRunClock, evaluateRulesQa, findCrossedKeyframe, findNearbyKeyframe,
  flipLaserShapeAndNote, getDefaultCaptionForTool,
  hitTestArrowCurveMidpoint, hitTestKeyframeShapeBody, hitTestKeyframeVertex,
  hitTestPolygonEdgeForInsert, inferKeyframeLabel, insertShapeVertex,
  isBlueLaserColor, isNearFirstPoint, isOrangeLaserColor, makeId,
  matchCourseNameFromFilename, mergeRuleCaption, parseAnnotatorProject,
  parseExpectedCheckpointCount, removeOrphanedLaserCaption,
  renderDraftPolygonMaskToCanvas, renderDraftShapeToCanvas,
  renderEraserCursorToCanvas, renderKeyframeOverlay, renderLiveRunTimerToCanvas,
  renderMagnifierLoupeToCanvas, renderTopCourseBadgeToCanvas,
  renumberCheckpointLabels, resolveTrimBounds, slugifyFilenamePart,
  snapPointToAngle, sortKeyframes, stepFrameTime,
} from "../../lib/annotator-utils";
import {
  type ExportMaxDimension, type ExportQualityPreset, type Mp4ExportProgress,
  type Mp4ExportResult, type ProbedVideoMeta,
  deliverCompletedMp4Export, exportCheckpointGuideSheetPng,
  exportCoverFramePng, exportRulesMp4, exportSingleKeyframePng,
  formatResolutionTag, isWebCodecsMp4Supported,
  playFreezeCuePreview, probeVideoFile, triggerBlobDownload,
} from "../../lib/annotator-export";
import { useDataStore } from "../../store/useDataStore";
import { AnnotatorStageToolbar, ZOOM_LEVELS, type ZoomLevel, type AnnotatorDrawingState } from "./annotator/AnnotatorStageToolbar";
import { AnnotatorTransportBar } from "./annotator/AnnotatorTransportBar";
import { AnnotatorSidebar } from "./annotator/AnnotatorSidebar";
import { AnnotatorExportModal, openCourseSubmitFromAnnotator } from "./annotator/AnnotatorExportModal";
import { AnnotatorTopBar } from "./annotator/AnnotatorTopBar";
import { useAnnotatorHotkeys } from "./annotator/useAnnotatorHotkeys";
import type { VideoLabSharedClip } from "../../lib/video-lab-export";
import {
  type VideoLabSpeedRate, loadVideoLabExportPrefs, OFFSCREEN_DECODER_VIDEO_CLASS,
  primeVideoFirstFrame, renderVideoLabAttributionWatermark,
} from "../../lib/video-lab-shared";

const DRAFT_STORAGE_KEY = "asr_annotator_draft_v2";
const MAX_HISTORY = 35;

interface HistorySnapshot {
  keyframes: AnnotatorKeyframe[];
  trimStart: number;
  trimEnd: number | null;
}

type DrawingState = AnnotatorDrawingState;

export function ASRVideoAnnotator(props: {
  theme?: "light" | "dark";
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
  const [searchParams] = useSearchParams();
  const initialCourseParam =
    props.initialCourseOverride?.trim() ||
    searchParams.get("course")?.trim() ||
    "";

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageScrollRef = useRef<HTMLDivElement>(null);
  const scrubberTrackRef = useRef<HTMLDivElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);
  const thumbCanvasRef = useRef<HTMLCanvasElement | null>(null);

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
  const [savedDraftAvailable, setSavedDraftAvailable] =
    useState<AnnotatorProjectV2 | null>(null);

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
  const panningRef = useRef<{
    startClientX: number;
    startClientY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null>(null);
  const draggingMarkerKfIdRef = useRef<string | null>(null);
  const draggingTrimHandleRef = useRef<"in" | "out" | null>(null);
  const emptyCanvasClickRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    startTimeSec: number;
    isScrubbingFrames: boolean;
  } | null>(null);
  const stageTouchesRef = useRef<Map<number, { x: number; y: number }>>(
    new Map(),
  );
  const stagePinchRef = useRef<{
    startDist: number;
    startZoomIdx: number;
  } | null>(null);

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

  // Export modal state (4K + High clarity + native source FPS by default)
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportMaxDim, setExportMaxDim] = useState<ExportMaxDimension>(3840);
  const [exportQuality, setExportQuality] =
    useState<ExportQualityPreset>("master");
  const [exportIncludeAudio, setExportIncludeAudio] = useState<boolean>(true);
  const [showMoreExportOptions, setShowMoreExportOptions] = useState(false);
  const [mp4Progress, setMp4Progress] = useState<Mp4ExportProgress | null>(null);
  const [mp4Error, setMp4Error] = useState<string | null>(null);
  const [mp4Result, setMp4Result] = useState<{
    result: Mp4ExportResult;
    url: string;
  } | null>(null);
  const [isExportingGuide, setIsExportingGuide] = useState(false);
  const [isExportingCover, setIsExportingCover] = useState(false);
  const exportAbortRef = useRef<AbortController | null>(null);

  const webCodecsSupported = useMemo(() => isWebCodecsMp4Supported(), []);

  // Hydrate saved non-clip-specific export preferences
  useEffect(() => {
    const prefs = loadVideoLabExportPrefs();
    setExportQuality(prefs.quality);
    setExportIncludeAudio(prefs.includeAudio);
    setFreezeSfx(prefs.freezeSfx);
    setShowWatermark(prefs.showWatermark);
  }, []);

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

  const sourceWidth = sourceMeta?.width ?? videoDims?.width ?? 0;
  const sourceHeight = sourceMeta?.height ?? videoDims?.height ?? 0;
  const isPortraitVideo = sourceHeight > sourceWidth && sourceWidth > 0;
  const sourceResTag =
    sourceMeta?.resolutionTag ??
    (sourceWidth > 0 && sourceHeight > 0
      ? formatResolutionTag(sourceWidth, sourceHeight)
      : "4K");
  const isSourceAbove1080p = Math.max(sourceWidth, sourceHeight) > 1920;
  const exportTargetTag =
    exportMaxDim === 1920 && isSourceAbove1080p ? "1080p" : sourceResTag;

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

  // Capture crisp miniature sidebar thumbnail for the active keyframe
  const captureKeyframeThumbnail = useCallback((kfId: string) => {
    const srcCanvas = canvasRef.current;
    if (!srcCanvas || srcCanvas.width === 0 || srcCanvas.height === 0) return;
    try {
      if (!thumbCanvasRef.current) {
        thumbCanvasRef.current = document.createElement("canvas");
      }
      const tc = thumbCanvasRef.current;
      const tw = 128;
      const th = Math.max(48, Math.round((srcCanvas.height / srcCanvas.width) * tw));
      if (tc.width !== tw || tc.height !== th) {
        tc.width = tw;
        tc.height = th;
      }
      const tctx = tc.getContext("2d");
      if (!tctx) return;
      tctx.drawImage(srcCanvas, 0, 0, tw, th);
      const url = tc.toDataURL("image/jpeg", 0.72);
      setThumbnails((prev) => (prev[kfId] === url ? prev : { ...prev, [kfId]: url }));
    } catch {
      // Ignore canvas taint/quota errors
    }
  }, []);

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

  // Check for saved draft on initial mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = parseAnnotatorProject(JSON.parse(raw));
      if (parsed && parsed.keyframes.length > 0) {
        setSavedDraftAvailable(parsed);
      }
    } catch {
      // Ignore invalid localStorage draft
    }
  }, []);

  // Debounced autosave to localStorage whenever project state changes
  useEffect(() => {
    if (keyframes.length === 0 && !courseName.trim()) return;
    const timer = window.setTimeout(() => {
      try {
        const draft: AnnotatorProjectV2 = {
          version: 2,
          courseName,
          sourceFilename: videoFilename,
          fps,
          defaultFreezeDuration,
          showHudOverlay,
          keyframes,
          trimStart,
          trimEnd,
          autoCaptions,
          showLiveTimer,
          freezeSfx,
          verticalSafeHud,
          updatedAt: new Date().toISOString(),
        };
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      } catch {
        // Ignore quota errors
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    courseName,
    videoFilename,
    fps,
    defaultFreezeDuration,
    showHudOverlay,
    keyframes,
    trimStart,
    trimEnd,
    autoCaptions,
    showLiveTimer,
    freezeSfx,
    verticalSafeHud,
  ]);

  const clearFreezeTimer = useCallback(() => {
    if (freezeTimerRef.current !== null) {
      window.clearTimeout(freezeTimerRef.current);
      freezeTimerRef.current = null;
    }
    activeFreezeRef.current = null;
    setActiveFreezeLabel(null);
  }, []);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      clearFreezeTimer();
      exportAbortRef.current?.abort();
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

  useEffect(() => {
    return () => {
      if (mp4Result?.url) {
        try {
          URL.revokeObjectURL(mp4Result.url);
        } catch {
          // Ignore
        }
      }
    };
  }, [mp4Result]);

  // Invalidate cached MP4 render whenever checkpoints or export settings change
  useEffect(() => {
    setMp4Result(null);
  }, [
    keyframes,
    trimStart,
    trimEnd,
    exportMaxDim,
    exportQuality,
    exportIncludeAudio,
    freezeSfx,
    showWatermark,
    fps,
    showHudOverlay,
    courseName,
    showLiveTimer,
    verticalSafeHud,
  ]);

  // Keep video playback rate & mute synced (always muted while paused so iOS WebKit decodes frame 0)
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.muted = isMuted || !isPlaying;
    }
  }, [playbackRate, isMuted, isPlaying, videoSrc]);

  const loadVideoFile = useCallback(
    (file: File) => {
      const hadPreviousVideo = Boolean(videoSrc);
      clearFreezeTimer();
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
      setExportMaxDim(3840);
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
        if (matchingDraft.courseName) setCourseName(matchingDraft.courseName);
        setFps(matchingDraft.fps);
        setDefaultFreezeDuration(matchingDraft.defaultFreezeDuration);
        setShowHudOverlay(matchingDraft.showHudOverlay);
        setKeyframes(matchingDraft.keyframes);
        setTrimStart(matchingDraft.trimStart ?? 0);
        setTrimEnd(matchingDraft.trimEnd ?? null);
        if (matchingDraft.autoCaptions !== undefined) {
          setAutoCaptions(matchingDraft.autoCaptions);
        }
        if (matchingDraft.showLiveTimer !== undefined) {
          setShowLiveTimer(matchingDraft.showLiveTimer);
        }
        if (matchingDraft.freezeSfx !== undefined) {
          setFreezeSfx(matchingDraft.freezeSfx);
        }
        if (matchingDraft.verticalSafeHud !== undefined) {
          setVerticalSafeHud(matchingDraft.verticalSafeHud);
        }
        setSelectedKeyframeId(matchingDraft.keyframes[0]?.id ?? null);
        setSavedDraftAvailable(null);
        setShowNewVideoFramesPrompt(false);
        showToast(
          `Resumed saved draft (${matchingDraft.keyframes.length} checkpoints).`,
        );
      } else {
        if (!hadPreviousVideo && keyframesRef.current.length > 0) {
          // User pre-restored a draft or JSON before loading the video — keep trim & frames intact!
          setShowNewVideoFramesPrompt(false);
        } else {
          setTrimStart(0);
          setTrimEnd(null);
          if (hadPreviousVideo && keyframesRef.current.length > 0) {
            setShowNewVideoFramesPrompt(true);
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
          // Auto-enable 9:16 Reels/Shorts Safe HUD whenever a portrait clip is loaded
          setVerticalSafeHud(meta.height > meta.width);
        }
      });
    },
    [
      videoSrc,
      savedDraftAvailable,
      clearFreezeTimer,
      courseName,
      courseOptions,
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
    loadVideoFile(initialFile);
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
      width: sourceMeta?.width ?? videoDims?.width ?? 1920,
      height: sourceMeta?.height ?? videoDims?.height ?? 1080,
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
    videoDims,
    fps,
    keyframes,
    referenceMarks,
    courseName,
  ]);

  const handleImportJsonFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = parseAnnotatorProject(JSON.parse(text));
        if (!parsed) {
          showToast("Invalid rules JSON file.");
          return;
        }
        pushHistory();
        setCourseName(parsed.courseName || courseName);
        setFps(parsed.fps);
        setDefaultFreezeDuration(parsed.defaultFreezeDuration);
        setShowHudOverlay(parsed.showHudOverlay);
        setKeyframes(parsed.keyframes);
        setTrimStart(parsed.trimStart ?? 0);
        setTrimEnd(parsed.trimEnd ?? null);
        if (parsed.autoCaptions !== undefined) setAutoCaptions(parsed.autoCaptions);
        if (parsed.showLiveTimer !== undefined) setShowLiveTimer(parsed.showLiveTimer);
        if (parsed.freezeSfx !== undefined) setFreezeSfx(parsed.freezeSfx);
        if (parsed.verticalSafeHud !== undefined)
          setVerticalSafeHud(parsed.verticalSafeHud);
        setSelectedKeyframeId(parsed.keyframes[0]?.id ?? null);
        setSavedDraftAvailable(null);
        setShowNewVideoFramesPrompt(false);
        showToast(
          `Loaded ${parsed.keyframes.length} freeze frames from ${file.name}.`,
        );
      } catch {
        showToast("Could not parse JSON file.");
      }
    },
    [courseName, pushHistory, showToast],
  );

  const handleRestoreDraft = () => {
    if (!savedDraftAvailable) return;
    pushHistory();
    setCourseName(savedDraftAvailable.courseName);
    setFps(savedDraftAvailable.fps);
    setDefaultFreezeDuration(savedDraftAvailable.defaultFreezeDuration);
    setShowHudOverlay(savedDraftAvailable.showHudOverlay);
    setKeyframes(savedDraftAvailable.keyframes);
    setTrimStart(savedDraftAvailable.trimStart ?? 0);
    setTrimEnd(savedDraftAvailable.trimEnd ?? null);
    if (savedDraftAvailable.autoCaptions !== undefined)
      setAutoCaptions(savedDraftAvailable.autoCaptions);
    if (savedDraftAvailable.showLiveTimer !== undefined)
      setShowLiveTimer(savedDraftAvailable.showLiveTimer);
    if (savedDraftAvailable.freezeSfx !== undefined)
      setFreezeSfx(savedDraftAvailable.freezeSfx);
    if (savedDraftAvailable.verticalSafeHud !== undefined)
      setVerticalSafeHud(savedDraftAvailable.verticalSafeHud);
    setSelectedKeyframeId(savedDraftAvailable.keyframes[0]?.id ?? null);
    setSavedDraftAvailable(null);
    showToast(
      `Restored ${savedDraftAvailable.keyframes.length} freeze frames.`,
    );
  };

  const handleDismissDraft = () => {
    setSavedDraftAvailable(null);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  };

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

  // Pure single-frame canvas draw (WYSIWYG with animated freezes, live timer & 3x loupe)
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

    if (
      canvas.width !== video.videoWidth ||
      canvas.height !== video.videoHeight
    ) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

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
        setCurrentTime(loopStart);
        if (video.paused) {
          video.play().catch(() => setIsPlaying(false));
        }
      }
    }

    const activeLiveFreeze = activeFreezeRef.current;
    const activeKf =
      (activeLiveFreeze ? activeLiveFreeze.kf : undefined) ||
      (lastFrozenIdRef.current && video.paused
        ? keyframes.find((k) => k.id === lastFrozenIdRef.current)
        : undefined) ||
      (video.paused ? findNearbyKeyframe(keyframes, time, 0.05) : undefined);

    if (activeKf) {
      let animProgress = 1;
      let opacity = 1;
      if (activeLiveFreeze && activeLiveFreeze.kf.id === activeKf.id) {
        const elapsedSec = (performance.now() - activeLiveFreeze.startedAtMs) / 1000;
        const anim = computeFreezeAnimState(elapsedSec, activeKf.freezeDuration);
        animProgress = anim.intro;
        opacity = anim.outro;
      }

      renderKeyframeOverlay(ctx, activeKf, canvas.width, canvas.height, {
        showHudOverlay,
        courseName,
        allKeyframes: keyframes,
        showHandles:
          video.paused && !isPlaying && !drawingState.active && !eraserActive,
        selectedShapeId,
        hoveredVertex,
        hoveredArrowMidId,
        activeEraserStroke,
        animProgress,
        opacity,
        verticalSafeHud,
        hideTopCoursePill: true,
      });
    }

    // Persistent top-left overlays across both normal motion and checkpoint pauses (WYSIWYG with MP4 export)
    if (showLiveTimer && keyframes.length > 0) {
      const clock = computeLiveRunClock(time, keyframes, Boolean(activeKf));
      if (clock.visible) {
        renderLiveRunTimerToCanvas(ctx, canvas.width, canvas.height, {
          courseName,
          elapsedSec: clock.elapsedSec,
          state: clock.state,
          verticalSafeHud,
        });
      }
    } else if (showHudOverlay && courseName.trim()) {
      renderTopCourseBadgeToCanvas(
        ctx,
        canvas.width,
        canvas.height,
        courseName,
        { verticalSafeHud },
      );
    }

    if (showWatermark) {
      renderVideoLabAttributionWatermark(ctx, canvas.width, canvas.height, {
        courseName,
      });
    }

    // Occlusion eraser live cursors (Brush or Polygon cutout)
    if (eraserActive && !panMode && !isPlaying) {
      if (eraserMode === "polygon" && draftMaskPolyPoints.length > 0) {
        const snapRadiusPx = Math.max(
          14,
          Math.min(canvas.width, canvas.height) * 0.025,
        );
        const snapClose =
          cursorPoint !== null &&
          isNearFirstPoint(
            cursorPoint,
            draftMaskPolyPoints,
            canvas.width,
            canvas.height,
            snapRadiusPx,
          );
        renderDraftPolygonMaskToCanvas(
          ctx,
          draftMaskPolyPoints,
          cursorPoint,
          canvas.width,
          canvas.height,
          snapClose,
          altKeyHeld,
        );
      } else if (eraserMode === "brush" && cursorPoint) {
        renderEraserCursorToCanvas(
          ctx,
          cursorPoint,
          eraserRadiusScale,
          canvas.width,
          canvas.height,
          altKeyHeld,
        );
      }
    }

    if (drawingState.active && drawingState.points.length > 0) {
      const preset = SHAPE_PRESETS[drawingState.shapeType];
      const snapRadiusPx = Math.max(
        14,
        Math.min(canvas.width, canvas.height) * 0.025,
      );
      const snapToClose =
        preset.isPolygon &&
        cursorPoint !== null &&
        isNearFirstPoint(
          cursorPoint,
          drawingState.points,
          canvas.width,
          canvas.height,
          snapRadiusPx,
        );

      renderDraftShapeToCanvas(
        ctx,
        drawingState.points,
        cursorPoint,
        drawingState.shapeType,
        drawingState.color,
        drawingState.strokeScale,
        canvas.width,
        canvas.height,
        snapToClose,
        Boolean(dragDrawAnchorRef.current?.hasDragged),
      );
    }

    // Live 3x precision magnifier loupe at FIT zoom while drawing, polygon-masking, or dragging a vertex
    const shouldShowLoupe =
      loupeEnabled &&
      zoom === 1 &&
      !isPlaying &&
      !panMode &&
      cursorPoint !== null &&
      (drawingState.active ||
        draggingVertexRef.current !== null ||
        (eraserActive && eraserMode === "polygon"));
    if (shouldShowLoupe && cursorPoint) {
      renderMagnifierLoupeToCanvas(
        ctx,
        canvas,
        cursorPoint,
        canvas.width,
        canvas.height,
        drawingState.active
          ? drawingState.color
          : eraserActive
            ? altKeyHeld
              ? "#38bdf8"
              : "#fbbf24"
            : "#ffffff",
      );
    }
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
    drawingState,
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
    clearFreezeTimer,
  ]);

  // Run rAF loop ONLY while actively playing; otherwise render on demand
  useEffect(() => {
    if (!videoSrc) return;
    if (!isPlaying) {
      renderFrame();
      if (nearbyKeyframe && !drawingState.active && !eraserActive) {
        captureKeyframeThumbnail(nearbyKeyframe.id);
      }
      return;
    }

    let active = true;
    const tick = () => {
      if (!active) return;
      renderFrame();
      if (videoRef.current && !videoRef.current.paused) {
        setCurrentTime(videoRef.current.currentTime);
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
  ]);

  const seekToTime = useCallback(
    (targetSec: number, pauseFirst = false) => {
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
      video.currentTime = clamped;
      prevPlaybackTimeRef.current = clamped;
      setCurrentTime(clamped);
      if (
        !pauseFirst &&
        isPlayingRef.current &&
        video.paused &&
        (maxDur <= 0 || clamped < maxDur - 0.015)
      ) {
        video.play().catch(() => setIsPlaying(false));
      }
    },
    [duration, resolvedTrim.endSec, clearFreezeTimer],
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

  const handlePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video || !videoSrc) return;
    if (isPlaying) {
      clearFreezeTimer();
      video.pause();
      video.muted = true;
      setIsPlaying(false);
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
    clearFreezeTimer,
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
      const nextTime = stepFrameTime(
        video.currentTime,
        deltaFrames,
        fps,
        duration || video.duration || 0,
      );
      seekToTime(nextTime, true);
    },
    [fps, duration, seekToTime],
  );

  // Slip an existing keyframe ±N frames and seek straight to it
  const slipKeyframeFrames = useCallback(
    (kfId: string, deltaFrames: number) => {
      const target = keyframesRef.current.find((k) => k.id === kfId);
      if (!target) return;
      pushHistory();
      const nextTime = Number(
        stepFrameTime(target.time, deltaFrames, fps, duration).toFixed(4),
      );
      setKeyframes((prev) =>
        renumberCheckpointLabels(
          prev.map((k) => (k.id === kfId ? { ...k, time: nextTime } : k)),
        ),
      );
      seekToTime(nextTime, true);
    },
    [fps, duration, pushHistory, seekToTime],
  );

  const startTool = useCallback(
    (toolId: AnnotatorToolId, explicitKeyframeId: string | null = null) => {
      if (!videoRef.current) return;
      if (!videoRef.current.paused || isPlayingRef.current) {
        clearFreezeTimer();
        videoRef.current.pause();
        setIsPlaying(false);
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
    [keyframes, seekToTime, clearFreezeTimer],
  );

  const startEraser = useCallback(
    (explicitKeyframeId?: string) => {
      const video = videoRef.current;
      if (!video) return;
      if (!video.paused || isPlayingRef.current) {
        clearFreezeTimer();
        video.pause();
        setIsPlaying(false);
      }
      const target = explicitKeyframeId
        ? keyframes.find((k) => k.id === explicitKeyframeId)
        : nearbyKeyframe;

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
    [keyframes, nearbyKeyframe, seekToTime, clearFreezeTimer, showToast],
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
    ) => {
      const preset = SHAPE_PRESETS[shapeType];
      if (points.length < preset.minPoints) return;

      pushHistory();
      const time = videoRef.current ? videoRef.current.currentTime : currentTime;
      const newShape: AnnotatorShape = {
        id: makeId("sh"),
        type: shapeType,
        points,
        color,
        strokeScale,
      };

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
        nextKeyframes = prev.map((kf) =>
          kf.id === target.id
            ? {
                ...kf,
                note:
                  autoCaptions && defaultNote
                    ? mergeRuleCaption(kf.note, defaultNote)
                    : kf.note,
                shapes: [...kf.shapes, newShape],
              }
            : kf,
        );
      } else {
        const label = inferKeyframeLabel(prev, time, shapeType);
        const newKf: AnnotatorKeyframe = {
          id: makeId("kf"),
          time: Number(time.toFixed(4)),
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
      setSelectedShapeId(null);
      setCursorPoint(null);
      if (nextSelectedId) setSelectedKeyframeId(nextSelectedId);
    },
    [currentTime, defaultFreezeDuration, autoCaptions, pushHistory],
  );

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

  const handleFlipSelectedLaser = useCallback(() => {
    if (!nearbyKeyframe) return;
    const targetShape =
      (selectedShapeId
        ? nearbyKeyframe.shapes.find(
            (s) => s.id === selectedShapeId && s.type === "laser",
          )
        : undefined) || nearbyKeyframe.shapes.find((s) => s.type === "laser");
    if (!targetShape) return;
    const isOverUnder =
      isOrangeLaserColor(targetShape.color) ||
      isBlueLaserColor(targetShape.color);
    pushHistory();
    setKeyframes((prev) =>
      prev.map((kf) =>
        kf.id === nearbyKeyframe.id
          ? flipLaserShapeAndNote(kf, targetShape.id)
          : kf,
      ),
    );
    showToast(
      isOverUnder
        ? "Flipped line (GO OVER ↔ GO UNDER)."
        : "Flipped line (ON YOUR LEFT ↔ ON YOUR RIGHT).",
    );
  }, [nearbyKeyframe, selectedShapeId, pushHistory, showToast]);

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
    const startKf = keyframes.find((k) => k.label === "TIME START");
    const stopKf = keyframes.find((k) => k.label === "TIME STOP");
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

  // Pointer helpers for drawing, occlusion erasing, vertex/curve/whole-shape dragging, and zoomed panning
  const getNormalizedPointer = (
    e:
      | React.PointerEvent<HTMLCanvasElement>
      | React.MouseEvent<HTMLCanvasElement>,
  ): Point2D | null => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return null;
    const rect = canvas.getBoundingClientRect();
    return clientToNormalizedPoint(
      e.clientX,
      e.clientY,
      rect,
      canvas.width,
      canvas.height,
    );
  };

  const getClampedPointer = (
    e: React.PointerEvent<HTMLCanvasElement>,
    canvas: HTMLCanvasElement,
  ): Point2D => {
    const rect = canvas.getBoundingClientRect();
    const videoAsp = canvas.width / canvas.height;
    const rectAsp = rect.width / rect.height;
    let renderedW = rect.width;
    let renderedH = rect.height;
    let offsetX = 0;
    let offsetY = 0;
    if (videoAsp > rectAsp) {
      renderedH = rect.width / videoAsp;
      offsetY = (rect.height - renderedH) / 2;
    } else {
      renderedW = rect.height * videoAsp;
      offsetX = (rect.width - renderedW) / 2;
    }
    return clampPoint({
      x: (e.clientX - rect.left - offsetX) / renderedW,
      y: (e.clientY - rect.top - offsetY) / renderedH,
    });
  };

  const maybeSnapPoint = (
    pt: Point2D,
    shiftKey: boolean,
    canvas: HTMLCanvasElement,
    anchorOverride?: Point2D,
  ): Point2D => {
    if (!shiftKey) return pt;
    const anchor =
      anchorOverride ||
      (drawingState.points.length > 0
        ? drawingState.points[drawingState.points.length - 1]
        : null);
    if (!anchor) return pt;
    return snapPointToAngle(anchor, pt, canvas.width, canvas.height);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !videoSrc) return;

    if (e.pointerType === "touch") {
      stageTouchesRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (stageTouchesRef.current.size === 2) {
        dragDrawAnchorRef.current = null;
        panningRef.current = null;
        draggingVertexRef.current = null;
        draggingShapeRef.current = null;
        emptyCanvasClickRef.current = null;
        const pts = Array.from(stageTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (dist > 8) {
          stagePinchRef.current = {
            startDist: dist,
            startZoomIdx: Math.max(0, ZOOM_LEVELS.indexOf(zoom)),
          };
        }
        return;
      }
    }

    // Mode 0: Hand-pan while zoomed (Pan toggle, Alt+Drag when not erasing, or Middle Mouse)
    if (
      zoom > 1 &&
      (panMode || (!eraserActive && e.altKey) || e.button === 1)
    ) {
      const scroller = stageScrollRef.current;
      if (scroller) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        panningRef.current = {
          startClientX: e.clientX,
          startClientY: e.clientY,
          startScrollLeft: scroller.scrollLeft,
          startScrollTop: scroller.scrollTop,
        };
      }
      return;
    }

    if (e.button !== 0 && e.pointerType === "mouse") return;

    const rawPt = getNormalizedPointer(e);
    if (!rawPt) return;

    // Mode A: Non-destructive Occlusion Eraser (Brush OR Polygon Cutout; Alt restores)
    if (eraserActive) {
      if (!nearbyKeyframe) {
        showToast("Jump to a freeze frame first to paint an occlusion mask.");
        return;
      }
      if (!video.paused) {
        clearFreezeTimer();
        video.pause();
        setIsPlaying(false);
      }

      if (eraserMode === "polygon") {
        const snapRadiusPx = Math.max(
          14,
          Math.min(canvas.width, canvas.height) * 0.025,
        );
        if (
          isNearFirstPoint(
            rawPt,
            draftMaskPolyPoints,
            canvas.width,
            canvas.height,
            snapRadiusPx,
          )
        ) {
          commitPolygonMask(nearbyKeyframe.id, draftMaskPolyPoints, e.altKey);
          return;
        }
        setDraftMaskPolyPoints((prev) => [...prev, rawPt]);
        return;
      }

      e.currentTarget.setPointerCapture(e.pointerId);
      const stroke: AnnotatorMask = {
        id: makeId("mk"),
        points: [rawPt],
        radiusScale: eraserRadiusScale,
        mode: "brush",
        ...(e.altKey ? { restore: true } : {}),
      };
      activeEraserRef.current = {
        keyframeId: nearbyKeyframe.id,
        stroke,
      };
      setActiveEraserStroke(stroke);
      return;
    }

    // Mode B: Active shape drawing (supports Click-Click AND Press-Drag-Release for 2-pt lasers/arrows)
    if (drawingState.active) {
      if (!video.paused) {
        clearFreezeTimer();
        video.pause();
        setIsPlaying(false);
      }

      const pt = maybeSnapPoint(rawPt, e.shiftKey, canvas);
      const preset = SHAPE_PRESETS[drawingState.shapeType];
      const snapRadiusPx = Math.max(
        14,
        Math.min(canvas.width, canvas.height) * 0.025,
      );

      // Click near first vertex to auto-close polygon
      if (
        preset.isPolygon &&
        isNearFirstPoint(
          pt,
          drawingState.points,
          canvas.width,
          canvas.height,
          snapRadiusPx,
        )
      ) {
        commitShapePoints(
          drawingState.points,
          drawingState.toolId,
          drawingState.shapeType,
          drawingState.color,
          drawingState.strokeScale,
          drawingState.targetKeyframeId,
        );
        return;
      }

      const supportsFirstGestureDrag =
        drawingState.shapeType === "arrow" ||
        (fastTwoPointLaser && drawingState.shapeType === "laser") ||
        preset.isPolygon;

      // Start press-drag-release tracking on 1st point (2-pt line/arrow OR 1-drag rectangular block)
      if (supportsFirstGestureDrag && drawingState.points.length === 0) {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragDrawAnchorRef.current = {
          clientX: e.clientX,
          clientY: e.clientY,
          point: pt,
          hasDragged: false,
        };
        setDrawingState((prev) => ({ ...prev, points: [pt] }));
        setCursorPoint(pt);
        return;
      }

      const nextPoints = [...drawingState.points, pt];
      const autoFinishFastLaser =
        fastTwoPointLaser &&
        drawingState.shapeType === "laser" &&
        nextPoints.length >= 2;
      const autoFinishQuad =
        fastFourPointQuad && preset.isPolygon && nextPoints.length >= 4;

      if (
        (preset.maxPoints && nextPoints.length >= preset.maxPoints) ||
        autoFinishFastLaser ||
        autoFinishQuad
      ) {
        commitShapePoints(
          nextPoints,
          drawingState.toolId,
          drawingState.shapeType,
          drawingState.color,
          drawingState.strokeScale,
          drawingState.targetKeyframeId,
        );
        return;
      }

      setDrawingState((prev) => ({ ...prev, points: nextPoints }));
      return;
    }

    // Clicking anywhere on the video while playing pauses immediately on that exact frame
    if (!video.paused || isPlaying) {
      clearFreezeTimer();
      video.pause();
      setCurrentTime(video.currentTime);
      setIsPlaying(false);
      return;
    }

    // Mode C: Drag existing vertices, bend straight arrow midpoint, drag whole shapes, or click empty video to play
    if (nearbyKeyframe) {
      const hitRadiusPx = Math.max(
        16,
        Math.min(canvas.width, canvas.height) * 0.028,
      );

      // C1. Existing vertex handle
      const hit = hitTestKeyframeVertex(
        rawPt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx,
      );
      if (hit) {
        pushHistory();
        e.currentTarget.setPointerCapture(e.pointerId);
        draggingVertexRef.current = {
          keyframeId: nearbyKeyframe.id,
          shapeId: hit.shapeId,
          pointIndex: hit.pointIndex,
        };
        setSelectedKeyframeId(nearbyKeyframe.id);
        setSelectedShapeId(hit.shapeId);
        setHoveredVertex(hit);
        return;
      }

      // C2. Virtual midpoint diamond on 2-pt straight arrow -> upgrades to 3-pt curved Bezier arrow
      const arrowMid = hitTestArrowCurveMidpoint(
        rawPt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx,
      );
      if (arrowMid) {
        pushHistory();
        e.currentTarget.setPointerCapture(e.pointerId);
        setKeyframes((prev) =>
          prev.map((kf) =>
            kf.id !== nearbyKeyframe.id
              ? kf
              : {
                  ...kf,
                  shapes: kf.shapes.map((sh) =>
                    sh.id === arrowMid.shapeId && sh.points.length === 2
                      ? {
                          ...sh,
                          points: [
                            sh.points[0],
                            arrowMid.midpoint,
                            sh.points[1],
                          ],
                        }
                      : sh,
                  ),
                },
          ),
        );
        draggingVertexRef.current = {
          keyframeId: nearbyKeyframe.id,
          shapeId: arrowMid.shapeId,
          pointIndex: 1,
        };
        setSelectedKeyframeId(nearbyKeyframe.id);
        setSelectedShapeId(arrowMid.shapeId);
        return;
      }

      // C3. Whole-shape body drag
      const bodyHitId = hitTestKeyframeShapeBody(
        rawPt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx * 0.85,
      );
      if (bodyHitId) {
        const shape = nearbyKeyframe.shapes.find((s) => s.id === bodyHitId);
        if (shape) {
          pushHistory();
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingShapeRef.current = {
            keyframeId: nearbyKeyframe.id,
            shapeId: shape.id,
            startPt: rawPt,
            origPoints: shape.points.map((p) => ({ ...p })),
          };
          setSelectedKeyframeId(nearbyKeyframe.id);
          setSelectedShapeId(shape.id);
          setHoveredShapeId(shape.id);
          return;
        }
      }
    }

    if (selectedShapeId) {
      setSelectedShapeId(null);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    emptyCanvasClickRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      startTimeSec: video.currentTime,
      isScrubbingFrames: false,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;

    if (e.pointerType === "touch" && stageTouchesRef.current.has(e.pointerId)) {
      stageTouchesRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
      });
      if (stageTouchesRef.current.size >= 2 && stagePinchRef.current) {
        const pts = Array.from(stageTouchesRef.current.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (dist > 8 && stagePinchRef.current.startDist > 8) {
          const ratio = dist / stagePinchRef.current.startDist;
          const stepDelta = Math.round(Math.log(ratio) / Math.log(1.32));
          const nextIdx = Math.max(
            0,
            Math.min(
              ZOOM_LEVELS.length - 1,
              stagePinchRef.current.startZoomIdx + stepDelta,
            ),
          );
          const nextZoom = ZOOM_LEVELS[nextIdx];
          if (nextZoom !== zoom) {
            changeZoom(nextZoom);
          }
        }
        return;
      }
    }

    // Active zoomed panning
    if (panningRef.current && stageScrollRef.current) {
      const p = panningRef.current;
      stageScrollRef.current.scrollLeft =
        p.startScrollLeft - (e.clientX - p.startClientX);
      stageScrollRef.current.scrollTop =
        p.startScrollTop - (e.clientY - p.startClientY);
      return;
    }

    // Paused empty-canvas horizontal drag frame-scrubbing (1 frame per 12px)
    if (
      emptyCanvasClickRef.current &&
      emptyCanvasClickRef.current.pointerId === e.pointerId &&
      stageTouchesRef.current.size < 2
    ) {
      const scrub = emptyCanvasClickRef.current;
      const dx = e.clientX - scrub.clientX;
      const dy = e.clientY - scrub.clientY;
      if (
        !scrub.isScrubbingFrames &&
        Math.abs(dx) >= 8 &&
        Math.abs(dx) > Math.abs(dy)
      ) {
        scrub.isScrubbingFrames = true;
      }
      if (scrub.isScrubbingFrames) {
        const frameDelta = Math.trunc(dx / 12);
        const target = stepFrameTime(
          scrub.startTimeSec,
          frameDelta,
          fps,
          duration || videoRef.current?.duration || 0,
        );
        if (Math.abs(target - (videoRef.current?.currentTime ?? 0)) > 0.0005) {
          seekToTime(target, true);
        }
        return;
      }
    }

    const rawPt = getNormalizedPointer(e);

    // Press-drag-release live preview for 2-pt laser/arrow or 1-drag polygon box
    if (dragDrawAnchorRef.current && drawingState.active) {
      const clamped = getClampedPointer(e, canvas);
      const anchor = dragDrawAnchorRef.current;
      const isPoly = SHAPE_PRESETS[drawingState.shapeType].isPolygon;
      if (
        Math.hypot(e.clientX - anchor.clientX, e.clientY - anchor.clientY) >
        (isPoly ? 16 : 12)
      ) {
        anchor.hasDragged = true;
      }
      setCursorPoint(
        isPoly
          ? clamped
          : maybeSnapPoint(clamped, e.shiftKey, canvas, anchor.point),
      );
      return;
    }

    // Active occlusion eraser painting
    if (activeEraserRef.current) {
      const clamped = getClampedPointer(e, canvas);
      setCursorPoint(clamped);
      const current = activeEraserRef.current;
      const last = current.stroke.points[current.stroke.points.length - 1];
      const distPx = Math.hypot(
        (clamped.x - last.x) * canvas.width,
        (clamped.y - last.y) * canvas.height,
      );
      if (distPx >= 2.5) {
        const nextStroke: AnnotatorMask = {
          ...current.stroke,
          points: [...current.stroke.points, clamped],
        };
        current.stroke = nextStroke;
        setActiveEraserStroke(nextStroke);
      }
      return;
    }

    // Active single-vertex drag (Shift snaps 45° relative to adjacent vertex)
    if (draggingVertexRef.current) {
      const clamped = getClampedPointer(e, canvas);
      setCursorPoint(clamped);
      const drag = draggingVertexRef.current;
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id !== drag.keyframeId
            ? kf
            : {
                ...kf,
                shapes: kf.shapes.map((sh) => {
                  if (sh.id !== drag.shapeId) return sh;
                  let nextPt = clamped;
                  if (e.shiftKey && sh.points.length >= 2) {
                    const anchorIdx =
                      drag.pointIndex > 0 ? drag.pointIndex - 1 : 1;
                    nextPt = snapPointToAngle(
                      sh.points[anchorIdx],
                      clamped,
                      canvas.width,
                      canvas.height,
                    );
                  }
                  return {
                    ...sh,
                    points: sh.points.map((p, idx) =>
                      idx === drag.pointIndex ? nextPt : p,
                    ),
                  };
                }),
              },
        ),
      );
      return;
    }

    // Active whole-shape drag
    if (draggingShapeRef.current) {
      const clamped = getClampedPointer(e, canvas);
      const drag = draggingShapeRef.current;
      const xs = drag.origPoints.map((p) => p.x);
      const ys = drag.origPoints.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);

      const dx = Math.max(
        -minX,
        Math.min(1 - maxX, clamped.x - drag.startPt.x),
      );
      const dy = Math.max(
        -minY,
        Math.min(1 - maxY, clamped.y - drag.startPt.y),
      );

      const translated = drag.origPoints.map((p) => ({
        x: p.x + dx,
        y: p.y + dy,
      }));

      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id !== drag.keyframeId
            ? kf
            : {
                ...kf,
                shapes: kf.shapes.map((sh) =>
                  sh.id !== drag.shapeId ? sh : { ...sh, points: translated },
                ),
              },
        ),
      );
      return;
    }

    if (eraserActive) {
      setCursorPoint(rawPt);
      return;
    }

    if (drawingState.active) {
      setCursorPoint(rawPt ? maybeSnapPoint(rawPt, e.shiftKey, canvas) : null);
      return;
    }

    if (!isPlaying && nearbyKeyframe && rawPt) {
      const hitRadiusPx = Math.max(
        16,
        Math.min(canvas.width, canvas.height) * 0.028,
      );
      const hit = hitTestKeyframeVertex(
        rawPt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx,
      );
      setHoveredVertex(hit);
      if (hit) {
        setHoveredArrowMidId(null);
        setHoveredShapeId(null);
      } else {
        const midHit = hitTestArrowCurveMidpoint(
          rawPt,
          nearbyKeyframe,
          canvas.width,
          canvas.height,
          hitRadiusPx,
        );
        setHoveredArrowMidId(midHit?.shapeId ?? null);
        if (midHit) {
          setHoveredShapeId(null);
        } else {
          const bodyId = hitTestKeyframeShapeBody(
            rawPt,
            nearbyKeyframe,
            canvas.width,
            canvas.height,
            hitRadiusPx * 0.85,
          );
          setHoveredShapeId(bodyId);
        }
      }
    } else {
      if (hoveredVertex) setHoveredVertex(null);
      if (hoveredArrowMidId) setHoveredArrowMidId(null);
      if (hoveredShapeId) setHoveredShapeId(null);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const releaseCapture = () => {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    if (e.pointerType === "touch") {
      stageTouchesRef.current.delete(e.pointerId);
      if (stageTouchesRef.current.size < 2 && stagePinchRef.current) {
        releaseCapture();
        stagePinchRef.current = null;
        return;
      }
    }

    if (panningRef.current) {
      releaseCapture();
      panningRef.current = null;
      return;
    }

    // Complete Press-Drag-Release on 2-pt laser/arrow OR 1-drag 4-corner polygon block
    if (dragDrawAnchorRef.current) {
      releaseCapture();
      const anchor = dragDrawAnchorRef.current;
      dragDrawAnchorRef.current = null;
      const canvas = canvasRef.current;
      if (anchor.hasDragged && canvas && drawingState.active) {
        const isPoly = SHAPE_PRESETS[drawingState.shapeType].isPolygon;
        const clampedEnd = getClampedPointer(e, canvas);
        const endPt = isPoly
          ? clampedEnd
          : maybeSnapPoint(clampedEnd, e.shiftKey, canvas, anchor.point);
        const pointsToCommit = isPoly
          ? buildAxisAlignedQuad(anchor.point, endPt)
          : [anchor.point, endPt];
        commitShapePoints(
          pointsToCommit,
          drawingState.toolId,
          drawingState.shapeType,
          drawingState.color,
          drawingState.strokeScale,
          drawingState.targetKeyframeId,
        );
      }
      return;
    }

    if (activeEraserRef.current) {
      releaseCapture();
      const finished = activeEraserRef.current;
      activeEraserRef.current = null;
      setActiveEraserStroke(null);
      pushHistory();
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id === finished.keyframeId
            ? { ...kf, masks: [...(kf.masks || []), finished.stroke] }
            : kf,
        ),
      );
      return;
    }

    if (draggingVertexRef.current) {
      releaseCapture();
      draggingVertexRef.current = null;
      setCursorPoint(null);
      return;
    }

    if (draggingShapeRef.current) {
      releaseCapture();
      draggingShapeRef.current = null;
      return;
    }

    if (emptyCanvasClickRef.current) {
      releaseCapture();
      const click = emptyCanvasClickRef.current;
      emptyCanvasClickRef.current = null;
      if (
        !click.isScrubbingFrames &&
        Math.hypot(e.clientX - click.clientX, e.clientY - click.clientY) < 8
      ) {
        handlePlayPause();
      }
    }
  };

  // Right-click vertex to remove corner (or flatten a curved arrow back to straight)
  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !video.paused || drawingState.active || eraserActive) {
      return;
    }
    if (!nearbyKeyframe) return;

    const rawPt = getNormalizedPointer(e);
    if (!rawPt) return;

    const hitRadiusPx = Math.max(
      16,
      Math.min(canvas.width, canvas.height) * 0.028,
    );
    const hit = hitTestKeyframeVertex(
      rawPt,
      nearbyKeyframe,
      canvas.width,
      canvas.height,
      hitRadiusPx,
    );
    if (!hit) return;

    const targetShape = nearbyKeyframe.shapes.find((s) => s.id === hit.shapeId);
    if (!targetShape) return;

    // Right-clicking control point (index 1) of a 3-point curved arrow straightens it
    if (
      targetShape.type === "arrow" &&
      targetShape.points.length === 3 &&
      hit.pointIndex === 1
    ) {
      e.preventDefault();
      pushHistory();
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id !== nearbyKeyframe.id
            ? kf
            : {
                ...kf,
                shapes: kf.shapes.map((sh) =>
                  sh.id === hit.shapeId
                    ? { ...sh, points: [sh.points[0], sh.points[2]] }
                    : sh,
                ),
              },
        ),
      );
      setHoveredVertex(null);
      showToast("Straightened arrow.");
      return;
    }

    const minPts = SHAPE_PRESETS[targetShape.type].minPoints;
    if (targetShape.points.length <= minPts) return;

    e.preventDefault();
    pushHistory();
    setKeyframes((prev) =>
      prev.map((kf) =>
        kf.id !== nearbyKeyframe.id
          ? kf
          : {
              ...kf,
              shapes: kf.shapes.map((sh) =>
                sh.id !== hit.shapeId
                  ? sh
                  : {
                      ...sh,
                      points: sh.points.filter((_, idx) => idx !== hit.pointIndex),
                    },
              ),
            },
      ),
    );
    setHoveredVertex(null);
    showToast("Removed corner vertex.");
  };

  // Double-click finishes draft shape/mask OR inserts a new corner vertex on an existing polygon/laser edge
  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    emptyCanvasClickRef.current = null;
    if (drawingState.active) {
      const minPts = SHAPE_PRESETS[drawingState.shapeType].minPoints;
      if (drawingState.points.length >= minPts) {
        finalizeDraftShape();
      }
      return;
    }

    if (
      eraserActive &&
      eraserMode === "polygon" &&
      nearbyKeyframe &&
      draftMaskPolyPoints.length >= 3
    ) {
      commitPolygonMask(nearbyKeyframe.id, draftMaskPolyPoints, e.altKey);
      return;
    }

    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !video.paused || !nearbyKeyframe) return;

    const rawPt = getNormalizedPointer(e);
    if (!rawPt) return;

    const edgeHit = hitTestPolygonEdgeForInsert(
      rawPt,
      nearbyKeyframe,
      canvas.width,
      canvas.height,
      Math.max(14, Math.min(canvas.width, canvas.height) * 0.022),
    );
    if (!edgeHit) return;

    pushHistory();
    setKeyframes((prev) =>
      prev.map((kf) =>
        kf.id !== nearbyKeyframe.id
          ? kf
          : {
              ...kf,
              shapes: kf.shapes.map((sh) =>
                sh.id === edgeHit.shapeId
                  ? insertShapeVertex(sh, edgeHit.insertIndex, edgeHit.point)
                  : sh,
              ),
            },
      ),
    );
    setSelectedShapeId(edgeHit.shapeId);
    showToast("Inserted new corner vertex.");
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!videoSrc) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      stepZoom(e.deltaY < 0 ? 1 : -1);
    } else if (eraserActive && eraserMode === "brush") {
      e.preventDefault();
      setEraserRadiusScale((r) =>
        Math.max(1, Math.min(14, r + (e.deltaY < 0 ? 1 : -1))),
      );
    }
  };

  // Scrubber track pointer helpers (hover tooltip + draggable trim handles + draggable CP markers)
  const clientXToTimelineSec = useCallback(
    (clientX: number): { time: number; pct: number } | null => {
      const track = scrubberTrackRef.current;
      if (!track || duration <= 0) return null;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return null;
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return { time: Number((pct * duration).toFixed(4)), pct: pct * 100 };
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
        seekToTime(res.time, false);
      } else if (draggingTrimHandleRef.current) {
        const res = clientXToTimelineSec(e.clientX);
        if (!res) return;
        if (draggingTrimHandleRef.current === "in") {
          const maxIn = Math.max(0, resolvedTrim.endSec - 0.15);
          const nextIn = Math.min(maxIn, res.time);
          setTrimStart(nextIn);
          seekToTime(nextIn, false);
        } else {
          const minOut = Math.min(duration, resolvedTrim.startSec + 0.15);
          const nextOut = Math.max(minOut, res.time);
          setTrimEnd(nextOut);
          seekToTime(nextOut, false);
        }
      }
    };
    const onUp = () => {
      draggingMarkerKfIdRef.current = null;
      draggingTrimHandleRef.current = null;
      isScrubbingRef.current = false;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [clientXToTimelineSec, seekToTime, resolvedTrim.startSec, resolvedTrim.endSec, duration]);

  // Export handlers
  const buildCurrentProject = (): AnnotatorProjectV2 => ({
    version: 2,
    courseName: courseName.trim(),
    sourceFilename: videoFilename,
    fps,
    defaultFreezeDuration,
    showHudOverlay,
    keyframes: sortKeyframes(keyframes),
    trimStart: resolvedTrim.startSec,
    trimEnd: trimEnd,
    autoCaptions,
    showLiveTimer,
    freezeSfx,
    verticalSafeHud,
    updatedAt: new Date().toISOString(),
  });

  const handleExportProjectJson = () => {
    const project = buildCurrentProject();
    const blob = new Blob([JSON.stringify(project, null, 2)], {
      type: "application/json",
    });
    const base = slugifyFilenamePart(courseName, "asr-course");
    triggerBlobDownload(blob, `${base}_rules.asr.json`);
    showToast("Saved draft backup (.json).");
  };

  const handleStartMp4Export = async () => {
    if (!videoSrc || keyframes.length === 0) return;
    if (!isWebCodecsMp4Supported()) {
      setMp4Error(
        "This browser does not support video export. Open in Chrome, Safari 16.4+, or Edge.",
      );
      setShowExportModal(true);
      return;
    }
    clearFreezeTimer();
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setIsPlaying(false);
    }

    exportAbortRef.current?.abort();
    const controller = new AbortController();
    exportAbortRef.current = controller;

    setMp4Error(null);
    setMp4Result(null);
    setMp4Progress({
      phase: "preparing",
      percent: 1,
      currentFrame: 0,
      totalFrames: 0,
      detail: `Initializing hardware ${exportTargetTag} encoder...`,
    });

    try {
      const result = await exportRulesMp4({
        videoUrl: videoSrc,
        sourceFile,
        keyframes: sortKeyframes(keyframes),
        fps,
        maxDimension: exportMaxDim,
        quality: exportQuality,
        includeAudio: exportIncludeAudio,
        showHudOverlay,
        courseName,
        trimStart: resolvedTrim.startSec,
        trimEnd,
        showLiveTimer,
        freezeSfx,
        showWatermark,
        verticalSafeHud,
        signal: controller.signal,
        onProgress: (p) => setMp4Progress(p),
      });
      const url = URL.createObjectURL(result.blob);
      setMp4Result({ result, url });
      setMp4Progress(null);
      const shareTitle = courseName.trim() || "APEX SPEED RUN Course";
      const delivery = await deliverCompletedMp4Export(
        result.blob,
        result.filename,
        shareTitle,
      );
      const resTag = formatResolutionTag(result.width, result.height);
      if (delivery === "needs-manual-save") {
        setShowExportModal(true);
        showToast(
          `Rendered ${resTag} MP4 in ${result.renderTimeSec.toFixed(2)}s. Tap Save Video.`,
        );
      } else if (delivery === "auto-shared") {
        setShowExportModal(false);
        showToast(
          `Saved ${resTag} MP4 (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB in ${result.renderTimeSec.toFixed(2)}s).`,
        );
      } else {
        setShowExportModal(false);
        showToast(
          `Downloaded ${resTag} MP4 (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB in ${result.renderTimeSec.toFixed(2)}s).`,
        );
      }
    } catch (err) {
      setMp4Progress(null);
      if (err instanceof DOMException && err.name === "AbortError") {
        showToast("MP4 export canceled.");
      } else {
        setMp4Error(
          err instanceof Error ? err.message : "MP4 export failed unexpectedly.",
        );
        setShowExportModal(true);
      }
    }
  };

  const handleCancelMp4Export = () => { exportAbortRef.current?.abort(); };

  const handleSetCourseFromAnnotator = useCallback(() => {
    clearFreezeTimer();
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      videoRef.current.muted = true;
    }
    setIsPlaying(false);
    setShowExportModal(false);
    setToastMessage(null);
    openCourseSubmitFromAnnotator({ courseName, checkpointCount: qa.checkpointCount, fps, mp4Result, sourceFile });
  }, [clearFreezeTimer, courseName, fps, mp4Result, qa.checkpointCount, sourceFile]);

  const handleExportGuideSheet = async () => {
    if (!videoSrc || keyframes.length === 0) return;
    setIsExportingGuide(true);
    try {
      const { blob, filename } = await exportCheckpointGuideSheetPng({ videoUrl: videoSrc, keyframes, showHudOverlay, courseName });
      triggerBlobDownload(blob, filename);
      showToast("Exported checkpoint guide PNG.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Guide export failed.");
    } finally {
      setIsExportingGuide(false);
    }
  };

  const handleExportCoverPng = async () => {
    if (!videoSrc || keyframes.length === 0) return;
    setIsExportingCover(true);
    try {
      const { blob, filename } = await exportCoverFramePng({ videoUrl: videoSrc, keyframes, courseName });
      triggerBlobDownload(blob, filename);
      showToast("Exported course cover PNG.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cover export failed.");
    } finally {
      setIsExportingCover(false);
    }
  };

  const handleExportSingleStill = async (kf: AnnotatorKeyframe) => {
    if (!videoSrc) return;
    try {
      const { blob, filename } = await exportSingleKeyframePng({
        videoUrl: videoSrc, keyframe: kf, allKeyframes: keyframes, showHudOverlay, courseName, verticalSafeHud,
      });
      triggerBlobDownload(blob, filename);
      showToast(`Saved ${kf.label || "checkpoint"} still.`);
    } catch {
      showToast("Could not export PNG still.");
    }
  };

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
    <div className="w-full h-dvh overflow-hidden flex flex-col bg-zinc-950 text-zinc-100 [color-scheme:dark]">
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
      />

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
            {!videoSrc && (
              <div className="absolute inset-0 p-2.5 sm:p-4 flex flex-col items-center justify-center gap-2.5 select-none">
                <label
                  className={cn(
                    "group w-full flex-1 min-h-[120px] rounded-xl border border-dashed flex flex-col items-center justify-center gap-2 p-4 text-center transition-colors cursor-pointer",
                    "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-white",
                    isDraggingFile
                      ? "border-white bg-zinc-900/80"
                      : "border-zinc-800 bg-zinc-950/60 hover:border-zinc-600 hover:bg-zinc-900/40",
                  )}
                >
                  <input type="file" accept="video/mp4,video/quicktime,video/webm,video/*" className="sr-only" onChange={handleFileInputChange} />
                  <span className="w-10 h-10 rounded-xl border border-zinc-800 bg-zinc-900 group-hover:border-zinc-600 text-zinc-200 group-hover:text-white inline-flex items-center justify-center transition-colors">
                    <Upload size={18} />
                  </span>
                  <span className="text-sm font-semibold text-white">Add video</span>
                  <span className="text-xs text-zinc-500 group-hover:text-zinc-300 transition-colors">
                    Click container or drop MP4 / MOV
                  </span>
                </label>

                {props.sessionClip?.file && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!props.sessionClip) return;
                      if (props.sessionClip.courseName && !courseName.trim()) {
                        setCourseName(props.sessionClip.courseName);
                      }
                      setReferenceMarks({ startSec: props.sessionClip.startSec, stopSec: props.sessionClip.stopSec });
                      pendingInitialSeekRef.current = props.sessionClip.startSec;
                      loadVideoFile(props.sessionClip.file);
                    }}
                    className="min-h-[38px] px-3.5 rounded-xl border border-zinc-800 bg-zinc-900/80 hover:border-zinc-600 text-xs font-medium text-zinc-200 hover:text-white inline-flex items-center gap-2 transition-colors truncate max-w-full cursor-pointer shrink-0"
                  >
                    <span className="truncate">Use {props.sessionClip.filename}</span>
                  </button>
                )}

                {savedDraftAvailable && keyframes.length === 0 && (
                  <div className="w-full max-w-lg flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg border border-zinc-800 bg-zinc-900/80 text-xs text-zinc-300 text-left shrink-0">
                    <span className="min-w-0 truncate">
                      Saved draft: <strong className="font-semibold text-white">{savedDraftAvailable.courseName || savedDraftAvailable.sourceFilename}</strong> ({savedDraftAvailable.keyframes.length} checkpoints)
                    </span>
                    <button type="button" onClick={handleDismissDraft} className="px-2.5 h-7 rounded-lg border border-zinc-700 text-zinc-400 hover:text-white cursor-pointer shrink-0">
                      Discard
                    </button>
                  </div>
                )}
              </div>
            )}

            {videoError && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/90 p-6 text-center text-white">
                <AlertTriangle size={26} className="text-red-400" />
                <p className="text-sm font-semibold text-red-300">
                  Unable to decode this video file
                </p>
                <p className="text-xs text-zinc-300 max-w-md leading-relaxed">
                  {videoError}
                </p>
                <p className="text-xs text-zinc-400 max-w-md">
                  iPhone HEVC (.MOV) tip: open this page in Safari on Mac/iPhone,
                  or re-export the clip as H.264 MP4.
                </p>
              </div>
            )}

            {/* Hidden source video element */}
            <video
              ref={videoRef}
              src={videoSrc || undefined}
              preload="auto"
              className={OFFSCREEN_DECODER_VIDEO_CLASS}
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
                } else {
                  setVideoDims({ width: v.videoWidth, height: v.videoHeight });
                  setVerticalSafeHud(v.videoHeight > v.videoWidth);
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
                    setCurrentTime(targetInitialTime);
                  }
                  renderFrame();
                }
              }}
              onLoadedData={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth > 0 && v.videoHeight > 0) {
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
                setCurrentTime(e.currentTarget.currentTime);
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
                setCurrentTime(loopStart);
                v.play().catch(() => setIsPlaying(false));
              }}
            />

            {/* Strictly contained Fit-to-Screen / Zoomable Canvas */}
            {videoSrc && (
              <div
                ref={stageScrollRef}
                className={cn("absolute inset-0", zoom > 1 ? "overflow-auto" : "overflow-hidden")}
              >
                <div className="relative" style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}>
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerCancel={(e) => {
                      stageTouchesRef.current.delete(e.pointerId);
                      stagePinchRef.current = null;
                      emptyCanvasClickRef.current = null;
                    }}
                    onPointerLeave={() => {
                      setCursorPoint(null); setHoveredVertex(null);
                      setHoveredArrowMidId(null); setHoveredShapeId(null);
                    }}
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
                </div>
              </div>
            )}

            {/* Floating Top-Right Zoom & Magnifier/Pan Pill (auto-hidden during playback, auto-fades when drawing near corner) */}
            {videoSrc && !isPlaying && !activeFreezeLabel && (
              <div
                className={cn(
                  "absolute top-2 right-2 z-20 flex items-center gap-1 transition-opacity",
                  (drawingState.active || eraserActive) && cursorPoint && cursorPoint.x > 0.65 && cursorPoint.y < 0.22 && "opacity-20 pointer-events-none",
                )}
              >
                {zoom === 1 ? (
                  <button
                    type="button" aria-label="Toggle 3x corner magnifier" onClick={() => setLoupeEnabled((v) => !v)}
                    title="3× corner magnifier while placing points (Key G)"
                    className={cn(
                      "inline-flex items-center justify-center w-7 h-7 rounded-lg border text-xs transition-colors cursor-pointer shadow-md",
                      loupeEnabled ? "border-white bg-zinc-800 text-white" : "border-zinc-700/80 bg-zinc-950/85 text-zinc-300 hover:text-white hover:border-zinc-500",
                    )}
                  >
                    <ScanSearch size={13} />
                  </button>
                ) : (
                  <button
                    type="button" aria-label="Toggle pan mode" onClick={() => setPanMode((v) => !v)}
                    title="Pan zoomed video (or hold Alt + drag)"
                    className={cn(
                      "inline-flex items-center justify-center w-7 h-7 rounded-lg border text-xs transition-colors cursor-pointer shadow-md",
                      panMode ? "bg-white text-zinc-950 border-white font-semibold" : "border-zinc-700/80 bg-zinc-950/85 text-zinc-200 hover:border-zinc-500",
                    )}
                  >
                    <Hand size={13} />
                  </button>
                )}

                <div className="flex items-center h-7 rounded-lg border border-zinc-700/80 bg-zinc-950/85 text-zinc-200 overflow-hidden shadow-md">
                  <button
                    type="button" aria-label="Zoom out" disabled={zoom === 1} onClick={() => stepZoom(-1)} title="Zoom out (-)"
                    className="px-1.5 h-full hover:bg-zinc-800 disabled:opacity-30 cursor-pointer inline-flex items-center"
                  >
                    <ZoomOut size={12} />
                  </button>
                  <button
                    type="button" onClick={() => changeZoom(1)} title="Fit video to screen (0)"
                    className="px-1.5 h-full text-[11px] font-mono tabular-nums hover:bg-zinc-800 cursor-pointer"
                  >
                    {zoom === 1 ? "Fit" : `${zoom}x`}
                  </button>
                  <button
                    type="button" aria-label="Zoom in" disabled={zoom === 4} onClick={() => stepZoom(1)} title="Zoom in (+ or Ctrl+scroll)"
                    className="px-1.5 h-full hover:bg-zinc-800 disabled:opacity-30 cursor-pointer inline-flex items-center"
                  >
                    <ZoomIn size={12} />
                  </button>
                </div>
              </div>
            )}

            {/* Non-blocking playback freeze readout */}
            {videoSrc && activeFreezeLabel && (
              <div className="pointer-events-none absolute top-3 right-3 z-10 px-2.5 py-1.5 rounded-lg bg-zinc-950/90 border border-white/25 text-zinc-100 text-xs font-mono font-semibold tabular-nums">
                {activeFreezeLabel}
              </div>
            )}

            {/* Non-blocking toast feedback (with 1-tap Set Course action after MP4 export) */}
            {toastMessage && (
              <div className="absolute top-3 left-3 z-30 px-3 py-2 rounded-lg bg-zinc-950/95 border border-zinc-700 text-zinc-100 text-xs font-medium shadow-lg inline-flex items-center gap-2">
                <span className="pointer-events-none">{toastMessage}</span>
                {mp4Result && (
                  <button
                    type="button"
                    onClick={handleSetCourseFromAnnotator}
                    className="pointer-events-auto pl-2 border-l border-zinc-700 text-emerald-300 hover:text-white font-semibold inline-flex items-center gap-0.5 cursor-pointer whitespace-nowrap"
                  >
                    <span>Set Course</span>
                    <ArrowUpRight size={12} />
                  </button>
                )}
              </div>
            )}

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
                    />
                  </div>
                </div>
              )}
          </div>

          {/* Transport Bar with Trim Range & Draggable Checkpoint Markers */}
          <AnnotatorTransportBar
            scrubberTrackRef={scrubberTrackRef} isPlaying={isPlaying} handlePlayPause={handlePlayPause}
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
          handleExportSingleStill={handleExportSingleStill} onPlayFullPreview={handlePlayFullPreview} qa={qa}
        />
      </div>

      {/* Export Modal */}
      {showExportModal && (
        <AnnotatorExportModal
          exportTargetTag={exportTargetTag} courseName={courseName} videoFilename={videoFilename}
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
          onSubmitAsCourse={handleSetCourseFromAnnotator}
          showMoreExportOptions={showMoreExportOptions} setShowMoreExportOptions={setShowMoreExportOptions}
          isExportingCover={isExportingCover} isExportingGuide={isExportingGuide}
          onClose={() => { if (!mp4Progress) setShowExportModal(false); }}
          onStartMp4Export={handleStartMp4Export} onCancelMp4Export={handleCancelMp4Export}
          onExportCoverPng={handleExportCoverPng} onExportGuideSheet={handleExportGuideSheet}
          onExportProjectJson={handleExportProjectJson} onTriggerLoadJson={() => jsonInputRef.current?.click()}
        />
      )}
    </div>
  );
}
