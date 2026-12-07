import React, {
  useRef,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Download,
  Video,
  Undo2,
  Redo2,
  AlertTriangle,
} from "lucide-react";
import { cn } from "../../lib/asr-utils";
import {
  type AnnotatorKeyframe,
  type AnnotatorMask,
  type AnnotatorProjectV2,
  type AnnotatorShape,
  type AnnotatorShapeType,
  type AnnotatorToolId,
  type Point2D,
  type VertexHit,
  DEFAULT_FREEZE_DURATION,
  SHAPE_PRESETS,
  TOOL_ORDER,
  TOOL_PRESETS,
  clampPoint,
  clientToNormalizedPoint,
  computeAutoTrimWindow,
  computeFreezeAnimState,
  computeLiveRunClock,
  evaluateRulesQa,
  findCrossedKeyframe,
  findNearbyKeyframe,
  flipLaserShapeAndNote,
  getDefaultCaptionForTool,
  getShapeDisplayName,
  hitTestArrowCurveMidpoint,
  hitTestKeyframeShapeBody,
  hitTestKeyframeVertex,
  hitTestPolygonEdgeForInsert,
  inferKeyframeLabel,
  insertShapeVertex,
  isNearFirstPoint,
  makeId,
  matchCourseNameFromFilename,
  parseAnnotatorProject,
  parseExpectedCheckpointCount,
  renderDraftPolygonMaskToCanvas,
  renderDraftShapeToCanvas,
  renderEraserCursorToCanvas,
  renderKeyframeOverlay,
  renderLiveRunTimerToCanvas,
  renderMagnifierLoupeToCanvas,
  renumberCheckpointLabels,
  resolveTrimBounds,
  slugifyFilenamePart,
  snapPointToAngle,
  sortKeyframes,
  stepFrameTime,
} from "../../lib/annotator-utils";
import {
  type ExportMaxDimension,
  type Mp4ExportProgress,
  type Mp4ExportResult,
  type ProbedVideoMeta,
  exportCheckpointGuideSheetPng,
  exportCoverFramePng,
  exportRulesMp4,
  exportSingleKeyframePng,
  formatResolutionTag,
  isWebCodecsMp4Supported,
  playFreezeCuePreview,
  probeVideoFile,
  triggerBlobDownload,
} from "../../lib/annotator-export";
import { useDataStore } from "../../store/useDataStore";
import {
  AnnotatorStageToolbar,
  ZOOM_LEVELS,
  type ZoomLevel,
  type AnnotatorDrawingState,
} from "./annotator/AnnotatorStageToolbar";
import { AnnotatorTransportBar } from "./annotator/AnnotatorTransportBar";
import { AnnotatorSidebar } from "./annotator/AnnotatorSidebar";
import { AnnotatorExportModal } from "./annotator/AnnotatorExportModal";

const DRAFT_STORAGE_KEY = "asr_annotator_draft_v2";
const MAX_HISTORY = 35;

interface HistorySnapshot {
  keyframes: AnnotatorKeyframe[];
  trimStart: number;
  trimEnd: number | null;
}

type DrawingState = AnnotatorDrawingState;

