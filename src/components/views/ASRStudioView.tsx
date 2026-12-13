import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { StudioSharedClip, StudioToolId } from "../../lib/studio-export";
import { ASRVideoAnnotator } from "./ASRVideoAnnotator";
import { StudioHeader } from "./studio/StudioHeader";
import { StudioHubLanding } from "./studio/StudioHubLanding";
import { ASRStopwatchTool } from "./studio/ASRStopwatchTool";
import { ASRCompareTool } from "./studio/ASRCompareTool";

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

  // Header primary action registered by active tool (Stopwatch or Compare)
  const [headerPrimaryAction, setHeaderPrimaryAction] = useState<{
    label: string;
    disabled: boolean;
    onClick: () => void;
  } | null>(null);

  // Zero-reupload clip handoff buffers across Hub, Stopwatch, Compare, and Checkpoints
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

  // Session clip memory so switching tabs via header lets you reuse your loaded clip in 1 tap
  const [sessionClip, setSessionClip] = useState<StudioSharedClip | null>(null);

  const handleSelectTool = useCallback(
    (nextTool: StudioToolId) => {
      setHeaderPrimaryAction(null);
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

  // Sync document title across Studio Hub and active tools
  useEffect(() => {
    if (activeTool === "checkpoints") return; // Managed dynamically by ASRVideoAnnotator
    const label =
      activeTool === "timer"
        ? "Stopwatch Timer — ASR Studio"
        : activeTool === "compare"
          ? "Side-by-Side Compare — ASR Studio"
          : "ASR Studio — APEX SPEED RUN";
    document.title = label;
  }, [activeTool]);

  if (activeTool === "checkpoints") {
    return (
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
    );
  }

  return (
    <div
      className={
        activeTool === "hub"
          ? "w-full h-dvh overflow-hidden flex flex-col bg-zinc-950 text-zinc-100"
          : "w-full min-h-dvh lg:h-dvh overflow-x-hidden lg:overflow-hidden flex flex-col bg-zinc-950 text-zinc-100"
      }
    >
      <StudioHeader
        activeTool={activeTool}
        onSelectTool={handleSelectTool}
        primaryAction={activeTool === "hub" ? null : headerPrimaryAction}
      />

      {activeTool === "hub" && (
        <StudioHubLanding
          onSelectTool={handleSelectTool}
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
        <ASRStopwatchTool
          initialFile={pendingTimerFile}
          onConsumeInitialFile={() => setPendingTimerFile(null)}
          promotedClip={promotedTimerClip}
          onConsumePromotedClip={() => setPromotedTimerClip(null)}
          sessionClip={sessionClip}
          onSessionClipChange={setSessionClip}
          onRegisterExportTrigger={setHeaderPrimaryAction}
          onPromoteToCompare={(clip) => {
            setSessionClip(clip);
            setPromotedCompareClip(clip);
            handleSelectTool("compare");
          }}
          onPromoteToCheckpoints={(clip) => {
            setSessionClip(clip);
            setPendingCheckpointFile(clip.file);
            setPendingCheckpointCourse(clip.courseName);
            handleSelectTool("checkpoints");
          }}
        />
      )}

      {activeTool === "compare" && (
        <ASRCompareTool
          initialFiles={pendingCompareFiles}
          onConsumeInitialFiles={() => setPendingCompareFiles(null)}
          promotedClip={promotedCompareClip}
          onConsumePromotedClip={() => setPromotedCompareClip(null)}
          sessionClip={sessionClip}
          onSessionClipChange={setSessionClip}
          onPromoteToTimer={(clip) => {
            setSessionClip(clip);
            setPromotedTimerClip(clip);
            handleSelectTool("timer");
          }}
          onPromoteToCheckpoints={(file, label) => {
            setPendingCheckpointFile(file);
            setPendingCheckpointCourse(label);
            handleSelectTool("checkpoints");
          }}
          onRegisterExportTrigger={setHeaderPrimaryAction}
        />
      )}
    </div>
  );
}
