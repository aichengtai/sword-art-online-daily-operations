'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { SleepRecord } from '../lib/sleep-store';

type SleepCompactBandProps = {
  records: SleepRecord[];
  averageSleep: number | null;
  averageWake: number | null;
};

type BandPoint = {
  record: SleepRecord;
  x: number;
  sleep: number;
  wake: number;
  date: Date;
  earlySleep: boolean;
  lateWake: boolean;
};

type TimelineSlot = {
  id: string;
  dateKey: string;
  date: Date;
  x: number;
  point: BandPoint | null;
};

const LEFT = 50;
const RIGHT = 30;
const TOP = 26;
const BOTTOM = 18;
const CHART_HEIGHT = 476;
const STEP = 14;
const MAX_STEP_CEIL = 120;

function clockMinutes(date: Date) {
  return date.getHours() * 60 + date.getMinutes();
}

function startOfLocalDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function localDayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function axisLabel(minutes: number) {
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:00`;
}

function timeLabel(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function SleepCompactBand({ records, averageSleep, averageWake }: SleepCompactBandProps) {
  const bandClipId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const atLatestRef = useRef(true);
  const pendingScrollLeftRef = useRef<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [customStep, setCustomStep] = useState<number | null>(null);
  const [hovered, setHovered] = useState<{ slot: TimelineSlot; x: number; y: number } | null>(null);

  const rawSlots = useMemo(() => {
    const chronological = [...records].sort((first, second) => new Date(first.wakeAt).getTime() - new Date(second.wakeAt).getTime());
    if (!chronological.length) return [];
    const sleepMean = averageSleep === null ? null : averageSleep + (averageSleep < 720 ? 1440 : 0);
    const wakeMean = averageWake === null ? null : averageWake + 1440;
    const recordsByDay = new Map<string, SleepRecord[]>();

    for (const record of chronological) {
      const wakeDate = new Date(record.wakeAt);
      if (Number.isNaN(wakeDate.getTime())) continue;
      const key = localDayKey(wakeDate);
      const group = recordsByDay.get(key);
      if (group) group.push(record);
      else recordsByDay.set(key, [record]);
    }

    const firstWake = new Date(chronological[0].wakeAt);
    const lastWake = new Date(chronological[chronological.length - 1].wakeAt);
    const cursor = startOfLocalDay(firstWake);
    const endDay = startOfLocalDay(lastWake);
    const built: Omit<TimelineSlot, 'x'>[] = [];

    while (cursor <= endDay) {
      const key = localDayKey(cursor);
      const dayRecords = recordsByDay.get(key);
      if (!dayRecords || !dayRecords.length) {
        built.push({
          id: `empty-${key}`,
          dateKey: key,
          date: new Date(cursor),
          point: null,
        });
      } else {
        for (const record of dayRecords) {
          const sleepDate = new Date(record.sleepStartedAt);
          const wakeDate = new Date(record.wakeAt);
          const wake = 1440 + clockMinutes(wakeDate);
          const sleep = wake - (wakeDate.getTime() - sleepDate.getTime()) / 60_000;
          built.push({
            id: record.id,
            dateKey: key,
            date: wakeDate,
            point: {
              record,
              x: 0,
              sleep,
              wake,
              date: wakeDate,
              earlySleep: sleepMean !== null && sleep < sleepMean,
              lateWake: wakeMean !== null && wake > wakeMean,
            },
          });
        }
      }
      cursor.setDate(cursor.getDate() + 1);
    }

    return built;
  }, [records, averageSleep, averageWake]);

  const slotCount = rawSlots.length;
  const fitSpan = Math.max(0, viewportWidth - LEFT - RIGHT);
  const autoFitStep = slotCount > 1 && fitSpan > 0 ? fitSpan / (slotCount - 1) : STEP;
  const minStep = autoFitStep;
  const maxStep = Math.max(MAX_STEP_CEIL, autoFitStep * 2);
  const defaultStep = Math.max(STEP, autoFitStep);
  const step = customStep !== null ? Math.max(minStep, Math.min(maxStep, customStep)) : defaultStep;

  const slots: TimelineSlot[] = useMemo(() => rawSlots.map((slot, index) => {
    const effectiveWidth = Math.max(viewportWidth || 720, LEFT + RIGHT);
    const x = slotCount === 1 ? Math.max(LEFT, (effectiveWidth - RIGHT + LEFT) / 2) : LEFT + index * step;
    return {
      ...slot,
      x,
      point: slot.point ? { ...slot.point, x } : null,
    };
  }), [rawSlots, slotCount, step, viewportWidth]);

  const points = useMemo(() => slots.flatMap((slot) => (slot.point ? [slot.point] : [])), [slots]);
  const segments = useMemo(() => {
    const grouped: BandPoint[][] = [];
    let current: BandPoint[] = [];
    for (const slot of slots) {
      if (slot.point) {
        current.push(slot.point);
      } else if (current.length) {
        grouped.push(current);
        current = [];
      }
    }
    if (current.length) grouped.push(current);
    return grouped;
  }, [slots]);

  const minMinute = Math.floor(Math.min(1080, ...points.map((point) => point.sleep)) / 180) * 180;
  const maxMinute = Math.ceil(Math.max(2520, ...points.map((point) => point.wake)) / 180) * 180;
  const plotHeight = CHART_HEIGHT - TOP - BOTTOM;
  const y = (minutes: number) => TOP + (minutes - minMinute) / (maxMinute - minMinute) * plotHeight;
  const contentWidth = LEFT + Math.max(0, slotCount - 1) * step + RIGHT;
  const baseViewportWidth = viewportWidth || 720;
  const width = step <= minStep + 0.01
    ? baseViewportWidth
    : Math.max(baseViewportWidth, Math.round(contentWidth));
  const ticks = Array.from({ length: (maxMinute - minMinute) / 180 + 1 }, (_, index) => minMinute + index * 180);
  const meanSleep = averageSleep === null ? null : averageSleep + (averageSleep < 720 ? 1440 : 0);
  const meanWake = averageWake === null ? null : averageWake + 1440;
  const isolatedHalfWidth = Math.max(2, Math.min(8, step * 0.24));

  function segmentBandPoints(segment: BandPoint[]) {
    if (segment.length === 1) {
      const only = segment[0];
      const leftX = only.x - isolatedHalfWidth;
      const rightX = only.x + isolatedHalfWidth;
      return `${leftX},${y(only.sleep)} ${rightX},${y(only.sleep)} ${rightX},${y(only.wake)} ${leftX},${y(only.wake)}`;
    }
    return [
      ...segment.map((point) => `${point.x},${y(point.sleep)}`),
      ...[...segment].reverse().map((point) => `${point.x},${y(point.wake)}`),
    ].join(' ');
  }

  function segmentLinePoints(segment: BandPoint[], key: 'sleep' | 'wake') {
    if (segment.length === 1) {
      const only = segment[0];
      const valueY = y(only[key]);
      return `${only.x - isolatedHalfWidth},${valueY} ${only.x + isolatedHalfWidth},${valueY}`;
    }
    return segment.map((point) => `${point.x},${y(point[key])}`).join(' ');
  }

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    setViewportWidth(scroll.clientWidth);
    scroll.scrollLeft = scroll.scrollWidth;
    atLatestRef.current = true;
    const observer = new ResizeObserver(() => {
      setViewportWidth(scroll.clientWidth);
      if (atLatestRef.current) scroll.scrollLeft = scroll.scrollWidth;
    });
    observer.observe(scroll);
    return () => observer.disconnect();
  }, [records]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    if (pendingScrollLeftRef.current !== null) {
      scroll.scrollLeft = pendingScrollLeftRef.current;
      pendingScrollLeftRef.current = null;
      atLatestRef.current = scroll.scrollWidth - scroll.clientWidth - scroll.scrollLeft < Math.max(step, 12);
    } else if (atLatestRef.current) {
      scroll.scrollLeft = scroll.scrollWidth;
    }
  }, [step, width]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || slotCount <= 1) return;

    function handleWheel(event: WheelEvent) {
      const currentScroll = scrollRef.current;
      if (!currentScroll) return;
      const isPinch = event.ctrlKey || event.metaKey;
      const isVerticalWheel = Math.abs(event.deltaY) > Math.abs(event.deltaX);
      if (!isPinch && !isVerticalWheel) return;

      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      const factor = Math.exp(-delta * (isPinch ? 0.01 : 0.0028));
      const nextStep = Math.max(minStep, Math.min(maxStep, step * factor));
      if (Math.abs(nextStep - step) < 0.04) return;

      const scrollBounds = currentScroll.getBoundingClientRect();
      const cursorOffset = event.clientX - scrollBounds.left;
      const anchorSlot = (currentScroll.scrollLeft + cursorOffset - LEFT) / step;
      const nextPlotX = LEFT + anchorSlot * nextStep;
      pendingScrollLeftRef.current = Math.max(0, nextPlotX - cursorOffset);
      setHovered(null);
      setCustomStep(nextStep);
    }

    scroll.addEventListener('wheel', handleWheel, { passive: false });
    return () => scroll.removeEventListener('wheel', handleWheel);
  }, [slotCount, step, minStep, maxStep]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (slotCount <= 1) return;
    if (event.key === '+' || event.key === '=' || event.key === '-' || event.key === '_') {
      event.preventDefault();
      const scroll = event.currentTarget;
      const centerOffset = scroll.clientWidth / 2;
      const anchorSlot = (scroll.scrollLeft + centerOffset - LEFT) / step;
      const factor = event.key === '-' || event.key === '_' ? 1 / 1.18 : 1.18;
      const nextStep = Math.max(minStep, Math.min(maxStep, step * factor));
      pendingScrollLeftRef.current = Math.max(0, LEFT + anchorSlot * nextStep - centerOffset);
      setHovered(null);
      setCustomStep(nextStep);
    } else if (event.key === '0') {
      event.preventDefault();
      setHovered(null);
      setCustomStep(null);
    }
  }

  function showTooltip(event: MouseEvent<HTMLDivElement>) {
    if (!slots.length) return;
    const scroll = event.currentTarget;
    const scrollBounds = scroll.getBoundingClientRect();
    const plotX = event.clientX - scrollBounds.left + scroll.scrollLeft;
    const index = slotCount === 1 ? 0 : Math.round((plotX - LEFT) / step);
    const hitRadius = Math.max(step / 2, 10);
    if (index < 0 || index >= slots.length || Math.abs(plotX - slots[index].x) > hitRadius) {
      setHovered(null);
      return;
    }
    const panel = scroll.closest('.sleep-compact-panel')?.getBoundingClientRect();
    if (!panel) return;
    const slot = slots[index];
    const pointX = slot.x - scroll.scrollLeft + scrollBounds.left - panel.left;
    const tooltipX = pointX + 235 <= panel.width ? pointX + 120 : pointX - 120;
    setHovered({
      slot,
      x: Math.max(115, Math.min(panel.width - 115, tooltipX)),
      y: Math.max(62, event.clientY - panel.top - 83),
    });
  }

  const missingDayCount = slots.length - points.length;

  return <div className="sleep-compact-panel">
    <div className="sleep-compact-plot"><div ref={scrollRef} className="sleep-compact-scroll" tabIndex={0} role="region" aria-label="睡眠节律横向图表，可左右滚动或使用滚轮缩放 X 轴间距" onMouseMove={showTooltip} onMouseLeave={() => setHovered(null)} onDoubleClick={() => { setHovered(null); setCustomStep(null); }} onKeyDown={handleKeyDown} onScroll={(event) => { setHovered(null); atLatestRef.current = event.currentTarget.scrollWidth - event.currentTarget.clientWidth - event.currentTarget.scrollLeft < Math.max(step, 12); }}>
      <svg width={width} height={CHART_HEIGHT} viewBox={`0 0 ${width} ${CHART_HEIGHT}`} preserveAspectRatio="none" role="img" aria-label={`从较早记录到最近一晚，共 ${slots.length} 个日历槽位（含 ${records.length} 晚睡眠记录${missingDayCount > 0 ? `，${missingDayCount} 天无睡眠记录已留空` : ''}）`}>
        <defs>
          <clipPath id={bandClipId}>
            {segments.map((segment, index) => <polygon key={index} points={segmentBandPoints(segment)} />)}
          </clipPath>
        </defs>
        <rect x="0" y="0" width={width} height={CHART_HEIGHT} className="sleep-compact-field" />
        {ticks.map((minute) => <line key={minute} x1="0" x2={width} y1={y(minute)} y2={y(minute)} className="sleep-compact-gridline" />)}
        {slots.map((slot) => <line key={slot.id} x1={slot.x} x2={slot.x} y1={TOP} y2={CHART_HEIGHT - BOTTOM + 4} className={`sleep-compact-column${slot.point ? '' : ' is-empty'}`} />)}
        {hovered && <rect x={hovered.slot.x - step / 2} y={TOP} width={step} height={plotHeight} className={`sleep-compact-hover-column${hovered.slot.point ? '' : ' is-empty'}`} />}
        {meanSleep !== null && <line x1="0" x2={width} y1={y(meanSleep)} y2={y(meanSleep)} className="sleep-compact-average sleep" />}
        {meanWake !== null && <line x1="0" x2={width} y1={y(meanWake)} y2={y(meanWake)} className="sleep-compact-average wake" />}
        {segments.map((segment, index) => <polygon key={`band-${index}`} points={segmentBandPoints(segment)} className="sleep-compact-band" />)}
        {meanSleep !== null && <rect x="0" y="0" width={width} height={y(meanSleep)} clipPath={`url(#${bandClipId})`} className="sleep-compact-band-excess" />}
        {meanWake !== null && <rect x="0" y={y(meanWake)} width={width} height={CHART_HEIGHT - y(meanWake)} clipPath={`url(#${bandClipId})`} className="sleep-compact-band-excess" />}
        {segments.map((segment, index) => <polyline key={`sleep-${index}`} points={segmentLinePoints(segment, 'sleep')} className="sleep-compact-line sleep" />)}
        {segments.map((segment, index) => <polyline key={`wake-${index}`} points={segmentLinePoints(segment, 'wake')} className="sleep-compact-line wake" />)}
        {hovered && (hovered.slot.point ? <g className="sleep-compact-hover-markers">
          <line x1={hovered.slot.point.x} x2={hovered.slot.point.x} y1={y(hovered.slot.point.sleep)} y2={y(hovered.slot.point.wake)} className="sleep-compact-hover-span" />
          <circle cx={hovered.slot.point.x} cy={y(hovered.slot.point.sleep)} r="10" className="sleep-compact-hover-ring" />
          <circle cx={hovered.slot.point.x} cy={y(hovered.slot.point.sleep)} r="5" className="sleep-compact-hover-point sleep" />
          <circle cx={hovered.slot.point.x} cy={y(hovered.slot.point.wake)} r="10" className="sleep-compact-hover-ring" />
          <circle cx={hovered.slot.point.x} cy={y(hovered.slot.point.wake)} r="5" className="sleep-compact-hover-point wake" />
        </g> : <g className="sleep-compact-hover-markers is-empty">
          <line x1={hovered.slot.x} x2={hovered.slot.x} y1={TOP} y2={CHART_HEIGHT - BOTTOM} className="sleep-compact-hover-empty-line" />
        </g>)}
      </svg>
    </div><div className="sleep-compact-y-axis" aria-hidden="true">{ticks.map((minute) => <span key={minute} style={{ top: `${y(minute) / CHART_HEIGHT * 100}%` }}>{axisLabel(minute)}</span>)}</div></div>
    {hovered && <div className={`sleep-compact-tooltip${hovered.slot.point ? '' : ' is-empty'}`} role="tooltip" style={{ left: hovered.x, top: hovered.y }}>
      <strong>{new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }).format(hovered.slot.date)}</strong>
      {hovered.slot.point ? <>
        <span>入睡 {timeLabel(new Date(hovered.slot.point.record.sleepStartedAt))} · 醒来 {timeLabel(hovered.slot.point.date)}</span>
        {(hovered.slot.point.earlySleep || hovered.slot.point.lateWake) && <small>{[hovered.slot.point.earlySleep && '早于平均入睡', hovered.slot.point.lateWake && '晚于平均醒来'].filter(Boolean).join(' / ')}</small>}
      </> : <>
        <span>当日无睡眠记录</span>
        <small>NO REST SIGNAL · X 轴已留空</small>
      </>}
    </div>}
    <div className="sleep-compact-footer"><span>← EARLIER</span><span>HOVER FOR DATE · WHEEL ZOOM · SCROLL ↔</span><span>LATEST →</span></div>
  </div>;
}
