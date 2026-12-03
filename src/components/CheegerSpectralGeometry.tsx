import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { Network, Sliders, Sigma, RotateCcw, Plus, Trash2 } from 'lucide-react';
import {
  TOPOLOGY_PRESETS,
  analyzeCheegerSpectralGraph,
  buildThermalHeatmapField,
  classifySpectralBottleneckCluster,
  computeBottleneckThermalSummary,
  getSpectralClusterSummaries,
  sampleIdwSurfaceTemp,
  type ComputedSpectralEdge,
  type ComputedSpectralNode,
  type SpectralBottleneckClusterKey,
  type ThermalFieldPoint,
  type TopologyPresetId,
} from '../lib/cheegerSpectralEngine';

type ProjectionMode = 'force' | 'spectral';
type ThermalOverlayMode = 'idw' | 'off';

interface SimNode extends d3.SimulationNodeDatum, Omit<ComputedSpectralNode, 'index'> {}

interface SimLink extends d3.SimulationLinkDatum<SimNode> {
  source: string | SimNode;
  target: string | SimNode;
  weight: number;
  effectiveWeight: number;
  isBottleneckBridge?: boolean;
  isUserAdded?: boolean;
  isCutEdge: boolean;
}

function tempFillColor(surfaceTempC: number): string {
  const t = Math.max(0, Math.min(1, (surfaceTempC - 30) / 11.5));
  return d3.interpolateRdYlBu(1 - t);
}

