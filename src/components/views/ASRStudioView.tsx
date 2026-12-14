import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { StudioSharedClip, StudioToolId } from "../../lib/studio-export";
import { StudioHeader } from "./studio/StudioHeader";
import { StudioHubLanding } from "./studio/StudioHubLanding";

const ASRVideoAnnotator = React.lazy(() =>
  import("./ASRVideoAnnotator").then((m) => ({ default: m.ASRVideoAnnotator })),
);
const ASRStopwatchTool = React.lazy(() =>
  import("./studio/ASRStopwatchTool").then((m) => ({
    default: m.ASRStopwatchTool,
  })),
);
const ASRCompareTool = React.lazy(() =>
  import("./studio/ASRCompareTool").then((m) => ({
    default: m.ASRCompareTool,
  })),
);

function StudioToolFallback() {
  return (
    <div className="flex-1 w-full min-h-[60dvh] flex items-center justify-center bg-zinc-950">
      <div className="w-9 h-9 border-3 border-orange-500 border-t-transparent rounded-full animate-spin opacity-80" />
    </div>
  );
}

export function resolveStudioToolFromParams(
  params: URLSearchParams,
): StudioToolId {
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

export function ASRStudioView(props: { theme?: "light" | "dark" }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTool = useMemo(
    () => resolveStudioToolFromParams(searchParams),
    [searchParams],
  );

  // Contextual utility action registered by Stopwatch (e.g., Replace clip)
  const [headerSecondaryAction, setHeaderSecondaryAction] = useState<{
    label: string;
    disabled?: boolean;
    onClick: () => void;
  } | null>(null);

  // Zero-reupload clip handoff buffers from Hub into Stopwatch, Compare, and Checkpoints
  const [pendingTimerFile, setPendingTimerFile] = useState<File | null>(null);
  const [promotedTimerClip, setPromotedTimerClip] =
    useState<StudioSharedClip | null>(null);
  const [pendingCompareFiles, setPendingCompareFiles] = useState<File[] | null>(
    null,
  );
  const [promotedCompareClip, setPromotedCompareClip] =
    useState<StudioSharedClip | null>(null);
  const [pendingCheckpointFile, setPendingCheckpointFile] =
    useState<File | null>(null);
  const [pendingCheckpointCourse, setPendingCheckpointCourse] = useState<
    string | undefined
  >(undefined);

  // Session clip memory so returning to Hub lets you reuse a loaded clip in 1 tap
  const [sessionClip, setSessionClip] = useState<StudioSharedClip | null>(null);

  const handleSelectTool = useCallback(
    (nextTool: StudioToolId) => {
      setHeaderSecondaryAction(null);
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

  if (activeTool === "checkpoints") {
    return (
      <React.Suspense fallback={<StudioToolFallback />}>
        <ASRVideoAnnotator
          theme={props.theme}
          onBackToStudioHub={() => handleSelectTool("hub")}
          onSelectStudioTool={handleSelectTool}
          initialFile={pendingCheckpointFile}
          initialCourseOverride={pendingCheckpointCourse}
          sessionClip={sessionClip}
          onSessionClipChange={setSessionClip}
          onConsumeInitialFile={() => {
            setPendingCheckpointFile(null);
            setPendingCheckpointCourse(undefined);
          }}
        />
      </React.Suspense>
    );
  }

  return (
    <div className="w-full h-dvh overflow-hidden flex flex-col bg-zinc-950 text-zinc-100">
      <StudioHeader
        activeTool={activeTool}
        onSelectTool={handleSelectTool}
        secondaryAction={activeTool === "timer" ? headerSecondaryAction : null}
      />

      {activeTool === "hub" && (
        <StudioHubLanding
          onSelectTool={handleSelectTool}
          sessionClip={sessionClip}
          onOpenSessionClipInTool={(targetTool, clip) => {
            if (targetTool === "timer") {
              setPromotedTimerClip(clip);
              handleSelectTool("timer");
            } else if (targetTool === "compare") {
              setPromotedCompareClip(clip);
              handleSelectTool("compare");
            } else {
              setPendingCheckpointFile(clip.file);
              setPendingCheckpointCourse(clip.courseName || clip.label);
              handleSelectTool("checkpoints");
            }
          }}
          onQuickLoadStopwatchFile={(file) => {
            setPendingTimerFile(file);
            handleSelectTool("timer");
          }}
          onQuickLoadCompareFiles={(files) => {
            setPendingCompareFiles(files);
            handleSelectTool("compare");
          }}
          onQuickLoadCheckpointFile={(file) => {
            setPendingCheckpointFile(file);
            handleSelectTool("checkpoints");
          }}
        />
      )}

      {activeTool === "timer" && (
        <React.Suspense fallback={<StudioToolFallback />}>
          <ASRStopwatchTool
            initialFile={pendingTimerFile}
            onConsumeInitialFile={() => setPendingTimerFile(null)}
            promotedClip={promotedTimerClip}
            onConsumePromotedClip={() => setPromotedTimerClip(null)}
            sessionClip={sessionClip}
            onSessionClipChange={setSessionClip}
            onRegisterReplaceTrigger={setHeaderSecondaryAction}
          />
        </React.Suspense>
      )}

      {activeTool === "compare" && (
        <React.Suspense fallback={<StudioToolFallback />}>
          <ASRCompareTool
            initialFiles={pendingCompareFiles}
            onConsumeInitialFiles={() => setPendingCompareFiles(null)}
            promotedClip={promotedCompareClip}
            onConsumePromotedClip={() => setPromotedCompareClip(null)}
            sessionClip={sessionClip}
            onSessionClipChange={setSessionClip}
          />
        </React.Suspense>
      )}
    </div>
  );
}
