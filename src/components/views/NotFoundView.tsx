import React, { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { AlertCircle, ArrowLeft, Map as MapIcon, Trophy } from "lucide-react";
import { cn } from "../../lib/asr-utils";
import { syncClientJsonLdTag } from "../../lib/asr-seo";

interface NotFoundViewProps {
  requestedPath: string;
  theme: "light" | "dark";
}

export const NotFoundView: React.FC<NotFoundViewProps> = ({
  requestedPath,
  theme,
}) => {
  const navigate = useNavigate();

  useEffect(() => {
    const prevTitle = document.title;
    document.title = "Page Not Found | APEX SPEED RUN";
    syncClientJsonLdTag(document, null);

    let robotsMeta = document.querySelector<HTMLMetaElement>(
      'meta[name="robots"]',
    );
    const createdMeta = !robotsMeta;
    const prevRobots = robotsMeta?.getAttribute("content") ?? null;

    if (!robotsMeta) {
      robotsMeta = document.createElement("meta");
      robotsMeta.name = "robots";
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.setAttribute("content", "noindex, follow");

    return () => {
      document.title = prevTitle;
      if (robotsMeta) {
        if (createdMeta) {
          robotsMeta.remove();
        } else if (prevRobots !== null) {
          robotsMeta.setAttribute("content", prevRobots);
        } else {
          robotsMeta.removeAttribute("content");
        }
      }
    };
  }, []);

  const displayLabel = requestedPath.replace(/^\/+/, "").toUpperCase() || "UNKNOWN";

  return (
    <div className="flex-1 flex flex-col items-center justify-center px-6 py-16 text-center asr-fade-in">
      <div
        className={cn(
          "w-full max-w-md rounded-2xl border p-8 sm:p-10 flex flex-col items-center",
          theme === "dark"
            ? "bg-zinc-950/70 border-white/[0.08] text-zinc-100"
            : "bg-white border-black/[0.08] text-zinc-900",
        )}
      >
        <div
          className={cn(
            "w-12 h-12 rounded-xl border flex items-center justify-center mb-5",
            theme === "dark"
              ? "bg-orange-500/10 border-orange-500/30 text-orange-400"
              : "bg-orange-50 border-orange-500/30 text-orange-600",
          )}
        >
          <AlertCircle size={24} />
        </div>
        <span
          className={cn(
            "font-mono text-[11px] font-black uppercase tracking-[0.22em] mb-2",
            theme === "dark" ? "text-orange-400" : "text-orange-700",
          )}
        >
          404 · OFF COURSE
        </span>
        <h1 className="font-display text-2xl sm:text-3xl font-black uppercase tracking-tight">
          Page Not Found
        </h1>
        <p
          className={cn(
            "mt-3 text-xs font-medium leading-relaxed max-w-xs break-words",
            theme === "dark" ? "text-zinc-400" : "text-zinc-600",
          )}
        >
          No route matches{" "}
          <span className="font-mono font-bold text-current">/{displayLabel}</span>.
          Jump back to the live rankings or global course map.
        </p>

        <div className="mt-7 flex flex-col sm:flex-row w-full gap-2.5">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-black uppercase tracking-widest inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <ArrowLeft size={14} />
            <span>Return Home</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/rankings")}
            className={cn(
              "min-h-[44px] px-4 rounded-xl border text-[11px] font-black uppercase tracking-widest inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              theme === "dark"
                ? "border-white/[0.12] text-zinc-200 hover:bg-white/[0.06]"
                : "border-black/[0.12] text-zinc-800 hover:bg-black/[0.04]",
            )}
          >
            <Trophy size={14} />
            <span>Rankings</span>
          </button>
          <button
            type="button"
            onClick={() => navigate("/courses")}
            className={cn(
              "min-h-[44px] px-4 rounded-xl border text-[11px] font-black uppercase tracking-widest inline-flex items-center justify-center gap-1.5 transition-colors active:scale-95 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-orange-500",
              theme === "dark"
                ? "border-white/[0.12] text-zinc-200 hover:bg-white/[0.06]"
                : "border-black/[0.12] text-zinc-800 hover:bg-black/[0.04]",
            )}
          >
            <MapIcon size={14} />
            <span>Map</span>
          </button>
        </div>
      </div>
    </div>
  );
};
