// 가계도 — 자관 문서 탭에 들어가는 한 종류의 문서 (kind: 'tree')
//  · 인물(FtPerson) 한두 명이 한 칸(FtNode: 단독 / 부부)을 이루고, 칸 아래에 자녀 칸(kids)이 달린다
//  · 뻗는 방향은 두 가지 — 'down'(조상이 위, 자손이 아래로) / 'up'(조상이 아래, 자손이 위로)
//  · 데이터는 자관 문서(RelDoc)에 그대로 실려 저장된다 (RelDoc 타입을 건드리지 않도록 TreeFields를 덧붙여 쓴다)
import { newId } from '@/lib/postStore';
import type { DocItem } from '@/lib/docs';
import type { RelDoc } from '@/lib/charStore';

export interface FtPerson {
  id: string;
  name: string;
  age?: string;        // "42세", "30세(36년 전 사망)" 처럼 표기 그대로
  img?: string;        // 이미지 파일 참조(blobStore)
  color: string;       // 굵은 테두리 색
  thin?: boolean;      // 기본(없음/true)은 얇은 선 테두리 — false면 굵은 색 테두리
  thinColor?: string;  // 얇은 테두리 색 (기본 어두운 회색)
  note?: string;       // 주석 — 마우스를 올리면 말풍선
  hl?: boolean;        // 이름칸 배경 강조
  hlColor?: string;
  bg?: string;         // 이 인물만 카드 배경색 (없으면 가계도 전체 배경색)
  imgZ?: number;       // 이미지 확대 배율 (1 = 칸에 꽉 채움)
  imgX?: number;       // 이미지 기준 위치 % (0~100, 기본 50)
  imgY?: number;       // 기본 0 = 위쪽 기준
  dead?: boolean;      // 사망 표시 — 이미지 흑백 + 이름 앞 †
  noImg?: boolean;     // 이미지 칸 없이 이름·나이만 보이는 카드
}
/** 옆 자녀 — 아래 줄이 아니라 부모와 같은 줄 왼쪽/오른쪽에 짧은 직선으로 이어 놓는 자녀 (한 칸에 한 명, 말단) */
export interface FtSide { p: FtPerson; at: 'left' | 'right' }
export interface FtNode { id: string; a: FtPerson; b?: FtPerson; side?: FtSide; kids?: FtNode[] }
export interface FamilyTree {
  title: string;
  titleFont?: string;   // 폰트 라이브러리의 폰트 id
  titleSize?: number;   // px
  tb?: boolean; ti?: boolean; tu?: boolean; ts?: boolean;   // 볼드 · 이탤릭 · 밑줄 · 취소선
  dir: 'down' | 'up';
  cardBg?: string;      // 카드 배경색 전체 적용 (기본 흰색)
  roots: FtNode[];
}

/** 문서에 덧붙는 가계도 필드 */
export interface TreeFields { kind?: 'doc' | 'tree'; tree?: FamilyTree }
export type RelDocT = RelDoc & TreeFields;
export type DocItemT = DocItem & TreeFields;

/** 자관 페이지·읽기 화면의 「내용 있음」 판정이 html만 보기 때문에, 가계도 문서는 이 표식을 html에 둔다 (화면에는 쓰이지 않는다) */
export const TREE_MARK = '<p>가계도</p>';

export const FT_COLORS = ['#1f5fd1', '#b3202a', '#f2b800', '#1d5a6b', '#2f5a24', '#7b4ab0', '#444444'];
export const FT_THIN = '#5c5c5c';
export const FT_BG = '#fdfbf6';   // 기본 카드 배경 — 살짝 미색
export const FT_HL = ['#b9a5dd', '#9fc5c8', '#444444', '#cccccc', '#f4b6c8'];

export const emptyTree = (): FamilyTree => ({ title: '', titleSize: 44, dir: 'down', roots: [] });
export const newPerson = (name = '새 인물'): FtPerson => ({ id: newId(), name, color: FT_COLORS[0] });
export const newNode = (name?: string): FtNode => ({ id: newId(), a: newPerson(name) });
export const hasPeople = (t?: FamilyTree) => !!t && t.roots.length > 0;

/** 이름칸 배경 위 글자색 — 어두운 배경이면 흰 글씨 */
export function textOn(bg: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(bg.trim());
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#222' : '#fff';
}

/* ---------- 편집 (불변 갱신) ---------- */
/** 모든 칸에 fn을 적용 — null을 돌려주면 그 칸(과 자녀)이 사라진다 */
export function mapNodes(nodes: FtNode[], fn: (n: FtNode) => FtNode | null): FtNode[] {
  const out: FtNode[] = [];
  for (const n of nodes) {
    const r = fn(n);
    if (!r) continue;
    out.push(r.kids ? { ...r, kids: mapNodes(r.kids, fn) } : r);
  }
  return out;
}
export function findPerson(nodes: FtNode[], pid: string): { node: FtNode; slot: 'a' | 'b' | 's' } | null {
  for (const n of nodes) {
    if (n.a.id === pid) return { node: n, slot: 'a' };
    if (n.b?.id === pid) return { node: n, slot: 'b' };
    if (n.side?.p.id === pid) return { node: n, slot: 's' };
    const r = n.kids ? findPerson(n.kids, pid) : null;
    if (r) return r;
  }
  return null;
}
export const countKids = (n: FtNode): number => (n.kids ?? []).reduce((s, k) => s + 1 + (k.b ? 1 : 0) + (k.side ? 1 : 0) + countKids(k), 0);

