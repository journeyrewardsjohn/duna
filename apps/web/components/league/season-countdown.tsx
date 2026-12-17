"use client";

import { useEffect, useState } from "react";

/**
 * Days, hours, minutes and seconds to a moment: the registration deadline or
 * the first night. The clock is read after mount so the server and the first
 * paint agree; until then the exact moment (`fallback`) carries the meaning.
 * Screen readers get one sentence that changes once a minute, not a ticking
 * second hand. Nothing moves but the digits.
 */
export function SeasonCountdown({
  until,
  label,
  fallback,
  size = "lg",
  onDone,
}: {
  readonly until: number;
  /** "Registration closes in" / "Season starts in". */
  readonly label: string;
  /** The moment in words, shown under the digits and before mount. */
  readonly fallback: string;
  readonly size?: "lg" | "sm";
  readonly onDone?: string;
}) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (until > current) timer = setTimeout(tick, 1000 - (current % 1000));
    };
    tick();
    return () => clearTimeout(timer);
  }, [until]);

  const left = now === undefined ? undefined : Math.max(until - now, 0);
  const parts =
    left === undefined
      ? undefined
      : {
          days: Math.floor(left / 86_400_000),
          hours: Math.floor(left / 3_600_000) % 24,
          minutes: Math.floor(left / 60_000) % 60,
          seconds: Math.floor(left / 1000) % 60,
        };
  const spoken = parts
    ? `${label} ${parts.days} days, ${parts.hours} hours and ${parts.minutes} minutes`
    : `${label} ${fallback}`;

  return (
    <div className={`lgw-count lgw-count--${size}`}>
      <p className="lgw-count__label">{label}</p>
      {left === 0 && onDone ? (
        <p className="lgw-count__done">{onDone}</p>
      ) : (
        <p aria-label={spoken} className="lgw-count__digits" role="timer">
          {(
            [
              ["days", parts?.days],
              ["hrs", parts?.hours],
              ["min", parts?.minutes],
              ["sec", parts?.seconds],
            ] as const
          ).map(([unit, value]) => (
            <span aria-hidden className="lgw-count__unit" key={unit}>
              <span className="lgw-count__num td-num">
                {value === undefined ? "–" : String(value).padStart(2, "0")}
              </span>
              <span className="lgw-count__word">{unit}</span>
            </span>
          ))}
        </p>
      )}
      <p className="lgw-count__at">{fallback}</p>
    </div>
  );
}
