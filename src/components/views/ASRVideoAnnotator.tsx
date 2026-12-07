import React, {
  useRef,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from "react";
import {
  Play,
  Pause,
  Download,
  Video,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronsLeft,
  ChevronsRight,
  Undo2,
  Redo2,
  Plus,
  X,
  Image as ImageIcon,
  FileJson,
  Upload,
  Check,
  AlertTriangle,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Crosshair,
  Eye,
  EyeOff,
  SkipBack,
  SkipForward,
  Palette,
  Eraser,
  Hand,
  Zap,
  Scissors,
  ArrowLeftRight,
  ScanSearch,
  Timer,
  Sparkles,
  Pentagon,
  Brush,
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
  COLOR_SWATCHES,
  DEFAULT_FREEZE_DURATION,
  ERASER_BRUSH_PRESETS,
  QUICK_RULE_CAPTIONS,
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
  formatAnnotatorTimer,
  getDefaultCaptionForTool,
  getKeyframeAccentColor,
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

const DRAFT_STORAGE_KEY = "asr_annotator_draft_v2";
const ZOOM_LEVELS = [1, 1.5, 2, 3, 4] as const;
type ZoomLevel = (typeof ZOOM_LEVELS)[number];
const MAX_HISTORY = 35;

interface HistorySnapshot {
  keyframes: AnnotatorKeyframe[];
  trimStart: number;
  trimEnd: number | null;
}

interface DecimalInputProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  className?: string;
  ariaLabel?: string;
}

const ASRDecimalInput = ({
  value,
  min = 0,
  max,
  onChange,
  className,
  ariaLabel,
}: DecimalInputProps) => {
  const [localVal, setLocalVal] = useState(value.toFixed(2));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setLocalVal(value.toFixed(2));
    }
  }, [value, isFocused]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawVal = e.target.value;
    setLocalVal(rawVal);
    const parsed = parseFloat(rawVal);
    if (!Number.isNaN(parsed)) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    const parsed = parseFloat(localVal);
    if (!Number.isNaN(parsed)) {
      let clamped = parsed;
      if (min !== undefined && clamped < min) clamped = min;
      if (max !== undefined && clamped > max) clamped = max;
      setLocalVal(clamped.toFixed(2));
      onChange(clamped);
    } else {
      setLocalVal(value.toFixed(2));
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={localVal}
      onChange={handleInputChange}
      onFocus={() => setIsFocused(true)}
      onBlur={handleBlur}
      className={cn("text-base font-mono tabular-nums", className)}
    />
  );
};

interface DrawingState {
  active: boolean;
  toolId: AnnotatorToolId;
  shapeType: AnnotatorShapeType;
  points: Point2D[];
  color: string;
  strokeScale: number;
  targetKeyframeId: string | null;
}

