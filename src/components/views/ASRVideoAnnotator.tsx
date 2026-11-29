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
  ChevronsLeft,
  ChevronsRight,
  SkipBack,
  SkipForward,
  Undo2,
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
  Maximize2,
  RotateCcw,
  Terminal,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Hand,
} from "lucide-react";
import { cn } from "../../lib/asr-utils";
import {
  type AnnotatorKeyframe,
  type AnnotatorProjectV2,
  type AnnotatorShape,
  type AnnotatorShapeType,
  type AnnotatorToolId,
  type Point2D,
  type VertexHit,
  COLOR_SWATCHES,
  DEFAULT_FREEZE_DURATION,
  QUICK_RULE_CAPTIONS,
  SHAPE_PRESETS,
  TOOL_ORDER,
  TOOL_PRESETS,
  buildNodeRenderScriptV2,
  clampPoint,
  clientToNormalizedPoint,
  evaluateRulesQa,
  findCrossedKeyframe,
  findNearbyKeyframe,
  formatAnnotatorTimer,
  getKeyframeAccentColor,
  getShapeDisplayName,
  hitTestKeyframeVertex,
  inferKeyframeLabel,
  isNearFirstPoint,
  makeId,
  parseAnnotatorProject,
  renderDraftShapeToCanvas,
  renderKeyframeOverlay,
  renumberCheckpointLabels,
  slugifyFilenamePart,
  snapPointToAngle,
  sortKeyframes,
  stepFrameTime,
} from "../../lib/annotator-utils";
import {
  type Mp4ExportProgress,
  type Mp4ExportResult,
  exportCheckpointGuideSheetPng,
  exportRulesMp4,
  exportSingleKeyframePng,
  isWebCodecsMp4Supported,
  triggerBlobDownload,
} from "../../lib/annotator-export";
import { useDataStore } from "../../store/useDataStore";

