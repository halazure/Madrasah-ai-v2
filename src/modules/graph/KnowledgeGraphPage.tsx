import { useEffect, useRef, useState, useMemo } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { Button } from "../../components/ui/Button"
import { PageHeader } from "../../components/ui/PageHeader"
import { MetadataRow } from "../../components/ui/MetadataRow"
import { Search, Network, Maximize, List, Book, FileText, Briefcase, PenTool, Hash, X, ArrowRight, User, Sparkles, Quote, Scan } from "lucide-react"
import * as d3 from "d3"
import { useKnowledgeGraph } from "../../hooks/useKnowledgeGraph"
import { useNotesStore } from "../../store/notesStore"
import { useWritingStore } from "../../store/writingStore"
import { useProjectsStore } from "../../store/projectsStore"
import { useLibraryStore } from "../../store/libraryStore"
import { useKnowledgeStore } from "../../store/knowledgeStore"
import { useToastStore } from "../../store/toastStore"
import { runAutoLinker, autoLinkSingleEntity } from "../../utils/autoLinker"
import { cn } from "../../utils/cn"
import {
  axonCurveSign,
  axonGeometry,
  dendritePaths,
  dendriteReach,
  hashSeed,
  nodeRadiusForDegree,
  pulseDuration,
} from "../../utils/graphNeuron"
import { MarkdownRenderer } from "../../components/ui/MarkdownRenderer"

import { ProvenanceBadge } from "../../components/ui/ProvenanceBadge"

import { ErrorBoundary } from "../../components/ErrorBoundary"

function getNodeTypeLabel(type: string): string {
  switch (type) {
    case 'note': return 'Catatan';
    case 'writing': return 'Tulisan';
    case 'project': return 'Proyek';
    case 'concept': return 'Konsep';
    case 'book': return 'Pustaka';
    case 'author': return 'Penulis';
    case 'source_fragment': return 'Fragmen Sumber';
    default: return type;
  }
}

/** Datum simulasi D3 — Node/Edge store diperkaya posisi & kecepatan simulasi. */
interface GraphNodeDatum extends d3.SimulationNodeDatum {
  id: string
  label: string
  type: string
  /** Jumlah relasi — menentukan ukuran soma. */
  degree: number
  /** Radius soma hasil nodeRadiusForDegree. */
  radius: number
}

interface GraphLinkDatum extends d3.SimulationLinkDatum<GraphNodeDatum> {
  id: string
  label?: string
  createdBy?: string
  verifiedBySystem?: boolean
  confidenceScore?: number
  /** Arah lengkung akson, stabil per sisi. */
  curveSign: 1 | -1
  /** Opasitas dasar grup sisi (relasi AI belum terverifikasi lebih samar). */
  baseOpacity: number
  /** Ketebalan dasar akson. */
  baseWidth: number
  /** Putus-putus untuk relasi AI yang belum diverifikasi manusia. */
  dashed: boolean
}

/** Palet soma neuron per tipe (slate, sesuai AGENTS.md §1): tepi & pusat gradien. */
const NODE_COLORS: Record<string, { base: string; light: string }> = {
  note: { base: '#111827', light: '#4b5563' },
  project: { base: '#1f2937', light: '#6b7280' },
  writing: { base: '#374151', light: '#9ca3af' },
  book: { base: '#4b5563', light: '#aeb6c2' },
  concept: { base: '#6b7280', light: '#c3c9d1' },
  source_fragment: { base: '#71717a', light: '#c4c4cc' },
  author: { base: '#9ca3af', light: '#d8dce1' },
}
const DEFAULT_NODE_COLORS = { base: '#6b7280', light: '#c3c9d1' }
function nodeColorsOf(type: string): { base: string; light: string } {
  return NODE_COLORS[type] ?? DEFAULT_NODE_COLORS
}

/** Warna akson per jenis relasi; bouton memakai warna lebih tegas. */
const EDGE_COLORS: Record<string, string> = {
  contradicts: '#111827',
  supports: '#4b5563',
  expands_on: '#6b7280',
}
function edgeColorOf(label?: string): string {
  return (label && EDGE_COLORS[label]) || '#aeb6c2'
}
function boutonColorOf(label?: string): string {
  return (label && EDGE_COLORS[label]) || '#6b7280'
}

/** Label simpul hanya tampil penuh bila zoom >= ambang ini (atau simpul penting). */
const LABEL_ZOOM_THRESHOLD = 0.85
/** Label sisi hanya tampil bila zoom >= ambang ini. */
const EDGE_LABEL_ZOOM_THRESHOLD = 1.1

const LABEL_FONT = '500 12px Inter, sans-serif'

/** Teks label yang tampil (dipotong 20 karakter seperti sebelumnya). */
function displayLabel(d: GraphNodeDatum): string {
  return d.label.length > 20 ? d.label.substring(0, 20) + '...' : d.label
}

const labelWidthCache = new Map<string, number>()
let measureContext: CanvasRenderingContext2D | null = null
/** Lebar label dalam px (diukur dengan canvas agar tabrakan label akurat). */
function measureLabelWidth(text: string, font: string = LABEL_FONT): number {
  const key = `${font}|${text}`
  const cached = labelWidthCache.get(key)
  if (cached !== undefined) return cached
  if (measureContext === null) {
    measureContext = document.createElement('canvas').getContext('2d')
  }
  let width = text.length * 7
  if (measureContext) {
    measureContext.font = font
    width = Math.ceil(measureContext.measureText(text).width)
  }
  labelWidthCache.set(key, width)
  return width
}

/**
 * Force kustom pemisah label: tiap label diperlakukan sebagai kotak
 * (tengah di bawah simpul, selebar teksnya) dan pasangan kotak yang
 * bertumpuk didorong menjauh sepanjang sumbu penetrasi terkecil.
 * Ini yang mencegah label saling bertumpuk — forceCollide biasa hanya
 * mengenal lingkaran simpul dan buta terhadap lebar teks label.
 */
function createLabelSeparationForce(
  nodes: GraphNodeDatum[]
): d3.Force<GraphNodeDatum, GraphLinkDatum> {
  interface LabelBox { x: number; y: number; w: number; h: number; node: GraphNodeDatum }
  const boxes: LabelBox[] = []
  const force = (alpha: number): void => {
    for (let i = 0; i < nodes.length; i++) {
      const d = nodes[i]
      boxes[i] = {
        x: d.x ?? 0,
        y: (d.y ?? 0) + d.radius + 12,
        w: Math.max(measureLabelWidth(displayLabel(d)), 28),
        h: 16,
        node: d,
      }
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const overlapX = (a.w + b.w) / 2 - Math.abs(dx)
        if (overlapX <= 0) continue
        const overlapY = (a.h + b.h) / 2 - Math.abs(dy)
        if (overlapY <= 0) continue
        const push = alpha * 0.5
        if (overlapX < overlapY) {
          const s = dx === 0 ? 1 : Math.sign(dx)
          const shift = overlapX * push
          a.node.vx = (a.node.vx ?? 0) - s * shift
          b.node.vx = (b.node.vx ?? 0) + s * shift
        } else {
          const s = dy === 0 ? 1 : Math.sign(dy)
          const shift = overlapY * push
          a.node.vy = (a.node.vy ?? 0) - s * shift
          b.node.vy = (b.node.vy ?? 0) + s * shift
        }
      }
    }
  }
  force.initialize = (): void => undefined
  return force
}