export function ASRVideoAnnotator({ theme }: { theme: "light" | "dark" }) {
  const isDark = theme === "dark";
  const cMet = useDataStore((s) => s.cMet);
  const [searchParams] = useSearchParams();
  const initialCourseParam = searchParams.get("course")?.trim() || "";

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
  const [playbackRate, setPlaybackRate] = useState<0.5 | 1>(1);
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
  const [verticalSafeHud, setVerticalSafeHud] = useState<boolean>(false);
  const [defaultFreezeDuration, setDefaultFreezeDuration] = useState<number>(
    DEFAULT_FREEZE_DURATION,
  );
  const [keyframes, setKeyframes] = useState<AnnotatorKeyframe[]>([]);
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(
    null,
  );
  const [editingShapeColor, setEditingShapeColor] = useState<{
    keyframeId: string;
    shapeId: string;
  } | null>(null);
  const [addingShapeForKfId, setAddingShapeForKfId] = useState<string | null>(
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
  const [fastFourPointQuad, setFastFourPointQuad] = useState<boolean>(false);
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
  const rafRef = useRef<number | undefined>(undefined);

  // Export modal state (Native up to 4K by default)
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportMaxDim, setExportMaxDim] = useState<ExportMaxDimension>(3840);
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

  // Keep video playback rate & mute synced
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
      videoRef.current.muted = isMuted;
    }
  }, [playbackRate, isMuted, videoSrc]);

  const loadVideoFile = useCallback(
    (file: File) => {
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
      setTrimStart(0);
      setTrimEnd(null);
      setCurrentTime(0);
      setIsPlaying(false);
      setZoom(1);
      setExportMaxDim(3840);
      setMp4Result(null);
      setMp4Error(null);
      setThumbnails({});
      lastFrozenIdRef.current = null;
      prevPlaybackTimeRef.current = 0;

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

      if (keyframes.length > 0) {
        setShowNewVideoFramesPrompt(true);
      }

      void probeVideoFile(file).then((meta) => {
        if (!meta || probeRequestIdRef.current !== reqId) return;
        setSourceMeta(meta);
        setFps(meta.snappedFps);
        // Auto-enable 9:16 Reels/Shorts Safe HUD whenever a portrait clip is loaded
        setVerticalSafeHud(meta.height > meta.width);
      });
    },
    [clearFreezeTimer, keyframes.length, courseName, courseOptions, showToast],
  );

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

    // Stop cleanly at trimEnd while playing
    if (!video.paused && !video.seeking && resolvedTrim.endSec > 0 && time >= resolvedTrim.endSec - 0.015) {
      if (resolvedTrim.endSec < (duration || video.duration) - 0.04) {
        clearFreezeTimer();
        video.pause();
        video.currentTime = resolvedTrim.endSec;
        setCurrentTime(resolvedTrim.endSec);
        setIsPlaying(false);
      }
    }

    if (lastFrozenIdRef.current) {
      const frozenKf = keyframes.find((k) => k.id === lastFrozenIdRef.current);
      if (!frozenKf || Math.abs(time - frozenKf.time) > 0.15) {
        lastFrozenIdRef.current = null;
      }
    }

    if (!video.paused && !video.seeking) {
      const crossed = findCrossedKeyframe(
        keyframes,
        prevPlaybackTimeRef.current,
        time,
        lastFrozenIdRef.current,
      );
      prevPlaybackTimeRef.current = time;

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
          `${crossed.label || "CP"} · ${crossed.freezeDuration.toFixed(2)}s`,
        );
        playFreezeCuePreview(crossed, freezeSfx, isMuted);

        freezeTimerRef.current = window.setTimeout(() => {
          freezeTimerRef.current = null;
          activeFreezeRef.current = null;
          setActiveFreezeLabel(null);
          if (isPlayingRef.current && videoRef.current) {
            prevPlaybackTimeRef.current = crossed.time + 0.001;
            videoRef.current.play().catch(() => {});
          }
        }, crossed.freezeDuration * 1000);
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
        activeEraserStroke,
        animProgress,
        opacity,
        verticalSafeHud,
        hideTopCoursePill: showLiveTimer,
      });
    }

    // Persistent Live Run Timer overlay (during motion and freezes)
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
    selectedShapeId,
    loupeEnabled,
    zoom,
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
    (targetSec: number, pauseFirst = true) => {
      const video = videoRef.current;
      if (!video) return;
      clearFreezeTimer();
      lastFrozenIdRef.current = null;
      if (pauseFirst && !video.paused) {
        video.pause();
        setIsPlaying(false);
      }
      const maxDur = duration || video.duration || 0;
      const clamped = Math.max(
        0,
        Math.min(maxDur > 0 ? maxDur : targetSec, targetSec),
      );
      video.currentTime = clamped;
      prevPlaybackTimeRef.current = clamped;
      setCurrentTime(clamped);
    },
    [duration, clearFreezeTimer],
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
        seekToTime(target.time, true);
      } else {
        const next = sorted.find((k) => k.time > currentTime + 0.04);
        const target = next || sorted[0];
        setSelectedKeyframeId(target.id);
        seekToTime(target.time, true);
      }
    },
    [keyframes, currentTime, seekToTime],
  );

  const handlePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (isPlaying) {
      clearFreezeTimer();
      video.pause();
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
      video.play().catch(() => {});
      setIsPlaying(true);
    }
  }, [
    isPlaying,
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
    video.play().catch(() => {});
    setIsPlaying(true);
  }, [
    videoSrc,
    keyframes,
    selectedKeyframeId,
    nearbyKeyframe,
    handlePlayPause,
    clearFreezeTimer,
    drawingState.active,
    eraserActive,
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
      if (!videoRef.current.paused) {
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
      setAddingShapeForKfId(null);
      setEditingShapeColor(null);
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
      if (!video.paused) {
        clearFreezeTimer();
        video.pause();
        setIsPlaying(false);
      }
      const target = explicitKeyframeId
        ? keyframes.find((k) => k.id === explicitKeyframeId)
        : nearbyKeyframe;

      if (!target || target.shapes.length === 0) {
        showToast("Jump to a freeze frame with shapes first, then press E to erase.");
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
      setAddingShapeForKfId(null);
      setEditingShapeColor(null);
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
      let nextSelectedId = "";

      setKeyframes((prev) => {
        const target =
          (targetKeyframeId
            ? prev.find((k) => k.id === targetKeyframeId)
            : undefined) || findNearbyKeyframe(prev, time, 0.05);

        if (target) {
          nextSelectedId = target.id;
          return prev.map((kf) =>
            kf.id === target.id
              ? {
                  ...kf,
                  note: kf.note.trim() ? kf.note : defaultNote,
                  shapes: [...kf.shapes, newShape],
                }
              : kf,
          );
        }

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
        return renumberCheckpointLabels([...prev, newKf]);
      });

      setDrawingState((prev) => ({
        ...prev,
        active: false,
        points: [],
        targetKeyframeId: null,
      }));
      setSelectedShapeId(newShape.id);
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
          .map((kf) =>
            kf.id === kfId
              ? { ...kf, shapes: kf.shapes.filter((s) => s.id !== shapeId) }
              : kf,
          )
          .filter((kf) => kf.shapes.length > 0 || kf.note.trim().length > 0);
        return renumberCheckpointLabels(updated);
      });
      setEditingShapeColor((prev) => (prev?.shapeId === shapeId ? null : prev));
      setSelectedShapeId((prev) => (prev === shapeId ? null : prev));
    },
    [pushHistory],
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
    pushHistory();
    setKeyframes((prev) =>
      prev.map((kf) =>
        kf.id === nearbyKeyframe.id
          ? flipLaserShapeAndNote(kf, targetShape.id)
          : kf,
      ),
    );
    showToast("Flipped laser side (L ↔ R).");
  }, [nearbyKeyframe, selectedShapeId, pushHistory, showToast]);

  // Trim actions
  const handleSetTrimIn = useCallback(() => {
    if (!duration) return;
    pushHistory();
    const t = Number(currentTime.toFixed(3));
    setTrimStart(t);
    if (trimEnd !== null && trimEnd <= t + 0.1) {
      setTrimEnd(duration);
    }
    showToast(`Trim In set to ${t.toFixed(2)}s.`);
  }, [currentTime, duration, trimEnd, pushHistory, showToast]);

  const handleSetTrimOut = useCallback(() => {
    if (!duration) return;
    pushHistory();
    const t = Number(currentTime.toFixed(3));
    if (t <= trimStart + 0.1) {
      setTrimStart(0);
    }
    setTrimEnd(t);
    showToast(`Trim Out set to ${t.toFixed(2)}s.`);
  }, [currentTime, duration, trimStart, pushHistory, showToast]);

  const handleAutoTrim = useCallback(() => {
    if (!duration || keyframes.length === 0) return;
    pushHistory();
    const { trimStart: nextIn, trimEnd: nextOut } = computeAutoTrimWindow(
      keyframes,
      duration,
      1.0,
    );
    setTrimStart(nextIn);
    setTrimEnd(nextOut);
    showToast(`Auto-trimmed clip to ${nextIn.toFixed(2)}s – ${nextOut.toFixed(2)}s.`);
  }, [duration, keyframes, pushHistory, showToast]);

  const handleResetTrim = useCallback(() => {
    pushHistory();
    setTrimStart(0);
    setTrimEnd(null);
    showToast("Reset trim to full clip.");
  }, [pushHistory, showToast]);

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

  // Global keyboard shortcuts
  useEffect(() => {
    if (!videoSrc) return;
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

      // Global Cmd/Ctrl + Z / Shift+Z / Y
      if ((e.metaKey || e.ctrlKey) && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        if (e.shiftKey) {
          handleGlobalRedo();
        } else {
          handleGlobalUndo();
        }
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        handleGlobalRedo();
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        if (e.shiftKey) {
          handlePreviewCheckpointContext();
        } else {
          handlePlayPause();
        }
      } else if ((e.key === "p" || e.key === "P") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handlePreviewCheckpointContext();
      } else if ((e.key === "k" || e.key === "K") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handlePlayPause();
      } else if ((e.key === "j" || e.key === "J") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        stepFrames(-5);
      } else if ((e.key === "l" || e.key === "L") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        stepFrames(5);
      } else if ((e.key === "i" || e.key === "I") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSetTrimIn();
      } else if ((e.key === "o" || e.key === "O") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSetTrimOut();
      } else if ((e.key === "x" || e.key === "X") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleFlipSelectedLaser();
      } else if ((e.key === "g" || e.key === "G") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setLoupeEnabled((v) => !v);
      } else if (e.key === "," && nearbyKeyframe) {
        e.preventDefault();
        slipKeyframeFrames(nearbyKeyframe.id, -1);
      } else if (e.key === "." && nearbyKeyframe) {
        e.preventDefault();
        slipKeyframeFrames(nearbyKeyframe.id, 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepFrames(e.shiftKey ? -10 : -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepFrames(e.shiftKey ? 10 : 1);
      } else if (e.key === "[") {
        e.preventDefault();
        if (eraserActive && eraserMode === "brush") {
          setEraserRadiusScale((r) => Math.max(1, r - 1));
        } else {
          jumpRelativeKeyframe(-1);
        }
      } else if (e.key === "]") {
        e.preventDefault();
        if (eraserActive && eraserMode === "brush") {
          setEraserRadiusScale((r) => Math.min(14, r + 1));
        } else {
          jumpRelativeKeyframe(1);
        }
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        stepZoom(1);
      } else if (e.key === "-") {
        e.preventDefault();
        stepZoom(-1);
      } else if (e.key === "0") {
        e.preventDefault();
        changeZoom(1);
      } else if ((e.key === "e" || e.key === "E") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        if (eraserActive) {
          setEraserActive(false);
          setDraftMaskPolyPoints([]);
        } else {
          startEraser();
        }
      } else if ((e.key === "v" || e.key === "V") && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        exitActiveMode();
      } else if ((e.key === "m" || e.key === "M") && !e.metaKey && !e.ctrlKey) {
        if (drawingState.active && drawingState.shapeType === "laser") {
          e.preventDefault();
          setFastTwoPointLaser((v) => !v);
        } else if (
          drawingState.active &&
          SHAPE_PRESETS[drawingState.shapeType].isPolygon
        ) {
          e.preventDefault();
          setFastFourPointQuad((v) => !v);
        } else if (eraserActive) {
          e.preventDefault();
          setDraftMaskPolyPoints([]);
          setEraserMode((m) => (m === "brush" ? "polygon" : "brush"));
        }
      } else if (
        (e.key === "Delete" || e.key === "Backspace") &&
        !drawingState.active &&
        !eraserActive &&
        nearbyKeyframe &&
        selectedCanvasShape
      ) {
        e.preventDefault();
        deleteShape(nearbyKeyframe.id, selectedCanvasShape.id);
        showToast(`Deleted ${getShapeDisplayName(selectedCanvasShape)}.`);
      } else if (e.key === "z" || e.key === "Z") {
        if (drawingState.active && drawingState.points.length > 0) {
          e.preventDefault();
          undoLastPoint();
        } else if (eraserActive && draftMaskPolyPoints.length > 0) {
          e.preventDefault();
          setDraftMaskPolyPoints((pts) => pts.slice(0, -1));
        } else if (eraserActive && nearbyKeyframe?.masks?.length) {
          e.preventDefault();
          undoLastMask(nearbyKeyframe.id);
        }
      } else if (e.key === "Enter") {
        if (drawingState.active) {
          const minPts = SHAPE_PRESETS[drawingState.shapeType].minPoints;
          if (drawingState.points.length >= minPts) {
            e.preventDefault();
            finalizeDraftShape();
          }
        } else if (
          eraserActive &&
          eraserMode === "polygon" &&
          nearbyKeyframe &&
          draftMaskPolyPoints.length >= 3
        ) {
          e.preventDefault();
          commitPolygonMask(nearbyKeyframe.id, draftMaskPolyPoints, e.altKey);
        }
      } else if (e.key === "Escape") {
        if (drawingState.active || eraserActive || panMode) {
          e.preventDefault();
          exitActiveMode();
        } else if (selectedShapeId) {
          e.preventDefault();
          setSelectedShapeId(null);
        }
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const matchedTool = TOOL_ORDER.find(
          (id) => TOOL_PRESETS[id].hotkey === e.key,
        );
        if (matchedTool) {
          e.preventDefault();
          startTool(matchedTool);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    videoSrc,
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
    drawingState.active,
    drawingState.points.length,
    drawingState.shapeType,
    eraserActive,
    eraserMode,
    draftMaskPolyPoints,
    commitPolygonMask,
    panMode,
    nearbyKeyframe,
    selectedCanvasShape,
    selectedShapeId,
    deleteShape,
    showToast,
    undoLastPoint,
    undoLastMask,
    finalizeDraftShape,
    exitActiveMode,
    startTool,
    startEraser,
  ]);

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

      const isTwoPointTool =
        drawingState.shapeType === "arrow" ||
        (fastTwoPointLaser && drawingState.shapeType === "laser");

      // Start press-drag-release tracking on 1st point of 2-point tools
      if (isTwoPointTool && drawingState.points.length === 0) {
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

    // Mode C: Drag existing vertices, bend straight arrow midpoint, OR drag whole shapes
    if (video.paused && nearbyKeyframe) {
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
                          points: [sh.points[0], arrowMid.midpoint, sh.points[1]],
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
        }
      } else {
        setSelectedShapeId(null);
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;

    // Active zoomed panning
    if (panningRef.current && stageScrollRef.current) {
      const p = panningRef.current;
      stageScrollRef.current.scrollLeft =
        p.startScrollLeft - (e.clientX - p.startClientX);
      stageScrollRef.current.scrollTop =
        p.startScrollTop - (e.clientY - p.startClientY);
      return;
    }

    const rawPt = getNormalizedPointer(e);

    // Press-drag-release live preview for 2-pt laser/arrow
    if (dragDrawAnchorRef.current && drawingState.active) {
      const clamped = getClampedPointer(e, canvas);
      const anchor = dragDrawAnchorRef.current;
      if (
        Math.hypot(e.clientX - anchor.clientX, e.clientY - anchor.clientY) > 12
      ) {
        anchor.hasDragged = true;
      }
      setCursorPoint(maybeSnapPoint(clamped, e.shiftKey, canvas, anchor.point));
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

    if (panningRef.current) {
      releaseCapture();
      panningRef.current = null;
      return;
    }

    // Complete Press-Drag-Release on 2-pt laser or arrow
    if (dragDrawAnchorRef.current) {
      releaseCapture();
      const anchor = dragDrawAnchorRef.current;
      dragDrawAnchorRef.current = null;
      const canvas = canvasRef.current;
      if (anchor.hasDragged && canvas && drawingState.active) {
        const endPt = maybeSnapPoint(
          getClampedPointer(e, canvas),
          e.shiftKey,
          canvas,
          anchor.point,
        );
        commitShapePoints(
          [anchor.point, endPt],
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
    }

    if (draggingShapeRef.current) {
      releaseCapture();
      draggingShapeRef.current = null;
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
        seekToTime(res.time, true);
      } else if (draggingTrimHandleRef.current) {
        const res = clientXToTimelineSec(e.clientX);
        if (!res) return;
        if (draggingTrimHandleRef.current === "in") {
          const maxIn = Math.max(0, resolvedTrim.endSec - 0.15);
          const nextIn = Math.min(maxIn, res.time);
          setTrimStart(nextIn);
          seekToTime(nextIn, true);
        } else {
          const minOut = Math.min(duration, resolvedTrim.startSec + 0.15);
          const nextOut = Math.max(minOut, res.time);
          setTrimEnd(nextOut);
          seekToTime(nextOut, true);
        }
      }
    };
    const onUp = () => {
      draggingMarkerKfIdRef.current = null;
      draggingTrimHandleRef.current = null;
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
        includeAudio: exportIncludeAudio,
        showHudOverlay,
        courseName,
        trimStart: resolvedTrim.startSec,
        trimEnd,
        showLiveTimer,
        freezeSfx,
        verticalSafeHud,
        signal: controller.signal,
        onProgress: (p) => setMp4Progress(p),
      });
      const url = URL.createObjectURL(result.blob);
      setMp4Result({ result, url });
      setMp4Progress(null);
      triggerBlobDownload(result.blob, result.filename);
      const resTag = formatResolutionTag(result.width, result.height);
      showToast(
        `Downloaded ${resTag} MP4 (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB in ${result.renderTimeSec.toFixed(2)}s).`,
      );
    } catch (err) {
      setMp4Progress(null);
      if (err instanceof DOMException && err.name === "AbortError") {
        showToast("MP4 export canceled.");
      } else {
        setMp4Error(
          err instanceof Error ? err.message : "MP4 export failed unexpectedly.",
        );
      }
    }
  };

  const handleCancelMp4Export = () => {
    exportAbortRef.current?.abort();
  };

  const handleExportGuideSheet = async () => {
    if (!videoSrc || keyframes.length === 0) return;
    setIsExportingGuide(true);
    try {
      const { blob, filename } = await exportCheckpointGuideSheetPng({
        videoUrl: videoSrc,
        keyframes,
        showHudOverlay,
        courseName,
      });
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
      const { blob, filename } = await exportCoverFramePng({
        videoUrl: videoSrc,
        keyframes,
        courseName,
      });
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
        videoUrl: videoSrc,
        keyframe: kf,
        allKeyframes: keyframes,
        showHudOverlay,
        courseName,
        verticalSafeHud,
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
    if (editingShapeColor?.keyframeId === kfId) setEditingShapeColor(null);
  };

  const applyDefaultFreezeToAll = (val: number) => {
    pushHistory();
    setDefaultFreezeDuration(val);
    setKeyframes((prev) => prev.map((kf) => ({ ...kf, freezeDuration: val })));
    showToast(`Set all freeze frames to ${val.toFixed(2)}s.`);
  };

  const activeToolPreset = TOOL_PRESETS[drawingState.toolId];
  const isPolygonDrawing =
    drawingState.active && SHAPE_PRESETS[drawingState.shapeType].isPolygon;

  const surfaceCls = isDark
    ? "bg-zinc-950 text-zinc-100"
    : "bg-zinc-50 text-zinc-900";
  const panelCls = isDark
    ? "bg-zinc-950 border-zinc-800"
    : "bg-white border-zinc-200";
  const subtleTextCls = isDark ? "text-zinc-400" : "text-zinc-500";

  const trimInPct =
    duration > 0 ? Math.max(0, Math.min(100, (resolvedTrim.startSec / duration) * 100)) : 0;
  const trimOutPct =
    duration > 0 ? Math.max(0, Math.min(100, (resolvedTrim.endSec / duration) * 100)) : 100;

  return (
    <div
      className={cn(
        "w-full min-h-[calc(100dvh-72px)] lg:h-[calc(100dvh-72px)] overflow-x-hidden lg:overflow-hidden flex flex-col",
        surfaceCls,
      )}
    >
      {/* Top Studio Bar */}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-2.5 border-b shrink-0",
          panelCls,
        )}
      >
        <div className="flex flex-wrap items-center gap-3 min-w-0 flex-1">
          <Link
            to="/"
            title="Back to APEX SPEED RUN"
            aria-label="Back to APEX SPEED RUN"
            className={cn(
              "inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-lg border text-xs font-bold transition-colors shrink-0",
              isDark
                ? "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600"
                : "border-zinc-300 bg-zinc-50 text-zinc-700 hover:text-zinc-950 hover:border-zinc-500",
            )}
          >
            <ArrowLeft size={14} />
            <span className="hidden sm:inline">App</span>
          </Link>

          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-black tracking-tight leading-none whitespace-nowrap">
              Rules Video Studio
            </h1>
            <p className={cn("text-xs mt-1 truncate", subtleTextCls)}>
              Checkpoint editor
              {missingCourses.length > 0
                ? ` · ${missingCourses.length} courses missing rules`
                : ""}
            </p>
          </div>

          <div className="flex items-center gap-2 min-w-[200px] max-w-[360px] flex-1">
            <input
              type="text"
              list="asr-admin-course-list"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="Select or type course name..."
              aria-label="Course name"
              className={cn(
                "w-full min-h-[40px] px-3 py-1.5 text-base border outline-none transition-colors rounded-lg",
                isDark
                  ? "bg-zinc-900 border-zinc-800 text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500"
                  : "bg-zinc-50 border-zinc-300 text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-600",
              )}
            />
            <datalist id="asr-admin-course-list">
              {courseOptions.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.hasRules ? "Has rules" : "Needs rules"}
                  {c.checkpoints ? ` · ${c.checkpoints} CPs` : ""}
                </option>
              ))}
            </datalist>
            {missingCourses.length > 0 && (
              <button
                type="button"
                onClick={handleAdvanceNextMissingCourse}
                title="Queue next course missing a rules video"
                className={cn(
                  "hidden sm:inline-flex items-center gap-1 px-2.5 min-h-[40px] rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer",
                  isDark
                    ? "border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white hover:border-zinc-600"
                    : "border-zinc-300 bg-zinc-50 text-zinc-700 hover:text-zinc-950 hover:border-zinc-500",
                )}
              >
                <span>Next Missing</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={handleJsonInputChange}
          />

          {/* Global Undo / Redo */}
          <div
            className={cn(
              "hidden sm:flex items-center rounded-lg border overflow-hidden",
              isDark ? "border-zinc-800 bg-zinc-900" : "border-zinc-300 bg-zinc-50",
            )}
          >
            <button
              type="button"
              disabled={historyPast.length === 0}
              onClick={handleGlobalUndo}
              title="Undo (Cmd/Ctrl+Z)"
              aria-label="Undo"
              className="px-2.5 min-h-[38px] hover:bg-current/10 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              disabled={historyFuture.length === 0}
              onClick={handleGlobalRedo}
              title="Redo (Cmd/Ctrl+Shift+Z)"
              aria-label="Redo"
              className={cn(
                "px-2.5 min-h-[38px] hover:bg-current/10 disabled:opacity-30 cursor-pointer inline-flex items-center justify-center border-l",
                isDark ? "border-zinc-800" : "border-zinc-200",
              )}
            >
              <Redo2 size={14} />
            </button>
          </div>

          <label
            className={cn(
              "inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer",
              isDark
                ? "border-zinc-700 bg-zinc-900 text-white hover:bg-zinc-800"
                : "border-zinc-300 bg-zinc-900 text-white hover:bg-zinc-800",
            )}
          >
            <Video size={14} />
            <span>{videoSrc ? "Change Video" : "Load Video"}</span>
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm,video/*"
              className="hidden"
              onChange={handleFileInputChange}
            />
          </label>

          <button
            type="button"
            disabled={!videoSrc || keyframes.length === 0}
            onClick={() => setShowExportModal(true)}
            className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download size={14} />
            <span>Export {videoSrc ? sourceResTag : "4K"} MP4</span>
          </button>
        </div>
      </div>

      {/* Restore Draft Banner */}
      {savedDraftAvailable && keyframes.length === 0 && (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2 border-b text-xs shrink-0",
            isDark
              ? "bg-amber-500/10 border-amber-500/25 text-amber-200"
              : "bg-amber-50 border-amber-200 text-amber-900",
          )}
        >
          <span>
            Autosaved draft found:{" "}
            <strong>
              {savedDraftAvailable.courseName ||
                savedDraftAvailable.sourceFilename}
            </strong>{" "}
            ({savedDraftAvailable.keyframes.length} freeze frames).
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRestoreDraft}
              className="px-3 py-1.5 rounded-md bg-amber-500 text-zinc-950 font-bold hover:bg-amber-400 cursor-pointer"
            >
              Restore Draft
            </button>
            <button
              type="button"
              onClick={handleDismissDraft}
              className="px-2.5 py-1.5 rounded-md border border-current/25 hover:bg-current/10 cursor-pointer"
            >
              Discard
            </button>
          </div>
        </div>
      )}

      {/* New Video Loaded with Existing Keyframes Guard */}
      {showNewVideoFramesPrompt && keyframes.length > 0 && (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2 border-b text-xs shrink-0",
            isDark
              ? "bg-orange-500/10 border-orange-500/25 text-orange-200"
              : "bg-orange-50 border-orange-200 text-orange-900",
          )}
        >
          <span>
            New clip loaded ({videoFilename}). Clear {keyframes.length} freeze
            frames from the previous course, or keep them?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                pushHistory();
                setKeyframes([]);
                setSelectedKeyframeId(null);
                setThumbnails({});
                setTrimStart(0);
                setTrimEnd(null);
                setShowNewVideoFramesPrompt(false);
                handleDismissDraft();
              }}
              className="px-3 py-1.5 rounded-md bg-orange-600 text-white font-bold hover:bg-orange-500 cursor-pointer"
            >
              Start Fresh
            </button>
            <button
              type="button"
              onClick={() => setShowNewVideoFramesPrompt(false)}
              className="px-2.5 py-1.5 rounded-md border border-current/25 hover:bg-current/10 cursor-pointer"
            >
              Keep Frames
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 lg:overflow-hidden">
        {/* Left: Fit-to-Screen Video Stage + Docked Bar + Transport */}
        <div className="flex-[3] flex flex-col min-h-0 min-w-0 bg-black relative lg:border-r border-zinc-800 overflow-hidden">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingFile(true);
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={handleDrop}
            onWheel={handleStageWheel}
            className={cn(
              "relative w-full h-[54dvh] sm:h-[60dvh] lg:h-auto lg:flex-1 min-h-0 min-w-0 bg-black overflow-hidden",
              isDraggingFile && "ring-2 ring-inset ring-orange-500",
            )}
          >
            {!videoSrc && (
              <label className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center cursor-pointer max-w-md mx-auto text-zinc-300">
                <div className="w-14 h-14 rounded-2xl border border-zinc-700 bg-zinc-900 flex items-center justify-center text-zinc-200">
                  <Video size={24} />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-white">
                    Drop a raw course run video here, or click to browse
                  </p>
                  <p className="text-xs text-zinc-400">
                    Fits full screen automatically (16:9 or 9:16). Auto-matches
                    course names, trims dead air, animates freeze graphics, and
                    exports native 4K MP4.
                  </p>
                </div>
                <input
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm,video/*"
                  className="hidden"
                  onChange={handleFileInputChange}
                />
              </label>
            )}

            {videoError && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/90 p-6 text-center text-white">
                <AlertTriangle size={28} className="text-red-400" />
                <p className="text-sm font-bold text-red-300">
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
              className="absolute w-px h-px opacity-0 pointer-events-none"
              playsInline
              muted={isMuted}
              controls={false}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setDuration(Number.isFinite(v.duration) ? v.duration : 0);
                setVideoError(null);
                if (v.videoWidth === 0 || v.videoHeight === 0) {
                  setVideoError(
                    "Your browser cannot decode this video codec (likely HEVC/H.265). Try Safari or convert to H.264 MP4.",
                  );
                } else {
                  setVideoDims({ width: v.videoWidth, height: v.videoHeight });
                  setVerticalSafeHud(v.videoHeight > v.videoWidth);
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
                setVideoError(
                  "Browser video decoder failed on this file. Use H.264 .mp4, .webm, or open .mov in Safari.",
                );
              }}
              onSeeked={(e) => {
                setCurrentTime(e.currentTarget.currentTime);
                renderFrame();
              }}
              onEnded={() => {
                clearFreezeTimer();
                setIsPlaying(false);
              }}
            />

            {/* Strictly contained Fit-to-Screen / Zoomable Canvas */}
            {videoSrc && (
              <div
                ref={stageScrollRef}
                className={cn(
                  "absolute inset-0",
                  zoom > 1 ? "overflow-auto" : "overflow-hidden",
                )}
              >
                <div
                  className="relative"
                  style={{
                    width: `${zoom * 100}%`,
                    height: `${zoom * 100}%`,
                  }}
                >
                  <canvas
                    ref={canvasRef}
                    onPointerDown={handleCanvasPointerDown}
                    onPointerMove={handleCanvasPointerMove}
                    onPointerUp={handleCanvasPointerUp}
                    onPointerLeave={() => {
                      setCursorPoint(null);
                      setHoveredVertex(null);
                      setHoveredArrowMidId(null);
                      setHoveredShapeId(null);
                    }}
                    onDoubleClick={handleCanvasDoubleClick}
                    onContextMenu={handleCanvasContextMenu}
                    className={cn(
                      "absolute inset-0 w-full h-full object-contain touch-none select-none",
                      panMode && zoom > 1
                        ? "cursor-grab active:cursor-grabbing"
                        : drawingState.active || eraserActive
                          ? "cursor-crosshair"
                          : hoveredVertex || hoveredArrowMidId
                            ? "cursor-grab active:cursor-grabbing"
                            : hoveredShapeId
                              ? "cursor-move"
                              : "cursor-default",
                    )}
                  />
                </div>
              </div>
            )}

            {/* Non-blocking playback freeze readout */}
            {videoSrc && activeFreezeLabel && (
              <div className="pointer-events-none absolute top-3 right-3 z-10 px-2.5 py-1.5 rounded-md bg-zinc-950/90 border border-emerald-500/40 text-emerald-300 text-xs font-mono font-bold tabular-nums">
                FREEZE · {activeFreezeLabel}
              </div>
            )}

            {/* Non-blocking toast feedback */}
            {toastMessage && (
              <div className="pointer-events-none absolute top-3 left-3 z-30 px-3 py-2 rounded-lg bg-zinc-950/95 border border-white/20 text-white text-xs font-medium shadow-lg">
                {toastMessage}
              </div>
            )}
          </div>

          {/* Docked Stage Action Bar (100% OUTSIDE the video canvas — never blocks drawing!) */}
          {videoSrc && (
            <AnnotatorStageToolbar
              drawingState={drawingState}
              setDrawingState={setDrawingState}
              activeToolPreset={activeToolPreset}
              isPolygonDrawing={isPolygonDrawing}
              fastTwoPointLaser={fastTwoPointLaser}
              setFastTwoPointLaser={setFastTwoPointLaser}
              fastFourPointQuad={fastFourPointQuad}
              setFastFourPointQuad={setFastFourPointQuad}
              undoLastPoint={undoLastPoint}
              finalizeDraftShape={finalizeDraftShape}
              cancelDrawing={cancelDrawing}
              eraserActive={eraserActive}
              setEraserActive={setEraserActive}
              eraserMode={eraserMode}
              setEraserMode={setEraserMode}
              eraserRadiusScale={eraserRadiusScale}
              setEraserRadiusScale={setEraserRadiusScale}
              altKeyHeld={altKeyHeld}
              draftMaskPolyPoints={draftMaskPolyPoints}
              setDraftMaskPolyPoints={setDraftMaskPolyPoints}
              nearbyKeyframe={nearbyKeyframe}
              commitPolygonMask={commitPolygonMask}
              undoLastMask={undoLastMask}
              clearKeyframeMasks={clearKeyframeMasks}
              selectedCanvasShape={selectedCanvasShape}
              setSelectedShapeId={setSelectedShapeId}
              updateShape={updateShape}
              handleFlipSelectedLaser={handleFlipSelectedLaser}
              startEraser={startEraser}
              deleteShape={deleteShape}
              zoom={zoom}
              loupeEnabled={loupeEnabled}
              setLoupeEnabled={setLoupeEnabled}
              panMode={panMode}
              setPanMode={setPanMode}
              stepZoom={stepZoom}
              changeZoom={changeZoom}
            />
          )}

          {/* Transport Bar with Trim Range & Draggable Checkpoint Markers */}
          {videoSrc && (
            <AnnotatorTransportBar
              scrubberTrackRef={scrubberTrackRef}
              isPlaying={isPlaying}
              handlePlayPause={handlePlayPause}
              currentTime={currentTime}
              duration={duration}
              fps={fps}
              setFps={setFps}
              sourceWidth={sourceWidth}
              sourceResTag={sourceResTag}
              isTrimmed={isTrimmed}
              resolvedTrim={resolvedTrim}
              trimInPct={trimInPct}
              trimOutPct={trimOutPct}
              qa={qa}
              scrubberHoverTime={scrubberHoverTime}
              setScrubberHoverTime={setScrubberHoverTime}
              clientXToTimelineSec={clientXToTimelineSec}
              pushHistory={pushHistory}
              onStartDragTrim={(handle) => {
                draggingTrimHandleRef.current = handle;
              }}
              onStartDragMarker={(kfId, time) => {
                setSelectedKeyframeId(kfId);
                seekToTime(time, true);
                draggingMarkerKfIdRef.current = kfId;
              }}
              keyframes={keyframes}
              selectedKeyframeId={selectedKeyframeId}
              seekToTime={seekToTime}
              stepFrames={stepFrames}
              handleSetTrimIn={handleSetTrimIn}
              handleSetTrimOut={handleSetTrimOut}
              handleAutoTrim={handleAutoTrim}
              handleResetTrim={handleResetTrim}
              jumpRelativeKeyframe={jumpRelativeKeyframe}
              handlePreviewCheckpointContext={handlePreviewCheckpointContext}
              isMuted={isMuted}
              setIsMuted={setIsMuted}
              playbackRate={playbackRate}
              setPlaybackRate={setPlaybackRate}
            />
          )}
        </div>

        {/* Right Sidebar: Drawing Tools + Freeze Frames List + Pre-Flight QA */}
        <AnnotatorSidebar
          isDark={isDark}
          panelCls={panelCls}
          subtleTextCls={subtleTextCls}
          videoSrc={videoSrc}
          currentTime={currentTime}
          duration={duration}
          nearbyKeyframe={nearbyKeyframe}
          drawingState={drawingState}
          setDrawingState={setDrawingState}
          activeToolPreset={activeToolPreset}
          startTool={startTool}
          eraserActive={eraserActive}
          setEraserActive={setEraserActive}
          setDraftMaskPolyPoints={setDraftMaskPolyPoints}
          startEraser={startEraser}
          defaultFreezeDuration={defaultFreezeDuration}
          applyDefaultFreezeToAll={applyDefaultFreezeToAll}
          showHudOverlay={showHudOverlay}
          setShowHudOverlay={setShowHudOverlay}
          showLiveTimer={showLiveTimer}
          setShowLiveTimer={setShowLiveTimer}
          autoCaptions={autoCaptions}
          setAutoCaptions={setAutoCaptions}
          isPortraitVideo={isPortraitVideo}
          verticalSafeHud={verticalSafeHud}
          setVerticalSafeHud={setVerticalSafeHud}
          keyframes={keyframes}
          confirmClearAll={confirmClearAll}
          setConfirmClearAll={setConfirmClearAll}
          onClearAllConfirmed={() => {
            pushHistory();
            setKeyframes([]);
            setSelectedKeyframeId(null);
            setEditingShapeColor(null);
            setThumbnails({});
            setConfirmClearAll(false);
            handleDismissDraft();
            showToast("Cleared all freeze frames (Cmd+Z to undo).");
          }}
          selectedKeyframeId={selectedKeyframeId}
          setSelectedKeyframeId={setSelectedKeyframeId}
          selectedShapeId={selectedShapeId}
          thumbnails={thumbnails}
          editingShapeColor={editingShapeColor}
          setEditingShapeColor={setEditingShapeColor}
          addingShapeForKfId={addingShapeForKfId}
          setAddingShapeForKfId={setAddingShapeForKfId}
          seekToTime={seekToTime}
          pushHistory={pushHistory}
          updateKeyframe={updateKeyframe}
          updateShape={updateShape}
          deleteKeyframe={deleteKeyframe}
          deleteShape={deleteShape}
          clearKeyframeMasks={clearKeyframeMasks}
          slipKeyframeFrames={slipKeyframeFrames}
          handleExportSingleStill={handleExportSingleStill}
          qa={qa}
        />
      </div>

      {/* Sleek 4K-First Export Modal */}
      {showExportModal && (
        <AnnotatorExportModal
          isDark={isDark}
          subtleTextCls={subtleTextCls}
          exportTargetTag={exportTargetTag}
          courseName={courseName}
          videoFilename={videoFilename}
          keyframesCount={keyframes.length}
          qa={qa}
          isTrimmed={isTrimmed}
          webCodecsSupported={webCodecsSupported}
          isSourceAbove1080p={isSourceAbove1080p}
          sourceResTag={sourceResTag}
          sourceWidth={sourceWidth}
          sourceHeight={sourceHeight}
          exportMaxDim={exportMaxDim}
          setExportMaxDim={setExportMaxDim}
          isPortraitVideo={isPortraitVideo}
          verticalSafeHud={verticalSafeHud}
          setVerticalSafeHud={setVerticalSafeHud}
          exportIncludeAudio={exportIncludeAudio}
          setExportIncludeAudio={setExportIncludeAudio}
          freezeSfx={freezeSfx}
          setFreezeSfx={setFreezeSfx}
          showLiveTimer={showLiveTimer}
          setShowLiveTimer={setShowLiveTimer}
          fps={fps}
          mp4Progress={mp4Progress}
          mp4Error={mp4Error}
          mp4Result={mp4Result}
          showMoreExportOptions={showMoreExportOptions}
          setShowMoreExportOptions={setShowMoreExportOptions}
          isExportingCover={isExportingCover}
          isExportingGuide={isExportingGuide}
          onClose={() => {
            if (!mp4Progress) setShowExportModal(false);
          }}
          onStartMp4Export={handleStartMp4Export}
          onCancelMp4Export={handleCancelMp4Export}
          onExportCoverPng={handleExportCoverPng}
          onExportGuideSheet={handleExportGuideSheet}
          onExportProjectJson={handleExportProjectJson}
          onTriggerLoadJson={() => jsonInputRef.current?.click()}
        />
      )}
    </div>
  );
}