const DRAFT_STORAGE_KEY = "asr_annotator_draft_v2";
const ZOOM_STEPS = [1, 1.5, 2, 3, 4] as const;
type ZoomLevel = (typeof ZOOM_STEPS)[number];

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
  const scrollStageRef = useRef<HTMLDivElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  // Source video state
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [videoFilename, setVideoFilename] = useState<string>("video.mp4");
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [newVideoClearPrompt, setNewVideoClearPrompt] = useState(false);

  // Playback & viewport zoom state
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<0.5 | 1>(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [fps, setFps] = useState<24 | 30 | 60>(60);
  const [zoom, setZoom] = useState<ZoomLevel>(1);
  const [isPanMode, setIsPanMode] = useState(false);

  // Project state (v2 keyframe-grouped)
  const [courseName, setCourseName] = useState<string>("");
  const [showHudOverlay, setShowHudOverlay] = useState<boolean>(true);
  const [defaultFreezeDuration, setDefaultFreezeDuration] = useState<number>(
    DEFAULT_FREEZE_DURATION,
  );
  const [keyframes, setKeyframes] = useState<AnnotatorKeyframe[]>([]);
  const [selectedKeyframeId, setSelectedKeyframeId] = useState<string | null>(
    null,
  );
  const [editingShapeRef, setEditingShapeRef] = useState<{
    keyframeId: string;
    shapeId: string;
  } | null>(null);
  const [addShapeMenuKeyframeId, setAddShapeMenuKeyframeId] = useState<
    string | null
  >(null);
  const [activeFreezeLabel, setActiveFreezeLabel] = useState<string | null>(
    null,
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [savedDraftAvailable, setSavedDraftAvailable] =
    useState<AnnotatorProjectV2 | null>(null);

  // Drawing & interactive vertex editing state
  const [drawingState, setDrawingState] = useState<DrawingState>({
    active: false,
    toolId: "start-block",
    shapeType: "start-block",
    points: [],
    color: TOOL_PRESETS["start-block"].color,
    strokeScale: 4,
    targetKeyframeId: null,
  });
  const [cursorPoint, setCursorPoint] = useState<Point2D | null>(null);
  const [hoveredVertex, setHoveredVertex] = useState<VertexHit | null>(null);
  const draggingVertexRef = useRef<{
    keyframeId: string;
    shapeId: string;
    pointIndex: number;
  } | null>(null);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  // Playback freeze control refs
  const lastFrozenIdRef = useRef<string | null>(null);
  const prevPlaybackTimeRef = useRef<number>(0);
  const freezeTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(isPlaying);
  const rafRef = useRef<number | undefined>(undefined);

  // Export modal state
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportMaxDim, setExportMaxDim] = useState<1280 | 1920>(1920);
  const [exportIncludeAudio, setExportIncludeAudio] = useState<boolean>(true);
  const [mp4Progress, setMp4Progress] = useState<Mp4ExportProgress | null>(null);
  const [mp4Error, setMp4Error] = useState<string | null>(null);
  const [mp4Result, setMp4Result] = useState<{
    result: Mp4ExportResult;
    url: string;
  } | null>(null);
  const [isExportingGuide, setIsExportingGuide] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState(false);
  const exportAbortRef = useRef<AbortController | null>(null);

  const webCodecsSupported = useMemo(() => isWebCodecsMp4Supported(), []);

  // Admin course picker list sorted with courses missing demoVideo first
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

  const missingRulesCount = useMemo(
    () => courseOptions.filter((c) => !c.hasRules).length,
    [courseOptions],
  );

  const selectedCourseMeta = useMemo(() => {
    const key = courseName.trim().toUpperCase();
    return key && cMet ? cMet[key] : undefined;
  }, [courseName, cMet]);

  const qa = useMemo(
    () => evaluateRulesQa(keyframes, duration),
    [keyframes, duration],
  );

  const nearbyKeyframe = useMemo(
    () => findNearbyKeyframe(keyframes, currentTime, 0.05),
    [keyframes, currentTime],
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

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
  ]);

  const clearFreezeTimer = useCallback(() => {
    if (freezeTimerRef.current !== null) {
      window.clearTimeout(freezeTimerRef.current);
      freezeTimerRef.current = null;
    }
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

  // Center scroll container when zooming in from Fit (1x)
  const applyZoom = useCallback((nextZoom: ZoomLevel) => {
    setZoom((prevZoom) => {
      if (nextZoom === 1) {
        setIsPanMode(false);
      }
      if (prevZoom === 1 && nextZoom > 1) {
        window.requestAnimationFrame(() => {
          const el = scrollStageRef.current;
          if (!el) return;
          el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
          el.scrollTop = Math.max(0, (el.scrollHeight - el.clientHeight) / 2);
        });
      }
      return nextZoom;
    });
  }, []);

  const stepZoom = useCallback(
    (dir: 1 | -1) => {
      const idx = ZOOM_STEPS.indexOf(zoom);
      const nextIdx = Math.max(0, Math.min(ZOOM_STEPS.length - 1, idx + dir));
      applyZoom(ZOOM_STEPS[nextIdx]);
    },
    [zoom, applyZoom],
  );

  const loadVideoFile = useCallback(
    (file: File) => {
      clearFreezeTimer();
      const url = URL.createObjectURL(file);
      setVideoError(null);
      setVideoSrc(url);
      setSourceFile(file);
      setVideoFilename(file.name || "video.mp4");
      setDuration(0);
      setCurrentTime(0);
      setIsPlaying(false);
      setZoom(1);
      setIsPanMode(false);
      setMp4Result(null);
      setMp4Error(null);
      lastFrozenIdRef.current = null;
      prevPlaybackTimeRef.current = 0;
      if (keyframes.length > 0) {
        setNewVideoClearPrompt(true);
      }
    },
    [clearFreezeTimer, keyframes.length],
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
        setCourseName(parsed.courseName || courseName);
        setFps(parsed.fps);
        setDefaultFreezeDuration(parsed.defaultFreezeDuration);
        setShowHudOverlay(parsed.showHudOverlay);
        setKeyframes(parsed.keyframes);
        setSelectedKeyframeId(parsed.keyframes[0]?.id ?? null);
        setSavedDraftAvailable(null);
        setNewVideoClearPrompt(false);
        showToast(
          `Loaded ${parsed.keyframes.length} freeze frames from ${file.name}.`,
        );
      } catch {
        showToast("Could not parse JSON file.");
      }
    },
    [courseName, showToast],
  );

  const handleRestoreDraft = () => {
    if (!savedDraftAvailable) return;
    setCourseName(savedDraftAvailable.courseName);
    setFps(savedDraftAvailable.fps);
    setDefaultFreezeDuration(savedDraftAvailable.defaultFreezeDuration);
    setShowHudOverlay(savedDraftAvailable.showHudOverlay);
    setKeyframes(savedDraftAvailable.keyframes);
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

  // Pure single-frame canvas draw
  const renderFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    if (video.videoWidth === 0 || video.videoHeight === 0 || video.readyState < 2) {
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
        setActiveFreezeLabel(
          `${crossed.label || "CP"} · ${crossed.freezeDuration.toFixed(2)}s`,
        );
        clearFreezeTimer();

        freezeTimerRef.current = window.setTimeout(() => {
          freezeTimerRef.current = null;
          setActiveFreezeLabel(null);
          if (isPlayingRef.current && videoRef.current) {
            prevPlaybackTimeRef.current = crossed.time + 0.001;
            videoRef.current.play().catch(() => {});
          }
        }, crossed.freezeDuration * 1000);
      }
    }

    const activeKf =
      (lastFrozenIdRef.current && video.paused
        ? keyframes.find((k) => k.id === lastFrozenIdRef.current)
        : undefined) ||
      (video.paused ? findNearbyKeyframe(keyframes, time, 0.05) : undefined);

    if (activeKf) {
      renderKeyframeOverlay(ctx, activeKf, canvas.width, canvas.height, {
        showHudOverlay,
        courseName,
        showHandles:
          video.paused && !isPlaying && !drawingState.active && !isPanMode,
        hoveredVertex,
      });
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
  }, [
    keyframes,
    showHudOverlay,
    courseName,
    isPlaying,
    isPanMode,
    drawingState,
    cursorPoint,
    hoveredVertex,
    clearFreezeTimer,
  ]);

  // Run rAF loop ONLY while actively playing
  useEffect(() => {
    if (!videoSrc) return;
    if (!isPlaying) {
      renderFrame();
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
  }, [renderFrame, videoSrc, isPlaying]);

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

  const jumpToAdjacentKeyframe = useCallback(
    (dir: -1 | 1) => {
      if (keyframes.length === 0) return;
      const sorted = sortKeyframes(keyframes);
      if (dir === 1) {
        const next = sorted.find((kf) => kf.time > currentTime + 0.05) || sorted[0];
        setSelectedKeyframeId(next.id);
        seekToTime(next.time, true);
      } else {
        const prior = [...sorted]
          .reverse()
          .find((kf) => kf.time < currentTime - 0.05);
        const target = prior || sorted[sorted.length - 1];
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
      if (duration > 0 && video.currentTime >= duration - 0.04) {
        video.currentTime = 0;
        lastFrozenIdRef.current = null;
      }
      prevPlaybackTimeRef.current = video.currentTime;
      video.play().catch(() => {});
      setIsPlaying(true);
    }
  }, [isPlaying, duration, drawingState.active, clearFreezeTimer]);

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
      setIsPanMode(false);
      setAddShapeMenuKeyframeId(null);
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

  const commitShapePoints = useCallback(
    (
      points: Point2D[],
      shapeType: AnnotatorShapeType,
      color: string,
      strokeScale: number,
      targetKeyframeId: string | null,
    ) => {
      const preset = SHAPE_PRESETS[shapeType];
      if (points.length < preset.minPoints) return;

      const time = videoRef.current ? videoRef.current.currentTime : currentTime;
      const newShape: AnnotatorShape = {
        id: makeId("sh"),
        type: shapeType,
        points,
        color,
        strokeScale,
      };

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
              ? { ...kf, shapes: [...kf.shapes, newShape] }
              : kf,
          );
        }

        const label = inferKeyframeLabel(prev, time, shapeType);
        const newKf: AnnotatorKeyframe = {
          id: makeId("kf"),
          time: Number(time.toFixed(4)),
          freezeDuration: defaultFreezeDuration,
          label,
          note: "",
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
      setCursorPoint(null);
      if (nextSelectedId) setSelectedKeyframeId(nextSelectedId);
    },
    [currentTime, defaultFreezeDuration],
  );

  const finalizeDraftShape = useCallback(() => {
    if (!drawingState.active) return;
    commitShapePoints(
      drawingState.points,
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

  // Keyboard shortcuts (Space, Arrows, 1-6 tools, [ / ] keyframes, +/-/0 zoom, Z/Enter/Esc)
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

      if (e.code === "Space") {
        e.preventDefault();
        handlePlayPause();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepFrames(e.shiftKey ? -10 : -1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepFrames(e.shiftKey ? 10 : 1);
      } else if (e.key === "[") {
        e.preventDefault();
        jumpToAdjacentKeyframe(-1);
      } else if (e.key === "]") {
        e.preventDefault();
        jumpToAdjacentKeyframe(1);
      } else if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        stepZoom(1);
      } else if (e.key === "-") {
        e.preventDefault();
        stepZoom(-1);
      } else if (e.key === "0") {
        e.preventDefault();
        applyZoom(1);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const matchedTool = TOOL_ORDER.find(
          (id) => TOOL_PRESETS[id].hotkey === e.key,
        );
        if (matchedTool) {
          e.preventDefault();
          startTool(matchedTool);
          return;
        }
      }

      if (
        (e.key === "z" || e.key === "Z") &&
        drawingState.active &&
        drawingState.points.length > 0
      ) {
        e.preventDefault();
        undoLastPoint();
      } else if (e.key === "Enter" && drawingState.active) {
        const minPts = SHAPE_PRESETS[drawingState.shapeType].minPoints;
        if (drawingState.points.length >= minPts) {
          e.preventDefault();
          finalizeDraftShape();
        }
      } else if (e.key === "Escape" && drawingState.active) {
        e.preventDefault();
        cancelDrawing();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    videoSrc,
    handlePlayPause,
    stepFrames,
    jumpToAdjacentKeyframe,
    stepZoom,
    applyZoom,
    startTool,
    drawingState.active,
    drawingState.points.length,
    drawingState.shapeType,
    undoLastPoint,
    finalizeDraftShape,
    cancelDrawing,
  ]);

  // Pointer helpers
  const getNormalizedPointer = (
    e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>,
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

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!videoSrc || (!e.ctrlKey && !e.metaKey)) return;
    e.preventDefault();
    stepZoom(e.deltaY < 0 ? 1 : -1);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video || !videoSrc) return;

    // Pan when zoomed + Pan mode active or middle mouse button
    if (zoom > 1 && (isPanMode || e.button === 1)) {
      const scroller = scrollStageRef.current;
      if (scroller) {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        panDragRef.current = {
          startX: e.clientX,
          startY: e.clientY,
          scrollLeft: scroller.scrollLeft,
          scrollTop: scroller.scrollTop,
        };
      }
      return;
    }

    if (e.button !== 0 && e.pointerType === "mouse") return;

    const rawPt = getNormalizedPointer(e);
    if (!rawPt) return;

    // Mode A: Active shape drawing
    if (drawingState.active) {
      if (!video.paused) {
        clearFreezeTimer();
        video.pause();
        setIsPlaying(false);
      }

      const preset = SHAPE_PRESETS[drawingState.shapeType];
      const snapRadiusPx = Math.max(
        14,
        Math.min(canvas.width, canvas.height) * 0.025,
      );

      // Apply Shift 45° angle snap relative to last placed point
      const pt =
        e.shiftKey && drawingState.points.length > 0
          ? snapPointToAngle(
              drawingState.points[drawingState.points.length - 1],
              rawPt,
              canvas.width,
              canvas.height,
            )
          : rawPt;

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
          drawingState.shapeType,
          drawingState.color,
          drawingState.strokeScale,
          drawingState.targetKeyframeId,
        );
        return;
      }

      const nextPoints = [...drawingState.points, pt];
      if (preset.maxPoints && nextPoints.length >= preset.maxPoints) {
        commitShapePoints(
          nextPoints,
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

    // Mode B: Drag existing vertices on the visible paused keyframe
    if (video.paused && nearbyKeyframe) {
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
      if (hit) {
        e.currentTarget.setPointerCapture(e.pointerId);
        draggingVertexRef.current = {
          keyframeId: nearbyKeyframe.id,
          shapeId: hit.shapeId,
          pointIndex: hit.pointIndex,
        };
        setSelectedKeyframeId(nearbyKeyframe.id);
        setHoveredVertex(hit);
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Active pan drag
    if (panDragRef.current) {
      const scroller = scrollStageRef.current;
      if (scroller) {
        scroller.scrollLeft =
          panDragRef.current.scrollLeft -
          (e.clientX - panDragRef.current.startX);
        scroller.scrollTop =
          panDragRef.current.scrollTop - (e.clientY - panDragRef.current.startY);
      }
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas || canvas.width === 0 || canvas.height === 0) return;

    const pt = getNormalizedPointer(e);

    if (draggingVertexRef.current) {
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
      const clamped = clampPoint({
        x: (e.clientX - rect.left - offsetX) / renderedW,
        y: (e.clientY - rect.top - offsetY) / renderedH,
      });

      const drag = draggingVertexRef.current;
      setKeyframes((prev) =>
        prev.map((kf) =>
          kf.id !== drag.keyframeId
            ? kf
            : {
                ...kf,
                shapes: kf.shapes.map((sh) =>
                  sh.id !== drag.shapeId
                    ? sh
                    : {
                        ...sh,
                        points: sh.points.map((p, idx) =>
                          idx === drag.pointIndex ? clamped : p,
                        ),
                      },
                ),
              },
        ),
      );
      return;
    }

    if (drawingState.active) {
      if (pt && e.shiftKey && drawingState.points.length > 0) {
        setCursorPoint(
          snapPointToAngle(
            drawingState.points[drawingState.points.length - 1],
            pt,
            canvas.width,
            canvas.height,
          ),
        );
      } else {
        setCursorPoint(pt);
      }
      return;
    }

    if (!isPlaying && !isPanMode && nearbyKeyframe && pt) {
      const hitRadiusPx = Math.max(
        16,
        Math.min(canvas.width, canvas.height) * 0.028,
      );
      const hit = hitTestKeyframeVertex(
        pt,
        nearbyKeyframe,
        canvas.width,
        canvas.height,
        hitRadiusPx,
      );
      setHoveredVertex(hit);
    } else if (hoveredVertex) {
      setHoveredVertex(null);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (panDragRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      panDragRef.current = null;
    }
    if (draggingVertexRef.current) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      draggingVertexRef.current = null;
    }
  };

  const handleCanvasDoubleClick = () => {
    if (!drawingState.active) return;
    const minPts = SHAPE_PRESETS[drawingState.shapeType].minPoints;
    if (drawingState.points.length >= minPts) {
      finalizeDraftShape();
    }
  };

  // Export handlers
  const buildCurrentProject = (): AnnotatorProjectV2 => ({
    version: 2,
    courseName: courseName.trim(),
    sourceFilename: videoFilename,
    fps,
    defaultFreezeDuration,
    showHudOverlay,
    keyframes: sortKeyframes(keyframes),
    updatedAt: new Date().toISOString(),
  });

  const handleExportProjectJson = () => {
    const project = buildCurrentProject();
    const blob = new Blob([JSON.stringify(project, null, 2)], {
      type: "application/json",
    });
    const base = slugifyFilenamePart(courseName, "asr-course");
    triggerBlobDownload(blob, `${base}_rules.asr.json`);
    showToast("Saved project JSON.");
  };

  const handleDownloadFfmpegScript = () => {
    const project = buildCurrentProject();
    const script = buildNodeRenderScriptV2(project);
    const blob = new Blob([script], { type: "text/javascript" });
    const base = slugifyFilenamePart(courseName, "asr-course");
    triggerBlobDownload(blob, `${base}_hd_render.mjs`);
    showToast("Downloaded 4K FFmpeg render script.");
  };

  const handleCopyFfmpegCommand = async () => {
    const base = slugifyFilenamePart(courseName, "asr-course");
    const safeIn =
      videoFilename.replace(/[^a-zA-Z0-9._-]/g, "_") || "input.mp4";
    const cmd = `node ${base}_hd_render.mjs "${safeIn}" "${base}_rules_4k.mp4"`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCommand(true);
      window.setTimeout(() => setCopiedCommand(false), 1800);
    } catch {
      showToast("Copy failed — see script header for command.");
    }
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
      detail: "Starting deterministic H.264 encoder...",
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
        signal: controller.signal,
        onProgress: (p) => setMp4Progress(p),
      });
      const url = URL.createObjectURL(result.blob);
      setMp4Result({ result, url });
      setMp4Progress(null);
      showToast(
        `MP4 exported (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB).`,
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

  const handleExportSingleStill = async (kf: AnnotatorKeyframe) => {
    if (!videoSrc) return;
    try {
      const { blob, filename } = await exportSingleKeyframePng({
        videoUrl: videoSrc,
        keyframe: kf,
        showHudOverlay,
        courseName,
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
    setKeyframes((prev) =>
      prev.map((kf) =>
        kf.id !== kfId
          ? kf
          : {
              ...kf,
              shapes: kf.shapes.map((s) =>
                s.id === shapeId ? { ...s, ...patch } : s,
              ),
            },
      ),
    );
  };

  const deleteKeyframe = (kfId: string) => {
    setKeyframes((prev) =>
      renumberCheckpointLabels(prev.filter((k) => k.id !== kfId)),
    );
    if (selectedKeyframeId === kfId) setSelectedKeyframeId(null);
    if (editingShapeRef?.keyframeId === kfId) setEditingShapeRef(null);
  };

  const deleteShape = (kfId: string, shapeId: string) => {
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
    if (
      editingShapeRef?.keyframeId === kfId &&
      editingShapeRef?.shapeId === shapeId
    ) {
      setEditingShapeRef(null);
    }
  };

  const applyDefaultFreezeToAll = (val: number) => {
    setDefaultFreezeDuration(val);
    setKeyframes((prev) => prev.map((kf) => ({ ...kf, freezeDuration: val })));
    showToast(`Set all freeze frames to ${val.toFixed(2)}s.`);
  };

  const activeToolPreset = TOOL_PRESETS[drawingState.toolId];

  const surfaceCls = isDark
    ? "bg-zinc-950 text-zinc-100"
    : "bg-zinc-50 text-zinc-900";
  const panelCls = isDark
    ? "bg-zinc-950 border-zinc-800"
    : "bg-white border-zinc-200";
  const subtleTextCls = isDark ? "text-zinc-400" : "text-zinc-500";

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
              Admin checkpoint editor
              {missingRulesCount > 0
                ? ` · ${missingRulesCount} courses missing rules`
                : ""}
            </p>
          </div>

          <div className="flex items-center gap-2 min-w-[200px] max-w-[320px] flex-1">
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
            {selectedCourseMeta?.checkpoints && (
              <span
                className={cn(
                  "hidden xl:inline text-xs font-mono tabular-nums whitespace-nowrap",
                  subtleTextCls,
                )}
              >
                {selectedCourseMeta.checkpoints} CPs
              </span>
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
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer",
              isDark
                ? "border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800"
                : "border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100",
            )}
          >
            <Upload size={14} />
            <span className="hidden sm:inline">Import JSON</span>
          </button>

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
            <span>Export</span>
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

      {/* New Video vs Existing Frames Guard Banner */}
      {newVideoClearPrompt && keyframes.length > 0 && (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-2 border-b text-xs shrink-0",
            isDark
              ? "bg-blue-500/10 border-blue-500/25 text-blue-200"
              : "bg-blue-50 border-blue-200 text-blue-900",
          )}
        >
          <span>
            Loaded <strong>{videoFilename}</strong>. Keep {keyframes.length}{" "}
            freeze frames from the previous clip, or start fresh for a new
            course?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setKeyframes([]);
                setSelectedKeyframeId(null);
                setEditingShapeRef(null);
                setCourseName("");
                setNewVideoClearPrompt(false);
                handleDismissDraft();
              }}
              className="px-3 py-1.5 rounded-md bg-blue-500 text-white font-bold hover:bg-blue-400 cursor-pointer"
            >
              Start Fresh
            </button>
            <button
              type="button"
              onClick={() => setNewVideoClearPrompt(false)}
              className="px-2.5 py-1.5 rounded-md border border-current/25 hover:bg-current/10 cursor-pointer"
            >
              Keep Frames
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 lg:overflow-hidden">
        {/* Left: Fit-to-Screen Video Stage + Transport */}
        <div className="flex-[3] flex flex-col min-h-0 min-w-0 bg-black relative lg:border-r border-zinc-800 overflow-hidden">
          {/* Stage Viewport — constrained cleanly so whole video ALWAYS fits at 1x */}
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
              isDraggingFile && "ring-2 ring-inset ring-blue-500",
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
                    Supports MP4, WebM, and Safari MOV (horizontal or vertical).
                    You can also drop a saved .asr.json project file.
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
                  iPhone HEVC (.MOV) tip: open this page in Safari on
                  Mac/iPhone, or re-export the clip as H.264 MP4.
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

            {/* Video Canvas: Fit-to-screen at 1x, Scrollable Zoomed Stage at >1x */}
            {videoSrc && (
              <div
                ref={scrollStageRef}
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
                    onPointerLeave={() => setCursorPoint(null)}
                    onDoubleClick={handleCanvasDoubleClick}
                    className={cn(
                      "absolute inset-0 w-full h-full object-contain touch-none select-none",
                      zoom > 1 && isPanMode
                        ? "cursor-grab active:cursor-grabbing"
                        : drawingState.active
                          ? "cursor-crosshair"
                          : hoveredVertex
                            ? "cursor-grab active:cursor-grabbing"
                            : "cursor-default",
                    )}
                  />
                </div>
              </div>
            )}

            {/* Top-Right Stage Controls (Active Freeze + Zoom & Pan) */}
            {videoSrc && (
              <div className="absolute top-3 right-3 z-10 flex items-center gap-2">
                {activeFreezeLabel && (
                  <div className="px-2.5 py-1.5 rounded-md bg-zinc-950/90 border border-emerald-500/40 text-emerald-300 text-xs font-mono font-bold tabular-nums">
                    FREEZE · {activeFreezeLabel}
                  </div>
                )}

                {zoom > 1 && (
                  <button
                    type="button"
                    onClick={() => setIsPanMode((p) => !p)}
                    title="Toggle drag-to-pan while zoomed"
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-lg border text-xs font-semibold cursor-pointer transition-colors",
                      isPanMode
                        ? "bg-white text-zinc-950 border-white"
                        : "bg-zinc-950/85 text-white border-white/15 hover:bg-white/15",
                    )}
                  >
                    <Hand size={13} />
                    <span>Pan</span>
                  </button>
                )}

                <div className="flex items-center rounded-lg bg-zinc-950/85 border border-white/15 overflow-hidden text-white">
                  <button
                    type="button"
                    aria-label="Zoom out"
                    disabled={zoom === 1}
                    onClick={() => stepZoom(-1)}
                    title="Zoom out (-)"
                    className="p-2 hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomOut size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => applyZoom(1)}
                    className="px-2 py-1.5 text-xs font-mono tabular-nums hover:bg-white/10 cursor-pointer inline-flex items-center gap-1"
                    title="Fit video to screen (0)"
                  >
                    {zoom === 1 ? (
                      <>
                        <Maximize2 size={11} /> Fit
                      </>
                    ) : (
                      `${zoom}x`
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom in"
                    disabled={zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]}
                    onClick={() => stepZoom(1)}
                    title="Zoom in (+ or Ctrl+Wheel)"
                    className="p-2 hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    <ZoomIn size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* Floating Active Drawing Action Bar (with live color swap) */}
            {videoSrc && drawingState.active && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-zinc-950/95 border border-white/20 shadow-xl text-white max-w-[96%]">
                <span className="text-xs font-semibold text-zinc-200 px-1 whitespace-nowrap">
                  {activeToolPreset.fullLabel} ({drawingState.points.length} pts)
                </span>

                {/* Live color swatches while drawing */}
                <div className="flex items-center gap-1 px-1.5 border-x border-white/15">
                  {COLOR_SWATCHES.slice(0, 5).map((sw) => (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.label}
                      aria-label={`Color ${sw.label}`}
                      onClick={() =>
                        setDrawingState((prev) => ({ ...prev, color: sw.hex }))
                      }
                      style={{ backgroundColor: sw.hex }}
                      className={cn(
                        "w-5 h-5 rounded-sm border transition-transform cursor-pointer",
                        drawingState.color.toLowerCase() === sw.hex
                          ? "border-white scale-115 ring-1 ring-white"
                          : "border-black/50 opacity-80 hover:opacity-100",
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
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0 text-base"
                  />
                </div>

                <button
                  type="button"
                  onClick={undoLastPoint}
                  disabled={drawingState.points.length === 0}
                  className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 disabled:opacity-35 text-xs font-semibold cursor-pointer"
                >
                  <Undo2 size={13} /> Undo
                </button>
                <button
                  type="button"
                  onClick={finalizeDraftShape}
                  disabled={
                    drawingState.points.length <
                    SHAPE_PRESETS[drawingState.shapeType].minPoints
                  }
                  className="inline-flex items-center gap-1 px-3 min-h-[36px] rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 disabled:opacity-35 text-xs font-bold cursor-pointer"
                >
                  <Check size={13} /> Finish
                </button>
                <button
                  type="button"
                  onClick={cancelDrawing}
                  className="inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-lg border border-white/15 text-zinc-300 hover:bg-white/10 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Toast feedback */}
            {toastMessage && (
              <div className="absolute top-3 left-3 z-30 px-3 py-2 rounded-lg bg-zinc-950/95 border border-white/20 text-white text-xs font-medium shadow-lg">
                {toastMessage}
              </div>
            )}
          </div>

          {/* Transport Bar */}
          {videoSrc && (
            <div className="bg-zinc-950 border-t border-zinc-800 px-3 sm:px-4 py-2.5 shrink-0 flex flex-col gap-2.5 text-white">
              {/* Scrubber with Checkpoint Markers */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePlayPause}
                  aria-label={isPlaying ? "Pause video" : "Play video"}
                  className="w-10 h-10 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause size={18} />
                  ) : (
                    <Play size={18} className="ml-0.5" />
                  )}
                </button>

                <div className="flex-1 flex flex-col gap-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono tabular-nums text-zinc-300">
                    <span>
                      {formatAnnotatorTimer(currentTime)}s · F
                      {Math.round(currentTime * fps)}
                    </span>
                    <span className="text-zinc-400">
                      Source {formatAnnotatorTimer(duration)}s · Out{" "}
                      {formatAnnotatorTimer(qa.outputDurationSec)}s
                    </span>
                  </div>

                  <div className="relative flex items-center h-6">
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
                            title={`Jump to ${kf.label} (${kf.time.toFixed(2)}s)`}
                            onClick={() => {
                              setSelectedKeyframeId(kf.id);
                              seekToTime(kf.time, true);
                            }}
                            style={{
                              left: `${pct}%`,
                              backgroundColor: accent,
                            }}
                            className={cn(
                              "absolute top-0 -translate-x-1/2 w-2.5 h-2.5 rounded-sm z-10 border border-black transition-transform hover:scale-125 cursor-pointer",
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
                      className="w-full mt-2 h-1.5 cursor-pointer appearance-none bg-zinc-700 rounded-full [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:rounded-full"
                    />
                  </div>
                </div>
              </div>

              {/* Frame Step, Keyframe Jump, Speed, Mute & FPS Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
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

                  {keyframes.length > 0 && (
                    <div className="flex items-center gap-1 ml-1 pl-2 border-l border-zinc-800">
                      <button
                        type="button"
                        onClick={() => jumpToAdjacentKeyframe(-1)}
                        title="Previous freeze frame ([)"
                        aria-label="Previous freeze frame"
                        className="p-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 cursor-pointer"
                      >
                        <SkipBack size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpToAdjacentKeyframe(1)}
                        title="Next freeze frame (])"
                        aria-label="Next freeze frame"
                        className="p-2 min-h-[34px] rounded-md border border-zinc-800 hover:border-zinc-600 cursor-pointer"
                      >
                        <SkipForward size={13} />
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
                          "px-2.5 min-h-[34px] transition-colors cursor-pointer",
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
                          "px-2.5 min-h-[34px] transition-colors cursor-pointer",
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
              "p-3.5 flex flex-col gap-3 shrink-0 border-b",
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

            <div className="grid grid-cols-3 gap-1.5">
              {TOOL_ORDER.map((toolId) => {
                const preset = TOOL_PRESETS[toolId];
                const isActive =
                  drawingState.active && drawingState.toolId === toolId;
                return (
                  <button
                    key={toolId}
                    type="button"
                    disabled={!videoSrc}
                    title={`${preset.fullLabel} (Hotkey ${preset.hotkey})`}
                    onClick={() => startTool(toolId)}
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
                    <span
                      className={cn(
                        "hidden sm:inline text-[10px] font-mono opacity-45",
                        isActive && "opacity-75",
                      )}
                    >
                      {preset.hotkey}
                    </span>
                  </button>
                );
              })}
            </div>

            {drawingState.active ? (
              <p className={cn("text-xs leading-snug", subtleTextCls)}>
                {activeToolPreset.hint}
              </p>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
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
                    className="w-20 accent-emerald-500 text-base"
                  />
                  <span className="font-mono tabular-nums w-4">
                    {drawingState.strokeScale}
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowHudOverlay((v) => !v)}
                    className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-md border text-xs font-medium cursor-pointer",
                      showHudOverlay
                        ? isDark
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-emerald-600/30 bg-emerald-50 text-emerald-800"
                        : isDark
                          ? "border-zinc-800 text-zinc-400"
                          : "border-zinc-200 text-zinc-500",
                    )}
                  >
                    {showHudOverlay ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>HUD</span>
                  </button>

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
                    title="Set freeze duration for all checkpoints"
                  >
                    <option value={0.5}>0.50s</option>
                    <option value={0.66}>0.66s</option>
                    <option value={0.85}>0.85s</option>
                    <option value={1.0}>1.00s</option>
                    <option value={1.25}>1.25s</option>
                    <option value={1.5}>1.50s</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Freeze Frames List */}
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div
              className={cn(
                "px-4 py-2 border-b flex items-center justify-between shrink-0",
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
                    setKeyframes([]);
                    setSelectedKeyframeId(null);
                    setEditingShapeRef(null);
                    handleDismissDraft();
                  }}
                  className={cn(
                    "inline-flex items-center gap-1 text-xs hover:text-red-400 cursor-pointer",
                    subtleTextCls,
                  )}
                >
                  <RotateCcw size={12} /> Clear All
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-zinc-800/40">
              {keyframes.length === 0 ? (
                <div
                  className={cn("p-6 text-center space-y-2", subtleTextCls)}
                >
                  <p className="text-xs font-semibold">No freeze frames yet</p>
                  <p className="text-xs leading-relaxed">
                    Yellow laser = left · Red laser = right. Press{" "}
                    <span className="font-mono">1–6</span> to pick a tool, hold{" "}
                    <span className="font-mono">Shift</span> for straight
                    lasers, and drag any vertex afterward to fine-tune.
                  </p>
                </div>
              ) : (
                keyframes.map((kf) => {
                  const accent = getKeyframeAccentColor(kf);
                  const isSelected = selectedKeyframeId === kf.id;
                  const isAtPlayhead = Math.abs(currentTime - kf.time) <= 0.05;
                  const activeEditShape =
                    editingShapeRef?.keyframeId === kf.id
                      ? kf.shapes.find((s) => s.id === editingShapeRef.shapeId)
                      : undefined;

                  return (
                    <div
                      key={kf.id}
                      onClick={() => {
                        setSelectedKeyframeId(kf.id);
                        seekToTime(kf.time, true);
                      }}
                      className={cn(
                        "p-3.5 flex flex-col gap-2.5 transition-colors cursor-pointer",
                        isSelected || isAtPlayhead
                          ? isDark
                            ? "bg-zinc-900/90"
                            : "bg-zinc-100/90"
                          : isDark
                            ? "hover:bg-zinc-900/40"
                            : "hover:bg-zinc-50",
                      )}
                    >
                      {/* Row 1: Badge + Label + Quick Actions */}
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-sm shrink-0"
                          style={{ backgroundColor: accent }}
                        />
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

                      {/* Row 2: Rule Caption + 1-click quick captions */}
                      <div
                        className="flex flex-col gap-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="text"
                          value={kf.note}
                          maxLength={60}
                          placeholder="Optional rule caption (e.g. PASS LEFT, PASS RIGHT)"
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
                        {(isSelected || isAtPlayhead) && (
                          <div className="flex flex-wrap gap-1">
                            {QUICK_RULE_CAPTIONS.map((cap) => (
                              <button
                                key={cap}
                                type="button"
                                onClick={() =>
                                  updateKeyframe(kf.id, {
                                    note: kf.note === cap ? "" : cap,
                                  })
                                }
                                className={cn(
                                  "px-2 py-0.5 rounded border text-[11px] font-medium transition-colors cursor-pointer",
                                  kf.note.toUpperCase() === cap
                                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-400"
                                    : isDark
                                      ? "border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600"
                                      : "border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:border-zinc-400",
                                )}
                              >
                                {cap}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Row 3: Timing & Freeze Duration */}
                      <div
                        className="grid grid-cols-2 gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className={subtleTextCls}>Frame (s)</span>
                            <button
                              type="button"
                              onClick={() =>
                                updateKeyframe(
                                  kf.id,
                                  { time: Number(currentTime.toFixed(4)) },
                                  true,
                                )
                              }
                              title="Move this freeze frame to current playhead"
                              className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:underline cursor-pointer"
                            >
                              <Crosshair size={11} /> Use Playhead
                            </button>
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

                      {/* Row 4: Shapes attached to this freeze frame (click swatch to recolor) */}
                      <div
                        className="flex flex-col gap-2 pt-0.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {kf.shapes.map((sh) => {
                            const isEditingThis =
                              editingShapeRef?.keyframeId === kf.id &&
                              editingShapeRef?.shapeId === sh.id;
                            return (
                              <div
                                key={sh.id}
                                className={cn(
                                  "inline-flex items-center gap-1.5 px-2 py-1 rounded border text-xs transition-colors",
                                  isEditingThis
                                    ? isDark
                                      ? "bg-zinc-800 border-white/50 text-white"
                                      : "bg-zinc-200 border-zinc-500 text-zinc-950"
                                    : isDark
                                      ? "bg-zinc-950 border-zinc-800 text-zinc-300"
                                      : "bg-white border-zinc-200 text-zinc-700",
                                )}
                              >
                                <button
                                  type="button"
                                  title="Click to change color or stroke"
                                  aria-label={`Edit color of ${getShapeDisplayName(sh)}`}
                                  onClick={() => {
                                    setSelectedKeyframeId(kf.id);
                                    seekToTime(kf.time, true);
                                    setEditingShapeRef((prev) =>
                                      prev?.keyframeId === kf.id &&
                                      prev?.shapeId === sh.id
                                        ? null
                                        : { keyframeId: kf.id, shapeId: sh.id },
                                    );
                                  }}
                                  className="inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <span
                                    className="w-3 h-3 rounded-sm shrink-0 border border-black/40"
                                    style={{ backgroundColor: sh.color }}
                                  />
                                  <span>{getShapeDisplayName(sh)}</span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Remove ${getShapeDisplayName(sh)}`}
                                  onClick={() => deleteShape(kf.id, sh.id)}
                                  className="text-zinc-500 hover:text-red-400 cursor-pointer"
                                >
                                  <X size={12} />
                                </button>
                              </div>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() =>
                              setAddShapeMenuKeyframeId((prev) =>
                                prev === kf.id ? null : kf.id,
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
                            <Plus size={12} /> Add Shape
                          </button>
                        </div>

                        {/* Inline Shape Color & Stroke Editor (click any shape chip) */}
                        {activeEditShape && (
                          <div
                            className={cn(
                              "p-2.5 rounded-lg border flex flex-col gap-2",
                              isDark
                                ? "bg-zinc-950 border-zinc-700"
                                : "bg-white border-zinc-300",
                            )}
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold">
                                Edit {getShapeDisplayName(activeEditShape)}
                              </span>
                              <button
                                type="button"
                                onClick={() => setEditingShapeRef(null)}
                                className={cn(
                                  "text-xs hover:underline cursor-pointer",
                                  subtleTextCls,
                                )}
                              >
                                Done
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {COLOR_SWATCHES.map((sw) => (
                                <button
                                  key={sw.hex}
                                  type="button"
                                  title={sw.label}
                                  aria-label={`Set color to ${sw.label}`}
                                  onClick={() =>
                                    updateShape(kf.id, activeEditShape.id, {
                                      color: sw.hex,
                                    })
                                  }
                                  style={{ backgroundColor: sw.hex }}
                                  className={cn(
                                    "w-6 h-6 rounded border cursor-pointer transition-transform",
                                    activeEditShape.color.toLowerCase() ===
                                      sw.hex
                                      ? "border-white scale-110 ring-2 ring-emerald-500"
                                      : "border-black/40 opacity-85 hover:opacity-100",
                                  )}
                                />
                              ))}
                              <label
                                className={cn(
                                  "inline-flex items-center gap-1 px-2 py-1 rounded border text-xs cursor-pointer",
                                  isDark
                                    ? "border-zinc-700 text-zinc-300"
                                    : "border-zinc-300 text-zinc-700",
                                )}
                                title="Custom color"
                              >
                                <input
                                  type="color"
                                  aria-label="Custom shape color"
                                  value={activeEditShape.color}
                                  onChange={(e) =>
                                    updateShape(kf.id, activeEditShape.id, {
                                      color: e.target.value,
                                    })
                                  }
                                  className="w-5 h-5 border-0 bg-transparent p-0 cursor-pointer text-base"
                                />
                                <span>Custom</span>
                              </label>
                            </div>
                            <label className="flex items-center gap-2 text-xs">
                              <span className={subtleTextCls}>Thickness</span>
                              <input
                                type="range"
                                min={2}
                                max={8}
                                value={activeEditShape.strokeScale}
                                onChange={(e) =>
                                  updateShape(kf.id, activeEditShape.id, {
                                    strokeScale: parseInt(e.target.value, 10),
                                  })
                                }
                                className="flex-1 accent-emerald-500 text-base"
                              />
                              <span className="font-mono tabular-nums w-4">
                                {activeEditShape.strokeScale}
                              </span>
                            </label>
                          </div>
                        )}

                        {/* Inline +Add Shape Picker for this Freeze Frame */}
                        {addShapeMenuKeyframeId === kf.id && (
                          <div
                            className={cn(
                              "p-2 rounded-lg border grid grid-cols-3 gap-1.5",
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
                                    "px-2 py-1.5 rounded border text-xs font-medium inline-flex items-center justify-center gap-1 cursor-pointer",
                                    isDark
                                      ? "border-zinc-800 bg-zinc-900 hover:border-zinc-500 text-zinc-200"
                                      : "border-zinc-200 bg-zinc-50 hover:border-zinc-400 text-zinc-800",
                                  )}
                                >
                                  <span
                                    className="w-2 h-2 rounded-sm shrink-0"
                                    style={{ backgroundColor: p.color }}
                                  />
                                  <span className="truncate">
                                    {p.shortLabel}
                                  </span>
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

          {/* Pre-Flight QA Strip */}
          <div
            className={cn(
              "px-4 py-2.5 border-t shrink-0 flex flex-wrap items-center justify-between gap-2 text-xs",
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
                className={
                  qa.hasStopBlock ? "text-emerald-500" : subtleTextCls
                }
              >
                {qa.hasStopBlock ? "✓" : "○"} Stop
              </span>
              <span className={cn("font-mono tabular-nums", subtleTextCls)}>
                {qa.checkpointCount} CP
              </span>
              {qa.shortFreezes.length > 0 && (
                <span className="text-amber-500">
                  {qa.shortFreezes.length} freeze &lt;0.30s
                </span>
              )}
            </div>
            <span className={cn("font-mono tabular-nums", subtleTextCls)}>
              Total {qa.outputDurationSec.toFixed(2)}s
            </span>
          </div>
        </div>
      </div>

      {/* Export Modal */}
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
              "w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-xl border shadow-2xl flex flex-col",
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
                  Export Rules Video
                </h2>
                <p className={cn("text-xs mt-0.5", subtleTextCls)}>
                  {courseName.trim() || videoFilename} · {keyframes.length}{" "}
                  freeze frames · {qa.outputDurationSec.toFixed(2)}s output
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

            <div className="p-5 flex flex-col gap-6">
              {/* 1. Browser Deterministic MP4 Export */}
              <section className="flex flex-col gap-3">
                <div>
                  <h3 className="text-sm font-bold">
                    1. Direct H.264 MP4 Export (In-Browser)
                  </h3>
                  <p className={cn("text-xs mt-0.5", subtleTextCls)}>
                    Frame-accurate, zero dropped frames. Ready for YouTube,
                    Drive, Instagram, and iPhone.
                  </p>
                </div>

                {!webCodecsSupported && (
                  <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-300">
                    WebCodecs H.264 encoding is not available in this browser.
                    Use Chrome, Edge, or Safari 16.4+, or use Option 3 (4K
                    FFmpeg script) below.
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className={subtleTextCls}>Resolution:</span>
                    <div
                      className={cn(
                        "flex rounded-md border overflow-hidden",
                        isDark ? "border-zinc-800" : "border-zinc-300",
                      )}
                    >
                      {([1920, 1280] as const).map((dim) => (
                        <button
                          key={dim}
                          type="button"
                          disabled={Boolean(mp4Progress)}
                          onClick={() => setExportMaxDim(dim)}
                          className={cn(
                            "px-2.5 py-1.5 font-mono cursor-pointer",
                            exportMaxDim === dim
                              ? "bg-emerald-600 text-white font-bold"
                              : subtleTextCls,
                          )}
                        >
                          {dim === 1920 ? "1080p HD" : "720p Fast"}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={Boolean(mp4Progress)}
                      checked={exportIncludeAudio}
                      onChange={(e) => setExportIncludeAudio(e.target.checked)}
                      className="w-4 h-4 accent-emerald-600"
                    />
                    <span>Keep audio (muted on freezes)</span>
                  </label>
                </div>

                {mp4Progress ? (
                  <div className="flex flex-col gap-2.5 p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span>{mp4Progress.detail}</span>
                      <span className="font-bold">{mp4Progress.percent}%</span>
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
                      Cancel Render
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!webCodecsSupported}
                    onClick={() => void handleStartMp4Export()}
                    className="w-full min-h-[44px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Video size={15} />
                    <span>Render MP4 ({fps} FPS)</span>
                  </button>
                )}

                {mp4Error && (
                  <p className="text-xs text-red-400">{mp4Error}</p>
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
                    <video
                      src={mp4Result.url}
                      controls
                      playsInline
                      className="w-full max-h-[260px] rounded bg-black"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={cn(
                          "font-mono tabular-nums",
                          subtleTextCls,
                        )}
                      >
                        {mp4Result.result.width}×{mp4Result.result.height} ·{" "}
                        {mp4Result.result.durationSec.toFixed(2)}s ·{" "}
                        {(mp4Result.result.blob.size / (1024 * 1024)).toFixed(
                          2,
                        )}{" "}
                        MB · {mp4Result.result.hasAudio ? "Audio" : "Silent"}
                      </span>
                      <a
                        href={mp4Result.url}
                        download={mp4Result.result.filename}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-zinc-950 font-bold hover:bg-zinc-200"
                      >
                        <Download size={14} /> Download MP4
                      </a>
                    </div>
                  </div>
                )}
              </section>

              <div
                className={cn(
                  "h-px w-full",
                  isDark ? "bg-zinc-800" : "bg-zinc-200",
                )}
              />

              {/* 2. Checkpoint Guide Sheet & Project JSON */}
              <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={isExportingGuide}
                  onClick={() => void handleExportGuideSheet()}
                  className={cn(
                    "p-3.5 rounded-lg border text-left flex flex-col gap-1 transition-colors cursor-pointer",
                    isDark
                      ? "bg-zinc-900/60 border-zinc-800 hover:border-zinc-600"
                      : "bg-zinc-50 border-zinc-200 hover:border-zinc-400",
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <ImageIcon size={14} />
                    {isExportingGuide
                      ? "Generating PNG..."
                      : "Checkpoint Guide Sheet (.png)"}
                  </span>
                  <span className={cn("text-xs", subtleTextCls)}>
                    Single stitched image of all freeze frames for quick review.
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleExportProjectJson}
                  className={cn(
                    "p-3.5 rounded-lg border text-left flex flex-col gap-1 transition-colors cursor-pointer",
                    isDark
                      ? "bg-zinc-900/60 border-zinc-800 hover:border-zinc-600"
                      : "bg-zinc-50 border-zinc-200 hover:border-zinc-400",
                  )}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                    <FileJson size={14} />
                    Save Editable Project (.json)
                  </span>
                  <span className={cn("text-xs", subtleTextCls)}>
                    Archive checkpoints so any freeze can be re-imported and
                    tweaked later.
                  </span>
                </button>
              </section>

              <div
                className={cn(
                  "h-px w-full",
                  isDark ? "bg-zinc-800" : "bg-zinc-200",
                )}
              />

              {/* 3. Admin 4K FFmpeg Script */}
              <section className="flex flex-col gap-2.5">
                <div>
                  <h3 className="text-xs font-bold flex items-center gap-1.5">
                    <Terminal size={14} />
                    Admin 4K Master Render (Node.js + FFmpeg)
                  </h3>
                  <p className={cn("text-xs mt-0.5", subtleTextCls)}>
                    Outputs full-resolution 4K H.264 MP4 with matching
                    multi-shape keyframes and HUD labels.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadFfmpegScript}
                    className={cn(
                      "flex-1 min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer",
                      isDark
                        ? "border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-white"
                        : "border-zinc-300 bg-zinc-900 hover:bg-zinc-800 text-white",
                    )}
                  >
                    <Download size={14} /> Download .mjs Pipeline
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyFfmpegCommand()}
                    className={cn(
                      "min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer",
                      isDark
                        ? "border-zinc-800 hover:bg-zinc-900 text-zinc-200"
                        : "border-zinc-300 hover:bg-zinc-100 text-zinc-800",
                    )}
                  >
                    {copiedCommand ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copiedCommand ? "Copied" : "Copy Command"}</span>
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
