import React, { useEffect, useRef, useState } from "react";
import { cn } from "../../../lib/asr-utils";

export interface DecimalInputProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  onBeforeCommit?: () => void;
  className?: string;
  ariaLabel?: string;
  autoFocus?: boolean;
}

export const ASRDecimalInput = ({
  value,
  min = 0,
  max,
  onChange,
  onBeforeCommit,
  className,
  ariaLabel,
  autoFocus,
}: DecimalInputProps) => {
  const [localVal, setLocalVal] = useState(value.toFixed(2));
  const [isFocused, setIsFocused] = useState(false);
  const skipNextBlurCommitRef = useRef(false);

  useEffect(() => {
    if (!isFocused) {
      setLocalVal(value.toFixed(2));
    }
  }, [value, isFocused]);

  const commitValue = () => {
    const parsed = parseFloat(localVal);
    if (!Number.isNaN(parsed)) {
      let clamped = parsed;
      if (min !== undefined && clamped < min) clamped = min;
      if (max !== undefined && clamped > max) clamped = max;
      setLocalVal(clamped.toFixed(2));
      if (Math.abs(clamped - value) > 1e-5) {
        onBeforeCommit?.();
        onChange(clamped);
      }
    } else {
      setLocalVal(value.toFixed(2));
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    if (skipNextBlurCommitRef.current) {
      skipNextBlurCommitRef.current = false;
      return;
    }
    commitValue();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      e.preventDefault();
      skipNextBlurCommitRef.current = true;
      setLocalVal(value.toFixed(2));
      setIsFocused(false);
      e.currentTarget.blur();
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      value={localVal}
      onChange={(e) => setLocalVal(e.target.value)}
      onFocus={() => {
        skipNextBlurCommitRef.current = false;
        setIsFocused(true);
      }}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      className={cn("text-base font-mono tabular-nums", className)}
    />
  );
};
