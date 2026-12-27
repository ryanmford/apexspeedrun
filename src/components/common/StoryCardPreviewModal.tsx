import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, Share } from "lucide-react";
import { ASRModalShell } from "./ASRModalShell";
import { useAppStore } from "../../store/useAppStore";
import {
  blobToDataUrl,
  canCopyStoryCardToClipboard,
  canNativeShareStoryCard,
  copyStoryCardBlobToClipboard,
  downloadStoryCardBlob,
  nativeShareStoryCardBlob,
} from "../../lib/asr-story-card";
import { cn } from "../../lib/asr-utils";
import { useShareAction } from "../../hooks/useShareAction";
import { Z_LAYERS, isInAppWebView } from "../../lib/z-layers";

interface StoryCardPreviewModalProps {
  theme: "light" | "dark";
}

export const StoryCardPreviewModal: React.FC<StoryCardPreviewModalProps> = ({
  theme,
}) => {
  const preview = useAppStore((s) => s.storyCardPreview);
  const closePreview = useAppStore((s) => s.closeStoryCardPreview);

  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const {
    status: copyActionStatus,
    setFeedback: setCopyFeedback,
    reset: resetCopyFeedback,
  } = useShareAction(2000);
  const copyState: "idle" | "copied" | "failed" =
    copyActionStatus === "copied"
      ? "copied"
      : copyActionStatus === "failed"
        ? "failed"
        : "idle";
  const [downloadDone, setDownloadDone] = useState(false);
  const [showLongPressHint, setShowLongPressHint] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const downloadTimerRef = useRef<number | null>(null);
  const inAppBrowser = useMemo(() => isInAppWebView(), []);

  useEffect(() => {
    if (!preview?.blob) {
      setObjectUrl(null);
      setDataUrl(null);
      return;
    }
    let cancelled = false;
    const url = URL.createObjectURL(preview.blob);
    setObjectUrl(url);
    setDataUrl(null);
    resetCopyFeedback();
    setDownloadDone(false);
    setShowLongPressHint(inAppBrowser);
    setIsSharing(false);
    if (inAppBrowser) {
      void blobToDataUrl(preview.blob).then((encoded) => {
        if (!cancelled && encoded) {
          setDataUrl(encoded);
        }
      });
    }
    return () => {
      cancelled = true;
      URL.revokeObjectURL(url);
    };
  }, [preview, inAppBrowser, resetCopyFeedback]);

  useEffect(() => {
    return () => {
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
      }
    };
  }, []);

  const canShare = useMemo(
    () =>
      preview ? canNativeShareStoryCard(preview.blob, preview.filename) : false,
    [preview],
  );
  const canCopy = useMemo(() => canCopyStoryCardToClipboard(), []);

  if (!preview) return null;

  const scheduleDownloadReset = () => {
    if (downloadTimerRef.current !== null) {
      window.clearTimeout(downloadTimerRef.current);
    }
    downloadTimerRef.current = window.setTimeout(() => {
      setDownloadDone(false);
    }, 2000);
  };

  const handleShare = async () => {
    if (isSharing) return;
    setIsSharing(true);
    try {
      const outcome = await nativeShareStoryCardBlob(
        preview.blob,
        preview.filename,
        preview.shareTitle,
        dataUrl,
      );
      if (outcome === "shared") {
        closePreview();
      } else if (outcome === "downloaded") {
        setDownloadDone(true);
        if (inAppBrowser) setShowLongPressHint(true);
        scheduleDownloadReset();
      } else {
        setShowLongPressHint(true);
      }
    } catch {
      setShowLongPressHint(true);
    } finally {
      setIsSharing(false);
    }
  };

  const handleDownload = () => {
    try {
      const outcome = downloadStoryCardBlob(
        preview.blob,
        preview.filename,
        dataUrl,
      );
      if (outcome === "downloaded") {
        setDownloadDone(true);
        if (inAppBrowser) setShowLongPressHint(true);
        scheduleDownloadReset();
      } else {
        setShowLongPressHint(true);
      }
    } catch {
      setShowLongPressHint(true);
    }
  };

  const handleCopy = async () => {
    const ok = await copyStoryCardBlobToClipboard(preview.blob);
    setCopyFeedback(ok ? "copied" : "failed");
    if (!ok) setShowLongPressHint(true);
  };

  const secondaryBtnClass = cn(
    "min-h-[44px] px-3.5 rounded-xl border font-display font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
    theme === "dark"
      ? "bg-white/[0.04] hover:bg-white/[0.09] text-zinc-100 border-white/[0.08]"
      : "bg-black/[0.03] hover:bg-black/[0.07] text-zinc-900 border-black/[0.08]",
  );

  const primaryBtnClass =
    "min-h-[44px] flex-1 px-4 rounded-xl bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-display font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500 shadow-sm";

  return (
    <ASRModalShell
      isOpen={Boolean(preview)}
      onClose={closePreview}
      title="9:16 Story Card"
      subtitle={preview.shareTitle}
      theme={theme}
      maxWidthClass="max-w-sm"
      zLayer={Z_LAYERS.STORY_CARD}
      historySlotKind="lightbox"
      footer={
        <div className="flex items-center gap-2">
          {canShare ? (
            <>
              <button
                type="button"
                onClick={handleShare}
                disabled={isSharing}
                className={primaryBtnClass}
              >
                <Share size={15} strokeWidth={2.5} />
                <span>{isSharing ? "Sharing..." : "Share Story"}</span>
              </button>
              {canCopy && (
                <button
                  type="button"
                  onClick={handleCopy}
                  aria-label="Copy Story Card image"
                  title="Copy image to clipboard"
                  className={secondaryBtnClass}
                >
                  {copyState === "copied" ? (
                    <Check
                      size={15}
                      strokeWidth={2.5}
                      className="text-emerald-500"
                    />
                  ) : (
                    <Copy size={15} strokeWidth={2} />
                  )}
                  <span>
                    {copyState === "copied"
                      ? "Copied"
                      : copyState === "failed"
                        ? "Retry"
                        : "Copy"}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={handleDownload}
                aria-label="Download Story Card PNG"
                title="Download 1080×1920 PNG"
                className={secondaryBtnClass}
              >
                {downloadDone ? (
                  <Check
                    size={15}
                    strokeWidth={2.5}
                    className="text-emerald-500"
                  />
                ) : (
                  <Download size={15} strokeWidth={2} />
                )}
                <span className="sr-only sm:not-sr-only">
                  {downloadDone ? "Saved" : "PNG"}
                </span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleDownload}
                className={primaryBtnClass}
              >
                {downloadDone ? (
                  <Check size={15} strokeWidth={2.5} />
                ) : (
                  <Download size={15} strokeWidth={2.5} />
                )}
                <span>{downloadDone ? "Saved PNG" : "Download PNG"}</span>
              </button>
              {canCopy && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className={secondaryBtnClass}
                >
                  {copyState === "copied" ? (
                    <Check
                      size={15}
                      strokeWidth={2.5}
                      className="text-emerald-500"
                    />
                  ) : (
                    <Copy size={15} strokeWidth={2} />
                  )}
                  <span>
                    {copyState === "copied"
                      ? "Copied"
                      : copyState === "failed"
                        ? "Retry"
                        : "Copy Image"}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      }
    >
      <div
        className={cn(
          "px-4 py-4 flex flex-col items-center justify-center",
          theme === "dark" ? "bg-black/30" : "bg-zinc-100/70",
        )}
      >
        {(dataUrl || objectUrl) && (
          <img
            src={dataUrl || objectUrl || undefined}
            alt={preview.shareTitle}
            referrerPolicy="no-referrer"
            className={cn(
              "aspect-[9/16] max-h-[56vh] max-h-[56dvh] sm:max-h-[62vh] sm:max-h-[62dvh] w-auto rounded-xl border shadow-2xl object-contain [-webkit-touch-callout:default]",
              theme === "dark"
                ? "border-white/10 bg-[#030303]"
                : "border-black/10 bg-[#030303]",
            )}
          />
        )}
        <p className="mt-2.5 font-mono tabular-nums text-[11px] uppercase tracking-wider text-center text-zinc-500">
          1080 × 1920 PNG · Ready for Stories
        </p>
        {showLongPressHint && (
          <p
            className={cn(
              "mt-1 text-[11px] font-medium text-center",
              theme === "dark" ? "text-orange-400" : "text-orange-700",
            )}
          >
            In-app browser? Long-press the card above to save directly to Photos.
          </p>
        )}
      </div>
    </ASRModalShell>
  );
};
