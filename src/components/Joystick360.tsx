import React, { useCallback, useRef, useState } from 'react';
import { shapeStickInput } from '../game/stick';

interface Joystick360Props {
  onChange: (x: number, z: number) => void;
  size?: number;
}

/**
 * Full 360° Analog Virtual Joystick using Pointer Events + Pointer Capture.
 * Supports multi-touch (mobile/tablet) and mouse dragging (desktop web) simultaneously
 * with on-screen Pass & Shoot action buttons.
 */
export const Joystick360: React.FC<Joystick360Props> = ({ onChange, size = 132 }) => {
  const baseRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const maxRadius = size * 0.42;

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = baseRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.hypot(dx, dy);

      const clampedDist = Math.min(dist, maxRadius);
      const angle = Math.atan2(dy, dx);
      const kx = Math.cos(angle) * clampedDist;
      const ky = Math.sin(angle) * clampedDist;

      setKnob({ x: kx, y: ky, active: true });

      const shaped = shapeStickInput(kx / maxRadius, ky / maxRadius);
      onChange(shaped.x, shaped.z);
    },
    [maxRadius, onChange],
  );

  const resetStick = useCallback(() => {
    activePointerId.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onChange(0, 0);
  }, [onChange]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (activePointerId.current !== null) return;
    activePointerId.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unavailable
    }
    updateFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.preventDefault();
    const coalesced = e.nativeEvent.getCoalescedEvents?.();
    const last = coalesced && coalesced.length > 0 ? coalesced[coalesced.length - 1] : e;
    updateFromPointer(last.clientX, last.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
    resetStick();
  };

  const knobSize = Math.round(size * 0.42);
  const angleDeg = Math.atan2(knob.y, knob.x) * (180 / Math.PI);
  const magnitude = Math.min(1, Math.hypot(knob.x, knob.y) / maxRadius);

  return (
    <div
      ref={baseRef}
      role="slider"
      aria-label="عصا التحكم 360 درجة"
      aria-valuetext={`${Math.round(magnitude * 100)}%`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={resetStick}
      style={{ width: size, height: size, touchAction: 'none' }}
      className="relative flex touch-none cursor-grab items-center justify-center rounded-full border-2 border-white/20 bg-[#0a1220]/78 shadow-2xl select-none active:cursor-grabbing"
    >
      {/* Subtle 360° directional guide ticks */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 120 120"
        className="pointer-events-none absolute inset-0"
        aria-hidden="true"
      >
        <circle
          cx="60"
          cy="60"
          r="46"
          fill="none"
          stroke="rgba(255,255,255,0.10)"
          strokeWidth="1.5"
          strokeDasharray="4 6"
        />
        <circle
          cx="60"
          cy="60"
          r="22"
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="1"
        />
        {/* 4 subtle cardinal directional chevrons */}
        <path d="M60 10 L64 17 L56 17 Z" fill="rgba(255,255,255,0.28)" />
        <path d="M60 110 L64 103 L56 103 Z" fill="rgba(255,255,255,0.28)" />
        <path d="M10 60 L17 56 L17 64 Z" fill="rgba(255,255,255,0.28)" />
        <path d="M110 60 L103 56 L103 64 Z" fill="rgba(255,255,255,0.28)" />
      </svg>

      {/* Active directional rim highlight */}
      {knob.active && magnitude > 0.15 && (
        <div
          className="pointer-events-none absolute inset-0 rounded-full"
          style={{
            transform: `rotate(${angleDeg}deg)`,
          }}
        >
          <div className="absolute right-0.5 top-1/2 h-4 w-2 -translate-y-1/2 rounded-full bg-emerald-400" />
        </div>
      )}

      {/* Tactile 360° Thumbstick Puck */}
      <div
        style={{
          width: knobSize,
          height: knobSize,
          transform: `translate3d(${knob.x}px, ${knob.y}px, 0)`,
        }}
        className={`pointer-events-none flex items-center justify-center rounded-full border-2 shadow-xl transition-colors duration-100 ${
          knob.active
            ? 'border-emerald-300 bg-emerald-600/95 text-white'
            : 'border-white/35 bg-[#1a2942]/95 text-slate-200'
        }`}
      >
        <span className="font-scoreboard text-[11px] font-bold tracking-tight">360°</span>
      </div>
    </div>
  );
};
