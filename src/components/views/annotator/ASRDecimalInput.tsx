import React, { useEffect, useState } from "react";
import { cn } from "../../../lib/asr-utils";

export interface DecimalInputProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  className?: string;
  ariaLabel?: string;
}

export const ASRDecimalInput = ({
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
