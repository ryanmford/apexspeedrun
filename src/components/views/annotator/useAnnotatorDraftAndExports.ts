import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type AnnotatorKeyframe,
  type AnnotatorProjectV2,
  decodeAnnotatorDraftParam,
  encodeAnnotatorDraftParam,
  parseAnnotatorProject,
  slugifyFilenamePart,
  sortKeyframes,
} from "../../../lib/annotator-utils";
import {
  type ExportMaxDimension,
  type ExportQualityPreset,
  type Mp4ExportProgress,
  type Mp4ExportResult,
  type ProbedVideoMeta,
  deliverCompletedMp4Export,
  exportCheckpointGuideSheetPng,
  exportCoverFramePng,
  exportRulesMp4,
  exportSingleKeyframePng,
  formatResolutionTag,
  isWebCodecsMp4Supported,
  triggerBlobDownload,
} from "../../../lib/annotator-export";
import {
  VIDEO_LAB_EXPORT_PREFS_KEY,
  acquireVideoExportWakeLock,
  hibernateHtmlVideoDecoders,
  isConstrainedMobileVideoDevice,
  loadVideoLabExportPrefs,
  triggerVideoLabTactileTick,
} from "../../../lib/video-lab-shared";
import { openCourseSubmitFromAnnotator } from "./AnnotatorExportModal";

export const DRAFT_STORAGE_KEY = "asr_annotator_draft_v2";