export default function CheegerSpectralGeometry() {
  const [presetId, setPresetId] = useState<TopologyPresetId>('boston-corridor');
  const [projectionMode, setProjectionMode] = useState<ProjectionMode>('force');
  const [bridgeConductance, setBridgeConductance] = useState<number>(0.45);
  const [extraBridges, setExtraBridges] = useState<Array<{ source: string; target: string }>>([]);
  const [manualCutIndex, setManualCutIndex] = useState<number | null>(null);
  const [wireBridgeMode, setWireBridgeMode] = useState<boolean>(false);
  const [pendingSourceId, setPendingSourceId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [thermalOverlayMode, setThermalOverlayMode] = useState<ThermalOverlayMode>('idw');
  const [visibleClusters, setVisibleClusters] = useState<Record<SpectralBottleneckClusterKey, boolean>>({
    'heat-core': true,
    'gap-seam': true,
    'cool-sink': true,
  });

  const graphSvgRef = useRef<SVGSVGElement | null>(null);
  const sweepSvgRef = useRef<SVGSVGElement | null>(null);
  const dragPositionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());

  const analysis = useMemo(
    () =>
      analyzeCheegerSpectralGraph({
        presetId,
        bridgeConductance,
        extraBridges,
        manualCutIndex,
      }),
    [presetId, bridgeConductance, extraBridges, manualCutIndex],
  );

  const activePreset = useMemo(
    () => TOPOLOGY_PRESETS.find((item) => item.id === presetId) ?? TOPOLOGY_PRESETS[0],
    [presetId],
  );

  const inspectedNode = useMemo(() => {
    const targetId = hoveredNodeId ?? selectedNodeId;
    if (!targetId) return analysis.nodes.find((n) => n.isCutBoundaryNode) ?? analysis.nodes[0] ?? null;
    return analysis.nodes.find((n) => n.id === targetId) ?? null;
  }, [analysis.nodes, hoveredNodeId, selectedNodeId]);

  const handlePresetChange = (nextPresetId: TopologyPresetId) => {
    setPresetId(nextPresetId);
    setExtraBridges([]);
    setManualCutIndex(null);
    setPendingSourceId(null);
    setSelectedNodeId(null);
    setHoveredNodeId(null);
    dragPositionsRef.current.clear();
  };

  const clusterSummaries = useMemo(() => getSpectralClusterSummaries(analysis), [analysis]);

  const nodeClusterMap = useMemo(() => {
    const map = new Map<string, SpectralBottleneckClusterKey>();
    analysis.nodes.forEach((node) => {
      map.set(node.id, classifySpectralBottleneckCluster(node, analysis));
    });
    return map;
  }, [analysis]);

  const toggleClusterVisibility = (clusterKey: SpectralBottleneckClusterKey) => {
    setVisibleClusters((prev) => ({
      ...prev,
      [clusterKey]: !prev[clusterKey],
    }));
  };

  const showAllClusters = () => {
    setVisibleClusters({
      'heat-core': true,
      'gap-seam': true,
      'cool-sink': true,
    });
  };

  const thermalSummary = useMemo(() => computeBottleneckThermalSummary(analysis), [analysis]);

  const handleResetAll = () => {
    setBridgeConductance(0.45);
    setExtraBridges([]);
    setManualCutIndex(null);
    setWireBridgeMode(false);
    setPendingSourceId(null);
    setSelectedNodeId(null);
    showAllClusters();
    dragPositionsRef.current.clear();
  };

  useEffect(() => {
    const svgElement = graphSvgRef.current;
    if (!svgElement) return;

    const width = 620;
    const height = 508;
    const pad = { top: 72, right: 34, bottom: 76, left: 42 };
    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;
    const scaleMinTempC = 30.0;
    const scaleMaxTempC = 41.5;

    const svg = d3.select(svgElement);
    svg.selectAll('*').remove();

    const defs = svg.append('defs');
    defs
      .append('clipPath')
      .attr('id', 'src-cheeger-plot-clip')
      .append('rect')
      .attr('x', pad.left)
      .attr('y', pad.top)
      .attr('width', innerW)
      .attr('height', innerH)
      .attr('rx', 4);

    const thermalGrad = defs
      .append('linearGradient')
      .attr('id', 'src-cheeger-thermal-ramp')
      .attr('x1', '0%')
      .attr('y1', '0%')
      .attr('x2', '100%')
      .attr('y2', '0%');

    [0, 0.25, 0.5, 0.75, 1].forEach((stop) => {
      thermalGrad
        .append('stop')
        .attr('offset', `${stop * 100}%`)
        .attr('stop-color', d3.interpolateRdYlBu(1 - stop));
    });

    const heatmapLayer = svg
      .append('g')
      .attr('class', 'cheeger-thermal-heatmap')
      .attr('clip-path', 'url(#src-cheeger-plot-clip)');

    const gridGroup = svg.append('g');
    for (let x = pad.left; x <= width - pad.right; x += 64) {
      gridGroup
        .append('line')
        .attr('x1', x)
        .attr('x2', x)
        .attr('y1', pad.top)
        .attr('y2', height - pad.bottom)
        .attr('stroke', thermalOverlayMode === 'off' ? '#e2e8f0' : 'rgba(15, 23, 42, 0.14)')
        .attr('stroke-width', 1);
    }
    for (let y = pad.top; y <= height - pad.bottom; y += 64) {
      gridGroup
        .append('line')
        .attr('x1', pad.left)
        .attr('x2', width - pad.right)
        .attr('y1', y)
        .attr('y2', y)
        .attr('stroke', thermalOverlayMode === 'off' ? '#e2e8f0' : 'rgba(15, 23, 42, 0.14)')
        .attr('stroke-width', 1);
    }

    const simNodes: SimNode[] = analysis.nodes.map((node) => {
      const saved = dragPositionsRef.current.get(node.id);
      return {
        ...node,
        x: saved?.x,
        y: saved?.y,
      };
    });

    const simLinks: SimLink[] = analysis.edges.map((edge: ComputedSpectralEdge) => ({
      source: edge.source,
      target: edge.target,
      weight: edge.weight,
      effectiveWeight: edge.effectiveWeight,
      isBottleneckBridge: edge.isBottleneckBridge,
      isUserAdded: edge.isUserAdded,
      isCutEdge: edge.isCutEdge,
    }));

    const v2Extent = d3.extent(simNodes, (d) => d.fiedlerV2) as [number, number];
    const v3Extent = d3.extent(simNodes, (d) => d.spectralV3) as [number, number];
    const v2Pad = Math.max(0.05, (v2Extent[1] - v2Extent[0]) * 0.16);
    const v3Pad = Math.max(0.05, (v3Extent[1] - v3Extent[0]) * 0.18);

    const xSpectral = d3
      .scaleLinear()
      .domain([v2Extent[0] - v2Pad, v2Extent[1] + v2Pad])
      .range([pad.left + 16, width - pad.right - 16]);

    const ySpectral = d3
      .scaleLinear()
      .domain([v3Extent[0] - v3Pad, v3Extent[1] + v3Pad])
      .range([height - pad.bottom - 16, pad.top + 16]);

    if (projectionMode === 'spectral') {
      simNodes.forEach((node) => {
        node.x = xSpectral(node.fiedlerV2);
        node.y = ySpectral(node.spectralV3);
      });

      svg
        .append('g')
        .attr('transform', `translate(0, ${height - pad.bottom})`)
        .call(d3.axisBottom(xSpectral).ticks(5).tickFormat((d) => Number(d).toFixed(2)))
        .selectAll('text')
        .attr('fill', '#475569')
        .attr('font-size', '10px');

      svg
        .append('g')
        .attr('transform', `translate(${pad.left}, 0)`)
        .call(d3.axisLeft(ySpectral).ticks(5).tickFormat((d) => Number(d).toFixed(2)))
        .selectAll('text')
        .attr('fill', '#475569')
        .attr('font-size', '10px');

      svg
        .append('text')
        .attr('x', pad.left + innerW / 2)
        .attr('y', height - pad.bottom + 28)
        .attr('text-anchor', 'middle')
        .attr('fill', '#334155')
        .attr('font-size', '11px')
        .attr('font-weight', '700')
        .text('Fiedler Eigenvector Coordinate v₂(i)');

      svg
        .append('text')
        .attr('transform', 'rotate(-90)')
        .attr('x', -(pad.top + innerH / 2))
        .attr('y', 14)
        .attr('text-anchor', 'middle')
        .attr('fill', '#334155')
        .attr('font-size', '11px')
        .attr('font-weight', '700')
        .text('3rd Eigenvector v₃(i)');

      const activeStep = analysis.sweep[analysis.activeCutIndex - 1];
      if (activeStep) {
        const cutX = xSpectral(activeStep.fiedlerThreshold);
        svg
          .append('line')
          .attr('x1', cutX)
          .attr('x2', cutX)
          .attr('y1', pad.top)
          .attr('y2', height - pad.bottom)
          .attr('stroke', '#dc2626')
          .attr('stroke-width', 2)
          .attr('stroke-dasharray', '6 4');

        svg
          .append('text')
          .attr('x', Math.min(width - 96, Math.max(pad.left + 8, cutX + 6)))
          .attr('y', pad.top + 14)
          .attr('fill', '#b91c1c')
          .attr('font-size', '11px')
          .attr('font-weight', '700')
          .text(`Cheeger cut τ = ${activeStep.fiedlerThreshold.toFixed(3)}`);
      }
    } else {
      simNodes.forEach((node, idx) => {
        if (node.x == null || node.y == null) {
          const clusterBias = node.partition === 'S' ? -120 : 120;
          const angle = (idx / Math.max(1, simNodes.length)) * Math.PI * 2;
          node.x = width / 2 + clusterBias + Math.cos(angle) * 48;
          node.y = height / 2 + Math.sin(angle) * 65;
        }
      });

      const linkMap = new Map<string, SimNode>();
      simNodes.forEach((n) => linkMap.set(n.id, n));
      simLinks.forEach((l) => {
        if (typeof l.source === 'string') l.source = linkMap.get(l.source) ?? l.source;
        if (typeof l.target === 'string') l.target = linkMap.get(l.target) ?? l.target;
      });

      const simulation = d3
        .forceSimulation<SimNode>(simNodes)
        .force(
          'link',
          d3
            .forceLink<SimNode, SimLink>(simLinks)
            .id((d) => d.id)
            .distance((d) => (d.isCutEdge ? 112 - d.effectiveWeight * 36 : 58))
            .strength((d) => (d.isCutEdge ? Math.max(0.14, d.effectiveWeight * 0.55) : 0.85)),
        )
        .force('charge', d3.forceManyBody().strength(-230))
        .force(
          'x',
          d3.forceX<SimNode>((d) => (d.partition === 'S' ? width * 0.31 : width * 0.69)).strength(0.24),
        )
        .force('y', d3.forceY<SimNode>(height / 2).strength(0.12))
        .force('collide', d3.forceCollide<SimNode>(22))
        .stop();

      for (let tick = 0; tick < 160; tick += 1) {
        simulation.tick();
      }

      simNodes.forEach((node) => {
        node.x = Math.max(pad.left + 14, Math.min(width - pad.right - 14, node.x ?? width / 2));
        node.y = Math.max(pad.top + 14, Math.min(height - pad.bottom - 14, node.y ?? height / 2));
      });
    }

    const nodeById = new Map(simNodes.map((n) => [n.id, n]));
    const resolveCoord = (ref: string | SimNode) =>
      typeof ref === 'string' ? nodeById.get(ref) : ref;

    const hullLayer = svg.append('g');
    const cutCasingLayer = svg.append('g');
    const linkLayer = svg.append('g');
    const cutLabelLayer = svg.append('g');
    const nodeLayer = svg.append('g');

    const isNodeVisible = (nodeId: string) =>
      visibleClusters[nodeClusterMap.get(nodeId) ?? 'gap-seam'];

    const isLinkVisible = (link: SimLink) => {
      const s = resolveCoord(link.source)?.id;
      const t = resolveCoord(link.target)?.id;
      return Boolean(s && t && isNodeVisible(s) && isNodeVisible(t));
    };

    const getIdwPoints = (): ThermalFieldPoint[] => {
      const visiblePts = simNodes
        .filter((n) => isNodeVisible(n.id))
        .map((n) => ({
          x: n.x ?? pad.left + innerW / 2,
          y: n.y ?? pad.top + innerH / 2,
          surfaceTempC: n.surfaceTempC,
        }));
      if (visiblePts.length >= 2) return visiblePts;
      return simNodes.map((n) => ({
        x: n.x ?? pad.left + innerW / 2,
        y: n.y ?? pad.top + innerH / 2,
        surfaceTempC: n.surfaceTempC,
      }));
    };

    const renderThermalHeatmap = () => {
      heatmapLayer.selectAll('*').remove();
      if (thermalOverlayMode === 'off') return;

      const field = buildThermalHeatmapField({
        points: getIdwPoints(),
        bounds: { left: pad.left, top: pad.top, width: innerW, height: innerH },
        cols: 28,
        rows: 18,
      });

      heatmapLayer
        .selectAll('rect.idw-cell')
        .data(field.cells)
        .enter()
        .append('rect')
        .attr('x', (c) => c.x)
        .attr('y', (c) => c.y)
        .attr('width', (c) => c.width)
        .attr('height', (c) => c.height)
        .attr('fill', (c) => tempFillColor(c.tempC))
        .attr('fill-opacity', 0.48);

      const contourGenerator = d3
        .contours()
        .size([field.cols, field.rows])
        .thresholds([32, 34, 36, 38, 40]);

      const contourTransform = d3.geoTransform({
        point(gx: number, gy: number) {
          this.stream.point(
            pad.left + (gx / field.cols) * innerW,
            pad.top + (gy / field.rows) * innerH,
          );
        },
      });
      const contourPath = d3.geoPath(contourTransform);

      heatmapLayer
        .selectAll('path.thermal-isotherm')
        .data(contourGenerator(field.values))
        .enter()
        .append('path')
        .attr('d', (d) => contourPath(d) ?? '')
        .attr('fill', 'none')
        .attr('stroke', (d) => (d.value >= 38 ? '#7f1d1d' : '#475569'))
        .attr('stroke-opacity', (d) => (d.value >= 38 ? 0.42 : 0.28))
        .attr('stroke-width', (d) => (d.value >= 38 ? 1.2 : 0.9))
        .attr('stroke-dasharray', '3 2');
    };

    const drawHulls = () => {
      hullLayer.selectAll('*').remove();
      const partitions: Array<{ key: 'S' | 'S_bar'; fill: string; stroke: string }> = [
        {
          key: 'S',
          fill: thermalOverlayMode === 'off' ? 'rgba(220, 38, 38, 0.08)' : 'rgba(220, 38, 38, 0.04)',
          stroke: 'rgba(220, 38, 38, 0.48)',
        },
        {
          key: 'S_bar',
          fill: thermalOverlayMode === 'off' ? 'rgba(13, 148, 136, 0.08)' : 'rgba(13, 148, 136, 0.04)',
          stroke: 'rgba(13, 148, 136, 0.48)',
        },
      ];

      partitions.forEach((part) => {
        const pts: Array<[number, number]> = [];
        simNodes
          .filter((n) => n.partition === part.key && isNodeVisible(n.id))
          .forEach((n) => {
            const cx = n.x ?? width / 2;
            const cy = n.y ?? height / 2;
            const r = 24;
            pts.push([cx - r, cy - r], [cx + r, cy - r], [cx + r, cy + r], [cx - r, cy + r]);
          });
        if (pts.length >= 3) {
          const hull = d3.polygonHull(pts);
          if (hull) {
            const pathGen = d3.line<[number, number]>().curve(d3.curveCatmullRomClosed.alpha(0.65));
            hullLayer
              .append('path')
              .attr('d', pathGen(hull) ?? '')
              .attr('fill', part.fill)
              .attr('stroke', part.stroke)
              .attr('stroke-width', 1.6);
          }
        }
      });
    };

    const cutLinks = simLinks.filter((d) => d.isCutEdge);
    const cutCasingSelection = cutCasingLayer
      .selectAll('line.cut-casing')
      .data(cutLinks)
      .enter()
      .append('line')
      .attr('stroke', '#ffffff')
      .attr('stroke-linecap', 'round')
      .attr('stroke-width', (d) => Math.max(4.8, d.effectiveWeight * 6.8))
      .attr('stroke-opacity', (d) => (isLinkVisible(d) ? 0.86 : 0))
      .style('pointer-events', 'none');

    const linkSelection = linkLayer
      .selectAll('line')
      .data(simLinks)
      .enter()
      .append('line')
      .attr('stroke', (d) =>
        d.isCutEdge ? '#dc2626' : d.isUserAdded ? '#0d9488' : thermalOverlayMode === 'off' ? '#94a3b8' : '#475569',
      )
      .attr('stroke-width', (d) =>
        d.isCutEdge ? Math.max(2.4, d.effectiveWeight * 5.2) : Math.max(1.3, d.effectiveWeight * 2.8),
      )
      .attr('stroke-dasharray', (d) => (d.isCutEdge ? '6 4' : d.isUserAdded ? '3 2' : null))
      .attr('stroke-opacity', (d) => {
        if (!isLinkVisible(d)) return 0;
        if (hoveredNodeId) {
          const s = resolveCoord(d.source)?.id;
          const t = resolveCoord(d.target)?.id;
          if (s !== hoveredNodeId && t !== hoveredNodeId) return 0.22;
        }
        return d.isCutEdge ? 0.98 : 0.72;
      })
      .style('pointer-events', (d) => (isLinkVisible(d) ? 'auto' : 'none'));

    const showThermalJump = thermalOverlayMode !== 'off';
    const cutLabelSelection = cutLabelLayer
      .selectAll('g.cut-badge')
      .data(cutLinks)
      .enter()
      .append('g')
      .attr('opacity', (d) => (isLinkVisible(d) ? 1 : 0))
      .style('pointer-events', (d) => (isLinkVisible(d) ? 'auto' : 'none'));

    cutLabelSelection
      .append('rect')
      .attr('x', showThermalJump ? -33 : -18)
      .attr('y', -9)
      .attr('width', showThermalJump ? 66 : 36)
      .attr('height', 18)
      .attr('rx', 5)
      .attr('fill', '#fff5f5')
      .attr('fill-opacity', 0.95)
      .attr('stroke', '#dc2626')
      .attr('stroke-width', 1.1);

    cutLabelSelection
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.34em')
      .attr('fill', '#991b1b')
      .attr('font-size', '8.8px')
      .attr('font-weight', '700')
      .text((d) => {
        if (!showThermalJump) return `w=${d.effectiveWeight.toFixed(2)}`;
        const s = resolveCoord(d.source);
        const t = resolveCoord(d.target);
        const deltaT = Math.abs((s?.surfaceTempC ?? 0) - (t?.surfaceTempC ?? 0));
        return `w=${d.effectiveWeight.toFixed(2)} · Δ${deltaT.toFixed(1)}°`;
      });

    const nodeGroups = nodeLayer
      .selectAll('g.spectral-node')
      .data(simNodes)
      .enter()
      .append('g')
      .attr('opacity', (d) => (isNodeVisible(d.id) ? 1 : 0))
      .style('pointer-events', (d) => (isNodeVisible(d.id) ? 'all' : 'none'))
      .style('cursor', wireBridgeMode ? 'crosshair' : projectionMode === 'force' ? 'grab' : 'pointer')
      .on('mouseenter', (_event, d) => {
        if (isNodeVisible(d.id)) setHoveredNodeId(d.id);
      })
      .on('mouseleave', () => setHoveredNodeId(null))
      .on('click', (_event, d) => {
        if (!isNodeVisible(d.id)) return;
        if (wireBridgeMode) {
          if (!pendingSourceId) {
            setPendingSourceId(d.id);
          } else if (pendingSourceId !== d.id) {
            setExtraBridges((prev) => {
              const duplicate = prev.some(
                (b) =>
                  (b.source === pendingSourceId && b.target === d.id) ||
                  (b.source === d.id && b.target === pendingSourceId),
              );
              if (duplicate) return prev;
              return [...prev, { source: pendingSourceId, target: d.id }];
            });
            setPendingSourceId(null);
            setWireBridgeMode(false);
          } else {
            setPendingSourceId(null);
          }
          return;
        }
        setSelectedNodeId(d.id);
      });

    nodeGroups
      .append('circle')
      .attr('r', (d) =>
        d.id === pendingSourceId || d.id === selectedNodeId ? 19 : d.isCutBoundaryNode ? 17 : 14,
      )
      .attr('fill', 'none')
      .attr('stroke', (d) => {
        if (d.id === pendingSourceId) return '#0d9488';
        if ((nodeClusterMap.get(d.id) ?? 'gap-seam') === 'gap-seam') return '#d97706';
        if (d.id === selectedNodeId) return '#0f172a';
        return 'transparent';
      })
      .attr('stroke-width', (d) => (d.id === pendingSourceId ? 2.6 : 1.8))
      .attr('stroke-dasharray', (d) => (d.isCutBoundaryNode && d.id !== pendingSourceId ? '3 2' : null));

    nodeGroups
      .append('circle')
      .attr('r', 13)
      .attr('fill', (d) => tempFillColor(d.surfaceTempC))
      .attr('stroke', (d) => {
        const key = nodeClusterMap.get(d.id) ?? 'gap-seam';
        if (key === 'gap-seam') return '#b45309';
        return d.partition === 'S' ? '#991b1b' : '#0f766e';
      })
      .attr('stroke-width', 2.2);

    nodeGroups
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('dy', '0.34em')
      .attr('fill', '#0f172a')
      .attr('font-size', '9px')
      .attr('font-weight', '800')
      .text((d) => d.id);

    nodeGroups
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('y', 23)
      .attr('fill', '#334155')
      .attr('font-size', '9.5px')
      .attr('font-weight', '600')
      .text((d) => d.label);

    const updatePositions = () => {
      drawHulls();
      cutCasingSelection
        .attr('x1', (d) => resolveCoord(d.source)?.x ?? 0)
        .attr('y1', (d) => resolveCoord(d.source)?.y ?? 0)
        .attr('x2', (d) => resolveCoord(d.target)?.x ?? 0)
        .attr('y2', (d) => resolveCoord(d.target)?.y ?? 0);

      linkSelection
        .attr('x1', (d) => resolveCoord(d.source)?.x ?? 0)
        .attr('y1', (d) => resolveCoord(d.source)?.y ?? 0)
        .attr('x2', (d) => resolveCoord(d.target)?.x ?? 0)
        .attr('y2', (d) => resolveCoord(d.target)?.y ?? 0);

      cutLabelSelection.attr('transform', (d) => {
        const s = resolveCoord(d.source);
        const t = resolveCoord(d.target);
        const mx = ((s?.x ?? 0) + (t?.x ?? 0)) / 2;
        const my = ((s?.y ?? 0) + (t?.y ?? 0)) / 2;
        return `translate(${mx}, ${my})`;
      });

      nodeGroups.attr('transform', (d) => `translate(${d.x ?? 0}, ${d.y ?? 0})`);
    };

    if (projectionMode === 'force' && !wireBridgeMode) {
      const dragBehavior = d3
        .drag<SVGGElement, SimNode>()
        .on('drag', (event, d) => {
          d.x = Math.max(pad.left + 14, Math.min(width - pad.right - 14, event.x));
          d.y = Math.max(pad.top + 14, Math.min(height - pad.bottom - 14, event.y));
          dragPositionsRef.current.set(d.id, { x: d.x, y: d.y });
          updatePositions();
        })
        .on('end', () => {
          if (thermalOverlayMode === 'idw') {
            renderThermalHeatmap();
          }
        });
      nodeGroups.call(dragBehavior);
    }

    // Interactive D3 Legend keyed by Spectral Gap Cluster
    const activeCount = clusterSummaries.filter((c) => visibleClusters[c.key]).length;
    const legendGroup = svg
      .append('g')
      .attr('class', 'cheeger-d3-legend')
      .attr('aria-label', 'Interactive bottleneck cluster visibility legend');

    legendGroup
      .append('rect')
      .attr('x', 12)
      .attr('y', 8)
      .attr('width', 596)
      .attr('height', 54)
      .attr('rx', 10)
      .attr('fill', '#f8fafc')
      .attr('stroke', '#cbd5e1')
      .attr('stroke-width', 1);

    legendGroup
      .append('text')
      .attr('x', 22)
      .attr('y', 22)
      .attr('fill', '#334155')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .text(`Bottleneck Clusters by Spectral Gap (λ₂ = ${analysis.lambda2.toFixed(4)})`);

    if (activeCount < clusterSummaries.length) {
      const resetBtn = legendGroup
        .append('g')
        .attr('role', 'button')
        .attr('tabindex', '0')
        .style('cursor', 'pointer')
        .on('click', () => showAllClusters())
        .on('keydown', (event: KeyboardEvent) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            showAllClusters();
          }
        });

      resetBtn
        .append('text')
        .attr('x', 598)
        .attr('y', 22)
        .attr('text-anchor', 'end')
        .attr('fill', '#0f766e')
        .attr('font-size', '10px')
        .attr('font-weight', '700')
        .text(`Show all (${activeCount}/3 visible)`);
    } else {
      legendGroup
        .append('text')
        .attr('x', 598)
        .attr('y', 22)
        .attr('text-anchor', 'end')
        .attr('fill', '#64748b')
        .attr('font-size', '10px')
        .attr('font-weight', '600')
        .text('Click cluster to toggle visibility (3/3)');
    }

    const legendItems = legendGroup
      .selectAll('g.d3-legend-item')
      .data(clusterSummaries)
      .enter()
      .append('g')
      .attr('class', 'd3-legend-item')
      .attr('transform', (_d, idx) => `translate(${22 + idx * 195}, 29)`)
      .attr('role', 'button')
      .attr('tabindex', '0')
      .attr('aria-pressed', (d) => (visibleClusters[d.key] ? 'true' : 'false'))
      .attr(
        'aria-label',
        (d) => `${d.label}: ${d.count} blocks, ${d.spectralGapBadge}. ${visibleClusters[d.key] ? 'Visible' : 'Hidden'}`,
      )
      .style('cursor', 'pointer')
      .on('click', (_event, d) => toggleClusterVisibility(d.key))
      .on('keydown', (event: KeyboardEvent, d) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          toggleClusterVisibility(d.key);
        }
      });

    legendItems
      .append('rect')
      .attr('width', 186)
      .attr('height', 26)
      .attr('rx', 6)
      .attr('fill', (d) => (visibleClusters[d.key] ? '#ffffff' : '#f1f5f9'))
      .attr('stroke', (d) => (visibleClusters[d.key] ? d.color : '#cbd5e1'))
      .attr('stroke-width', (d) => (visibleClusters[d.key] ? 1.4 : 1))
      .attr('opacity', (d) => (visibleClusters[d.key] ? 1 : 0.72));

    legendItems
      .append('rect')
      .attr('x', 8)
      .attr('y', 8)
      .attr('width', 10)
      .attr('height', 10)
      .attr('rx', 2)
      .attr('fill', (d) => (visibleClusters[d.key] ? d.color : 'transparent'))
      .attr('stroke', (d) => d.color)
      .attr('stroke-width', 1.6);

    legendItems
      .append('text')
      .attr('x', 23)
      .attr('y', 16.5)
      .attr('fill', (d) => (visibleClusters[d.key] ? '#0f172a' : '#64748b'))
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .style('text-decoration', (d) => (visibleClusters[d.key] ? 'none' : 'line-through'))
      .text((d) => `${d.shortLabel} (${d.count})`);

    legendItems
      .append('text')
      .attr('x', 178)
      .attr('y', 16.5)
      .attr('text-anchor', 'end')
      .attr('fill', (d) => (visibleClusters[d.key] ? '#475569' : '#94a3b8'))
      .attr('font-size', '9px')
      .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
      .attr('font-weight', '600')
      .text((d) => (visibleClusters[d.key] ? d.spectralGapBadge : 'Hidden'));

    legendItems
      .append('title')
      .text(
        (d) =>
          `${d.label} · ${d.count} blocks · mean v₂=${d.meanFiedlerV2.toFixed(3)} · mean |v₂−τ|=${d.meanGapMargin.toFixed(3)}. Click to ${visibleClusters[d.key] ? 'hide' : 'show'}.`,
      );

    // Calibrated Bottom D3 Thermal Colorbar Legend & Live Thermal Probe
    const thermalLegendGroup = svg
      .append('g')
      .attr('class', 'cheeger-thermal-colorbar')
      .attr('aria-label', 'Urban surface temperature color scale');

    thermalLegendGroup
      .append('rect')
      .attr('x', 12)
      .attr('y', 468)
      .attr('width', 596)
      .attr('height', 30)
      .attr('rx', 8)
      .attr('fill', '#f8fafc')
      .attr('stroke', '#cbd5e1')
      .attr('stroke-width', 1);

    if (thermalOverlayMode === 'off') {
      thermalLegendGroup
        .append('text')
        .attr('x', 22)
        .attr('y', 487)
        .attr('fill', '#475569')
        .attr('font-size', '10px')
        .attr('font-weight', '600')
        .text('Thermal surface heatmap: Off (topology-only view)');
    } else {
      const midTempC = (scaleMinTempC + scaleMaxTempC) / 2;
      thermalLegendGroup
        .append('text')
        .attr('x', 22)
        .attr('y', 486.5)
        .attr('fill', '#334155')
        .attr('font-size', '10px')
        .attr('font-weight', '700')
        .text('Surface Temp (°C)');

      thermalLegendGroup
        .append('rect')
        .attr('x', 126)
        .attr('y', 475)
        .attr('width', 172)
        .attr('height', 9)
        .attr('rx', 3)
        .attr('fill', 'url(#src-cheeger-thermal-ramp)')
        .attr('stroke', '#cbd5e1')
        .attr('stroke-width', 0.6);

      thermalLegendGroup
        .append('text')
        .attr('x', 126)
        .attr('y', 494)
        .attr('fill', '#1d4ed8')
        .attr('font-size', '9px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .attr('font-weight', '700')
        .text(`${scaleMinTempC.toFixed(1)}°C`);

      thermalLegendGroup
        .append('text')
        .attr('x', 212)
        .attr('y', 494)
        .attr('text-anchor', 'middle')
        .attr('fill', '#475569')
        .attr('font-size', '9px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .attr('font-weight', '600')
        .text(`${midTempC.toFixed(1)}°C`);

      thermalLegendGroup
        .append('text')
        .attr('x', 298)
        .attr('y', 494)
        .attr('text-anchor', 'end')
        .attr('fill', '#b91c1c')
        .attr('font-size', '9px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .attr('font-weight', '700')
        .text(`${scaleMaxTempC.toFixed(1)}°C`);

      const defaultProbeText = `Cut ΔT max ${thermalSummary.maxCutDeltaTempC.toFixed(1)}°C · Move cursor to probe`;
      const probeText = thermalLegendGroup
        .append('text')
        .attr('x', 598)
        .attr('y', 486.5)
        .attr('text-anchor', 'end')
        .attr('fill', '#0f172a')
        .attr('font-size', '10px')
        .attr('font-family', 'ui-monospace, SFMono-Regular, Menlo, monospace')
        .attr('font-weight', '700')
        .text(defaultProbeText);

      svg
        .on('mousemove', (event: MouseEvent) => {
          const [mx, my] = d3.pointer(event, svgElement);
          if (mx < pad.left || mx > pad.left + innerW || my < pad.top || my > pad.top + innerH) {
            return;
          }
          const tempC = sampleIdwSurfaceTemp(mx, my, getIdwPoints());
          probeText.text(`Thermal Probe: ${tempC.toFixed(1)}°C (IDW)`);
        })
        .on('mouseleave', () => {
          probeText.text(defaultProbeText);
        });
    }

    renderThermalHeatmap();
    updatePositions();
  }, [
    analysis,
    clusterSummaries,
    hoveredNodeId,
    nodeClusterMap,
    pendingSourceId,
    projectionMode,
    selectedNodeId,
    thermalOverlayMode,
    thermalSummary.maxCutDeltaTempC,
    visibleClusters,
    wireBridgeMode,
  ]);

  useEffect(() => {
    const svgElement = sweepSvgRef.current;
    if (!svgElement) return;

    const width = 460;
    const height = 260;
    const margin = { top: 24, right: 20, bottom: 38, left: 48 };
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;

    const svg = d3.select(svgElement);
    svg.selectAll('*').remove();

    const g = svg.append('g').attr('transform', `translate(${margin.left}, ${margin.top})`);
    const sweep = analysis.sweep;
    const maxPhi = Math.max(0.5, d3.max(sweep, (d) => d.conductance) ?? 0.5, analysis.cheegerLowerBound * 1.4);

    const xScale = d3.scaleLinear().domain([1, Math.max(2, sweep.length)]).range([0, innerW]);
    const yScale = d3.scaleLinear().domain([0, maxPhi * 1.12]).range([innerH, 0]);

    g.append('g')
      .selectAll('line')
      .data(yScale.ticks(4))
      .enter()
      .append('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', (d) => yScale(d))
      .attr('y2', (d) => yScale(d))
      .attr('stroke', '#e2e8f0')
      .attr('stroke-dasharray', '3 3');

    g.append('g')
      .attr('transform', `translate(0, ${innerH})`)
      .call(d3.axisBottom(xScale).ticks(Math.min(8, sweep.length)).tickFormat((d) => `k=${d}`))
      .selectAll('text')
      .attr('fill', '#475569')
      .attr('font-size', '10px');

    g.append('g')
      .call(d3.axisLeft(yScale).ticks(4).tickFormat((d) => Number(d).toFixed(2)))
      .selectAll('text')
      .attr('fill', '#475569')
      .attr('font-size', '10px');

    const lowerY = yScale(analysis.cheegerLowerBound);
    g.append('line')
      .attr('x1', 0)
      .attr('x2', innerW)
      .attr('y1', lowerY)
      .attr('y2', lowerY)
      .attr('stroke', '#0284c7')
      .attr('stroke-width', 1.5)
      .attr('stroke-dasharray', '4 4');

    g.append('text')
      .attr('x', innerW - 4)
      .attr('y', Math.max(12, lowerY - 5))
      .attr('text-anchor', 'end')
      .attr('fill', '#0369a1')
      .attr('font-size', '10px')
      .attr('font-weight', '700')
      .text(`λ₂/2 = ${analysis.cheegerLowerBound.toFixed(3)}`);

    const area = d3
      .area<(typeof sweep)[number]>()
      .x((d) => xScale(d.k))
      .y0(innerH)
      .y1((d) => yScale(d.conductance))
      .curve(d3.curveMonotoneX);

    const line = d3
      .line<(typeof sweep)[number]>()
      .x((d) => xScale(d.k))
      .y((d) => yScale(d.conductance))
      .curve(d3.curveMonotoneX);

    g.append('path').datum(sweep).attr('d', area).attr('fill', 'rgba(13, 148, 136, 0.12)');
    g.append('path').datum(sweep).attr('d', line).attr('fill', 'none').attr('stroke', '#0f766e').attr('stroke-width', 2.4);

    const points = g
      .selectAll('circle.sweep-pt')
      .data(sweep)
      .enter()
      .append('circle')
      .attr('cx', (d) => xScale(d.k))
      .attr('cy', (d) => yScale(d.conductance))
      .attr('r', (d) => (d.k === analysis.activeCutIndex ? 6.5 : d.k === analysis.optimalCutIndex ? 5.5 : 4))
      .attr('fill', (d) => (d.k === analysis.activeCutIndex ? '#dc2626' : d.k === analysis.optimalCutIndex ? '#0f766e' : '#ffffff'))
      .attr('stroke', (d) => (d.k === analysis.activeCutIndex ? '#ffffff' : '#0f766e'))
      .attr('stroke-width', 2)
      .attr('opacity', (d) => {
        const key = nodeClusterMap.get(d.cutNodeId) ?? 'gap-seam';
        return visibleClusters[key] ? 1 : 0.25;
      })
      .style('cursor', 'pointer')
      .on('click', (_event, d) => {
        setManualCutIndex(d.k === analysis.optimalCutIndex ? null : d.k);
      });

    points
      .append('title')
      .text(
        (d) =>
          `Cut k=${d.k} (${d.cutNodeLabel}): φ(S)=${d.conductance.toFixed(4)} | cut=${d.cutWeight.toFixed(2)} | vol(S)=${d.volS.toFixed(2)}`,
      );
  }, [analysis, nodeClusterMap, visibleClusters]);

  const sortedNodes = useMemo(
    () => [...analysis.nodes].sort((a, b) => a.rank - b.rank),
    [analysis.nodes],
  );

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-teal-50 text-teal-700 rounded-xl border border-teal-200 shrink-0">
              <Network className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 tracking-tight">
                Spectral Graph Geometry &amp; Cheeger Bottleneck Explorer
              </h3>
              <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
                Computes the normalized Laplacian eigenspectrum in real time, maps Fiedler geometry, and highlights minimum-conductance Cheeger bottleneck cuts.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="group" aria-label="Surface temperature heatmap overlay">
              <button
                type="button"
                onClick={() => setThermalOverlayMode('idw')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  thermalOverlayMode === 'idw' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Thermal Heatmap
              </button>
              <button
                type="button"
                onClick={() => setThermalOverlayMode('off')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  thermalOverlayMode === 'off' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Off
              </button>
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setProjectionMode('force')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  projectionMode === 'force' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Force Topology
              </button>
              <button
                type="button"
                onClick={() => setProjectionMode('spectral')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  projectionMode === 'spectral' ? 'bg-teal-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Spectral (v₂, v₃)
              </button>
            </div>
            <button
              type="button"
              onClick={handleResetAll}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70">
            <div className="text-[11px] font-bold text-slate-500">Cheeger Constant h(G)</div>
            <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
              {analysis.cheegerConstant.toFixed(4)}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Optimal sweep cut k* = {analysis.optimalCutIndex}
            </div>
          </div>
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70">
            <div className="text-[11px] font-bold text-slate-500">Fiedler Spectral Gap (λ₂)</div>
            <div className="text-2xl font-mono font-bold text-teal-700 tabular-nums mt-1">
              {analysis.lambda2.toFixed(4)}
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
              {analysis.cheegerLowerBound.toFixed(3)} ≤ h ≤ {analysis.cheegerUpperBound.toFixed(3)}
            </div>
          </div>
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70">
            <div className="text-[11px] font-bold text-slate-500">Active Cut Conductance φ(S)</div>
            <div className="text-2xl font-mono font-bold text-rose-700 tabular-nums mt-1">
              {analysis.activeCutConductance.toFixed(4)}
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
              {analysis.activeCutEdgeCount} cut edges · Σw = {analysis.activeCutWeight.toFixed(2)} · Max ΔT = {thermalSummary.maxCutDeltaTempC.toFixed(1)}°C
            </div>
          </div>
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70">
            <div className="text-[11px] font-bold text-slate-500">Partition Balance (S vs S̄)</div>
            <div className="text-2xl font-mono font-bold text-slate-900 tabular-nums mt-1">
              {analysis.activeCutIndex} / {analysis.nodes.length - analysis.activeCutIndex}
            </div>
            <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-1">
              vol(S) = {analysis.activeVolS.toFixed(1)} · vol(S̄) = {analysis.activeVolSBar.toFixed(1)}
            </div>
          </div>
        </div>

        {/* Controls Bar */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 p-4 rounded-2xl border border-slate-200 bg-slate-50 items-end">
          <div className="space-y-1.5">
            <label htmlFor="src-cheeger-preset" className="block text-xs font-bold text-slate-700">
              Urban graph topology
            </label>
            <select
              id="src-cheeger-preset"
              value={presetId}
              onChange={(e) => handlePresetChange(e.target.value as TopologyPresetId)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
            >
              {TOPOLOGY_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500">{activePreset.subtitle}</p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="src-cheeger-gamma" className="flex items-center justify-between text-xs font-bold text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-teal-700" />
                Seam Bridge Conductance (γ)
              </span>
              <span className="font-mono text-teal-700 tabular-nums">{bridgeConductance.toFixed(2)}</span>
            </label>
            <input
              id="src-cheeger-gamma"
              type="range"
              min="0.05"
              max="1.0"
              step="0.05"
              value={bridgeConductance}
              onChange={(e) => setBridgeConductance(parseFloat(e.target.value))}
              className="w-full accent-teal-700 cursor-ew-resize"
            />
            <p className="text-[11px] text-slate-500">Scales corridor edge weights across the bottleneck seam.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setWireBridgeMode((prev) => !prev);
                setPendingSourceId(null);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                wireBridgeMode
                  ? 'bg-teal-700 text-white'
                  : 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {wireBridgeMode
                  ? pendingSourceId
                    ? `Select target (from ${pendingSourceId})`
                    : 'Click 2 nodes to bridge'
                  : 'Add cooling bridge'}
              </span>
            </button>
            {extraBridges.length > 0 && (
              <button
                type="button"
                onClick={() => setExtraBridges([])}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear ({extraBridges.length})</span>
              </button>
            )}
            {manualCutIndex !== null && manualCutIndex !== analysis.optimalCutIndex && (
              <button
                type="button"
                onClick={() => setManualCutIndex(null)}
                className="px-3 py-2 rounded-xl border border-teal-300 bg-teal-50 text-teal-800 text-xs font-bold"
              >
                Snap to optimal h(G)
              </button>
            )}
          </div>
        </div>

        {/* Main D3 Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 border border-slate-200 rounded-2xl p-4 bg-white space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-800">
                {projectionMode === 'force'
                  ? 'Graph Topology & Bottleneck Cut Edges (∂S)'
                  : 'Fiedler Spectral Embedding (v₂, v₃)'}
              </h4>
              <span className="text-[11px] font-semibold text-teal-700">
                {projectionMode === 'force' ? 'Drag nodes · Hover to inspect' : 'Eigenvector geometry'}
              </span>
            </div>
            <div className="border border-slate-200 rounded-xl bg-slate-50/50 overflow-hidden">
              <svg ref={graphSvgRef} viewBox="0 0 620 508" className="w-full h-auto block" />
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="border border-slate-200 rounded-2xl p-4 bg-white space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-slate-800">Cheeger Sweep Conductance φ(Sₖ)</h4>
                <span className="text-[11px] font-semibold text-teal-700">Click point to move cut</span>
              </div>
              <div className="border border-slate-200 rounded-xl bg-slate-50/50 overflow-hidden">
                <svg ref={sweepSvgRef} viewBox="0 0 460 260" className="w-full h-auto block" />
              </div>
            </div>

            {inspectedNode && (
              <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50/70 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-500">
                    Node {inspectedNode.id} · {inspectedNode.district}
                  </span>
                  <span className="text-base font-mono font-bold text-teal-700 tabular-nums">
                    {inspectedNode.surfaceTempC.toFixed(1)}°C
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900">
                  {inspectedNode.label} · {inspectedNode.partition === 'S' ? 'Partition S (Heat)' : 'Partition S̄ (Cool)'}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                  <div className="text-slate-600">
                    Fiedler v₂: <strong className="font-mono text-slate-900 tabular-nums">{inspectedNode.fiedlerV2.toFixed(4)}</strong>
                  </div>
                  <div className="text-slate-600">
                    Degree dᵢ: <strong className="font-mono text-slate-900 tabular-nums">{inspectedNode.degree.toFixed(2)}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Sweep Ordering Strip */}
        <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800">Fiedler Sweep Ordering (click node to cut at rank k)</span>
            <span className="font-mono text-slate-500 tabular-nums">
              Active cut after rank #{analysis.activeCutIndex} ({sortedNodes[analysis.activeCutIndex - 1]?.id})
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {sortedNodes.map((node, idx) => {
              const rank = idx + 1;
              const isCutAfter = rank === analysis.activeCutIndex;
              const isOptimalCut = rank === analysis.optimalCutIndex;
              return (
                <React.Fragment key={node.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedNodeId(node.id);
                      if (rank < sortedNodes.length) {
                        setManualCutIndex(rank === analysis.optimalCutIndex ? null : rank);
                      }
                    }}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-bold flex flex-col items-center min-w-[46px] ${
                      node.partition === 'S'
                        ? 'border-rose-300 bg-rose-50 text-rose-900'
                        : 'border-teal-300 bg-teal-50 text-teal-900'
                    }`}
                  >
                    <span className="font-mono">{node.id}</span>
                    <span className="font-mono text-[10px] opacity-75">{node.fiedlerV2.toFixed(2)}</span>
                  </button>
                  {isCutAfter && (
                    <span
                      className={`px-2 py-1 rounded text-[10px] font-extrabold text-white ${
                        isOptimalCut ? 'bg-teal-700' : 'bg-rose-600'
                      }`}
                    >
                      {isOptimalCut ? 'h*' : 'cut'}
                    </span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>

        <div className="p-4 bg-teal-50/60 border border-teal-200 rounded-2xl flex items-start gap-2.5 text-xs text-teal-950">
          <Sigma className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <p>
            <strong>Cheeger Inequality Verification:</strong> Evaluating{' '}
            <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded">φ(S) = |∂S| / min(vol(S), vol(S̄))</code>{' '}
            across every Fiedler prefix verifies <code className="font-mono">λ₂/2 ≤ h(G) ≤ √(2λ₂)</code> in real time.
          </p>
        </div>
      </div>
    </div>
  );
}