export const patchPerson = (roots: FtNode[], pid: string, p: Partial<FtPerson>) =>
  mapNodes(roots, n => (n.a.id === pid ? { ...n, a: { ...n.a, ...p } } : n.b?.id === pid ? { ...n, b: { ...n.b, ...p } } : n.side?.p.id === pid ? { ...n, side: { ...n.side, p: { ...n.side.p, ...p } } } : n));
export const addSpouse = (roots: FtNode[], nodeId: string, p: FtPerson) =>
  mapNodes(roots, n => (n.id === nodeId && !n.b ? { ...n, b: p } : n));
/** 형제 — 같은 줄(부모의 자녀 목록, 맨 위 칸이면 맨 위 줄)에서 그 칸 바로 뒤에 새 칸을 끼운다 */
export function addSibling(nodes: FtNode[], nodeId: string, sib: FtNode): FtNode[] {
  const i = nodes.findIndex(n => n.id === nodeId);
  if (i >= 0) { const c = [...nodes]; c.splice(i + 1, 0, sib); return c; }
  return nodes.map(n => (n.kids ? { ...n, kids: addSibling(n.kids, nodeId, sib) } : n));
}
/** 옆 자녀 추가 — 한 칸에 한 명. 이미 있으면 그대로 */
export const addSide = (roots: FtNode[], nodeId: string, p: FtPerson, at: 'left' | 'right') =>
  mapNodes(roots, n => (n.id === nodeId && !n.side ? { ...n, side: { p, at } } : n));
export const setSideAt = (roots: FtNode[], nodeId: string, at: 'left' | 'right') =>
  mapNodes(roots, n => (n.id === nodeId && n.side ? { ...n, side: { ...n.side, at } } : n));
export const addChild = (roots: FtNode[], nodeId: string, kid: FtNode) =>
  mapNodes(roots, n => (n.id === nodeId ? { ...n, kids: [...(n.kids ?? []), kid] } : n));
/** 부부 중 한 명을 지우면 남은 한 명이 그 자리를 잇고, 혼자였으면 그 칸(과 자녀 전체)이 사라진다 */
export const removePerson = (roots: FtNode[], pid: string) =>
  mapNodes(roots, n => {
    if (n.side?.p.id === pid) return { ...n, side: undefined };
    if (n.b?.id === pid) return { ...n, b: undefined };
    if (n.a.id === pid) return n.b ? { ...n, a: n.b, b: undefined } : null;
    return n;
  });
export function moveNode(nodes: FtNode[], nodeId: string, d: -1 | 1): FtNode[] {
  const i = nodes.findIndex(n => n.id === nodeId);
  if (i >= 0) {
    const j = i + d;
    if (j < 0 || j >= nodes.length) return nodes;
    const c = [...nodes]; [c[i], c[j]] = [c[j], c[i]];
    return c;
  }
  return nodes.map(n => (n.kids ? { ...n, kids: moveNode(n.kids, nodeId, d) } : n));
}

/* ---------- 배치 ---------- */
export const FT_W = 128, FT_H = 164, FT_CG = 18, FT_GAP = 22, FT_ROOT_GAP = 48, FT_VG = 78, FT_NH = 60;   // FT_NH: 이름만 있는 카드의 높이
export interface FtCard { person: FtPerson; nodeId: string; x: number; y: number; h: number }
export interface FtLine { x1: number; y1: number; x2: number; y2: number }
export interface FtLayout { w: number; h: number; cards: FtCard[]; lines: FtLine[] }