export function useAnnotatorDraftAndExports(params: {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  videoSrc: string | null;
  sourceFile: File | null;
  sourceMeta: ProbedVideoMeta | null;
  videoFilename: string;
  courseName: string;
  setCourseName: React.Dispatch<React.SetStateAction<string>>;
  initialCourseOverride?: string;
  draftQueryParam: string | null;
  fps: 24 | 30 | 60;
  setFps: React.Dispatch<React.SetStateAction<24 | 30 | 60>>;
  defaultFreezeDuration: number;
  setDefaultFreezeDuration: React.Dispatch<React.SetStateAction<number>>;
  showHudOverlay: boolean;
  setShowHudOverlay: React.Dispatch<React.SetStateAction<boolean>>;
  autoCaptions: boolean;
  setAutoCaptions: React.Dispatch<React.SetStateAction<boolean>>;
  showLiveTimer: boolean;
  setShowLiveTimer: React.Dispatch<React.SetStateAction<boolean>>;
  freezeSfx: boolean;
  setFreezeSfx: React.Dispatch<React.SetStateAction<boolean>>;
  showWatermark: boolean;
  setShowWatermark: React.Dispatch<React.SetStateAction<boolean>>;
  verticalSafeHud: boolean;
  setVerticalSafeHud: React.Dispatch<React.SetStateAction<boolean>>;
  keyframes: AnnotatorKeyframe[];
  keyframesRef: React.RefObject<AnnotatorKeyframe[]>;
  setKeyframes: React.Dispatch<React.SetStateAction<AnnotatorKeyframe[]>>;
  setSelectedKeyframeId: React.Dispatch<React.SetStateAction<string | null>>;
  trimStart: number;
  setTrimStart: React.Dispatch<React.SetStateAction<number>>;
  trimEnd: number | null;
  setTrimEnd: React.Dispatch<React.SetStateAction<number | null>>;
  resolvedTrimStartSec: number;
  isSourceAbove1080p: boolean;
  sourceResTag: string;
  checkpointCount: number;
  isMuted: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  setShowNewVideoFramesPrompt: React.Dispatch<React.SetStateAction<boolean>>;
  exportMaxDim: ExportMaxDimension;
  setExportMaxDim: React.Dispatch<React.SetStateAction<ExportMaxDimension>>;
  exportQuality: ExportQualityPreset;
  setExportQuality: React.Dispatch<React.SetStateAction<ExportQualityPreset>>;
  clearFreezeTimer: () => void;
  pushHistory: () => void;
  showToast: (msg: string) => void;
  clearToast: () => void;
  onHydrateExplicitVerticalSafe?: (explicit: boolean) => void;
}) {
  const {
    videoRef,
    videoSrc,
    sourceFile,
    sourceMeta,
    videoFilename,
    courseName,
    setCourseName,
    initialCourseOverride,
    draftQueryParam,
    fps,
    setFps,
    defaultFreezeDuration,
    setDefaultFreezeDuration,
    showHudOverlay,
    setShowHudOverlay,
    autoCaptions,
    setAutoCaptions,
    showLiveTimer,
    setShowLiveTimer,
    freezeSfx,
    setFreezeSfx,
    showWatermark,
    setShowWatermark,
    verticalSafeHud,
    setVerticalSafeHud,
    keyframes,
    keyframesRef,
    setKeyframes,
    setSelectedKeyframeId,
    trimStart,
    setTrimStart,
    trimEnd,
    setTrimEnd,
    resolvedTrimStartSec,
    isSourceAbove1080p,
    sourceResTag,
    checkpointCount,
    isMuted,
    setIsPlaying,
    setShowNewVideoFramesPrompt,
    exportMaxDim,
    setExportMaxDim,
    exportQuality,
    setExportQuality,
    clearFreezeTimer,
    pushHistory,
    showToast,
    clearToast,
    onHydrateExplicitVerticalSafe,
  } = params;

  const [savedDraftAvailable, setSavedDraftAvailable] =
    useState<AnnotatorProjectV2 | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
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
  const exportTargetTag =
    exportMaxDim === 1920 && isSourceAbove1080p ? "1080p" : sourceResTag;

  // Hydrate saved non-clip-specific export preferences (defaulting constrained mobile to 1080p standard)
  useEffect(() => {
    const prefs = loadVideoLabExportPrefs();
    let hasStoredPrefs: boolean;
    try {
      hasStoredPrefs =
        typeof localStorage !== "undefined" &&
        Boolean(localStorage.getItem(VIDEO_LAB_EXPORT_PREFS_KEY));
    } catch {
      hasStoredPrefs = false;
    }
    const constrainedMobile = isConstrainedMobileVideoDevice();
    if (!hasStoredPrefs && constrainedMobile) {
      setExportMaxDim(1920);
      setExportQuality("standard");
    } else {
      setExportQuality(prefs.quality);
    }
    setExportIncludeAudio(prefs.includeAudio);
    setFreezeSfx(prefs.freezeSfx);
    setShowWatermark(prefs.showWatermark);
  }, [setExportMaxDim, setExportQuality, setFreezeSfx, setShowWatermark]);

  const applyHydratedProject = useCallback(
    (project: AnnotatorProjectV2, preserveExistingCourse = false) => {
      if (project.courseName && (!preserveExistingCourse || !courseName.trim())) {
        setCourseName(project.courseName);
      }
      setFps(project.fps);
      setDefaultFreezeDuration(project.defaultFreezeDuration);
      setShowHudOverlay(project.showHudOverlay);
      setKeyframes(project.keyframes);
      setTrimStart(project.trimStart ?? 0);
      setTrimEnd(project.trimEnd ?? null);
      if (project.autoCaptions !== undefined) setAutoCaptions(project.autoCaptions);
      if (project.showLiveTimer !== undefined) setShowLiveTimer(project.showLiveTimer);
      if (project.freezeSfx !== undefined) setFreezeSfx(project.freezeSfx);
      if (project.verticalSafeHud !== undefined) {
        setVerticalSafeHud(project.verticalSafeHud);
        onHydrateExplicitVerticalSafe?.(true);
      } else {
        onHydrateExplicitVerticalSafe?.(false);
      }
      setSelectedKeyframeId(project.keyframes[0]?.id ?? null);
      setSavedDraftAvailable(null);
    },
    [
      courseName,
      onHydrateExplicitVerticalSafe,
      setAutoCaptions,
      setCourseName,
      setDefaultFreezeDuration,
      setFps,
      setFreezeSfx,
      setKeyframes,
      setSelectedKeyframeId,
      setShowHudOverlay,
      setShowLiveTimer,
      setTrimEnd,
      setTrimStart,
      setVerticalSafeHud,
    ],
  );

  // Check for stateless shared #draft=asr2... proposal link first, falling back to localStorage draft
  useEffect(() => {
    try {
      const sharedUrlDraft =
        (typeof window !== "undefined"
          ? decodeAnnotatorDraftParam(window.location.hash)
          : null) || decodeAnnotatorDraftParam(draftQueryParam);

      if (sharedUrlDraft && sharedUrlDraft.keyframes.length > 0) {
        applyHydratedProject(
          sharedUrlDraft,
          Boolean(initialCourseOverride?.trim()),
        );
        showToast(
          `Loaded shared proposal (${sharedUrlDraft.keyframes.length} checkpoints) — add video clip to edit.`,
        );
        return;
      }

      const raw = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = parseAnnotatorProject(JSON.parse(raw));
      if (parsed && parsed.keyframes.length > 0) {
        setSavedDraftAvailable(parsed);
      }
    } catch {
      // Ignore invalid localStorage / hash draft
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
    };
  }, []);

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
        applyHydratedProject(parsed, false);
        setShowNewVideoFramesPrompt(false);
        showToast(
          `Loaded ${parsed.keyframes.length} freeze frames from ${file.name}.`,
        );
      } catch {
        showToast("Could not parse JSON file.");
      }
    },
    [applyHydratedProject, pushHistory, setShowNewVideoFramesPrompt, showToast],
  );

  const handleRestoreDraft = useCallback(() => {
    if (!savedDraftAvailable) return;
    pushHistory();
    applyHydratedProject(savedDraftAvailable, false);
    showToast(`Restored ${savedDraftAvailable.keyframes.length} freeze frames.`);
  }, [applyHydratedProject, pushHistory, savedDraftAvailable, showToast]);

  const handleDismissDraft = useCallback(() => {
    setSavedDraftAvailable(null);
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const buildCurrentProject = useCallback(
    (): AnnotatorProjectV2 => ({
      version: 2,
      courseName: courseName.trim(),
      sourceFilename: videoFilename,
      fps,
      defaultFreezeDuration,
      showHudOverlay,
      keyframes: sortKeyframes(keyframes),
      trimStart: resolvedTrimStartSec,
      trimEnd,
      autoCaptions,
      showLiveTimer,
      freezeSfx,
      verticalSafeHud,
      updatedAt: new Date().toISOString(),
    }),
    [
      autoCaptions,
      courseName,
      defaultFreezeDuration,
      fps,
      freezeSfx,
      keyframes,
      resolvedTrimStartSec,
      showHudOverlay,
      showLiveTimer,
      trimEnd,
      verticalSafeHud,
      videoFilename,
    ],
  );

  const handleExportProjectJson = useCallback(() => {
    const project = buildCurrentProject();
    const blob = new Blob([JSON.stringify(project, null, 2)], {
      type: "application/json",
    });
    const base = slugifyFilenamePart(courseName, "asr-course");
    triggerBlobDownload(blob, `${base}_rules.asr.json`);
    showToast("Saved draft backup (.json).");
  }, [buildCurrentProject, courseName, showToast]);

  const handleCopyDraftLink = useCallback(() => {
    if (keyframesRef.current.length === 0) {
      showToast("Add at least 1 checkpoint before copying a proposal link.");
      return;
    }
    const project = buildCurrentProject();
    const token = encodeAnnotatorDraftParam(project);
    const url = new URL(window.location.href);
    url.searchParams.set("tool", "checkpoints");
    if (project.courseName) {
      url.searchParams.set("course", project.courseName);
    } else {
      url.searchParams.delete("course");
    }
    url.hash = `draft=${token}`;
    const shareUrl = url.toString();
    try {
      window.history.replaceState(
        null,
        "",
        `${url.pathname}${url.search}${url.hash}`,
      );
    } catch {
      // Ignore history replace failures in restricted iframes
    }
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      void navigator.clipboard.writeText(shareUrl).then(
        () => {
          triggerVideoLabTactileTick("snap", !isMuted);
          showToast("Copied editable proposal link.");
        },
        () => {
          showToast(
            "Updated URL with proposal draft — copy link from address bar.",
          );
        },
      );
    } else {
      showToast("Updated URL with proposal draft — copy link from address bar.");
    }
  }, [buildCurrentProject, isMuted, keyframesRef, showToast]);

  const handleStartMp4Export = useCallback(async () => {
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

    const releaseWakeLock = await acquireVideoExportWakeLock();
    const hibernatedStage = hibernateHtmlVideoDecoders([videoRef.current]);

    try {
      const result = await exportRulesMp4({
        videoUrl: videoSrc,
        sourceFile,
        sourceMeta,
        keyframes: sortKeyframes(keyframes),
        fps,
        maxDimension: exportMaxDim,
        quality: exportQuality,
        includeAudio: exportIncludeAudio,
        showHudOverlay,
        courseName,
        trimStart: resolvedTrimStartSec,
        trimEnd,
        showLiveTimer,
        freezeSfx,
        showWatermark,
        verticalSafeHud,
        signal: controller.signal,
        onProgress: (p) => setMp4Progress(p),
      });
      setMp4Progress(null);
      const shareTitle = courseName.trim() || "APEX SPEED RUN Course";
      const delivery = await deliverCompletedMp4Export(
        result.blob,
        result.filename,
        shareTitle,
      );
      const resTag = formatResolutionTag(result.width, result.height);
      const constrainedMobile = isConstrainedMobileVideoDevice();
      if (delivery === "needs-manual-save") {
        const url = URL.createObjectURL(result.blob);
        setMp4Result({ result, url });
        setShowExportModal(true);
        showToast(
          `Rendered ${resTag} MP4 in ${result.renderTimeSec.toFixed(2)}s. Tap Save Video.`,
        );
      } else {
        if (!constrainedMobile) {
          const url = URL.createObjectURL(result.blob);
          setMp4Result({ result, url });
        }
        setShowExportModal(false);
        if (delivery === "auto-shared") {
          showToast(
            `Saved ${resTag} MP4 (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB in ${result.renderTimeSec.toFixed(2)}s).`,
          );
        } else {
          showToast(
            `Downloaded ${resTag} MP4 (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB in ${result.renderTimeSec.toFixed(2)}s).`,
          );
        }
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
    } finally {
      await hibernatedStage.restore();
      await releaseWakeLock();
    }
  }, [
    clearFreezeTimer,
    courseName,
    exportIncludeAudio,
    exportMaxDim,
    exportQuality,
    exportTargetTag,
    fps,
    freezeSfx,
    keyframes,
    resolvedTrimStartSec,
    setIsPlaying,
    showHudOverlay,
    showLiveTimer,
    showToast,
    showWatermark,
    sourceFile,
    sourceMeta,
    trimEnd,
    verticalSafeHud,
    videoRef,
    videoSrc,
  ]);

  const handleCancelMp4Export = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const handleSetCourseFromAnnotator = useCallback(() => {
    clearFreezeTimer();
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      videoRef.current.muted = true;
    }
    setIsPlaying(false);
    setShowExportModal(false);
    clearToast();
    openCourseSubmitFromAnnotator({
      courseName,
      checkpointCount,
      fps,
      mp4Result,
      sourceFile,
    });
  }, [
    checkpointCount,
    clearFreezeTimer,
    clearToast,
    courseName,
    fps,
    mp4Result,
    setIsPlaying,
    sourceFile,
    videoRef,
  ]);

  const handleExportGuideSheet = useCallback(async () => {
    if (!videoSrc || keyframes.length === 0) return;
    setIsExportingGuide(true);
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setIsPlaying(false);
    }
    const hibernatedStage = hibernateHtmlVideoDecoders([videoRef.current]);
    try {
      const { blob, filename } = await exportCheckpointGuideSheetPng({
        videoUrl: videoSrc,
        sourceMeta,
        keyframes,
        showHudOverlay,
        courseName,
      });
      triggerBlobDownload(blob, filename);
      showToast("Exported checkpoint guide PNG.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Guide export failed.");
    } finally {
      await hibernatedStage.restore();
      setIsExportingGuide(false);
    }
  }, [
    courseName,
    keyframes,
    setIsPlaying,
    showHudOverlay,
    showToast,
    sourceMeta,
    videoRef,
    videoSrc,
  ]);

  const handleExportCoverPng = useCallback(async () => {
    if (!videoSrc || keyframes.length === 0) return;
    setIsExportingCover(true);
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
      setIsPlaying(false);
    }
    const hibernatedStage = hibernateHtmlVideoDecoders([videoRef.current]);
    try {
      const { blob, filename } = await exportCoverFramePng({
        videoUrl: videoSrc,
        sourceMeta,
        keyframes,
        courseName,
      });
      triggerBlobDownload(blob, filename);
      showToast("Exported course cover PNG.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cover export failed.");
    } finally {
      await hibernatedStage.restore();
      setIsExportingCover(false);
    }
  }, [
    courseName,
    keyframes,
    setIsPlaying,
    showToast,
    sourceMeta,
    videoRef,
    videoSrc,
  ]);

  const handleExportSingleStill = useCallback(
    async (kf: AnnotatorKeyframe) => {
      if (!videoSrc) return;
      if (videoRef.current && !videoRef.current.paused) {
        videoRef.current.pause();
        setIsPlaying(false);
      }
      const hibernatedStage = hibernateHtmlVideoDecoders([videoRef.current]);
      try {
        const { blob, filename } = await exportSingleKeyframePng({
          videoUrl: videoSrc,
          sourceMeta,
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
      } finally {
        await hibernatedStage.restore();
      }
    },
    [
      courseName,
      keyframes,
      setIsPlaying,
      showHudOverlay,
      showToast,
      sourceMeta,
      verticalSafeHud,
      videoRef,
      videoSrc,
    ],
  );

  return {
    savedDraftAvailable,
    setSavedDraftAvailable,
    applyHydratedProject,
    showExportModal,
    setShowExportModal,
    exportIncludeAudio,
    setExportIncludeAudio,
    showMoreExportOptions,
    setShowMoreExportOptions,
    mp4Progress,
    mp4Error,
    setMp4Error,
    mp4Result,
    setMp4Result,
    isExportingGuide,
    isExportingCover,
    webCodecsSupported,
    exportTargetTag,
    handleImportJsonFile,
    handleRestoreDraft,
    handleDismissDraft,
    handleExportProjectJson,
    handleCopyDraftLink,
    handleStartMp4Export,
    handleCancelMp4Export,
    handleSetCourseFromAnnotator,
    handleExportGuideSheet,
    handleExportCoverPng,
    handleExportSingleStill,
  };
}