export function ASRVideoAnnotator({ theme }: { theme: "light" | "dark" }) {
  const isDark = theme === "dark";
  const cMet = useDataStore((s) => s.cMet);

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
  const [courseName, setCourseName] = useState<string>("");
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
            <div className="bg-zinc-950 border-t border-zinc-800 px-3 sm:px-4 py-2 shrink-0 flex flex-wrap items-center justify-between gap-2 text-white">
              {/* Left/Center Contextual Controls */}
              {drawingState.active ? (
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-100 whitespace-nowrap">
                    <span
                      className="w-2.5 h-2.5 rounded-sm border border-black/40"
                      style={{ backgroundColor: drawingState.color }}
                    />
                    {activeToolPreset.shortLabel} ({drawingState.points.length})
                  </span>

                  {/* Live Color Switcher */}
                  <div className="flex items-center gap-1 px-2 border-x border-zinc-800">
                    {COLOR_SWATCHES.slice(0, 6).map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={sw.label}
                        aria-label={`Color ${sw.label}`}
                        onClick={() =>
                          setDrawingState((prev) => ({
                            ...prev,
                            color: sw.hex,
                          }))
                        }
                        style={{ backgroundColor: sw.hex }}
                        className={cn(
                          "w-5 h-5 rounded-sm border cursor-pointer transition-transform",
                          drawingState.color.toLowerCase() === sw.hex
                            ? "border-white scale-110 ring-1 ring-white"
                            : "border-black/60 opacity-75 hover:opacity-100",
                        )}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Custom drawing color"
                      value={drawingState.color}
                      onChange={(e) =>
                        setDrawingState((prev) => ({
                          ...prev,
                          color: e.target.value,
                        }))
                      }
                      className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer text-base"
                    />
                  </div>

                  {/* 2-Pt Fast Laser Toggle */}
                  {drawingState.shapeType === "laser" && (
                    <button
                      type="button"
                      onClick={() => setFastTwoPointLaser((v) => !v)}
                      title="2-Pt Fast auto-finishes straight lasers on drag or 2nd click (Key M)"
                      className={cn(
                        "inline-flex items-center gap-1 px-2 min-h-[32px] rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap",
                        fastTwoPointLaser
                          ? "border-amber-400/50 bg-amber-400/15 text-amber-200"
                          : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500",
                      )}
                    >
                      <Zap size={12} />
                      <span>{fastTwoPointLaser ? "2-Pt Fast" : "Multi-Pt"}</span>
                    </button>
                  )}

                  {/* 4-Pt Auto Quad Toggle for Start/Stop/No-Go Blocks */}
                  {isPolygonDrawing && (
                    <button
                      type="button"
                      onClick={() => setFastFourPointQuad((v) => !v)}
                      title="4-Pt Auto closes rectangular blocks automatically on the 4th corner click (Key M)"
                      className={cn(
                        "inline-flex items-center gap-1 px-2 min-h-[32px] rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap",
                        fastFourPointQuad
                          ? "border-emerald-400/50 bg-emerald-400/15 text-emerald-200"
                          : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500",
                      )}
                    >
                      <Zap size={12} />
                      <span>{fastFourPointQuad ? "4-Pt Auto" : "Free Poly"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={undoLastPoint}
                    disabled={drawingState.points.length === 0}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-xs font-semibold cursor-pointer"
                  >
                    <Undo2 size={12} /> Undo
                  </button>
                  {!(
                    fastTwoPointLaser && drawingState.shapeType === "laser"
                  ) && (
                    <button
                      type="button"
                      onClick={finalizeDraftShape}
                      disabled={
                        drawingState.points.length < activeToolPreset.minPoints
                      }
                      className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-35 text-xs font-bold cursor-pointer"
                    >
                      <Check size={12} /> Finish
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={cancelDrawing}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : eraserActive ? (
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs font-bold whitespace-nowrap",
                      altKeyHeld ? "text-sky-300" : "text-amber-300",
                    )}
                  >
                    <Eraser size={13} />
                    {altKeyHeld ? "Restore (Alt)" : "Mask Behind Body"}
                  </span>

                  {/* Brush vs Polygon Cutout Switch */}
                  <div className="flex items-center rounded-md border border-zinc-800 overflow-hidden text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setEraserMode("brush");
                        setDraftMaskPolyPoints([]);
                      }}
                      title="Freehand brush mask (Key M to switch)"
                      className={cn(
                        "inline-flex items-center gap-1 px-2 min-h-[32px] cursor-pointer",
                        eraserMode === "brush"
                          ? "bg-white text-zinc-950 font-bold"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      <Brush size={12} /> Brush
                    </button>
                    <button
                      type="button"
                      onClick={() => setEraserMode("polygon")}
                      title="Sharp polygon mask cutout for walls, pillars, or limbs (Key M to switch)"
                      className={cn(
                        "inline-flex items-center gap-1 px-2 min-h-[32px] cursor-pointer",
                        eraserMode === "polygon"
                          ? "bg-white text-zinc-950 font-bold"
                          : "text-zinc-400 hover:text-white",
                      )}
                    >
                      <Pentagon size={12} /> Poly
                    </button>
                  </div>

                  {/* Brush Size Presets (when Brush active) */}
                  {eraserMode === "brush" ? (
                    <div className="flex items-center rounded-md border border-zinc-800 overflow-hidden text-xs font-mono">
                      {ERASER_BRUSH_PRESETS.map((b) => (
                        <button
                          key={b.label}
                          type="button"
                          onClick={() => setEraserRadiusScale(b.scale)}
                          className={cn(
                            "px-2.5 min-h-[32px] transition-colors cursor-pointer",
                            eraserRadiusScale === b.scale
                              ? "bg-white text-zinc-950 font-bold"
                              : "text-zinc-400 hover:text-white",
                          )}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={draftMaskPolyPoints.length < 3 || !nearbyKeyframe}
                      onClick={() =>
                        nearbyKeyframe &&
                        commitPolygonMask(
                          nearbyKeyframe.id,
                          draftMaskPolyPoints,
                          altKeyHeld,
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md bg-amber-400 text-zinc-950 disabled:opacity-35 text-xs font-bold cursor-pointer"
                    >
                      <Check size={12} /> Cut ({draftMaskPolyPoints.length})
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={
                      eraserMode === "polygon" && draftMaskPolyPoints.length > 0
                        ? false
                        : !nearbyKeyframe?.masks?.length
                    }
                    onClick={() => {
                      if (
                        eraserMode === "polygon" &&
                        draftMaskPolyPoints.length > 0
                      ) {
                        setDraftMaskPolyPoints((pts) => pts.slice(0, -1));
                      } else if (nearbyKeyframe) {
                        undoLastMask(nearbyKeyframe.id);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-35 text-xs font-semibold cursor-pointer"
                  >
                    <Undo2 size={12} /> Undo
                  </button>
                  <button
                    type="button"
                    disabled={!nearbyKeyframe?.masks?.length}
                    onClick={() =>
                      nearbyKeyframe && clearKeyframeMasks(nearbyKeyframe.id)
                    }
                    className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-800 text-zinc-300 hover:text-red-400 hover:border-red-500/40 disabled:opacity-35 text-xs font-semibold cursor-pointer"
                  >
                    Clear ({nearbyKeyframe?.masks?.length || 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEraserActive(false);
                      setDraftMaskPolyPoints([]);
                    }}
                    className="inline-flex items-center gap-1 px-3 min-h-[32px] rounded-md bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-bold cursor-pointer"
                  >
                    <Check size={12} /> Done
                  </button>
                </div>
              ) : selectedCanvasShape && nearbyKeyframe ? (
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-100 whitespace-nowrap">
                    <span
                      className="w-2.5 h-2.5 rounded-sm border border-black/40"
                      style={{ backgroundColor: selectedCanvasShape.color }}
                    />
                    {getShapeDisplayName(selectedCanvasShape)}
                  </span>

                  {/* Instant Off-Canvas Recolor Bar for Clicked Shape */}
                  <div className="flex items-center gap-1 px-2 border-x border-zinc-800">
                    {COLOR_SWATCHES.slice(0, 6).map((sw) => (
                      <button
                        key={sw.hex}
                        type="button"
                        title={sw.label}
                        aria-label={`Recolor to ${sw.label}`}
                        onClick={() =>
                          updateShape(
                            nearbyKeyframe.id,
                            selectedCanvasShape.id,
                            { color: sw.hex },
                          )
                        }
                        style={{ backgroundColor: sw.hex }}
                        className={cn(
                          "w-5 h-5 rounded-sm border cursor-pointer transition-transform",
                          selectedCanvasShape.color.toLowerCase() === sw.hex
                            ? "border-white scale-110 ring-1 ring-white"
                            : "border-black/60 opacity-75 hover:opacity-100",
                        )}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label="Custom shape color"
                      value={selectedCanvasShape.color}
                      onChange={(e) =>
                        updateShape(nearbyKeyframe.id, selectedCanvasShape.id, {
                          color: e.target.value,
                        })
                      }
                      className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer text-base"
                    />
                  </div>

                  {/* Quick Flip L <-> R for Lasers */}
                  {selectedCanvasShape.type === "laser" && (
                    <button
                      type="button"
                      onClick={handleFlipSelectedLaser}
                      title="Flip Yellow (Left) ↔ Red (Right) & caption (Key X)"
                      className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-700 bg-zinc-900 hover:border-amber-400/50 hover:text-amber-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <ArrowLeftRight size={12} /> Flip L/R
                    </button>
                  )}

                  {/* Stroke Width Stepper */}
                  <div className="flex items-center gap-1 text-xs font-mono">
                    <span className="text-zinc-400">W</span>
                    <button
                      type="button"
                      aria-label="Decrease stroke width"
                      onClick={() =>
                        updateShape(nearbyKeyframe.id, selectedCanvasShape.id, {
                          strokeScale: Math.max(
                            1,
                            selectedCanvasShape.strokeScale - 1,
                          ),
                        })
                      }
                      className="w-6 h-6 rounded border border-zinc-700 hover:bg-zinc-800 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="w-4 text-center tabular-nums">
                      {selectedCanvasShape.strokeScale}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase stroke width"
                      onClick={() =>
                        updateShape(nearbyKeyframe.id, selectedCanvasShape.id, {
                          strokeScale: Math.min(
                            10,
                            selectedCanvasShape.strokeScale + 1,
                          ),
                        })
                      }
                      className="w-6 h-6 rounded border border-zinc-700 hover:bg-zinc-800 cursor-pointer"
                    >
                      +
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => startEraser(nearbyKeyframe.id)}
                    title="Erase parts of this line behind a runner's body (Key E)"
                    className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-zinc-700 bg-zinc-900 hover:border-amber-400/50 hover:text-amber-300 text-xs font-semibold cursor-pointer"
                  >
                    <Eraser size={12} /> Mask
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      deleteShape(nearbyKeyframe.id, selectedCanvasShape.id)
                    }
                    title="Delete selected shape (Delete / Backspace)"
                    className="inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border border-red-500/35 text-red-400 hover:bg-red-500/10 text-xs font-semibold cursor-pointer"
                  >
                    <Trash2 size={12} /> Delete
                  </button>

                  <button
                    type="button"
                    aria-label="Deselect shape"
                    onClick={() => setSelectedShapeId(null)}
                    className="p-1.5 min-h-[32px] rounded-md border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    <X size={13} />
                  </button>
                </div>
              ) : (
                <div className="text-xs text-zinc-400 truncate min-w-0 flex-1">
                  {nearbyKeyframe ? (
                    <span>
                      <strong className="text-zinc-200">
                        {nearbyKeyframe.label}
                      </strong>{" "}
                      · Dbl-click edge to add corner ·{" "}
                      <span className="text-zinc-300 font-mono">X</span> flip L/R
                      · <span className="text-zinc-300 font-mono">,/.</span> slip
                      1F · <span className="text-zinc-300 font-mono">P</span>{" "}
                      preview
                    </span>
                  ) : (
                    <span>
                      <span className="text-zinc-300 font-mono">1–6</span> draw ·{" "}
                      <span className="text-zinc-300 font-mono">I/O</span> trim ·{" "}
                      <span className="text-zinc-300 font-mono">J/K/L</span>{" "}
                      scrub ·{" "}
                      <span className="text-zinc-300 font-mono">Shift</span> snap
                      45°
                    </span>
                  )}
                </div>
              )}

              {/* Right Docked Loupe + Pan + Zoom Controls */}
              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                {zoom === 1 && (
                  <button
                    type="button"
                    onClick={() => setLoupeEnabled((v) => !v)}
                    title="3× precision corner loupe while drawing or dragging corners (Key G)"
                    className={cn(
                      "inline-flex items-center gap-1 px-2 min-h-[32px] rounded-md border text-xs font-semibold cursor-pointer whitespace-nowrap",
                      loupeEnabled
                        ? "border-sky-400/45 bg-sky-400/15 text-sky-200"
                        : "border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600",
                    )}
                  >
                    <ScanSearch size={13} />
                    <span className="hidden sm:inline">Loupe</span>
                  </button>
                )}
                {zoom > 1 && (
                  <button
                    type="button"
                    onClick={() => setPanMode((v) => !v)}
                    title="Pan zoomed video (or hold Alt + Drag)"
                    className={cn(
                      "inline-flex items-center gap-1 px-2.5 min-h-[32px] rounded-md border text-xs font-semibold cursor-pointer",
                      panMode
                        ? "bg-white text-zinc-950 border-white"
                        : "border-zinc-800 text-zinc-300 hover:border-zinc-600",
                    )}
                  >
                    <Hand size={13} />
                    <span className="hidden sm:inline">Pan</span>
                  </button>
                )}
                <div className="flex items-center rounded-md border border-zinc-800 overflow-hidden text-white">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    disabled={zoom === 1}
                    onClick={() => stepZoom(-1)}
                    title="Zoom out (-)"
                    className="px-2 min-h-[32px] hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomOut size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => changeZoom(1)}
                    className="px-2 min-h-[32px] text-xs font-mono tabular-nums hover:bg-white/10 cursor-pointer"
                    title="Fit full video to screen (0)"
                  >
                    {zoom === 1 ? "FIT" : `${zoom}x`}
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    disabled={zoom === 4}
                    onClick={() => stepZoom(1)}
                    title="Zoom in (+ or Ctrl+Scroll)"
                    className="px-2 min-h-[32px] hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomIn size={13} />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Transport Bar with Trim Range & Draggable Checkpoint Markers */}
          {videoSrc && (
            <div className="bg-zinc-950 border-t border-zinc-800 px-3 sm:px-4 py-2.5 shrink-0 flex flex-col gap-2.5 text-white">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePlayPause}
                  aria-label={isPlaying ? "Pause video" : "Play video"}
                  className="w-11 h-11 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause size={20} />
                  ) : (
                    <Play size={20} className="ml-0.5" />
                  )}
                </button>

                <div className="flex-1 flex flex-col gap-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-zinc-300">
                    <span className="inline-flex items-center gap-2 min-w-0 truncate">
                      <span>
                        {formatAnnotatorTimer(currentTime)}s · F
                        {Math.round(currentTime * fps)}
                      </span>
                      {sourceWidth > 0 && (
                        <span className="hidden sm:inline text-zinc-400">
                          · {sourceResTag} · {fps}fps
                        </span>
                      )}
                      {isTrimmed && (
                        <span className="hidden md:inline text-emerald-400">
                          · Trim {resolvedTrim.startSec.toFixed(2)}–
                          {resolvedTrim.endSec.toFixed(2)}s
                        </span>
                      )}
                    </span>
                    <span className="text-zinc-400 shrink-0">
                      Src {formatAnnotatorTimer(duration)}s · Out{" "}
                      {formatAnnotatorTimer(qa.outputDurationSec)}s
                    </span>
                  </div>

                  {/* Interactive Timeline Track */}
                  <div
                    ref={scrubberTrackRef}
                    onPointerMove={(e) => {
                      const res = clientXToTimelineSec(e.clientX);
                      setScrubberHoverTime(res);
                    }}
                    onPointerLeave={() => setScrubberHoverTime(null)}
                    className="relative flex items-center h-7 select-none"
                  >
                    {/* Hover timecode tooltip */}
                    {scrubberHoverTime && (
                      <div
                        style={{ left: `${scrubberHoverTime.pct}%` }}
                        className="pointer-events-none absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-[11px] font-mono tabular-nums text-zinc-200 whitespace-nowrap z-30"
                      >
                        {formatAnnotatorTimer(scrubberHoverTime.time)}s · F
                        {Math.round(scrubberHoverTime.time * fps)}
                      </div>
                    )}

                    {/* Active Trim Window Highlight */}
                    {duration > 0 && isTrimmed && (
                      <div
                        style={{
                          left: `${trimInPct}%`,
                          width: `${Math.max(0, trimOutPct - trimInPct)}%`,
                        }}
                        className="pointer-events-none absolute bottom-1.5 h-1.5 bg-emerald-500/50 rounded-full z-[1]"
                      />
                    )}

                    {/* Draggable Trim In & Out Brackets */}
                    {duration > 0 && isTrimmed && (
                      <>
                        <button
                          type="button"
                          title={`Trim In (${resolvedTrim.startSec.toFixed(2)}s) — drag to adjust`}
                          aria-label="Drag trim start"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            pushHistory();
                            draggingTrimHandleRef.current = "in";
                          }}
                          style={{ left: `${trimInPct}%` }}
                          className="absolute bottom-0.5 -translate-x-1/2 w-2 h-4 rounded-sm bg-emerald-400 border border-black z-20 cursor-ew-resize"
                        />
                        <button
                          type="button"
                          title={`Trim Out (${resolvedTrim.endSec.toFixed(2)}s) — drag to adjust`}
                          aria-label="Drag trim end"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            pushHistory();
                            draggingTrimHandleRef.current = "out";
                          }}
                          style={{ left: `${trimOutPct}%` }}
                          className="absolute bottom-0.5 -translate-x-1/2 w-2 h-4 rounded-sm bg-emerald-400 border border-black z-20 cursor-ew-resize"
                        />
                      </>
                    )}

                    {/* Draggable Checkpoint Markers */}
                    {duration > 0 &&
                      keyframes.map((kf) => {
                        const pct = Math.max(
                          0,
                          Math.min(100, (kf.time / duration) * 100),
                        );
                        const accent = getKeyframeAccentColor(kf);
                        const isSel = selectedKeyframeId === kf.id;
                        return (
                          <button
                            key={kf.id}
                            type="button"
                            title={`${kf.label} (${kf.time.toFixed(2)}s) — click to jump, drag to re-time`}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              pushHistory();
                              setSelectedKeyframeId(kf.id);
                              seekToTime(kf.time, true);
                              draggingMarkerKfIdRef.current = kf.id;
                            }}
                            style={{
                              left: `${pct}%`,
                              backgroundColor: accent,
                            }}
                            className={cn(
                              "absolute top-0 -translate-x-1/2 w-2.5 h-2.5 rounded-sm z-20 border border-black transition-transform hover:scale-125 cursor-ew-resize",
                              isSel && "ring-2 ring-white scale-125",
                            )}
                          />
                        );
                      })}

                    <input
                      type="range"
                      aria-label="Video timeline scrubber"
                      min={0}
                      max={duration || 0}
                      step={Number((1 / fps).toFixed(4))}
                      value={currentTime}
                      onChange={(e) =>
                        seekToTime(parseFloat(e.target.value), true)
                      }
                      className="w-full mt-2.5 h-1.5 cursor-pointer appearance-none bg-zinc-700 rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full relative z-10"
                    />
                  </div>
                </div>
              </div>

              {/* Frame Step, Trim, Prev/Next CP Jump, Context Preview, Speed, Mute & FPS */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => stepFrames(-10)}
                    title="Back 10 frames (Shift+Left)"
                    className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <ChevronsLeft size={13} /> 10F
                  </button>
                  <button
                    type="button"
                    onClick={() => stepFrames(-1)}
                    title="Back 1 frame (Left Arrow)"
                    className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <ChevronLeft size={13} /> 1F
                  </button>
                  <button
                    type="button"
                    onClick={() => stepFrames(1)}
                    title="Forward 1 frame (Right Arrow)"
                    className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    1F <ChevronRight size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepFrames(10)}
                    title="Forward 10 frames (Shift+Right)"
                    className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    10F <ChevronsRight size={13} />
                  </button>

                  {/* In / Out / Auto-Trim Controls */}
                  <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-zinc-800">
                    <button
                      type="button"
                      onClick={handleSetTrimIn}
                      title="Set clip start In point at playhead (Key I)"
                      className={cn(
                        "px-2 min-h-[34px] rounded-md border text-xs font-mono cursor-pointer whitespace-nowrap",
                        resolvedTrim.startSec > 0.05
                          ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 font-bold"
                          : "border-zinc-800 text-zinc-300 hover:border-zinc-600",
                      )}
                    >
                      In
                    </button>
                    <button
                      type="button"
                      onClick={handleSetTrimOut}
                      title="Set clip end Out point at playhead (Key O)"
                      className={cn(
                        "px-2 min-h-[34px] rounded-md border text-xs font-mono cursor-pointer whitespace-nowrap",
                        duration > 0 && resolvedTrim.endSec < duration - 0.05
                          ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 font-bold"
                          : "border-zinc-800 text-zinc-300 hover:border-zinc-600",
                      )}
                    >
                      Out
                    </button>
                    {keyframes.length > 0 && (
                      <button
                        type="button"
                        onClick={handleAutoTrim}
                        title="Auto-trim clip to 1.00s before first checkpoint and 1.00s after last checkpoint"
                        className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-emerald-500/50 hover:text-emerald-300 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Scissors size={12} />
                        <span className="hidden xl:inline">Auto-Trim</span>
                      </button>
                    )}
                    {isTrimmed && (
                      <button
                        type="button"
                        onClick={handleResetTrim}
                        title="Reset clip trim to full duration"
                        className="px-1.5 min-h-[34px] rounded-md border border-zinc-800 text-zinc-400 hover:text-white text-xs cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  {keyframes.length > 0 && (
                    <div className="flex items-center gap-1 ml-1 pl-1.5 border-l border-zinc-800">
                      <button
                        type="button"
                        onClick={() => jumpRelativeKeyframe(-1)}
                        title="Previous freeze frame ([)"
                        aria-label="Previous freeze frame"
                        className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-1 cursor-pointer"
                      >
                        <SkipBack size={12} />
                        <span className="hidden sm:inline">Prev</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpRelativeKeyframe(1)}
                        title="Next freeze frame (])"
                        aria-label="Next freeze frame"
                        className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-mono inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span className="hidden sm:inline">Next</span>
                        <SkipForward size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={handlePreviewCheckpointContext}
                        title="Play from 1.00s before selected checkpoint (Key P or Shift+Space)"
                        className="px-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Play size={11} />
                        <span className="hidden xl:inline">Check</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    aria-label={isMuted ? "Unmute preview" : "Mute preview"}
                    className="p-2 min-h-[34px] min-w-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 inline-flex items-center justify-center cursor-pointer"
                    title={isMuted ? "Unmute preview" : "Mute preview"}
                  >
                    {isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  </button>

                  <div className="flex rounded-md border border-zinc-800 overflow-hidden text-xs font-mono">
                    {([0.5, 1] as const).map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => setPlaybackRate(spd)}
                        className={cn(
                          "px-2 min-h-[34px] transition-colors cursor-pointer",
                          playbackRate === spd
                            ? "bg-white text-zinc-950 font-bold"
                            : "text-zinc-400 hover:text-white",
                        )}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>

                  <div className="flex rounded-md border border-zinc-800 overflow-hidden text-xs font-mono">
                    {([24, 30, 60] as const).map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setFps(rate)}
                        className={cn(
                          "px-2 min-h-[34px] transition-colors cursor-pointer",
                          fps === rate
                            ? "bg-white text-zinc-950 font-bold"
                            : "text-zinc-400 hover:text-white",
                        )}
                      >
                        {rate}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Sidebar: Drawing Tools + Freeze Frames List + Pre-Flight QA */}
        <div
          className={cn(
            "w-full lg:w-[400px] xl:w-[420px] shrink-0 flex flex-col min-h-0 border-t lg:border-t-0",
            panelCls,
          )}
        >
          {/* Tool Palette */}
          <div
            className={cn(
              "p-4 flex flex-col gap-3 shrink-0 border-b",
              isDark ? "border-zinc-800" : "border-zinc-200",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold tracking-wide">
                Draw Checkpoint
              </h2>
              <span
                className={cn("text-xs font-mono tabular-nums", subtleTextCls)}
              >
                {nearbyKeyframe
                  ? `Adding to ${nearbyKeyframe.label} (${nearbyKeyframe.time.toFixed(2)}s)`
                  : `New frame at ${currentTime.toFixed(2)}s`}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {TOOL_ORDER.map((toolId) => {
                const preset = TOOL_PRESETS[toolId];
                const isActive =
                  drawingState.active && drawingState.toolId === toolId;
                return (
                  <button
                    key={toolId}
                    type="button"
                    disabled={!videoSrc}
                    onClick={() => startTool(toolId)}
                    title={`${preset.fullLabel} (Key ${preset.hotkey})`}
                    className={cn(
                      "px-2 min-h-[42px] rounded-lg border text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-40 cursor-pointer relative",
                      isActive
                        ? isDark
                          ? "bg-zinc-800 border-white text-white"
                          : "bg-zinc-900 border-zinc-900 text-white"
                        : isDark
                          ? "bg-zinc-900/70 border-zinc-800 text-zinc-200 hover:border-zinc-600"
                          : "bg-zinc-50 border-zinc-200 text-zinc-800 hover:border-zinc-400",
                    )}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0 border border-black/30"
                      style={{ backgroundColor: preset.color }}
                    />
                    <span>{preset.shortLabel}</span>
                    <span className="hidden xl:inline text-[10px] font-mono opacity-40">
                      {preset.hotkey}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Non-destructive Occlusion Eraser Trigger */}
            <button
              type="button"
              disabled={
                !videoSrc ||
                !nearbyKeyframe ||
                nearbyKeyframe.shapes.length === 0
              }
              onClick={() => {
                if (eraserActive) {
                  setEraserActive(false);
                  setDraftMaskPolyPoints([]);
                } else {
                  startEraser();
                }
              }}
              title="Mask behind an athlete's body with Brush or Polygon cutout. Hold Alt to restore. (Key E)"
              className={cn(
                "w-full px-3 min-h-[38px] rounded-lg border text-xs font-semibold transition-colors flex items-center justify-between gap-2 disabled:opacity-40 cursor-pointer",
                eraserActive
                  ? "bg-amber-400 text-zinc-950 border-amber-300 font-bold"
                  : isDark
                    ? "bg-zinc-900/70 border-zinc-800 text-zinc-200 hover:border-zinc-600"
                    : "bg-zinc-50 border-zinc-200 text-zinc-800 hover:border-zinc-400",
              )}
            >
              <span className="inline-flex items-center gap-2">
                <Eraser size={14} />
                <span>
                  {eraserActive
                    ? "Masking Behind Body (Click Done or Esc)"
                    : "Mask Behind Body (Brush / Poly)"}
                </span>
              </span>
              <span className="text-[11px] font-mono opacity-60">E</span>
            </button>

            {drawingState.active ? (
              <p className={cn("text-xs leading-snug", subtleTextCls)}>
                {activeToolPreset.hint}
              </p>
            ) : eraserActive ? (
              <p className={cn("text-xs leading-snug", subtleTextCls)}>
                Brush or switch to Poly cutout (M) for sharp wall/limb edges.
                Scroll wheel resizes brush. Hold Alt to restore erased pixels.
              </p>
            ) : (
              <div className="flex flex-col gap-2 pt-0.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs">
                    <span className={subtleTextCls}>Stroke</span>
                    <input
                      type="range"
                      min={2}
                      max={8}
                      value={drawingState.strokeScale}
                      onChange={(e) =>
                        setDrawingState((prev) => ({
                          ...prev,
                          strokeScale: parseInt(e.target.value, 10),
                        }))
                      }
                      className="w-16 accent-emerald-500 text-base"
                    />
                    <span className="font-mono tabular-nums w-3">
                      {drawingState.strokeScale}
                    </span>
                  </label>

                  <select
                    aria-label="Default freeze duration"
                    value={defaultFreezeDuration}
                    onChange={(e) =>
                      applyDefaultFreezeToAll(parseFloat(e.target.value))
                    }
                    className={cn(
                      "min-h-[34px] px-2 rounded-md border text-base font-mono cursor-pointer",
                      isDark
                        ? "bg-zinc-900 border-zinc-800 text-zinc-200"
                        : "bg-white border-zinc-300 text-zinc-800",
                    )}
                    title="Set freeze duration for all checkpoints (default 0.66s)"
                  >
                    <option value={0.5}>0.50s</option>
                    <option value={0.66}>0.66s</option>
                    <option value={0.85}>0.85s</option>
                    <option value={1.0}>1.00s</option>
                    <option value={1.25}>1.25s</option>
                    <option value={1.5}>1.50s</option>
                  </select>
                </div>

                {/* Compact Studio Overlay & Automation Toggles */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowHudOverlay((v) => !v)}
                    title="Show checkpoint HUD banner & progress rail"
                    className={cn(
                      "inline-flex items-center gap-1 px-2 min-h-[30px] rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap",
                      showHudOverlay
                        ? isDark
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-emerald-600/30 bg-emerald-50 text-emerald-800"
                        : isDark
                          ? "border-zinc-800 text-zinc-400"
                          : "border-zinc-200 text-zinc-500",
                    )}
                  >
                    {showHudOverlay ? <Eye size={12} /> : <EyeOff size={12} />}
                    <span>HUD</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowLiveTimer((v) => !v)}
                    title="Burn in live running split clock from START to STOP"
                    className={cn(
                      "inline-flex items-center gap-1 px-2 min-h-[30px] rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap",
                      showLiveTimer
                        ? isDark
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-emerald-600/30 bg-emerald-50 text-emerald-800"
                        : isDark
                          ? "border-zinc-800 text-zinc-400"
                          : "border-zinc-200 text-zinc-500",
                    )}
                  >
                    <Timer size={12} />
                    <span>Clock</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAutoCaptions((v) => !v)}
                    title="Auto-fill PASS LEFT / PASS RIGHT / INITIAL TOUCH / STOP CLOCK from tool choice"
                    className={cn(
                      "inline-flex items-center gap-1 px-2 min-h-[30px] rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap",
                      autoCaptions
                        ? isDark
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-emerald-600/30 bg-emerald-50 text-emerald-800"
                        : isDark
                          ? "border-zinc-800 text-zinc-400"
                          : "border-zinc-200 text-zinc-500",
                    )}
                  >
                    <Sparkles size={12} />
                    <span>Auto-Caption</span>
                  </button>

                  {isPortraitVideo && (
                    <button
                      type="button"
                      onClick={() => setVerticalSafeHud((v) => !v)}
                      title="Lift HUD into 9:16 Reels / TikTok / Shorts safe zone"
                      className={cn(
                        "inline-flex items-center gap-1 px-2 min-h-[30px] rounded-md border text-xs font-medium cursor-pointer whitespace-nowrap",
                        verticalSafeHud
                          ? isDark
                            ? "border-sky-500/40 bg-sky-500/10 text-sky-300"
                            : "border-sky-600/30 bg-sky-50 text-sky-800"
                          : isDark
                            ? "border-zinc-800 text-zinc-400"
                            : "border-zinc-200 text-zinc-500",
                      )}
                    >
                      <span>9:16 Safe</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Freeze Frames List with Visual Thumbnails */}
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div
              className={cn(
                "px-4 py-2.5 border-b flex items-center justify-between shrink-0",
                isDark ? "border-zinc-800" : "border-zinc-200",
              )}
            >
              <span className="text-xs font-bold">
                Freeze Frames ({keyframes.length})
              </span>
              {keyframes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (!confirmClearAll) {
                      setConfirmClearAll(true);
                      return;
                    }
                    pushHistory();
                    setKeyframes([]);
                    setSelectedKeyframeId(null);
                    setEditingShapeColor(null);
                    setThumbnails({});
                    setConfirmClearAll(false);
                    handleDismissDraft();
                    showToast("Cleared all freeze frames (Cmd+Z to undo).");
                  }}
                  className={cn(
                    "inline-flex items-center gap-1 text-xs cursor-pointer font-medium",
                    confirmClearAll
                      ? "text-red-400 font-bold"
                      : cn(subtleTextCls, "hover:text-red-400"),
                  )}
                >
                  <RotateCcw size={12} />{" "}
                  {confirmClearAll ? "Confirm Clear?" : "Clear All"}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/40">
              {keyframes.length === 0 ? (
                <div className={cn("p-6 text-center space-y-2", subtleTextCls)}>
                  <p className="text-xs font-semibold">No freeze frames yet</p>
                  <p className="text-xs leading-relaxed">
                    Yellow laser = pass on your left. Red laser = pass on your
                    right. Press 1–6 to draw (drag or 2-click lasers), press I/O
                    to trim head/tail, and press E to mask behind the athlete.
                  </p>
                </div>
              ) : (
                keyframes.map((kf) => {
                  const accent = getKeyframeAccentColor(kf);
                  const isSelected = selectedKeyframeId === kf.id;
                  const isAtPlayhead = Math.abs(currentTime - kf.time) <= 0.05;
                  const isExpanded = isSelected || isAtPlayhead;
                  const thumbUrl = thumbnails[kf.id];
                  const activeColorShape =
                    editingShapeColor?.keyframeId === kf.id
                      ? kf.shapes.find(
                          (s) => s.id === editingShapeColor.shapeId,
                        )
                      : undefined;

                  if (!isExpanded) {
                    const summaryText =
                      kf.note.trim() ||
                      (kf.shapes.length === 1
                        ? getShapeDisplayName(kf.shapes[0])
                        : `${kf.shapes.length} shapes`);
                    return (
                      <div
                        key={kf.id}
                        onClick={() => {
                          setSelectedKeyframeId(kf.id);
                          seekToTime(kf.time, true);
                        }}
                        className={cn(
                          "px-3.5 py-2 flex items-center gap-2.5 transition-colors cursor-pointer",
                          isDark
                            ? "hover:bg-zinc-900/50"
                            : "hover:bg-zinc-50",
                        )}
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={kf.label}
                            className="w-11 h-7 rounded object-cover border border-white/10 shrink-0 bg-black"
                          />
                        ) : (
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: accent }}
                          />
                        )}
                        <span className="text-xs font-bold uppercase tracking-wide shrink-0">
                          {kf.label}
                        </span>
                        <span
                          className={cn(
                            "text-xs truncate min-w-0 flex-1",
                            subtleTextCls,
                          )}
                        >
                          {summaryText}
                        </span>
                        {(kf.masks?.length ?? 0) > 0 && (
                          <span
                            title={`${kf.masks?.length} occlusion mask(s)`}
                            className="inline-flex items-center text-amber-400 shrink-0"
                          >
                            <Eraser size={11} />
                          </span>
                        )}
                        <span
                          className={cn(
                            "text-xs font-mono tabular-nums shrink-0",
                            subtleTextCls,
                          )}
                        >
                          {kf.time.toFixed(2)}s
                        </span>
                        <button
                          type="button"
                          title="Delete freeze frame"
                          aria-label="Delete freeze frame"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteKeyframe(kf.id);
                          }}
                          className="p-1 rounded text-zinc-500 hover:text-red-400 hover:bg-red-500/10 cursor-pointer shrink-0"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={kf.id}
                      onClick={() => {
                        setSelectedKeyframeId(kf.id);
                        seekToTime(kf.time, true);
                      }}
                      className={cn(
                        "p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer",
                        isDark ? "bg-zinc-900/90" : "bg-zinc-100/90",
                      )}
                    >
                      {/* Row 1: Thumb + Badge + Label + Quick Actions */}
                      <div className="flex items-center gap-2">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={kf.label}
                            className="w-12 h-8 rounded object-cover border border-white/15 shrink-0 bg-black"
                          />
                        ) : (
                          <span
                            className="w-3 h-3 rounded-sm shrink-0"
                            style={{ backgroundColor: accent }}
                          />
                        )}
                        <input
                          type="text"
                          value={kf.label}
                          maxLength={20}
                          aria-label="Checkpoint badge label"
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            updateKeyframe(kf.id, { label: e.target.value })
                          }
                          className={cn(
                            "w-28 px-2 py-1 rounded border text-base font-bold uppercase tracking-wide outline-none",
                            isDark
                              ? "bg-zinc-950 border-zinc-800 text-white focus:border-zinc-500"
                              : "bg-white border-zinc-300 text-zinc-900 focus:border-zinc-600",
                          )}
                        />
                        <span
                          className={cn(
                            "text-xs font-mono tabular-nums ml-auto",
                            subtleTextCls,
                          )}
                        >
                          {kf.time.toFixed(2)}s
                        </span>

                        <button
                          type="button"
                          title="Export this frame as PNG"
                          aria-label="Export frame PNG"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleExportSingleStill(kf);
                          }}
                          className={cn(
                            "p-1.5 rounded hover:bg-current/10 cursor-pointer",
                            subtleTextCls,
                          )}
                        >
                          <ImageIcon size={14} />
                        </button>
                        <button
                          type="button"
                          title="Delete freeze frame"
                          aria-label="Delete freeze frame"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteKeyframe(kf.id);
                          }}
                          className="p-1.5 rounded text-red-500/75 hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>

                      {/* Row 2: Rule Caption Input + Quick-Fill Chips */}
                      <div
                        className="flex flex-col gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          value={kf.note}
                          maxLength={60}
                          placeholder="Optional caption (e.g. PASS LEFT, OVER)"
                          aria-label="Checkpoint rule caption"
                          onChange={(e) =>
                            updateKeyframe(kf.id, { note: e.target.value })
                          }
                          className={cn(
                            "w-full px-2.5 py-1.5 rounded border text-base outline-none",
                            isDark
                              ? "bg-zinc-950 border-zinc-800 text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-500"
                              : "bg-white border-zinc-300 text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-600",
                          )}
                        />
                        <div className="flex flex-wrap gap-1">
                          {QUICK_RULE_CAPTIONS.map((cap) => (
                            <button
                              key={cap}
                              type="button"
                              onClick={() => {
                                pushHistory();
                                updateKeyframe(kf.id, {
                                  note: kf.note === cap ? "" : cap,
                                });
                              }}
                              className={cn(
                                "px-2 py-0.5 rounded border text-[11px] font-medium transition-colors cursor-pointer",
                                kf.note.toUpperCase() === cap
                                  ? "bg-white text-zinc-950 border-white font-bold"
                                  : isDark
                                    ? "border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600"
                                    : "border-zinc-300 text-zinc-600 hover:text-zinc-900",
                              )}
                            >
                              {cap}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Row 3: Timing (±1F Slip & Playhead) + Freeze Duration */}
                      <div
                        className="grid grid-cols-2 gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className={subtleTextCls}>Frame (s)</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => slipKeyframeFrames(kf.id, -1)}
                                title="Slip freeze frame earlier by 1 frame (,)"
                                className="px-1.5 py-0.5 rounded border border-zinc-700 hover:border-zinc-500 text-[11px] font-mono cursor-pointer"
                              >
                                -1F
                              </button>
                              <button
                                type="button"
                                onClick={() => slipKeyframeFrames(kf.id, 1)}
                                title="Slip freeze frame later by 1 frame (.)"
                                className="px-1.5 py-0.5 rounded border border-zinc-700 hover:border-zinc-500 text-[11px] font-mono cursor-pointer"
                              >
                                +1F
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  pushHistory();
                                  updateKeyframe(
                                    kf.id,
                                    { time: Number(currentTime.toFixed(4)) },
                                    true,
                                  );
                                }}
                                title="Move freeze frame to current playhead"
                                className="inline-flex items-center text-orange-400 hover:text-orange-300 cursor-pointer p-0.5"
                              >
                                <Crosshair size={12} />
                              </button>
                            </div>
                          </div>
                          <ASRDecimalInput
                            ariaLabel="Keyframe time in seconds"
                            value={kf.time}
                            min={0}
                            max={duration || undefined}
                            onChange={(val) =>
                              updateKeyframe(kf.id, { time: val }, true)
                            }
                            className={cn(
                              "w-full px-2 py-1 rounded border outline-none",
                              isDark
                                ? "bg-zinc-950 border-zinc-800 text-zinc-100 focus:border-zinc-500"
                                : "bg-white border-zinc-300 text-zinc-900 focus:border-zinc-600",
                            )}
                          />
                        </div>

                        <div className="flex flex-col gap-1">
                          <span className={cn("text-xs", subtleTextCls)}>
                            Freeze (s)
                          </span>
                          <ASRDecimalInput
                            ariaLabel="Freeze duration in seconds"
                            value={kf.freezeDuration}
                            min={0}
                            max={10}
                            onChange={(val) =>
                              updateKeyframe(kf.id, { freezeDuration: val })
                            }
                            className={cn(
                              "w-full px-2 py-1 rounded border outline-none",
                              isDark
                                ? "bg-zinc-950 border-zinc-800 text-zinc-100 focus:border-zinc-500"
                                : "bg-white border-zinc-300 text-zinc-900 focus:border-zinc-600",
                            )}
                          />
                        </div>
                      </div>

                      {/* Row 4: Shapes attached to this freeze frame */}
                      <div
                        className="flex flex-col gap-2 pt-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {kf.shapes.map((sh) => {
                            const isColorOpen =
                              editingShapeColor?.keyframeId === kf.id &&
                              editingShapeColor?.shapeId === sh.id;
                            const isCanvasSelected = selectedShapeId === sh.id;
                            return (
                              <div
                                key={sh.id}
                                className={cn(
                                  "inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs transition-colors",
                                  isColorOpen || isCanvasSelected
                                    ? isDark
                                      ? "bg-zinc-800 border-white text-white"
                                      : "bg-zinc-200 border-zinc-900 text-zinc-900"
                                    : isDark
                                      ? "bg-zinc-950 border-zinc-800 text-zinc-300"
                                      : "bg-white border-zinc-200 text-zinc-700",
                                )}
                              >
                                <button
                                  type="button"
                                  title="Change shape color"
                                  aria-label={`Change color of ${getShapeDisplayName(sh)}`}
                                  onClick={() =>
                                    setEditingShapeColor(
                                      isColorOpen
                                        ? null
                                        : { keyframeId: kf.id, shapeId: sh.id },
                                    )
                                  }
                                  className="inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <span
                                    className="w-3.5 h-3.5 rounded-sm shrink-0 border border-black/40"
                                    style={{ backgroundColor: sh.color }}
                                  />
                                  <span>{getShapeDisplayName(sh)}</span>
                                  <Palette size={11} className="opacity-50" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Remove ${getShapeDisplayName(sh)}`}
                                  onClick={() => deleteShape(kf.id, sh.id)}
                                  className="text-zinc-500 hover:text-red-400 cursor-pointer ml-0.5"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            );
                          })}

                          {(kf.masks?.length ?? 0) > 0 && (
                            <div
                              className={cn(
                                "inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs",
                                isDark
                                  ? "bg-amber-500/10 border-amber-500/30 text-amber-300"
                                  : "bg-amber-50 border-amber-300 text-amber-900",
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => startEraser(kf.id)}
                                className="inline-flex items-center gap-1 cursor-pointer"
                                title="Continue masking on this frame"
                              >
                                <Eraser size={11} />
                                <span>Mask ({kf.masks?.length})</span>
                              </button>
                              <button
                                type="button"
                                aria-label="Clear all occlusion masks on this frame"
                                onClick={() => clearKeyframeMasks(kf.id)}
                                className="opacity-70 hover:opacity-100 hover:text-red-400 cursor-pointer"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setAddingShapeForKfId(
                                addingShapeForKfId === kf.id ? null : kf.id,
                              )
                            }
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed text-xs transition-colors cursor-pointer",
                              isDark
                                ? "border-zinc-700 text-zinc-400 hover:text-white hover:border-zinc-500"
                                : "border-zinc-300 text-zinc-600 hover:text-zinc-900 hover:border-zinc-500",
                            )}
                            title="Add another shape to this same freeze frame"
                          >
                            <Plus size={12} /> Add
                          </button>

                          {kf.shapes.length > 0 && (
                            <button
                              type="button"
                              onClick={() => startEraser(kf.id)}
                              className={cn(
                                "inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed text-xs transition-colors cursor-pointer",
                                isDark
                                  ? "border-zinc-700 text-zinc-400 hover:text-amber-300 hover:border-amber-500/40"
                                  : "border-zinc-300 text-zinc-600 hover:text-amber-800 hover:border-amber-400",
                              )}
                              title="Mask behind athlete with Brush or Polygon cutout (Key E)"
                            >
                              <Eraser size={11} /> Mask
                            </button>
                          )}
                        </div>

                        {/* Inline Recolor + Stroke Bar */}
                        {activeColorShape && (
                          <div
                            className={cn(
                              "flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg border",
                              isDark
                                ? "bg-zinc-950 border-zinc-700"
                                : "bg-white border-zinc-300",
                            )}
                          >
                            <div className="flex items-center gap-1.5">
                              {COLOR_SWATCHES.map((sw) => (
                                <button
                                  key={sw.hex}
                                  type="button"
                                  title={sw.label}
                                  aria-label={`Set color to ${sw.label}`}
                                  onClick={() =>
                                    updateShape(kf.id, activeColorShape.id, {
                                      color: sw.hex,
                                    })
                                  }
                                  style={{ backgroundColor: sw.hex }}
                                  className={cn(
                                    "w-6 h-6 rounded-sm border cursor-pointer transition-transform",
                                    activeColorShape.color.toLowerCase() ===
                                      sw.hex
                                      ? "border-white scale-110 ring-2 ring-orange-500"
                                      : "border-black/40 opacity-85 hover:opacity-100",
                                  )}
                                />
                              ))}
                              <input
                                type="color"
                                aria-label="Pick custom shape color"
                                value={activeColorShape.color}
                                onChange={(e) =>
                                  updateShape(kf.id, activeColorShape.id, {
                                    color: e.target.value,
                                  })
                                }
                                className="w-7 h-7 p-0 border-0 bg-transparent cursor-pointer text-base"
                              />
                            </div>
                            <div className="flex items-center gap-1.5 text-xs font-mono">
                              <span className={subtleTextCls}>W:</span>
                              <button
                                type="button"
                                aria-label="Decrease stroke width"
                                onClick={() =>
                                  updateShape(kf.id, activeColorShape.id, {
                                    strokeScale: Math.max(
                                      1,
                                      activeColorShape.strokeScale - 1,
                                    ),
                                  })
                                }
                                className="w-6 h-6 rounded border border-current/20 hover:bg-current/10 cursor-pointer"
                              >
                                -
                              </button>
                              <span className="w-4 text-center tabular-nums">
                                {activeColorShape.strokeScale}
                              </span>
                              <button
                                type="button"
                                aria-label="Increase stroke width"
                                onClick={() =>
                                  updateShape(kf.id, activeColorShape.id, {
                                    strokeScale: Math.min(
                                      10,
                                      activeColorShape.strokeScale + 1,
                                    ),
                                  })
                                }
                                className="w-6 h-6 rounded border border-current/20 hover:bg-current/10 cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Quick Add-to-Same-Frame Tool Picker */}
                        {addingShapeForKfId === kf.id && (
                          <div
                            className={cn(
                              "flex flex-wrap gap-1.5 p-2 rounded-lg border",
                              isDark
                                ? "bg-zinc-950 border-zinc-700"
                                : "bg-white border-zinc-300",
                            )}
                          >
                            {TOOL_ORDER.map((tid) => {
                              const p = TOOL_PRESETS[tid];
                              return (
                                <button
                                  key={tid}
                                  type="button"
                                  onClick={() => startTool(tid, kf.id)}
                                  className={cn(
                                    "inline-flex items-center gap-1 px-2 py-1 rounded border text-xs font-medium cursor-pointer",
                                    isDark
                                      ? "border-zinc-800 hover:border-zinc-500 text-zinc-200"
                                      : "border-zinc-300 hover:border-zinc-600 text-zinc-800",
                                  )}
                                >
                                  <span
                                    className="w-2 h-2 rounded-sm"
                                    style={{ backgroundColor: p.color }}
                                  />
                                  <span>{p.shortLabel}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Pre-Flight QA Strip (with Expected CP Cross-Check & Trim Guard) */}
          <div
            className={cn(
              "px-4 py-3 border-t shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs",
              isDark
                ? "border-zinc-800 bg-zinc-950"
                : "border-zinc-200 bg-zinc-50",
            )}
          >
            <div className="flex flex-wrap items-center gap-3 font-medium">
              <span
                className={
                  qa.hasStartBlock ? "text-emerald-500" : subtleTextCls
                }
              >
                {qa.hasStartBlock ? "✓" : "○"} Start
              </span>
              <span
                className={qa.hasStopBlock ? "text-emerald-500" : subtleTextCls}
              >
                {qa.hasStopBlock ? "✓" : "○"} Stop
              </span>
              <span
                className={cn(
                  "font-mono tabular-nums",
                  qa.checkpointMismatch ? "text-amber-500 font-bold" : subtleTextCls,
                )}
                title={
                  qa.expectedCheckpoints
                    ? `Course database lists ${qa.expectedCheckpoints} checkpoints`
                    : undefined
                }
              >
                {qa.expectedCheckpoints
                  ? `${qa.checkpointCount}/${qa.expectedCheckpoints} CP`
                  : `${qa.checkpointCount} CP`}
              </span>
              {qa.outsideTrimCount > 0 && (
                <span className="text-amber-500">
                  {qa.outsideTrimCount} outside trim
                </span>
              )}
              {qa.shortFreezes.length > 0 && (
                <span className="text-amber-500">
                  {qa.shortFreezes.length} freeze &lt;0.30s
                </span>
              )}
            </div>
            <span className={cn("font-mono tabular-nums", subtleTextCls)}>
              Out {qa.outputDurationSec.toFixed(2)}s
            </span>
          </div>
        </div>
      </div>

      {/* Sleek 4K-First Export Modal */}
      {showExportModal && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4"
          onClick={() => {
            if (!mp4Progress) setShowExportModal(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={cn(
              "w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl border shadow-2xl flex flex-col",
              isDark
                ? "bg-zinc-950 border-zinc-800 text-zinc-100"
                : "bg-white border-zinc-200 text-zinc-900",
            )}
          >
            <div
              className={cn(
                "px-5 py-4 border-b flex items-center justify-between",
                isDark ? "border-zinc-800" : "border-zinc-200",
              )}
            >
              <div>
                <h2 className="text-base font-black tracking-tight">
                  Export {exportTargetTag} Rules Video
                </h2>
                <p className={cn("text-xs mt-0.5 font-mono tabular-nums", subtleTextCls)}>
                  {courseName.trim() || videoFilename} · {keyframes.length}{" "}
                  freezes · {qa.outputDurationSec.toFixed(2)}s
                  {isTrimmed ? " (trimmed)" : ""}
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(mp4Progress)}
                onClick={() => setShowExportModal(false)}
                aria-label="Close export modal"
                className="p-2 rounded-lg hover:bg-current/10 disabled:opacity-35 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4">
              {!webCodecsSupported && (
                <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
                  Hardware MP4 export requires Chrome, Edge, or Safari 16.4+.
                </div>
              )}

              {/* Quality Selector + Broadcast Toggles */}
              <div className="flex flex-col gap-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {isSourceAbove1080p ? (
                    <div
                      className={cn(
                        "flex rounded-md border overflow-hidden",
                        isDark ? "border-zinc-800" : "border-zinc-300",
                      )}
                    >
                      <button
                        type="button"
                        disabled={Boolean(mp4Progress)}
                        onClick={() => setExportMaxDim(3840)}
                        className={cn(
                          "px-3 py-1.5 font-mono cursor-pointer",
                          exportMaxDim === 3840
                            ? "bg-emerald-600 text-white font-bold"
                            : subtleTextCls,
                        )}
                      >
                        Native {sourceResTag}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(mp4Progress)}
                        onClick={() => setExportMaxDim(1920)}
                        className={cn(
                          "px-3 py-1.5 font-mono cursor-pointer",
                          exportMaxDim === 1920
                            ? "bg-emerald-600 text-white font-bold"
                            : subtleTextCls,
                        )}
                      >
                        1080p
                      </button>
                    </div>
                  ) : (
                    <span className={cn("font-mono tabular-nums", subtleTextCls)}>
                      Native {sourceResTag}
                      {sourceWidth > 0 ? ` (${sourceWidth}×${sourceHeight})` : ""}
                    </span>
                  )}

                  {isPortraitVideo && (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={Boolean(mp4Progress)}
                        checked={verticalSafeHud}
                        onChange={(e) => setVerticalSafeHud(e.target.checked)}
                        className="w-4 h-4 accent-emerald-600"
                      />
                      <span>9:16 Reels Safe HUD</span>
                    </label>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={Boolean(mp4Progress)}
                      checked={exportIncludeAudio}
                      onChange={(e) => setExportIncludeAudio(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <span>Keep clip audio</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={Boolean(mp4Progress)}
                      checked={freezeSfx}
                      onChange={(e) => setFreezeSfx(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <span>Freeze lock SFX</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={Boolean(mp4Progress)}
                      checked={showLiveTimer}
                      onChange={(e) => setShowLiveTimer(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <span>Live run clock</span>
                  </label>
                </div>
              </div>

              {/* Primary 1-Click Render & Download Button or Live Progress */}
              {mp4Progress ? (
                <div className="flex flex-col gap-2.5 p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="truncate">{mp4Progress.detail}</span>
                    <span className="font-bold shrink-0 ml-2">
                      {mp4Progress.percent}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-150"
                      style={{ width: `${mp4Progress.percent}%` }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelMp4Export}
                    className="self-end px-3 py-1.5 rounded-md border border-red-500/40 text-red-400 hover:bg-red-500/10 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!webCodecsSupported}
                  onClick={() => void handleStartMp4Export()}
                  className="w-full min-h-[46px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Download size={16} />
                  <span>
                    Render &amp; Download {exportTargetTag} MP4 ({fps}fps)
                  </span>
                </button>
              )}

              {mp4Error && (
                <p className="text-xs text-red-400 leading-relaxed">
                  {mp4Error}
                </p>
              )}

              {mp4Result && (
                <div
                  className={cn(
                    "flex flex-col gap-3 p-3.5 rounded-lg border",
                    isDark
                      ? "bg-zinc-900 border-zinc-800"
                      : "bg-zinc-50 border-zinc-200",
                  )}
                >
                  {mp4Result.result.didFallbackTo1080p && (
                    <div className="p-2.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
                      This browser/GPU rejected 4K H.264 Level 5.2 encoding and
                      exported cleanly at 1080p instead.
                    </div>
                  )}
                  <video
                    src={mp4Result.url}
                    controls
                    playsInline
                    className="w-full max-h-[260px] rounded bg-black"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span
                      className={cn("font-mono tabular-nums", subtleTextCls)}
                    >
                      {mp4Result.result.width}×{mp4Result.result.height} ·{" "}
                      {mp4Result.result.fps}fps ·{" "}
                      {mp4Result.result.durationSec.toFixed(2)}s ·{" "}
                      {(mp4Result.result.blob.size / (1024 * 1024)).toFixed(2)}{" "}
                      MB · {mp4Result.result.renderTimeSec.toFixed(2)}s render
                    </span>
                    <a
                      href={mp4Result.url}
                      download={mp4Result.result.filename}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 font-bold hover:bg-zinc-200"
                    >
                      <Download size={13} /> Download Again
                    </a>
                  </div>
                </div>
              )}

              {/* Collapsed-by-default Secondary Utilities (Cover PNG, Guide PNG & Draft Backup) */}
              <div
                className={cn(
                  "pt-2 border-t",
                  isDark ? "border-zinc-800" : "border-zinc-200",
                )}
              >
                <button
                  type="button"
                  onClick={() => setShowMoreExportOptions((v) => !v)}
                  className={cn(
                    "w-full flex items-center justify-between py-1 text-xs font-medium cursor-pointer",
                    subtleTextCls,
                  )}
                >
                  <span>More options (Cover PNG, Guide Sheet, Draft backup)</span>
                  <ChevronDown
                    size={14}
                    className={cn(
                      "transition-transform",
                      showMoreExportOptions && "rotate-180",
                    )}
                  />
                </button>

                {showMoreExportOptions && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isExportingCover}
                      onClick={() => void handleExportCoverPng()}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer",
                        isDark
                          ? "border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200"
                          : "border-zinc-300 bg-zinc-50 hover:border-zinc-500 text-zinc-800",
                      )}
                    >
                      <ImageIcon size={13} />
                      <span>
                        {isExportingCover ? "Generating..." : "Cover PNG"}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isExportingGuide}
                      onClick={() => void handleExportGuideSheet()}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer",
                        isDark
                          ? "border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200"
                          : "border-zinc-300 bg-zinc-50 hover:border-zinc-500 text-zinc-800",
                      )}
                    >
                      <ImageIcon size={13} />
                      <span>
                        {isExportingGuide ? "Generating..." : "Guide Sheet PNG"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportProjectJson}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer",
                        isDark
                          ? "border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200"
                          : "border-zinc-300 bg-zinc-50 hover:border-zinc-500 text-zinc-800",
                      )}
                    >
                      <FileJson size={13} />
                      <span>Save Draft</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => jsonInputRef.current?.click()}
                      className={cn(
                        "inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-lg border text-xs font-semibold cursor-pointer",
                        isDark
                          ? "border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200"
                          : "border-zinc-300 bg-zinc-50 hover:border-zinc-500 text-zinc-800",
                      )}
                    >
                      <Upload size={13} />
                      <span>Load Draft</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