/** Setelah simulasi berjalan, source/target edge selalu berupa datum simpul. */
function linkEndpoint(value: string | number | GraphNodeDatum): GraphNodeDatum {
  return value as GraphNodeDatum
}

export function KnowledgeGraphPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const svgRef = useRef<SVGSVGElement>(null)
  // cardRef: kartu luar (target layar penuh). graphRef: wadah graf (ukur ukuran).
  // Sebelumnya keduanya memakai satu wrapperRef sehingga ref tertimpa.
  const cardRef = useRef<HTMLDivElement>(null)
  const graphRef = useRef<HTMLDivElement>(null)
  // Posisi simpul dipertahankan antar render, keyed by id — mengetik di
  // pencarian / memilih simpul tidak boleh me-reset layout.
  const positionsRef = useRef(new Map<string, { x: number; y: number }>())
  const simulationRef = useRef<d3.Simulation<GraphNodeDatum, GraphLinkDatum> | null>(null)
  const hoveredNodeIdRef = useRef<string | null>(null)
  const selectedNodeIdRef = useRef<string | null>(null)
  const searchTermRef = useRef("")
  const neighborMapRef = useRef(new Map<string, Set<string>>())
  const currentZoomRef = useRef(1)
  const hasFittedRef = useRef(false)
  const graphApiRef = useRef<{ fit: (animate: boolean) => void; refreshVisuals: () => void } | null>(null)
  
  const { nodes: rawNodes, edges: rawEdges } = useKnowledgeGraph();
  const addToast = useToastStore(state => state.addToast);
  const [isLinking, setIsLinking] = useState(false);
  
  // App Stores for details
  const notes = useNotesStore(state => state.notes)
  const drafts = useWritingStore(state => state.drafts)
  const projects = useProjectsStore(state => state.projects)
  const books = useLibraryStore(state => state.books)
  const authors = useLibraryStore(state => state.authors)
  const concepts = useKnowledgeStore(state => state.concepts)
  const fragments = useKnowledgeStore(state => state.sourceFragments)
  const storedRelations = useKnowledgeStore(state => state.relations)
  
  // State
  const [searchTerm, setSearchTerm] = useState(searchParams.get("search") || "")
  const [viewMode, setViewMode] = useState<'graph' | 'list'>('graph')
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [filters, setFilters] = useState({
    note: true,
    writing: true,
    project: true,
    concept: true,
    book: true,
    author: true,
    source_fragment: true
  } as Record<string, boolean>)

  const handleRunAutoLinker = () => {
    setIsLinking(true);
    const toastId = addToast({ type: 'loading', message: 'Menganalisis & menautkan seluruh node pengetahuan...' });
    
    setTimeout(() => {
      try {
        const result = runAutoLinker();
        if (result.newAdded > 0) {
          addToast({
            type: 'success',
            message: `Berhasil menemukan ${result.totalDiscovered} keterkaitan dan menambahkan ${result.newAdded} relasi otomatis!`
          });
        } else {
          addToast({
            type: 'info',
            message: `Seluruh ${result.totalDiscovered} keterkaitan pengetahuan sudah tertaut dengan sinkron.`
          });
        }
      } catch (err: any) {
        addToast({ type: 'error', message: 'Gagal menjalankan penautan otomatis.' });
      } finally {
        setIsLinking(false);
      }
    }, 400);
  };


  useEffect(() => {
    const search = searchParams.get("search");
    if (search) {
      setSearchTerm(search);
      setTimeout(() => {
         const exactMatch = rawNodes.find(n => n.label.toLowerCase() === search.toLowerCase());
         if (exactMatch) setSelectedNodeId(exactMatch.id);
      }, 500);
    }
  }, [searchParams, rawNodes]);

  
  // Filtered Data
  const { nodes, edges } = useMemo(() => {
    let filteredNodes = rawNodes.filter(n => filters[n.type as keyof typeof filters]);
    const nodeIds = new Set(filteredNodes.map(n => n.id));
    let filteredEdges = rawEdges.filter(e => nodeIds.has(e.source) && nodeIds.has(e.target));
    return { nodes: filteredNodes, edges: filteredEdges };
  }, [rawNodes, rawEdges, filters]);

  // Node Selection
  const selectedNode = useMemo(() => nodes.find(n => n.id === selectedNodeId) || null, [nodes, selectedNodeId])
  const selectedNodeConnections = useMemo(() => {
    if (!selectedNodeId) return [];
    return edges.filter(e => e.source === selectedNodeId || e.target === selectedNodeId)
      .map(e => {
        const isOutgoing = e.source === selectedNodeId;
        const connectedId = isOutgoing ? e.target : e.source;
        const node = nodes.find(n => n.id === connectedId);
        
        const relation = storedRelations.find(r => 
          (r.sourceNodeId === e.source && r.targetNodeId === e.target && r.relationType === e.label)
        );
        
        return {
          node,
          edgeLabel: e.label,
          edgeCreatedBy: e.createdBy,
          edgeVerified: e.verifiedBySystem,
          edgeConfidence: e.confidenceScore,
          direction: isOutgoing ? ('outgoing' as const) : ('incoming' as const),
          relation
        };
      }).filter(item => Boolean(item.node));
  }, [edges, nodes, selectedNodeId, storedRelations])

  // Quick auto-link single node
  const handleAutoLinkSelectedNode = () => {
    if (!selectedNode) return;
    let text = "";
    if (selectedNode.type === 'note') {
      const n = notes.find(x => x.id === selectedNode.id);
      if (n) text = `${n.title}\n${n.content}`;
    } else if (selectedNode.type === 'writing') {
      const d = drafts.find(x => x.id === selectedNode.id);
      if (d) text = `${d.title}\n${d.content}`;
    } else if (selectedNode.type === 'project') {
      const p = projects.find(x => x.id === selectedNode.id);
      if (p) text = `${p.title}\n${p.description}`;
    } else if (selectedNode.type === 'concept') {
      const c = concepts.find(x => x.id === selectedNode.id);
      if (c) text = `${c.name}\n${c.definition}\n${c.aliases.join(' ')}`;
    }

    if (!text) {
      addToast({ type: 'info', message: 'Teks tidak mencukupi untuk pemindaian otomatis.' });
      return;
    }

    const added = autoLinkSingleEntity(selectedNode.id, text, selectedNode.type, selectedNode.label);
    if (added > 0) {
      addToast({ type: 'success', message: `Berhasil menambahkan ${added} relasi baru untuk "${selectedNode.label}"!` });
    } else {
      addToast({ type: 'info', message: `Seluruh relasi untuk "${selectedNode.label}" sudah optimal.` });
    }
  };

  // Get rich data for selected node
  const nodeDetails = useMemo(() => {
    if (!selectedNode) return null;
    if (selectedNode.type === 'note') {
      return notes.find(n => n.id === selectedNode.id) || null;
    }
    if (selectedNode.type === 'writing') {
      return drafts.find(d => d.id === selectedNode.id) || null;
    }
    if (selectedNode.type === 'project') {
      return projects.find(p => p.id === selectedNode.id) || null;
    }
    if (selectedNode.type === 'book') {
      const book = books.find(b => b.id === selectedNode.id);
      if (!book) return null;
      const author = book.authorId ? authors.find(a => a.id === book.authorId) : null;
      return {
        description: `${author?.name || 'Penulis tidak diketahui'} · ${book.progress}/${book.totalPages || '?'} hal`,
      };
    }
    if (selectedNode.type === 'concept') {
      const concept = concepts.find(c => c.id === selectedNode.id);
      if (!concept) return null;
      return {
        description: concept.definition || (concept.aliases.length > 0 ? `Alias: ${concept.aliases.join(', ')}` : undefined),
      };
    }
    if (selectedNode.type === 'source_fragment') {
      const fragment = fragments.find(f => f.id === selectedNode.id);
      if (!fragment) return null;
      return {
        description: `"${fragment.quote}"${fragment.location ? ` (${fragment.location})` : ''}`,
      };
    }
    if (selectedNode.type === 'author') {
      const count = books.filter(b => b.authorId === selectedNode.id).length;
      return { description: `${count} karya dalam pustaka pribadi Anda.` };
    }
    return null;
  }, [selectedNode, notes, drafts, projects, books, authors, concepts, fragments]);

  // Peta tetangga untuk penyorotan label (simpul terpilih/hover + tetangganya).
  useEffect(() => {
    const map = new Map<string, Set<string>>()
    edges.forEach((e) => {
      const s = String(e.source)
      const t = String(e.target)
      if (!map.has(s)) map.set(s, new Set())
      if (!map.has(t)) map.set(t, new Set())
      map.get(s)?.add(t)
      map.get(t)?.add(s)
    })
    neighborMapRef.current = map
  }, [edges])

  useEffect(() => {
    if (viewMode !== 'graph') return
    if (!svgRef.current || !graphRef.current) return
    if (nodes.length === 0) return

    const container = graphRef.current
    const width = container.clientWidth
    const height = container.clientHeight
    if (width === 0 || height === 0) return
    const cx = width / 2
    const cy = height / 2
    const svgEl = svgRef.current
    const svg = d3.select(svgEl)

    svg.selectAll("*").remove()
    svg.attr("width", width).attr("height", height)

    // Gradien soma per tipe: pusat terang ke tepi gelap, seperti badan sel.
    const defs = svg.append("defs")
    Object.entries(NODE_COLORS).forEach(([type, colors]) => {
      const gradient = defs.append("radialGradient")
        .attr("id", `soma-${type}`)
        .attr("cx", "38%").attr("cy", "34%").attr("r", "75%")
      gradient.append("stop").attr("offset", "0%").attr("stop-color", colors.light)
      gradient.append("stop").attr("offset", "100%").attr("stop-color", colors.base)
    })
    const defaultGradient = defs.append("radialGradient")
      .attr("id", "soma-default")
      .attr("cx", "38%").attr("cy", "34%").attr("r", "75%")
    defaultGradient.append("stop").attr("offset", "0%").attr("stop-color", DEFAULT_NODE_COLORS.light)
    defaultGradient.append("stop").attr("offset", "100%").attr("stop-color", DEFAULT_NODE_COLORS.base)

    // Setup zoom — skala disimpan di ref agar visibilitas label mengikutinya.
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 4])
      .on("zoom", (event: d3.D3ZoomEvent<SVGSVGElement, unknown>) => {
        currentZoomRef.current = event.transform.k
        g.attr("transform", event.transform.toString())
        refreshVisuals()
      })

    svg.call(zoom)

    const g = svg.append("g")

    // Derajat simpul menentukan ukuran soma: hub besar, daun kecil.
    const degreeOf = new Map<string, number>()
    edges.forEach((e) => {
      degreeOf.set(e.source, (degreeOf.get(e.source) ?? 0) + 1)
      degreeOf.set(e.target, (degreeOf.get(e.target) ?? 0) + 1)
    })

    // Jangkar wilayah per tipe (seperti region otak): tarikan lembut agar
    // tipe yang sama mengelompok rapi tanpa melawan gaya tautan.
    const regionRadius = Math.min(width, height) * 0.3
    const anchorOf = (type: string): { x: number; y: number; strength: number } => {
      switch (type) {
        case 'concept': return { x: cx, y: cy, strength: 0.055 }
        case 'book': return { x: cx - regionRadius * 0.9, y: cy - regionRadius * 0.4, strength: 0.035 }
        case 'author': return { x: cx - regionRadius, y: cy + regionRadius * 0.5, strength: 0.035 }
        case 'note': return { x: cx + regionRadius * 0.9, y: cy - regionRadius * 0.5, strength: 0.035 }
        case 'writing': return { x: cx + regionRadius, y: cy + regionRadius * 0.4, strength: 0.035 }
        case 'project': return { x: cx + regionRadius * 0.15, y: cy + regionRadius, strength: 0.035 }
        case 'source_fragment': return { x: cx - regionRadius * 0.2, y: cy - regionRadius, strength: 0.035 }
        default: return { x: cx, y: cy, strength: 0.02 }
      }
    }

    // Data: posisi awal deterministik di sekitar jangkar tipenya (spiral
    // phyllotaxis sudut emas), posisi simpul yang sudah dikenal dipakai
    // ulang dari ref agar layout tidak ter-reset.
    const currentIds = new Set(nodes.map((n) => n.id))
    positionsRef.current.forEach((_pos, id) => {
      if (!currentIds.has(id)) positionsRef.current.delete(id)
    })
    const graphNodes: GraphNodeDatum[] = nodes.map((d, i) => {
      const degree = degreeOf.get(d.id) ?? 0
      const radius = nodeRadiusForDegree(d.type, degree)
      const stored = positionsRef.current.get(d.id)
      if (stored) return { id: d.id, label: d.label, type: d.type, degree, radius, x: stored.x, y: stored.y }
      const anchor = anchorOf(d.type)
      const angle = i * 2.399963229728653
      const spread = 34 * Math.sqrt(i + 1)
      return {
        id: d.id, label: d.label, type: d.type, degree, radius,
        x: anchor.x + spread * Math.cos(angle),
        y: anchor.y + spread * Math.sin(angle),
      }
    })
    const graphLinks: GraphLinkDatum[] = edges.map((d) => {
      const unverifiedAi = d.createdBy === 'ai_agent' && !d.verifiedBySystem
      const score = typeof d.confidenceScore === 'number' ? d.confidenceScore : 0.7
      return {
        id: d.id,
        source: d.source,
        target: d.target,
        label: d.label,
        createdBy: d.createdBy,
        verifiedBySystem: d.verifiedBySystem,
        confidenceScore: d.confidenceScore,
        curveSign: axonCurveSign(d.id),
        // Logika visual lama dipertahankan: relasi AI belum terverifikasi
        // putus-putus dan lebih transparan sebanding skor keyakinan.
        baseOpacity: unverifiedAi ? Math.max(0.3, score * 0.55) : 0.85,
        baseWidth: unverifiedAi ? 1.2 : d.label ? 2 : 1.6,
        dashed: unverifiedAi,
      }
    })

    // Simulasi: tautan, tolak-menolak, jangkar wilayah, tabrakan soma +
    // ruang dendrit, dan pemisah label.
    const simulation = d3.forceSimulation<GraphNodeDatum, GraphLinkDatum>(graphNodes)
      .force("link", d3.forceLink<GraphNodeDatum, GraphLinkDatum>(graphLinks).id((d) => d.id)
        .distance((d) => 74 + linkEndpoint(d.source).radius + linkEndpoint(d.target).radius)
        .strength(0.65))
      .force("charge", d3.forceManyBody<GraphNodeDatum>().strength(-350).distanceMax(520))
      .force("center", d3.forceCenter<GraphNodeDatum>(cx, cy))
      .force("regionX", d3.forceX<GraphNodeDatum>((d) => anchorOf(d.type).x).strength((d) => anchorOf(d.type).strength))
      .force("regionY", d3.forceY<GraphNodeDatum>((d) => anchorOf(d.type).y).strength((d) => anchorOf(d.type).strength))
      .force("collide", d3.forceCollide<GraphNodeDatum>().radius((d) => d.radius + 15).strength(0.9).iterations(3))
      .force("label", createLabelSeparationForce(graphNodes))
      .alphaDecay(0.03)
      .alphaMin(0.005)
    simulationRef.current = simulation

    const dragBehavior = d3.drag<SVGGElement, GraphNodeDatum>()
      .on("start", (event) => {
        if (!event.active) simulation.alphaTarget(0.3).restart()
        event.subject.fx = event.subject.x
        event.subject.fy = event.subject.y
      })
      .on("drag", (event) => {
        event.subject.fx = event.x
        event.subject.fy = event.y
      })
      .on("end", (event) => {
        if (!event.active) simulation.alphaTarget(0)
        if (event.subject.x !== undefined && event.subject.y !== undefined) {
          positionsRef.current.set(event.subject.id, { x: event.subject.x, y: event.subject.y })
        }
        event.subject.fx = null
        event.subject.fy = null
      })

    // Akson: selubung lebar samar + serabut utama melengkung + bouton
    // sinaptik di ujung tujuan (arah relasi) + label + pulsa sinyal.
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const pulseEdgeIds = new Set(
      [...graphLinks]
        .sort((a, b) => Number(Boolean(b.label)) - Number(Boolean(a.label)) || hashSeed(a.id) - hashSeed(b.id))
        .slice(0, 48)
        .map((d) => d.id)
    )

    const linkGroup = g.append("g")
      .selectAll("g")
      .data(graphLinks)
      .join("g")
      .attr("class", "edge-group")
      .attr("opacity", (d) => d.baseOpacity)

    linkGroup.append("path")
      .attr("class", "axon-sheath")
      .attr("fill", "none")
      .attr("stroke", (d) => edgeColorOf(d.label))
      .attr("stroke-opacity", 0.1)
      .attr("stroke-width", (d) => d.baseWidth + 3.5)
      .attr("stroke-linecap", "round")
      .style("pointer-events", "none")

    const link = linkGroup.append("path")
      .attr("class", "axon")
      .attr("fill", "none")
      .attr("stroke", (d) => edgeColorOf(d.label))
      .attr("stroke-width", (d) => d.baseWidth)
      .attr("stroke-linecap", "round")
      .attr("stroke-dasharray", (d) => (d.dashed ? "4,4" : "none"))
      .style("pointer-events", "none")

    const bouton = linkGroup.append("circle")
      .attr("class", "bouton")
      .attr("r", 3.1)
      .attr("fill", (d) => boutonColorOf(d.label))
      .attr("stroke", "#ffffff")
      .attr("stroke-width", 1)
      .style("pointer-events", "none")

    const linkText = linkGroup.append("text")
      .attr("class", "edge-label")
      .attr("fill", (d) => boutonColorOf(d.label))
      .attr("font-size", "10px")
      .attr("dy", -6)
      .attr("text-anchor", "middle")
      .attr("stroke", "#ffffff")
      .attr("stroke-width", 3)
      .attr("stroke-linejoin", "round")
      .style("paint-order", "stroke")
      .style("pointer-events", "none")
      .style("opacity", "0")
      .text((d) => d.label || "")

    // Pulsa sinyal menyusuri akson seperti potensial aksi.
    const pulses = linkGroup
      .filter((d) => !reducedMotion && pulseEdgeIds.has(d.id))
      .append("circle")
      .attr("class", "axon-pulse")
      .attr("r", 2.2)
      .attr("fill", "#111827")
      .attr("opacity", 0.55)
      .style("pointer-events", "none")
    pulses.append("animateMotion")
      .attr("dur", (d) => `${pulseDuration(Math.hypot(
        (linkEndpoint(d.target).x ?? 0) - (linkEndpoint(d.source).x ?? 0),
        (linkEndpoint(d.target).y ?? 0) - (linkEndpoint(d.source).y ?? 0)
      ))}s`)
      .attr("begin", (d) => `-${(hashSeed(d.id) % 40) / 10}s`)
      .attr("repeatCount", "indefinite")

    // Neuron: halo fokus, dendrit bercabang, soma bergradien dengan
    // nukleus + inisial, label luar ber-halo putih.
    const node = g.append("g")
      .selectAll("g")
      .data(graphNodes)
      .join("g")
      .attr("class", "graph-node cursor-pointer")
      .call(dragBehavior)
      .on("click", (_event, d) => {
         setSelectedNodeId(d.id)
      })
      .on("mouseenter", (_event, d) => {
        hoveredNodeIdRef.current = d.id
        refreshVisuals()
      })
      .on("mouseleave", () => {
        hoveredNodeIdRef.current = null
        refreshVisuals()
      })

    node.append("title").text((d) => d.label)

    node.append("circle")
      .attr("class", "node-halo")
      .attr("r", (d) => d.radius * 1.9)
      .attr("fill", "#111827")
      .attr("opacity", 0)
      .style("pointer-events", "none")

    node.append("path")
      .attr("class", "dendrite-branchlets")
      .attr("d", (d) => dendritePaths(d.id, d.radius).branchlets)
      .attr("fill", "none")
      .attr("stroke", (d) => nodeColorsOf(d.type).base)
      .attr("stroke-opacity", 0.3)
      .attr("stroke-width", 1)
      .attr("stroke-linecap", "round")
      .style("pointer-events", "none")

    node.append("path")
      .attr("class", "dendrite-primary")
      .attr("d", (d) => dendritePaths(d.id, d.radius).primary)
      .attr("fill", "none")
      .attr("stroke", (d) => nodeColorsOf(d.type).base)
      .attr("stroke-opacity", 0.36)
      .attr("stroke-width", 1.7)
      .attr("stroke-linecap", "round")
      .style("pointer-events", "none")

    const soma = node.append("g").attr("class", "soma")

    soma.append("circle")
      .attr("class", "node-circle")
      .attr("r", (d) => d.radius)
      .attr("fill", (d) => `url(#soma-${NODE_COLORS[d.type] ? d.type : 'default'})`)
      .attr("stroke", "#ffffff")
      .attr("stroke-width", 1.5)

    soma.append("circle")
      .attr("class", "nucleus")
      .attr("r", (d) => d.radius * 0.52)
      .attr("fill", "#111827")
      .attr("opacity", 0.45)
      .style("pointer-events", "none")

    soma.append("text")
      .attr("dy", "0.36em")
      .attr("text-anchor", "middle")
      .attr("fill", "#ffffff")
      .attr("font-family", "Inter, sans-serif")
      .attr("font-weight", "600")
      .attr("font-size", (d) => `${Math.max(9, d.radius * 0.85)}px`)
      .style("pointer-events", "none")
      .text((d) => d.label.substring(0, 1).toUpperCase())

    // Area sentuh lebih besar dari soma agar mudah diketuk di mobile.
    node.append("circle")
      .attr("class", "node-hit")
      .attr("r", (d) => Math.max(d.radius + 10, 22))
      .attr("fill", "transparent")

    node.append("text")
      .attr("class", "node-label")
      .attr("dy", (d) => d.radius + 16)
      .attr("text-anchor", "middle")
      .attr("fill", "#4b5563")
      .attr("font-size", "12px")
      .attr("font-weight", "500")
      .attr("stroke", "#ffffff")
      .attr("stroke-width", 3)
      .attr("stroke-linejoin", "round")
      .style("paint-order", "stroke")
      .style("pointer-events", "none")
      .style("opacity", "0")
      .text((d) => displayLabel(d))

    // Sorot pencarian / fokus (hover atau terpilih) + visibilitas label
    // menurut zoom. Di luar fokus, neuron dan akson lain diredupkan agar
    // jaringan yang relevan terbaca bersih.
    function refreshVisuals(): void {
      const term = searchTermRef.current.trim().toLowerCase()
      const selectedId = selectedNodeIdRef.current
      const hoveredId = hoveredNodeIdRef.current
      const focusId = hoveredId ?? selectedId
      const k = currentZoomRef.current
      const important = new Set<string>()
      const addWithNeighbors = (id: string | null): void => {
        if (!id) return
        important.add(id)
        neighborMapRef.current.get(id)?.forEach((n) => important.add(n))
      }
      addWithNeighbors(selectedId)
      addWithNeighbors(hoveredId)
      g.selectAll<SVGGElement, GraphNodeDatum>("g.graph-node").each(function (d) {
        const nodeG = d3.select(this)
        const matched = term !== "" && d.label.toLowerCase().includes(term)
        const dimmed = (term !== "" && !matched) || (focusId !== null && !important.has(d.id))
        const isSelected = d.id === selectedId
        const isFocus = d.id === focusId
        nodeG.attr("opacity", dimmed ? 0.16 : 1)
        nodeG.select<SVGCircleElement>("circle.node-halo")
          .attr("opacity", isFocus || matched ? 0.08 : 0)
        nodeG.select<SVGGElement>("g.soma")
          .attr("transform", isSelected ? "scale(1.16)" : null)
        nodeG.select<SVGCircleElement>("circle.node-circle")
          .attr("stroke", isSelected || matched ? "#111827" : "#ffffff")
          .attr("stroke-width", isSelected ? 2.5 : matched ? 2 : 1.5)
        nodeG.select<SVGPathElement>("path.dendrite-primary")
          .attr("stroke-opacity", isFocus ? 0.8 : 0.36)
        nodeG.select<SVGPathElement>("path.dendrite-branchlets")
          .attr("stroke-opacity", isFocus ? 0.55 : 0.3)
        const showLabel = k >= LABEL_ZOOM_THRESHOLD || important.has(d.id) || matched
        nodeG
          .select<SVGTextElement>("text.node-label")
          .attr("fill", isSelected ? "#111827" : "#4b5563")
          .attr("font-size", isSelected ? "14px" : "12px")
          .attr("font-weight", isSelected ? "700" : "500")
          .style("opacity", showLabel ? "1" : "0")
      })
      g.selectAll<SVGGElement, GraphLinkDatum>("g.edge-group").each(function (d) {
        const edgeG = d3.select(this)
        const connected = focusId !== null &&
          (linkEndpoint(d.source).id === focusId || linkEndpoint(d.target).id === focusId)
        const dimmed = focusId !== null && !connected
        edgeG.attr("opacity", dimmed ? 0.06 : d.baseOpacity)
        edgeG.select<SVGPathElement>("path.axon")
          .attr("stroke-width", connected ? d.baseWidth + 0.7 : d.baseWidth)
        edgeG.select<SVGCircleElement>("circle.axon-pulse")
          .attr("opacity", connected ? 0.9 : 0.55)
      })
      g.selectAll<SVGTextElement, GraphLinkDatum>("text.edge-label")
        .style("opacity", k >= EDGE_LABEL_ZOOM_THRESHOLD ? "1" : "0")
    }

    const renderPositions = (): void => {
      const w = graphRef.current?.clientWidth ?? width
      const h = graphRef.current?.clientHeight ?? height
      const geometryOf = (d: GraphLinkDatum) => {
        const s = linkEndpoint(d.source)
        const t = linkEndpoint(d.target)
        return axonGeometry(
          { x: s.x ?? 0, y: s.y ?? 0 },
          { x: t.x ?? 0, y: t.y ?? 0 },
          s.radius,
          t.radius,
          d.curveSign
        )
      }
      linkGroup.select<SVGPathElement>("path.axon-sheath")
        .attr("d", (d) => geometryOf(d).path)
      link.attr("d", (d) => geometryOf(d).path)
      bouton
        .attr("cx", (d) => geometryOf(d).bouton.x)
        .attr("cy", (d) => geometryOf(d).bouton.y)
      linkText
        .attr("x", (d) => geometryOf(d).midpoint.x)
        .attr("y", (d) => geometryOf(d).midpoint.y)
      pulses.select("animateMotion")
        .attr("path", (d) => geometryOf(d).path)
      node
        .attr("transform", (d) => {
          // Pagar longgar anti-lari; jangkar wilayah menjaga tetap di area.
          d.x = Math.max(-w * 0.5, Math.min(w * 1.5, d.x ?? cx))
          d.y = Math.max(-h * 0.5, Math.min(h * 1.5, d.y ?? cy))
          positionsRef.current.set(d.id, { x: d.x, y: d.y })
          return `translate(${d.x},${d.y})`
        })
    }

    const computeBounds = (): { x: number; y: number; width: number; height: number } => {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      graphNodes.forEach((d) => {
        const reach = dendriteReach(d.radius)
        const halfLabel = measureLabelWidth(displayLabel(d)) / 2
        const x = d.x ?? cx
        const y = d.y ?? cy
        minX = Math.min(minX, x - Math.max(reach, halfLabel) - 6)
        maxX = Math.max(maxX, x + Math.max(reach, halfLabel) + 6)
        minY = Math.min(minY, y - reach - 6)
        maxY = Math.max(maxY, y + Math.max(reach, d.radius + 26) + 6)
      })
      return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
    }

    // Zoom-to-fit dari bounding box neuron (termasuk dendrit & label).
    const fitToView = (animate: boolean): void => {
      const el = graphRef.current
      const svgEl = svgRef.current
      if (!el || !svgEl) return
      const w = el.clientWidth
      const h = el.clientHeight
      if (w === 0 || h === 0) return
      svgEl.setAttribute("width", String(w))
      svgEl.setAttribute("height", String(h))
      const b = computeBounds()
      if (!Number.isFinite(b.width) || b.width <= 0 || !Number.isFinite(b.height) || b.height <= 0) return
      const pad = 56
      const scale = Math.max(0.1, Math.min(1.3, Math.min(w / (b.width + pad), h / (b.height + pad))))
      const transform = d3.zoomIdentity
        .translate(w / 2 - scale * (b.x + b.width / 2), h / 2 - scale * (b.y + b.height / 2))
        .scale(scale)
      if (animate) {
        d3.select(svgEl).transition().duration(300).call(zoom.transform, transform)
      } else {
        d3.select(svgEl).call(zoom.transform, transform)
      }
    }

    // Jalankan simulasi sampai konvergen SEBELUM tampil pertama — tanpa
    // menggambar tiap tick, agar graf langsung stabil saat muncul.
    simulation.alpha(1)
    for (let i = 0; i < 400 && simulation.alpha() > 0.01; i++) {
      simulation.tick()
    }
    simulation.stop()
    renderPositions()
    refreshVisuals()

    // Auto-fit hanya saat graf pertama kali dibangun; perubahan filter tidak
    // merampas tampilan pengguna (tombol Sesuaikan + ResizeObserver).
    if (!hasFittedRef.current) {
      hasFittedRef.current = true
      fitToView(false)
    }

    // Tick handler hanya untuk interaksi (drag) setelah konvergensi awal.
    simulation.on("tick", renderPositions)

    graphApiRef.current = { fit: fitToView, refreshVisuals }

    return () => {
      simulation.stop()
      simulationRef.current = null
      graphApiRef.current = null
    }
  }, [nodes, edges, viewMode])

  // Auto-fit saat ukuran wadah berubah (rotasi layar, layar penuh, resize).
  useEffect(() => {
    if (viewMode !== 'graph') return
    const el = graphRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      // Jaga titik tengah simulasi tetap di tengah wadah bila ukurannya berubah.
      const sim = simulationRef.current
      if (sim) {
        sim.force("center", d3.forceCenter<GraphNodeDatum>(el.clientWidth / 2, el.clientHeight / 2))
      }
      graphApiRef.current?.fit(false)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [viewMode])

  // Sorot pencarian / simpul terpilih tanpa membangun ulang simulasi —
  // mengetik di pencarian atau memilih simpul tidak me-reset layout.
  useEffect(() => {
    selectedNodeIdRef.current = selectedNodeId
    searchTermRef.current = searchTerm
    graphApiRef.current?.refreshVisuals()
  }, [searchTerm, selectedNodeId])

  const toggleFilter = (key: keyof typeof filters) => {
    setFilters(prev => ({ ...prev, [key]: !prev[key] }))
  }
  
  const getTypeIcon = (type: string) => {
    switch(type) {
      case 'note': return <FileText className="w-4 h-4 text-gray-900" />
      case 'writing': return <PenTool className="w-4 h-4 text-gray-900" />
      case 'project': return <Briefcase className="w-4 h-4 text-gray-900" />
      case 'concept': return <Hash className="w-4 h-4 text-gray-900" />
      case 'book': return <Book className="w-4 h-4 text-gray-900" />
      case 'author': return <User className="w-4 h-4 text-gray-900" />
      case 'source_fragment': return <Quote className="w-4 h-4 text-gray-900" />
      default: return <Network className="w-4 h-4 text-gray-600" />
    }
  }

  const navigateToDetail = () => {
    if (!selectedNode) return;
    
    if (selectedNode.type === 'note' && notes.find(n => n.id === selectedNode.id)) {
      navigate(`/notes/${selectedNode.id}`)
    } else if (selectedNode.type === 'writing' && drafts.find(d => d.id === selectedNode.id)) {
      navigate(`/writing/${selectedNode.id}`)
    } else if (selectedNode.type === 'project' && projects.find(p => p.id === selectedNode.id)) {
      navigate(`/projects/${selectedNode.id}`)
    } else if (selectedNode.type === 'book' && books.find(b => b.id === selectedNode.id)) {
      navigate(`/library/${selectedNode.id}`)
    } else {
      navigate(`/graph/${selectedNode.id}`)
    }
  }

  return (
    <ErrorBoundary fallbackMessage="Gagal merender Graf Pengetahuan — coba gunakan Filter Tipe Simpul untuk mengurangi jumlah data.">
      <div className="flex flex-col h-[calc(100dvh-12rem)] md:h-[calc(100dvh-7rem)] min-h-[460px] md:min-h-[600px] animate-in fade-in duration-500 w-full min-w-0 pb-4">
      <PageHeader
        title="Graf Pengetahuan"
        description="Visualisasi dan penautan otomatis antar catatan, konsep, dan pustaka."
        className="shrink-0 mb-4"
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
            <Button
              variant="outline"
              onClick={handleRunAutoLinker}
              disabled={isLinking}
              className="gap-2 border-gray-300 text-gray-900 hover:bg-gray-100 font-medium"
              title="Pindai dan tautkan otomatis seluruh relasi pengetahuan"
            >
              <Sparkles className={cn("w-4 h-4 text-gray-900", isLinking && "animate-spin")} />
              <span>{isLinking ? "Menautkan..." : "Tautkan Otomatis"}</span>
            </Button>

            <div className="flex items-center bg-gray-100 rounded-xl p-1 border border-gray-200">
              <button
                type="button"
                onClick={() => setViewMode('graph')}
                aria-label="Tampilan Graf"
                title="Tampilan Graf"
                className={cn(
                  "min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center rounded-lg transition-colors cursor-pointer",
                  viewMode === 'graph' ? 'bg-white shadow-sm text-gray-900 font-semibold' : 'text-gray-500 hover:text-gray-700'
                )}
              >
                <Network className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="Tampilan Daftar"
                title="Tampilan Daftar"
                className={cn(
                  "min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center rounded-lg transition-colors cursor-pointer",
                  viewMode === 'list' ? 'bg-white shadow-sm text-gray-900 font-semibold' : 'text-gray-500 hover:text-gray-700'
                )}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
            <Button variant="outline" className="gap-2 shrink-0" onClick={() => {
              if (cardRef.current?.requestFullscreen) {
                cardRef.current.requestFullscreen();
              }
            }}>
              <Maximize className="w-4 h-4" />
              <span className="hidden sm:inline">Layar Penuh</span>
            </Button>
          </div>
        }
      />

      {/* Main Content Area */}
      <div className="flex flex-col lg:flex-row gap-6 flex-1 min-h-0">
        
        {/* Left Side: Graph / List */}
        <div ref={cardRef} className="flex-1 flex flex-col min-w-0 bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden relative">
          
          {/* Toolbar in-flow (Graph Mode) — menempati ruang sendiri di atas
              graf sehingga tidak lagi menutupi simpul di layar mobile */}
          {viewMode === 'graph' && (
            <div className="shrink-0 flex flex-col gap-2 border-b border-gray-100 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-1.5 overflow-x-auto w-full sm:w-auto no-scrollbar bg-white border border-gray-200 rounded-xl p-1.5 shrink-0">
                <button onClick={() => toggleFilter('note')} className={cn("px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition-all whitespace-nowrap", filters.note ? "bg-gray-900 text-white font-semibold" : "bg-transparent text-gray-600 hover:bg-gray-100")}>
                  <FileText className="w-3.5 h-3.5" /> <span>Catatan</span>
                </button>
                <button onClick={() => toggleFilter('writing')} className={cn("px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition-all whitespace-nowrap", filters.writing ? "bg-gray-900 text-white font-semibold" : "bg-transparent text-gray-600 hover:bg-gray-100")}>
                  <PenTool className="w-3.5 h-3.5" /> <span>Tulisan</span>
                </button>
                <button onClick={() => toggleFilter('project')} className={cn("px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition-all whitespace-nowrap", filters.project ? "bg-gray-900 text-white font-semibold" : "bg-transparent text-gray-600 hover:bg-gray-100")}>
                  <Briefcase className="w-3.5 h-3.5" /> <span>Proyek</span>
                </button>
                <button onClick={() => toggleFilter('concept')} className={cn("px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition-all whitespace-nowrap", filters.concept ? "bg-gray-900 text-white font-semibold" : "bg-transparent text-gray-600 hover:bg-gray-100")}>
                  <Hash className="w-3.5 h-3.5" /> <span>Konsep</span>
                </button>
                <button onClick={() => toggleFilter('book')} className={cn("px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition-all whitespace-nowrap", filters.book ? "bg-gray-900 text-white font-semibold" : "bg-transparent text-gray-600 hover:bg-gray-100")}>
                  <Book className="w-3.5 h-3.5" /> <span>Pustaka</span>
                </button>
                <button onClick={() => toggleFilter('author')} className={cn("px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition-all whitespace-nowrap", filters.author ? "bg-gray-900 text-white font-semibold" : "bg-transparent text-gray-600 hover:bg-gray-100")}>
                  <User className="w-3.5 h-3.5" /> <span>Penulis</span>
                </button>
                <button onClick={() => toggleFilter('source_fragment')} className={cn("px-2.5 py-1 text-xs font-medium rounded-lg flex items-center gap-1 transition-all whitespace-nowrap", filters.source_fragment ? "bg-gray-900 text-white font-semibold" : "bg-transparent text-gray-600 hover:bg-gray-100")}>
                  <Quote className="w-3.5 h-3.5" /> <span>Fragmen</span>
                </button>
              </div>
              
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <div className="flex items-center bg-white border border-gray-200 rounded-xl px-3 py-1.5 w-full sm:w-56 min-h-[44px] sm:min-h-0">
                  <Search className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                  <input
                      type="text"
                      placeholder="Cari node..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="bg-transparent border-none outline-none text-sm w-full ml-2 text-gray-900 placeholder:text-gray-400"
                  />
                </div>
                <Button
                  variant="outline"
                  onClick={() => graphApiRef.current?.fit(true)}
                  className="gap-2 shrink-0"
                  title="Sesuaikan tampilan graf ke layar"
                >
                  <Scan className="w-4 h-4" />
                  <span className="hidden sm:inline">Sesuaikan</span>
                </Button>
              </div>
            </div>
          )}

          {nodes.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8">
              <div className="w-16 h-16 bg-gray-50 rounded-2xl flex items-center justify-center mb-4 text-gray-400 border border-gray-100">
                <Network className="w-8 h-8" />
              </div>
              <h3 className="text-base font-semibold text-gray-900">Grafik Kosong</h3>
              <p className="text-sm text-gray-500 mt-2 max-w-sm">
                Tambahkan catatan atau pustaka dengan tag (contoh: #konsep) untuk mulai membangun grafik pengetahuan Anda.
              </p>
            </div>
          ) : viewMode === 'graph' ? (
            <div className="flex-1 relative w-full h-full" style={{ background: "radial-gradient(circle at 50% 42%, #ffffff 0%, #f3f4f6 78%)" }} ref={graphRef}>
              <svg ref={svgRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-0">
              <table className="w-full text-sm text-left">
                <thead className="text-xs text-gray-500 uppercase bg-gray-50 border-b border-gray-200 sticky top-0 z-10">
                  <tr>
                    <th className="px-6 py-4 font-medium">Node</th>
                    <th className="px-6 py-4 font-medium">Tipe</th>
                    <th className="px-6 py-4 font-medium">Koneksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {nodes
                    .filter(n => !searchTerm || n.label.toLowerCase().includes(searchTerm.toLowerCase()))
                    .sort((a,b) => {
                      const aConn = edges.filter(e => e.source === a.id || e.target === a.id).length;
                      const bConn = edges.filter(e => e.source === b.id || e.target === b.id).length;
                      return bConn - aConn;
                    })
                    .map(node => {
                      const connections = edges.filter(e => e.source === node.id || e.target === node.id).length;
                      return (
                        <tr key={node.id} onClick={() => setSelectedNodeId(node.id)} className={cn("bg-white hover:bg-gray-50/50 cursor-pointer transition-colors", selectedNodeId === node.id && "bg-gray-50")}>
                          <td className="px-6 py-4 font-medium text-gray-900 flex items-center gap-3">
                            {getTypeIcon(node.type)}
                            {node.label}
                          </td>
                          <td className="px-6 py-4 text-xs font-mono text-gray-600">
                            {getNodeTypeLabel(node.type)}
                          </td>
                          <td className="px-6 py-4 text-gray-500 font-mono tabular-nums text-xs">
                            {connections} relasi
                          </td>
                        </tr>
                      )
                    })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Side: Details Panel */}
        {selectedNode && (
          <div className="fixed inset-x-0 bottom-16 sm:bottom-20 lg:static z-40 lg:z-auto bg-white border-t lg:border border-gray-200 rounded-t-2xl lg:rounded-2xl shadow-2xl lg:shadow-sm flex flex-col h-[52vh] lg:h-auto w-full lg:w-80 xl:w-96 shrink-0 animate-in slide-in-from-bottom-4 lg:slide-in-from-right-4 duration-300">
            <div className="flex items-center justify-between p-4 border-b border-gray-100">
              <div className="flex items-center gap-2">
                {getTypeIcon(selectedNode.type)}
                <span className="text-xs font-semibold font-mono text-gray-500 uppercase tracking-wider">{getNodeTypeLabel(selectedNode.type)}</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNodeId(null)}
                aria-label="Tutup panel detail"
                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center text-gray-400 hover:text-gray-900 rounded-xl hover:bg-gray-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <div className="p-5 flex-1 overflow-y-auto">
              <h2 className="text-xl font-bold text-gray-900 mb-4 font-display">{selectedNode.label}</h2>
              
              {nodeDetails && (nodeDetails as any).content && (
                <div className="mb-6">
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Pratinjau</h3>
                  <div className="text-sm text-gray-600 line-clamp-5">
                    <MarkdownRenderer className="prose-sm">{((nodeDetails as any).content)}</MarkdownRenderer>
                  </div>
                </div>
              )}
              
              {nodeDetails && (nodeDetails as any).description && (
                <div className="mb-6">
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Deskripsi</h3>
                  <div className="text-sm text-gray-600 leading-relaxed">
                    {((nodeDetails as any).description)}
                  </div>
                </div>
              )}

              <div className="mb-6">
                <div className="flex items-center justify-between mb-3 gap-2">
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider font-mono tabular-nums">
                    Relasi Terhubung ({selectedNodeConnections.length})
                  </h3>
                  <button
                    type="button"
                    onClick={handleAutoLinkSelectedNode}
                    className="text-xs text-gray-900 hover:text-black font-semibold flex items-center gap-1 bg-gray-100 hover:bg-gray-200 px-2.5 min-h-[36px] rounded-xl transition-colors cursor-pointer"
                    title="Pindai dan tautkan otomatis entitas yang disebut dalam simpul ini"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Tautkan</span>
                  </button>
                </div>

                {selectedNodeConnections.length === 0 ? (
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 text-center">
                    <p className="text-xs text-gray-500">Belum ada relasi terdaftar.</p>
                    <button
                      type="button"
                      onClick={handleAutoLinkSelectedNode}
                      className="mt-2 text-xs font-semibold text-gray-900 underline cursor-pointer"
                    >
                      Pindai otomatis sekarang
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {selectedNodeConnections.slice(0, 10).map((conn, idx) => (
                      <div
                        key={`${conn.node?.id}-${idx}`}
                        className="flex flex-col p-3 rounded-xl border border-gray-100 hover:border-gray-300 hover:bg-gray-50/70 transition-all text-left group bg-white"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(conn.node!.id)}
                          className="flex items-center justify-between w-full mb-1 gap-2 text-left cursor-pointer min-h-[36px] sm:min-h-0"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {getTypeIcon(conn.node!.type)}
                            <span className="text-sm text-gray-900 font-medium truncate group-hover:text-black">
                              {conn.node?.label}
                            </span>
                          </div>
                        </button>
                        <div className="pl-6 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <MetadataRow
                            items={[
                              getNodeTypeLabel(conn.node!.type),
                              conn.edgeLabel ? conn.edgeLabel.replace('_', ' ') : (conn.direction === 'outgoing' ? 'arah keluar' : 'arah masuk'),
                            ]}
                          />
                          {conn.relation ? (
                            <ProvenanceBadge relation={conn.relation} />
                          ) : conn.edgeCreatedBy === 'ai_agent' && !conn.edgeVerified ? (
                            <span className="text-[11px] font-mono text-gray-500 tabular-nums">
                              AI · deteksi otomatis{typeof conn.edgeConfidence === 'number' ? ` · ${Math.round(conn.edgeConfidence * 100)}%` : ''}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                    {selectedNodeConnections.length > 10 && (
                      <p className="text-xs text-gray-400 text-center pt-2 font-mono tabular-nums">+{selectedNodeConnections.length - 10} relasi lainnya</p>
                    )}
                  </div>
                )}
              </div>
            </div>
            
            <div className="p-4 border-t border-gray-100 bg-gray-50/50 rounded-b-2xl">
              <Button onClick={navigateToDetail} className="w-full gap-2 bg-gray-900 hover:bg-gray-800">
                Buka Selengkapnya <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}
      </div>
      </div>
    </ErrorBoundary>
  )
}
