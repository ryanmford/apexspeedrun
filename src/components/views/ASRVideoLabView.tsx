import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type {
  VideoLabSharedClip,
  VideoLabToolId,
} from "../../lib/video-lab-export";
import { setVideoLabSessionReloadLock } from "../../lib/pwa-reload-guard";
import { useAppStore } from "../../store/useAppStore";
import {
  VideoLabHeader,
  type VideoLabHeaderConfig,
} from "./video-lab/VideoLabHeader";
import { InAppBrowserEscapeBanner } from "./video-lab/InAppBrowserEscapeBanner";
import { VideoLabHubLanding } from "./video-lab/VideoLabHubLanding";
import { VideoLabGuideModal } from "./video-lab/VideoLabGuideModal";
import { lazyWithRetry } from "../../lib/lazy-with-retry";

const ASRVideoAnnotator = lazyWithRetry(() =>
  import("./ASRVideoAnnotator").then((m) => ({ default: m.ASRVideoAnnotator })),
);
const ASRStopwatchTool = lazyWithRetry(() =>
  import("./video-lab/ASRStopwatchTool").then((m) => ({
    default: m.ASRStopwatchTool,
  })),
);
const ASRCompareTool = lazyWithRetry(() =>
  import("./video-lab/ASRCompareTool").then((m) => ({
    default: m.ASRCompareTool,
  })),
);

function VideoLabToolFallback() {
  return (
    <div className="flex-1 w-full min-h-[60dvh] flex items-center justify-center bg-[#030303] text-zinc-100 [color-scheme:dark]">
      <div className="w-9 h-9 border-3 border-orange-500 border-t-transparent rounded-full animate-spin opacity-80" />
    </div>
  );
}

function isSameHeaderAction(
  a?: VideoLabHeaderConfig["primaryAction"],
  b?: VideoLabHeaderConfig["primaryAction"],
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.label === b.label &&
    Boolean(a.disabled) === Boolean(b.disabled) &&
    a.onClick === b.onClick &&
    a.onOpenOptions === b.onOpenOptions &&
    a.optionsAriaLabel === b.optionsAriaLabel &&
    a.progressPercent === b.progressPercent &&
    a.onCancelProgress === b.onCancelProgress
  );
}

const VIDEO_LAB_TOOL_SWITCH_OPTIONS = [
  { id: "timer", label: "Stopwatch" },
  { id: "compare", label: "Compare" },
  { id: "checkpoints", label: "Checkpoints" },
] as const;

export function isSameHeaderConfig(
  a: VideoLabHeaderConfig | null,
  b: VideoLabHeaderConfig | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.centerContent === b.centerContent &&
    isSameHeaderAction(a.secondaryAction, b.secondaryAction) &&
    isSameHeaderAction(a.primaryAction, b.primaryAction)
  );
}

export function isSameSessionClip(
  a: VideoLabSharedClip | null,
  b: VideoLabSharedClip | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.file === b.file &&
    a.objectUrl === b.objectUrl &&
    a.filename === b.filename &&
    a.meta === b.meta &&
    a.durationSec === b.durationSec &&
    a.width === b.width &&
    a.height === b.height &&
    a.fps === b.fps &&
    a.startSec === b.startSec &&
    a.stopSec === b.stopSec &&
    a.label === b.label &&
    a.courseName === b.courseName
  );
}

export function resolveVideoLabToolFromParams(
  params: URLSearchParams,
): VideoLabToolId {
  const rawTool = (params.get("tool") || "").trim().toLowerCase();
  if (rawTool === "timer" || rawTool === "stopwatch") return "timer";
  if (rawTool === "compare" || rawTool === "side-by-side") return "compare";
  if (
    rawTool === "checkpoints" ||
    rawTool === "rules" ||
    rawTool === "annotator"
  ) {
    return "checkpoints";
  }
  // Preserve direct ?course=... deep links straight into Course Checkpoints
  if ((params.get("course") || "").trim().length > 0) {
    return "checkpoints";
  }
  return "hub";
}

