"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { day, moment, naira } from "@/lib/format";

// Drawn as plain SVG. Amounts become JavaScript numbers only to place marks; every figure shown is the database's own text.

const inflowColour = "#257de0", outflowColour = "#f47230";
const height = 240, top = 16, bottom = 26, left = 56, right = 12;
const compact = new Intl.NumberFormat("en-NG", { notation: "compact", maximumFractionDigits: 1 });
const axisMoney = (value: number) => `${value < 0 ? "-" : ""}₦${compact.format(Math.abs(value))}`;
const shortDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });

/** Round gridline values that cover the range and always include zero. */
function scale(values: number[]) {
  const low = Math.min(0, ...values), high = Math.max(0, ...values);
  const rough = (high - low || 1) / 4, power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 5, 10].find((n) => n * power >= rough) ?? 10);
  const first = Math.floor(low / step), last = Math.max(Math.ceil(high / step), first + 1);
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
  const y = (value: number) => top + ((ticks[ticks.length - 1] - value) / (ticks[ticks.length - 1] - ticks[0])) * (height - top - bottom);
  return { ticks, y };
}

type Tip = { title: string; rows: { label: string; value: string; colour?: string }[] };
type Drawing = { xs: number[]; labels: { x: number; text: string }[]; marks: (active: number | null) => ReactNode };

