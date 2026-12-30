import React, { useId, useLayoutEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const DEFAULT_W = 340;
const H = 48;
const S = 0.8;
const IN = 0.75;

export interface LabelInputProps {
  field?: string;
  corner?: number;
  width?: number;
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  required?: boolean;
  name?: string;
  id?: string;
  autoComplete?: string;
  disabled?: boolean;
  className?: string;
}

export function LabelInput({
  field = "Email",
  corner = 14,
  width: propWidth,
  value = "",
  onChange,
  required = false,
  name,
  id: customId,
  autoComplete,
  disabled = false,
  className = "",
}: LabelInputProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    if (propWidth == null && containerRef.current) {
      const update = () => {
        if (containerRef.current) {
          const w =
            containerRef.current.getBoundingClientRect().width ||
            containerRef.current.offsetWidth;
          if (w > 0) setMeasuredWidth(Math.round(w));
        }
      };
      update();
      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(() => update());
        ro.observe(containerRef.current);
        return () => ro.disconnect();
      }
    }
  }, [propWidth]);

  const W = propWidth ?? measuredWidth ?? DEFAULT_W;
  const r = clamp(corner, 0, H / 2);
  const secret = field === "Password";
  const label = secret ? "Password" : field;
  const autoId = `lbi-${useId().replace(/:/g, "")}`;
  const id = customId ?? autoId;

  const [focus, setFocus] = useState(false);
  const [show, setShow] = useState(false);
  const lab = useRef<HTMLLabelElement | null>(null);
  const [lw, setLw] = useState(48);

  useLayoutEffect(() => {
    const measureLabel = () => {
      if (lab.current) {
        const w =
          lab.current.getBoundingClientRect().width || lab.current.offsetWidth;
        if (w > 0) setLw(Math.ceil(w) + 6);
      }
    };
    measureLabel();
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(measureLabel);
    }
  }, [label]);

  const up = focus || value.length > 0;
  const lx = Math.max(14, r + 2);
  const x0 = Math.max(r * 0.6, lx - 5);
  const x1 = lx + lw * S + 5;
  const a = r - IN;
  const R = W - IN;
  const B = H - IN;
  const mid = W / 2;
  const nm = (x0 + x1) / 2;
  const gapL = `M${nm},${IN} L${x0},${IN}`;
  const gapR = `M${nm},${IN} L${x1},${IN}`;
  const right =
    r > 0
      ? `M${x1},${IN} L${W - r},${IN} A${a},${a} 0 0 1 ${R},${r} L${R},${
          H - r
        } A${a},${a} 0 0 1 ${W - r},${B} L${mid},${B}`
      : `M${x1},${IN} L${R},${IN} L${R},${B} L${mid},${B}`;
  const left =
    r > 0
      ? `M${x0},${IN} L${r},${IN} A${a},${a} 0 0 0 ${IN},${r} L${IN},${
          H - r
        } A${a},${a} 0 0 0 ${r},${B} L${mid},${B}`
      : `M${x0},${IN} L${IN},${IN} L${IN},${B} L${mid},${B}`;

  return (
    <div
      ref={containerRef}
      className={`lbi ${className}`}
      data-up={up}
      data-focus={focus}
      data-filled={value.length > 0}
      style={{ width: propWidth ? `${propWidth}px` : "100%" }}
    >
      <div
        className="lbi-box"
        style={
          {
            width: W,
            height: H,
            borderRadius: r,
            "--lbi-x": `${lx}px`,
          } as React.CSSProperties
        }
      >
        <svg
          className="lbi-ring"
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          aria-hidden="true"
        >
          <path d={right} />
          <path d={left} />
          <path className="lbi-gap" d={gapL} pathLength={1} />
          <path className="lbi-gap" d={gapR} pathLength={1} />
        </svg>

        <label className="lbi-label" htmlFor={id} ref={lab}>
          {[...label].map((ch, i) => (
            <span key={i} style={{ "--i": i } as React.CSSProperties}>
              {ch}
            </span>
          ))}
        </label>

        <input
          id={id}
          name={name}
          className="lbi-field"
          type={secret && !show ? "password" : secret ? "text" : "email"}
          value={value}
          onChange={onChange}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          autoComplete={autoComplete ?? "off"}
          spellCheck={false}
          required={required}
          disabled={disabled}
          style={{ paddingRight: secret ? 44 : lx }}
        />

        {secret && (
          <button
            className="lbi-eye"
            type="button"
            data-show={show}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
          >
            <Eye size={16} strokeWidth={1.9} aria-hidden="true" />
            <EyeOff size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
