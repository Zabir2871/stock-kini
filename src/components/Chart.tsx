"use client";
import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from "react";
import * as echarts from "echarts/core";
import { LineChart, CandlestickChart, BarChart, PieChart, TreemapChart, ScatterChart, HeatmapChart } from "echarts/charts";
import {
  GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent,
  TitleComponent, VisualMapComponent, DatasetComponent, AxisPointerComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { useTheme } from "@/lib/client";

echarts.use([
  LineChart, CandlestickChart, BarChart, PieChart, TreemapChart, ScatterChart, HeatmapChart,
  GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkLineComponent, MarkAreaComponent, MarkPointComponent,
  TitleComponent, VisualMapComponent, DatasetComponent, AxisPointerComponent, CanvasRenderer,
]);

export interface ChartHandle {
  png: () => string | null;
  instance: () => echarts.ECharts | null;
}

export function cssVar(name: string) {
  if (typeof window === "undefined") return "#888";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}

/** Palette for series that are not up/down: chosen to sit beside the green/red price colours without clashing. */
export const SERIES = ["#2f6fb0", "#e9a23b", "#7a5bb5", "#2a9d8f", "#c86b98", "#6b8e23", "#8c6d46", "#4a90a4", "#b5523b", "#5d6b73"];

export function baseOption() {
  const ink = cssVar("--ink"), muted = cssVar("--muted"), grid = cssVar("--chart-grid"), surface = cssVar("--surface"), line = cssVar("--line-strong");
  return {
    animationDuration: 300,
    color: SERIES,
    textStyle: { fontFamily: "Atkinson Hyperlegible, system-ui", color: muted },
    tooltip: {
      backgroundColor: surface, borderColor: line, textStyle: { color: ink, fontFamily: "Barlow Semi Condensed, system-ui", fontSize: 13 },
      confine: true,
    },
    legend: { textStyle: { color: muted }, icon: "roundRect", itemWidth: 12, itemHeight: 4, top: 0 },
    grid: { left: 8, right: 12, top: 28, bottom: 8, containLabel: true },
    _axis: {
      axisLine: { lineStyle: { color: line } },
      axisLabel: { color: muted, fontFamily: "Barlow Semi Condensed, system-ui", fontSize: 12 },
      splitLine: { lineStyle: { color: grid } },
      axisTick: { show: false },
    },
  };
}

export function axis(extra: Record<string, unknown> = {}) {
  const b = baseOption()._axis;
  return { ...b, ...extra };
}

export interface AxisPick {
  index: number; // category index on the first x axis
  x: number; // pixel position inside the chart
  y: number;
  value: number | null; // y-axis value at the click
}

export const Chart = forwardRef<ChartHandle, { option: any; height?: number | string; className?: string; onClick?: (p: any) => void; onAxisClick?: (p: AxisPick) => void }>(
  function Chart({ option, height = 320, className, onClick, onAxisClick }, ref) {
    const el = useRef<HTMLDivElement>(null);
    const inst = useRef<echarts.ECharts | null>(null);
    const theme = useTheme();
    const [fontsReady, setFontsReady] = useState(false);
    useEffect(() => {
      // Draw again once the figure font has loaded, otherwise canvas labels use a fallback face.
      document.fonts?.ready.then(() => setFontsReady(true));
    }, []);

    useImperativeHandle(ref, () => ({
      png: () => inst.current?.getDataURL({ type: "png", pixelRatio: 2, backgroundColor: cssVar("--surface") }) ?? null,
      instance: () => inst.current,
    }));

    useEffect(() => {
      if (!el.current) return;
      const c = echarts.init(el.current, undefined, { renderer: "canvas" });
      inst.current = c;
      const ro = new ResizeObserver(() => c.resize());
      ro.observe(el.current);
      return () => {
        ro.disconnect();
        c.dispose();
        inst.current = null;
      };
    }, []);

    useEffect(() => {
      const c = inst.current;
      if (!c || !option) return;
      const base = baseOption();
      const { _axis, ...rest } = base;
      void _axis;
      c.setOption({ ...rest, ...option, tooltip: { ...rest.tooltip, ...(option.tooltip || {}) }, legend: option.legend === false ? { show: false } : { ...rest.legend, ...(option.legend || {}) } }, { notMerge: true });
    }, [option, theme, fontsReady]);

    useEffect(() => {
      const c = inst.current;
      if (!c || !onClick) return;
      c.on("click", onClick);
      return () => {
        c.off("click", onClick);
      };
    }, [onClick]);

    // Clicks anywhere in the first grid (not only on a data point) report the date index under the pointer.
    const pickRef = useRef(onAxisClick);
    pickRef.current = onAxisClick;
    useEffect(() => {
      const c = inst.current;
      if (!c) return;
      const zr = c.getZr();
      const h = (e: any) => {
        if (!pickRef.current) return;
        const pt = [e.offsetX, e.offsetY];
        const g = c.containPixel({ gridIndex: 0 }, pt) ? 0 : c.containPixel({ gridIndex: 1 }, pt) ? 1 : -1;
        if (g < 0) return;
        // Converting through the grid gives [x index, y value]; the y value is only meaningful in the price grid.
        const v = c.convertFromPixel({ gridIndex: g }, pt) as unknown as number[] | null;
        const index = Math.round(Number(v?.[0]));
        if (!Number.isFinite(index)) return;
        pickRef.current({ index, x: e.offsetX, y: e.offsetY, value: g === 0 && v ? Number(v[1]) : null });
      };
      zr.on("click", h);
      return () => {
        zr.off("click", h);
      };
    }, []);

    return <div ref={el} className={className} style={{ height, width: "100%", cursor: onAxisClick ? "crosshair" : undefined }} />;
  }
);
