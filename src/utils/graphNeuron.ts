/**
 * Geometri visualisasi neuron untuk Graf Pengetahuan.
 *
 * Simpul digambar sebagai neuron: soma (badan sel) dengan nukleus,
 * dendrit bercabang yang menjalar keluar, dan sisi sebagai akson
 * melengkung yang berakhir pada bouton sinaptik di simpul tujuan.
 * Semua bentuk deterministik per id simpul/sisi (seed dari hash id)
 * sehingga tidak berubah-ubah antar render.
 */

export interface Point {
  x: number
  y: number
}

/** Hash FNV-1a 32-bit — seed stabil dari id. */
export function hashSeed(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** PRNG mulberry32 — deterministik dari seed. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Radius soma menurut tipe dan derajat (jumlah relasi).
 * Simpul hub (banyak relasi) lebih besar seperti neuron penghubung,
 * simpul daun kecil — hierarki terbaca sekilas dan layout lebih rapi.
 */
export function nodeRadiusForDegree(type: string, degree: number): number {
  const base = type === 'concept' ? 14 : 10.5
  const bonus = Math.min(8, Math.sqrt(Math.max(0, degree)) * 2.4)
  return Math.round((base + bonus) * 10) / 10
}

/** Jangkauan terjauh dendrit dari pusat soma (untuk tabrakan & bounds). */
export function dendriteReach(radius: number): number {
  return radius * 2.55
}

export interface DendritePaths {
  /** Cabang utama (stroke lebih tebal). */
  primary: string
  /** Ranting kecil dari cabang utama (stroke tipis). */
  branchlets: string
  count: number
}

function fmt(n: number): string {
  return Math.round(n * 10) / 10 + ''
}

/**
 * Dendrit satu neuron sebagai dua path SVG (koordinat relatif terhadap
 * pusat soma): 6–9 cabang utama melengkung organik yang menjalar keluar
 * dari tepi soma, masing-masing dengan 1–2 ranting. Digabung per kelas
 * ketebalan agar jumlah elemen SVG tetap kecil di HP kelas bawah.
 */
export function dendritePaths(id: string, radius: number): DendritePaths {
  const rand = seededRandom(hashSeed(id))
  const count = 6 + Math.floor(rand() * 4) // 6–9
  const startAngle = rand() * Math.PI * 2
  const primary: string[] = []
  const branchlets: string[] = []

  for (let i = 0; i < count; i++) {
    const angle = startAngle + (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.55
    const length = radius * (0.55 + rand() * 1.05)
    const bend = (rand() - 0.5) * 1.1
    const sx = Math.cos(angle) * radius * 0.62
    const sy = Math.sin(angle) * radius * 0.62
    const ex = Math.cos(angle + bend * 0.35) * (radius * 0.62 + length)
    const ey = Math.sin(angle + bend * 0.35) * (radius * 0.62 + length)
    const mx = (sx + ex) / 2 + Math.cos(angle + Math.PI / 2) * bend * length * 0.45
    const my = (sy + ey) / 2 + Math.sin(angle + Math.PI / 2) * bend * length * 0.45
    primary.push(`M${fmt(sx)},${fmt(sy)} Q${fmt(mx)},${fmt(my)} ${fmt(ex)},${fmt(ey)}`)

    const twigs = rand() < 0.85 ? 1 + (rand() < 0.5 ? 1 : 0) : 0
    for (let t = 0; t < twigs; t++) {
      const at = 0.45 + rand() * 0.35
      // Titik pada kurva kuadratik cabang utama.
      const bx = (1 - at) * (1 - at) * sx + 2 * (1 - at) * at * mx + at * at * ex
      const by = (1 - at) * (1 - at) * sy + 2 * (1 - at) * at * my + at * at * ey
      const twigAngle = angle + bend * 0.35 + (rand() < 0.5 ? -1 : 1) * (0.45 + rand() * 0.45)
      const twigLength = length * (0.38 + rand() * 0.3)
      const tx = bx + Math.cos(twigAngle) * twigLength
      const ty = by + Math.sin(twigAngle) * twigLength
      const cxp = bx + Math.cos(twigAngle + (rand() - 0.5) * 0.6) * twigLength * 0.55
      const cyp = by + Math.sin(twigAngle + (rand() - 0.5) * 0.6) * twigLength * 0.55
      branchlets.push(`M${fmt(bx)},${fmt(by)} Q${fmt(cxp)},${fmt(cyp)} ${fmt(tx)},${fmt(ty)}`)
    }
  }

  return { primary: primary.join(' '), branchlets: branchlets.join(' '), count }
}

/** Tanda lengkung akson stabil per sisi agar sisi sejajar terpisah rapi. */
export function axonCurveSign(edgeId: string): 1 | -1 {
  return hashSeed(edgeId) % 2 === 0 ? 1 : -1
}

export interface AxonGeometry {
  /** Path akson (kurva kuadratik) dari tepi soma sumber ke bouton tujuan. */
  path: string
  /** Titik kontrol kurva. */
  control: Point
  /** Ujung akson di tepi soma tujuan — posisi bouton sinaptik. */
  bouton: Point
  /** Titik tengah kurva (t=0.5) untuk label sisi. */
  midpoint: Point
  /** Panjang garis lurus antar pusat (untuk durasi pulsa sinyal). */
  distance: number
}

/**
 * Akson melengkung dari simpul sumber ke tujuan. Ujung-ujungnya dipangkas
 * di tepi soma; lengkung tegak lurus garis penghubung sebanding jarak
 * (dibatasi) agar jaringan terlihat organik seperti serabut saraf,
 * bukan garis lurus kaku yang saling menembus simpul.
 */
export function axonGeometry(
  source: Point,
  target: Point,
  sourceRadius: number,
  targetRadius: number,
  sign: 1 | -1
): AxonGeometry {
  const dx = target.x - source.x
  const dy = target.y - source.y
  const distance = Math.hypot(dx, dy) || 1
  const ux = dx / distance
  const uy = dy / distance

  const start: Point = {
    x: source.x + ux * sourceRadius * 0.8,
    y: source.y + uy * sourceRadius * 0.8,
  }
  const bouton: Point = {
    x: target.x - ux * (targetRadius + 2.5),
    y: target.y - uy * (targetRadius + 2.5),
  }

  const bend = Math.min(46, distance * 0.14) * sign
  const control: Point = {
    x: (start.x + bouton.x) / 2 - uy * bend,
    y: (start.y + bouton.y) / 2 + ux * bend,
  }
  const midpoint: Point = {
    x: 0.25 * start.x + 0.5 * control.x + 0.25 * bouton.x,
    y: 0.25 * start.y + 0.5 * control.y + 0.25 * bouton.y,
  }

  return {
    path: `M${fmt(start.x)},${fmt(start.y)} Q${fmt(control.x)},${fmt(control.y)} ${fmt(bouton.x)},${fmt(bouton.y)}`,
    control,
    bouton,
    midpoint,
    distance,
  }
}

/** Durasi pulsa sinyal menyusuri akson (detik), sebanding jarak. */
export function pulseDuration(distance: number): number {
  return Math.round(Math.max(2.4, Math.min(6, distance / 55)) * 10) / 10
}
