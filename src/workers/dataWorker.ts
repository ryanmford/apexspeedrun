import {
  buildSimulatorContext,
  computeAllState,
  computeLiveLadderWindow,
  computeSimulatedGlobalImpact,
  computeSimulatedGlobalImpactFromContext,
  type SimulatorContext,
} from "../lib/asr-data-compute";

let cachedSimContext: { key: string; ctx: SimulatorContext } | null = null;

self.onmessage = (e: MessageEvent) => {
  const { type, payload, requestId } = e.data || {};

  if (type === "PROCESS_AND_COMPUTE") {
    try {
      const finalState = computeAllState(payload);
      self.postMessage({
        type: "COMPUTE_ALL_READY",
        requestId,
        payload: finalState,
      });
    } catch (err) {
      self.postMessage({
        type: "COMPUTE_ERROR",
        requestId,
        error: err instanceof Error ? err.message : "Worker compute failed",
      });
    }
  } else if (type === "INIT_SIM_CONTEXT") {
    try {
      const {
        contextKey,
        courseName,
        records,
        fullLeaderboards,
        athletePool,
        originalRanks,
      } = payload || {};
      cachedSimContext = {
        key: String(contextKey || ""),
        ctx: buildSimulatorContext(
          courseName || "",
          records || [],
          fullLeaderboards || {},
          athletePool || [],
          originalRanks || {},
        ),
      };
    } catch {
      cachedSimContext = null;
    }
  } else if (type === "COMPUTE_LIVE_LADDER") {
    try {
      const {
        requestId: ladderRequestId,
        contextKey,
        records,
        myKey,
        myName,
        deferredTargetTime,
        simulatedPts,
        athletePool,
        courseRecord,
        selectedAthleteKey,
        globalImpactInput,
      } = payload;

      const activeCtx =
        contextKey && cachedSimContext?.key === contextKey
          ? cachedSimContext.ctx
          : null;

      const resolvedRecords = activeCtx ? activeCtx.records : records || [];
      const resolvedPool = activeCtx ? activeCtx.athletePool : athletePool || [];

      const result = computeLiveLadderWindow(
        resolvedRecords,
        myKey,
        myName,
        deferredTargetTime,
        simulatedPts,
        resolvedPool,
        courseRecord,
      );

      let globalImpact = null;
      if (activeCtx && selectedAthleteKey) {
        const athlete = activeCtx.athleteByKey.get(selectedAthleteKey);
        if (athlete && activeCtx.courseName) {
          globalImpact = computeSimulatedGlobalImpactFromContext(
            activeCtx,
            athlete,
            deferredTargetTime,
            courseRecord,
          );
        }
      } else if (
        globalImpactInput?.selectedAthlete &&
        globalImpactInput?.courseName
      ) {
        globalImpact = computeSimulatedGlobalImpact(
          globalImpactInput.selectedAthlete,
          deferredTargetTime,
          globalImpactInput.courseName,
          globalImpactInput.fullLeaderboards || {},
          resolvedPool,
          courseRecord,
          globalImpactInput.originalRanks || {},
        );
      }

      self.postMessage({
        type: "LIVE_LADDER_READY",
        payload: { requestId: ladderRequestId, result, globalImpact },
      });
    } catch (err) {
      self.postMessage({
        type: "LIVE_LADDER_ERROR",
        payload: {
          requestId: payload?.requestId,
          error:
            err instanceof Error ? err.message : "Live ladder compute failed",
        },
      });
    }
  }
};