export function layoutTree(t: FamilyTree): FtLayout {
  const wmap = new Map<string, number>();
  const ownW = (n: FtNode) => (n.b ? FT_W * 2 + FT_CG : FT_W);
  const SIDE = FT_W + FT_CG;   // 옆 자녀가 차지하는 폭
  const ext = (n: FtNode) => ({ lr: n.side?.at === 'left' ? SIDE : 0, rr: n.side?.at === 'right' ? SIDE : 0 });
  const measure = (n: FtNode): number => {
    const k = n.kids ?? [];
    const kw = k.length ? k.reduce((s, c) => s + measure(c), 0) + FT_GAP * (k.length - 1) : 0;
    const e = ext(n);
    const w = Math.max(e.lr + ownW(n) + e.rr, kw);
    wmap.set(n.id, w);
    return w;
  };
  let maxD = 0;
  const depthOf = (n: FtNode, d: number): void => { maxD = Math.max(maxD, d); (n.kids ?? []).forEach(c => depthOf(c, d + 1)); };
  t.roots.forEach(r => { measure(r); depthOf(r, 0); });
  const totalW = t.roots.length ? t.roots.reduce((s, r) => s + (wmap.get(r.id) ?? 0), 0) + FT_ROOT_GAP * (t.roots.length - 1) : 0;
  const totalH = t.roots.length ? (maxD + 1) * FT_H + maxD * FT_VG : 0;
  const up = t.dir === 'up';
  const yOf = (d: number) => (up ? maxD - d : d) * (FT_H + FT_VG);
  const cards: FtCard[] = [], lines: FtLine[] = [];
  const ph = (p: FtPerson) => (p.noImg ? FT_NH : FT_H);
  // 이름만 카드는 「부모 쪽 가장자리」에 붙인다 — 위→아래면 칸 윗면, 아래→위면 칸 아랫면. 형제 카드들과 부모 선 길이가 같아진다
  const off = (p: FtPerson) => (up ? FT_H - ph(p) : 0);
  // 부부·옆 자녀를 잇는 가로선의 높이 — 줄 안에서 가장 낮은 카드의 한가운데
  const cl = (n: FtNode) => {
    const m = Math.min(ph(n.a), n.b ? ph(n.b) : FT_H, n.side ? ph(n.side.p) : FT_H);
    return up ? FT_H - m / 2 : m / 2;
  };
  const link = new Map<string, number>();   // 칸 id → 자녀로 내려가는 선의 x

  const place = (n: FtNode, x: number, d: number) => {
    const w = wmap.get(n.id) ?? 0, ow = ownW(n), e = ext(n), y = yOf(d);
    const k = n.kids ?? [];
    // 자녀를 먼저 놓고, 부모는 자녀들의 이음 지점(link) 한가운데에 맞춘다 → 외동은 정확히 일직선
    let ax = Math.round(x + w / 2 + (e.lr - e.rr) / 2 - ow / 2);
    if (k.length) {
      const kw = k.reduce((s, c) => s + (wmap.get(c.id) ?? 0), 0) + FT_GAP * (k.length - 1);
      let kx = x + (w - kw) / 2;
      k.forEach(c => { place(c, kx, d + 1); kx += (wmap.get(c.id) ?? 0) + FT_GAP; });
      const xs0 = k.map(c => link.get(c.id) ?? 0);
      const mid = Math.round((Math.min(...xs0) + Math.max(...xs0)) / 2);
      const want = n.b ? mid - (FT_W + FT_CG / 2) : mid - FT_W / 2;
      const lo = Math.ceil(x + e.lr), hi = Math.floor(x + w - e.rr - ow);
      ax = hi >= lo ? Math.min(hi, Math.max(lo, Math.round(want))) : Math.round(want);
    }
    cards.push({ person: n.a, nodeId: n.id, x: ax, y: y + off(n.a), h: ph(n.a) });
    if (n.b) {
      cards.push({ person: n.b, nodeId: n.id, x: ax + FT_W + FT_CG, y: y + off(n.b), h: ph(n.b) });
      lines.push({ x1: ax + FT_W, y1: y + cl(n), x2: ax + FT_W + FT_CG, y2: y + cl(n) });
    }
    if (n.side) {   // 옆 자녀 — 같은 줄, 짧은 직선으로 이음
      const sx = n.side.at === 'left' ? ax - SIDE : ax + ow + FT_CG;
      cards.push({ person: n.side.p, nodeId: n.id, x: sx, y: y + off(n.side.p), h: ph(n.side.p) });
      lines.push(n.side.at === 'left'
        ? { x1: sx + FT_W, y1: y + cl(n), x2: ax, y2: y + cl(n) }
        : { x1: ax + ow, y1: y + cl(n), x2: sx, y2: y + cl(n) });
    }
    const lx = n.b ? ax + FT_W + FT_CG / 2 : ax + FT_W / 2;
    link.set(n.id, lx);   // 정수 좌표 — 선·카드가 번지지 않게
    if (k.length) {
      const bus = up ? y - FT_VG / 2 : y + FT_H + FT_VG / 2;
      const from = n.b ? y + cl(n) : up ? y + off(n.a) : y + off(n.a) + ph(n.a);
      const cy = yOf(d + 1);
      const xs = k.map(c => link.get(c.id) ?? 0);
      lines.push({ x1: lx, y1: from, x2: lx, y2: bus });
      lines.push({ x1: Math.min(lx, ...xs), y1: bus, x2: Math.max(lx, ...xs), y2: bus });
      k.forEach((c, i) => {
        const near = c.b ? cy + cl(c) : up ? cy + off(c.a) + ph(c.a) : cy + off(c.a);   // 부부 칸은 두 사람 사이 이음선까지
        lines.push({ x1: xs[i], y1: bus, x2: xs[i], y2: near });
      });
    }
  };
  let rx = 0;
  t.roots.forEach(r => { place(r, rx, 0); rx += (wmap.get(r.id) ?? 0) + FT_ROOT_GAP; });
  return { w: totalW, h: totalH, cards, lines };
}