/** The frame every chart shares: axes, a pointer and keyboard readout, and a width that follows the page. */
function Plot({ name, ticks, y, tips, draw }: { name: string; ticks: number[]; y: (value: number) => number; tips: Tip[]; draw: (width: number) => Drawing }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, entry.contentRect.width)));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const { xs, labels, marks } = draw(width);
  const onPointer = (event: PointerEvent<SVGSVGElement>) => {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setActive(xs.reduce((best, value, i) => (Math.abs(value - x) < Math.abs(xs[best] - x) ? i : best), 0));
  };
  const onKey = (event: KeyboardEvent) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === "Escape") setActive(null);
    if (!move) return;
    event.preventDefault();
    setActive((now) => Math.min(xs.length - 1, Math.max(0, now === null ? (move > 0 ? 0 : xs.length - 1) : now + move)));
  };
  const tip = active === null ? null : tips[active];

  return (
    <div ref={box} className="relative">
      <svg width="100%" height={height} role="img" aria-label={`${name}. Use the left and right arrow keys to read each value.`} tabIndex={0}
        className="block touch-pan-y" onPointerMove={onPointer} onPointerDown={onPointer} onPointerLeave={() => setActive(null)}
        onKeyDown={onKey} onBlur={() => setActive(null)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} className={tick === 0 ? "stroke-slate-400" : "stroke-slate-200"} />
            <text x={left - 8} y={y(tick) + 4} textAnchor="end" className="fill-slate-600 text-[11px] tabular-nums">{axisMoney(tick)}</text>
          </g>
        ))}
        {labels.map((label) => (
          <text key={label.x} x={label.x} y={height - 8} textAnchor="middle" className="fill-slate-600 text-[11px]">{label.text}</text>
        ))}
        {marks(active)}
      </svg>
      <div aria-live="polite">
        {tip && active !== null && (
          <div className="pointer-events-none absolute top-0 z-10 w-52 rounded-md border border-slate-200 bg-white p-2 text-xs shadow-md"
            style={{ left: Math.min(Math.max(0, xs[active] > width / 2 ? xs[active] - 220 : xs[active] + 12), Math.max(0, width - 208)) }}>
            <p className="mb-1 text-slate-600">{tip.title}</p>
            {tip.rows.map((row) => (
              <p key={row.label} className="flex items-center gap-1.5">
                {row.colour && <span aria-hidden className="h-0.5 w-3" style={{ background: row.colour }} />}
                <span className="font-semibold tabular-nums">{row.value}</span><span className="text-slate-600">{row.label}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Picks evenly spaced items so that labels have room. */
const spaced = <T,>(items: T[], width: number) => {
  const every = Math.max(1, Math.ceil(items.length / Math.max(1, Math.floor((width - left - right) / 60))));
  return items.filter((_, i) => i % every === 0);
};

export function CashFlowChart({ days }: { days: { day: string; inflow: string; outflow: string; net: string }[] }) {
  const { ticks, y } = scale(days.flatMap((row) => [Number(row.inflow), Number(row.outflow)]));
  const bar = (x: number, w: number, value: number) => {
    const h = y(0) - y(value), r = Math.min(4, h, w / 2);
    return h > 0 ? `M${x},${y(0)}v${-(h - r)}q0,${-r} ${r},${-r}h${w - 2 * r}q${r},0 ${r},${r}v${h - r}z` : "";
  };
  return (
    <>
      <p className="mb-2 flex gap-4 text-xs text-slate-600">
        {[["Inflow", inflowColour], ["Outflow", outflowColour]].map(([name, colour]) => (
          <span key={name} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-sm" style={{ background: colour }} />{name}</span>
        ))}
      </p>
      <Plot name="Inflow and outflow for each day" ticks={ticks} y={y}
        tips={days.map((row) => ({ title: day(row.day), rows: [
          { label: "in", value: naira(row.inflow), colour: inflowColour }, { label: "out", value: naira(row.outflow), colour: outflowColour },
          { label: "net", value: naira(row.net) }] }))}
        draw={(width) => {
          const band = (width - left - right) / days.length, w = Math.max(1, Math.min(24, band * 0.36));
          const xs = days.map((_, i) => left + band * (i + 0.5));
          return {
            xs,
            labels: spaced(days.map((row, i) => ({ x: xs[i], text: shortDay.format(new Date(`${row.day}T12:00:00Z`)) })), width),
            marks: (active) => days.map((row, i) => (
              <g key={row.day} opacity={active === null || active === i ? 1 : 0.5}>
                <path d={bar(xs[i] - w - 1, w, Number(row.inflow))} fill={inflowColour} />
                <path d={bar(xs[i] + 1, w, Number(row.outflow))} fill={outflowColour} />
              </g>
            )),
          };
        }} />
    </>
  );
}

export function BalanceChart({ points, floor }: { points: { reference: string; occurred_at: string; estimated_balance: string }[]; floor: string }) {
  const values = points.map((point) => Number(point.estimated_balance));
  const { ticks, y } = scale([...values, Number(floor)]);
  const times = points.map((point) => Date.parse(point.occurred_at));
  const start = times[0], span = times[times.length - 1] - start || 1;
  // Midnight in Nigeria, which is one hour ahead of UTC all year.
  const midnights: number[] = [];
  for (let t = Math.ceil((start + 3_600_000) / 86_400_000) * 86_400_000 - 3_600_000; t <= start + span; t += 86_400_000) midnights.push(t);
  return (
    <>
    <p className="mb-2 flex flex-wrap gap-4 text-xs text-slate-600">
      <span className="flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-4" style={{ background: inflowColour }} />Estimated balance</span>
      <span className="flex items-center gap-1.5"><span aria-hidden className="w-4 border-t-2 border-dashed border-slate-600" />Floor, {naira(floor)}</span>
    </p>
    <Plot name="Estimated balance after each transaction, with the floor marked" ticks={ticks} y={y}
      tips={points.map((point) => ({ title: `${moment(point.occurred_at)}, ${point.reference}`, rows: [
        { label: "estimated", value: naira(point.estimated_balance), colour: inflowColour }, { label: "floor", value: naira(floor) }] }))}
      draw={(width) => {
        const x = (time: number) => left + ((time - start) / span) * (width - left - right);
        const xs = times.map(x);
        // A balance holds until the next transaction, so the line moves in steps.
        const path = values.map((value, i) => (i === 0 ? `M${xs[0]},${y(value)}` : `H${xs[i]}V${y(value)}`)).join("");
        return {
          xs,
          labels: spaced(midnights.filter((time) => x(time) > left + 16 && x(time) < width - 24).map((time) => ({ x: x(time), text: shortDay.format(time) })), width),
          marks: (active) => (
            <>
              <line x1={left} x2={width - right} y1={y(Number(floor))} y2={y(Number(floor))} strokeWidth={1.5} strokeDasharray="6 4" className="stroke-slate-600" />
              <path d={path} fill="none" stroke={inflowColour} strokeWidth={2} strokeLinejoin="round" />
              {active !== null && (
                <>
                  <line x1={xs[active]} x2={xs[active]} y1={top} y2={height - bottom} className="stroke-slate-400" />
                  <circle cx={xs[active]} cy={y(values[active])} r={5} fill={inflowColour} stroke="white" strokeWidth={2} />
                </>
              )}
            </>
          ),
        };
      }} />
    </>
  );
}