export function ASRVideoLabView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTool = useMemo(
    () => resolveVideoLabToolFromParams(searchParams),
    [searchParams],
  );

  // Contextual header controls registered by active tool (Load/Replace, center layout switcher, Export)
  const [headerConfig, setHeaderConfig] =
    useState<VideoLabHeaderConfig | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  const handleRegisterHeaderConfig = useCallback(
    (next: VideoLabHeaderConfig | null) => {
      setHeaderConfig((prev) => (isSameHeaderConfig(prev, next) ? prev : next));
    },
    [],
  );

  // Zero-reupload clip handoff buffers from Hub into Stopwatch, Compare, and Checkpoints
  const [pendingTimerFile, setPendingTimerFile] = useState<File | null>(null);
  const [promotedTimerClip, setPromotedTimerClip] =
    useState<VideoLabSharedClip | null>(null);
  const [pendingCompareFiles, setPendingCompareFiles] = useState<File[] | null>(
    null,
  );
  const [promotedCompareClip, setPromotedCompareClip] =
    useState<VideoLabSharedClip | null>(null);
  const [pendingCheckpointFile, setPendingCheckpointFile] =
    useState<File | null>(null);
  const [pendingCheckpointCourse, setPendingCheckpointCourse] = useState<
    string | undefined
  >(undefined);
  const [pendingCheckpointMarks, setPendingCheckpointMarks] = useState<{
    startSec: number | null;
    stopSec: number | null;
  } | null>(null);

  // Session clip memory so returning to Hub or switching tools reuses a loaded clip in 1 tap
  const [sessionClip, setSessionClip] = useState<VideoLabSharedClip | null>(null);

  const handleSessionClipChange = useCallback(
    (next: VideoLabSharedClip | null) => {
      setSessionClip((prev) => (isSameSessionClip(prev, next) ? prev : next));
    },
    [],
  );

  const navigateToTool = useCallback(
    (nextTool: VideoLabToolId) => {
      setHeaderConfig(null);
      const next = new URLSearchParams(searchParams);
      if (nextTool === "hub") {
        next.delete("tool");
        next.delete("course");
      } else {
        next.set("tool", nextTool);
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  // Consume zero-reupload File handoff sent from ASRSubmitModal ("Frame-time in Lab →")
  const pendingLabHandoff = useAppStore((s) => s.pendingLabHandoff);
  const setPendingLabHandoff = useAppStore((s) => s.setPendingLabHandoff);

  useEffect(() => {
    if (!pendingLabHandoff) return;
    const hasTimingMarks =
      typeof pendingLabHandoff.startSec === "number" ||
      typeof pendingLabHandoff.stopSec === "number";
    if (pendingLabHandoff.tool === "checkpoints") {
      setPendingCheckpointFile(pendingLabHandoff.file);
      if (pendingLabHandoff.courseName) {
        setPendingCheckpointCourse(pendingLabHandoff.courseName);
      }
      if (hasTimingMarks) {
        setPendingCheckpointMarks({
          startSec: pendingLabHandoff.startSec ?? null,
          stopSec: pendingLabHandoff.stopSec ?? null,
        });
      }
      if (activeTool !== "checkpoints") {
        navigateToTool("checkpoints");
      }
    } else {
      if (hasTimingMarks || pendingLabHandoff.courseName || pendingLabHandoff.label) {
        setPromotedTimerClip({
          file: pendingLabHandoff.file,
          objectUrl: "",
          filename: pendingLabHandoff.file.name,
          meta: null,
          durationSec: 0,
          width: 1920,
          height: 1080,
          fps: 60,
          startSec: pendingLabHandoff.startSec ?? null,
          stopSec: pendingLabHandoff.stopSec ?? null,
          label: pendingLabHandoff.label,
          courseName: pendingLabHandoff.courseName,
        });
      } else {
        setPendingTimerFile(pendingLabHandoff.file);
      }
      if (activeTool !== "timer") {
        navigateToTool("timer");
      }
    }
    setPendingLabHandoff(null);
  }, [activeTool, navigateToTool, pendingLabHandoff, setPendingLabHandoff]);

  const handleOpenClipInTool = useCallback(
    (targetTool: Exclude<VideoLabToolId, "hub">, clip: VideoLabSharedClip) => {
      if (targetTool === "timer") {
        setPromotedTimerClip(clip);
        navigateToTool("timer");
      } else if (targetTool === "compare") {
        setPromotedCompareClip(clip);
        navigateToTool("compare");
      } else {
        setPendingCheckpointFile(clip.file);
        setPendingCheckpointCourse(clip.courseName || clip.label);
        setPendingCheckpointMarks({
          startSec: clip.startSec,
          stopSec: clip.stopSec,
        });
        navigateToTool("checkpoints");
      }
    },
    [navigateToTool],
  );

  const handleSelectTool = useCallback(
    (nextTool: VideoLabToolId) => {
      // Carry loaded sessionClip across in 1 click when selecting any tool from Hub or switching editors
      if (nextTool !== "hub" && nextTool !== activeTool && sessionClip) {
        handleOpenClipInTool(nextTool, sessionClip);
        return;
      }
      navigateToTool(nextTool);
    },
    [activeTool, handleOpenClipInTool, navigateToTool, sessionClip],
  );

  const handleBackToHub = useCallback(() => {
    navigateToTool("hub");
  }, [navigateToTool]);

  const handleConsumeCheckpointFile = useCallback(() => {
    setPendingCheckpointFile(null);
    setPendingCheckpointCourse(undefined);
    setPendingCheckpointMarks(null);
  }, []);

  const handleClearSessionClip = useCallback(() => {
    setSessionClip(null);
  }, []);

  const handleConsumeTimerFile = useCallback(() => {
    setPendingTimerFile(null);
  }, []);

  const handleConsumePromotedTimerClip = useCallback(() => {
    setPromotedTimerClip(null);
  }, []);

  const handleConsumeCompareFiles = useCallback(() => {
    setPendingCompareFiles(null);
  }, []);

  const handleConsumePromotedCompareClip = useCallback(() => {
    setPromotedCompareClip(null);
  }, []);

  // Sync document title across Video Lab Hub and active tools
  useEffect(() => {
    if (activeTool === "checkpoints") return; // Managed dynamically by ASRVideoAnnotator
    const label =
      activeTool === "timer"
        ? "Stopwatch Timer — ASR Video Lab"
        : activeTool === "compare"
          ? "Side-by-Side Compare — ASR Video Lab"
          : "ASR Video Lab — APEX SPEED RUN";
    document.title = label;
  }, [activeTool]);

  const hasActiveLabSession = Boolean(
    activeTool !== "hub" ||
      sessionClip ||
      pendingTimerFile ||
      promotedTimerClip ||
      pendingCompareFiles ||
      promotedCompareClip ||
      pendingCheckpointFile,
  );

  useEffect(() => {
    setVideoLabSessionReloadLock(hasActiveLabSession);
    return () => {
      setVideoLabSessionReloadLock(false);
    };
  }, [hasActiveLabSession]);

  if (activeTool === "checkpoints") {
    return (
      <React.Suspense fallback={<VideoLabToolFallback />}>
        <ASRVideoAnnotator
          onBackToVideoLabHub={handleBackToHub}
          onSelectVideoLabTool={handleSelectTool}
          initialFile={pendingCheckpointFile}
          initialCourseOverride={pendingCheckpointCourse}
          initialTimingMarks={pendingCheckpointMarks}
          sessionClip={sessionClip}
          onSessionClipChange={handleSessionClipChange}
          onConsumeInitialFile={handleConsumeCheckpointFile}
        />
      </React.Suspense>
    );
  }

  const activeHeader = activeTool === "hub" ? null : headerConfig;

  return (
    <div
      data-asr-no-page-zoom="true"
      className="w-full h-dvh overflow-hidden flex flex-col bg-[#030303] text-zinc-100 [color-scheme:dark]"
    >
      <VideoLabHeader
        activeTool={activeTool}
        onSelectTool={handleSelectTool}
        toolSwitchOptions={VIDEO_LAB_TOOL_SWITCH_OPTIONS}
        centerContent={activeHeader?.centerContent}
        secondaryAction={activeHeader?.secondaryAction}
        primaryAction={activeHeader?.primaryAction}
        onOpenGuide={() => setGuideOpen(true)}
      />
      <InAppBrowserEscapeBanner />

      {activeTool === "hub" && (
        <VideoLabHubLanding
          onSelectTool={handleSelectTool}
          sessionClip={sessionClip}
          onOpenSessionClipInTool={handleOpenClipInTool}
          onClearSessionClip={handleClearSessionClip}
          onOpenGuide={() => setGuideOpen(true)}
          onQuickLoadStopwatchFile={(file) => {
            setPendingTimerFile(file);
            navigateToTool("timer");
          }}
          onQuickLoadCompareFiles={(files) => {
            setPendingCompareFiles(files);
            navigateToTool("compare");
          }}
          onQuickLoadCheckpointFile={(file) => {
            setPendingCheckpointFile(file);
            navigateToTool("checkpoints");
          }}
        />
      )}

      {activeTool === "timer" && (
        <React.Suspense fallback={<VideoLabToolFallback />}>
          <ASRStopwatchTool
            initialFile={pendingTimerFile}
            onConsumeInitialFile={handleConsumeTimerFile}
            promotedClip={promotedTimerClip}
            onConsumePromotedClip={handleConsumePromotedTimerClip}
            sessionClip={sessionClip}
            onSessionClipChange={handleSessionClipChange}
            onRegisterHeaderConfig={handleRegisterHeaderConfig}
          />
        </React.Suspense>
      )}

      {activeTool === "compare" && (
        <React.Suspense fallback={<VideoLabToolFallback />}>
          <ASRCompareTool
            initialFiles={pendingCompareFiles}
            onConsumeInitialFiles={handleConsumeCompareFiles}
            promotedClip={promotedCompareClip}
            onConsumePromotedClip={handleConsumePromotedCompareClip}
            sessionClip={sessionClip}
            onSessionClipChange={handleSessionClipChange}
            onRegisterHeaderConfig={handleRegisterHeaderConfig}
          />
        </React.Suspense>
      )}

      <VideoLabGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onStartCheckpoints={() => handleSelectTool("checkpoints")}
      />
    </div>
  );
}
