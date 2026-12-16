import { useEffect, useMemo, useState } from "react";
import { useDataStore } from "../store/useDataStore";
import {
  loadLocalReceipts,
  summarizeReceipts,
  type LocalSubmissionReceipt,
  type ReceiptSummaryCounts,
} from "../lib/submission-utils";

export interface LocalReceiptsSummaryState {
  receipts: LocalSubmissionReceipt[];
  summary: ReceiptSummaryCounts;
  /** Highest-priority status indicator color for dock/banner dot */
  indicatorTone: "rose" | "emerald" | "amber" | null;
}

export function useLocalReceiptsSummary(): LocalReceiptsSummaryState {
  const submissionStatuses = useDataStore((s) => s.submissionStatuses);
  const courseRunsHistory = useDataStore((s) => s.courseRunsHistory);
  const lbAT = useDataStore((s) => s.lbAT);
  const cMet = useDataStore((s) => s.cMet);

  const [receipts, setReceipts] = useState<LocalSubmissionReceipt[]>(() =>
    loadLocalReceipts(),
  );

  useEffect(() => {
    const sync = () => setReceipts(loadLocalReceipts());
    window.addEventListener("asr:receipts-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("asr:receipts-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const summary = useMemo(
    () =>
      summarizeReceipts(
        receipts,
        submissionStatuses,
        courseRunsHistory,
        lbAT,
        cMet,
      ),
    [receipts, submissionStatuses, courseRunsHistory, lbAT, cMet],
  );

  const indicatorTone: "rose" | "emerald" | "amber" | null =
    summary.rejected > 0
      ? "rose"
      : summary.approved > 0
        ? "emerald"
        : summary.pending > 0
          ? "amber"
          : null;

  return { receipts, summary, indicatorTone };
}
