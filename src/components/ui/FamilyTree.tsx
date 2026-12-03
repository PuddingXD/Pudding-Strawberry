'use client';
// 가계도 — 읽기(FamilyTreeView)와 편집(FamilyTreeEditor).
//  · 읽기: 제목 + 가계도만. 폭이 넘치면 화면에 맞춰 줄여 보여 주고, 축소/확대/맞춤 · 좌우 스크롤로 본다
//  · 편집: 제목(폰트·크기·B/I/U/S) · 방향 · 인물 추가/배우자/자녀/순서/삭제 · 인물별 이미지·이름·나이·이름칸 강조·테두리 색·주석
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './FamilyTree.css';
import { useFonts } from '@/lib/fontStore';
import { useBlobUrl, putBlob } from '@/lib/blobStore';
import { KInput, KCheck, KStep, KSelect, KTextarea } from '@/components/ui/Kit';
import { ColorField } from '@/components/ui/ColorField';
import { useConfirmDelete } from '@/components/ui/Modal';
import {
  FamilyTree, FtPerson, FT_COLORS, FT_HL, FT_H, FT_W, layoutTree, textOn, newNode, newPerson, findPerson,
  patchPerson, FT_BG, addSpouse, addChild, addSibling, addSide, setSideAt, removePerson, moveNode, countKids, emptyTree, FT_THIN,
} from '@/lib/familyTree';

const PAD = 24;   // 좌우 여백 (px, 화면 기준)
const TOP = 12;   // 첫 줄 위 여백 (캔버스 기준)

function imgStyle(p: FtPerson): React.CSSProperties {
  const x = p.imgX ?? 50, y = p.imgY ?? 0, z = p.imgZ ?? 1;
  return { objectPosition: `${x}% ${y}%`, transformOrigin: `${x}% ${y}%`, transform: z !== 1 ? `scale(${z})` : undefined };
}
/** 큰 원본을 그대로 줄이면 거칠게 깨져 보인다 — 화면 크기의 2배쯤까지 단계적으로(절반씩) 줄여서 쓴다 */
const smallCache = new Map<string, string>();
function useSmooth(url: string | undefined, z: number): string | undefined {
  const [out, setOut] = useState<string | undefined>(url);
  useEffect(() => {
    if (!url) { setOut(undefined); return; }
    const key = `${url}|${z}`;
    const hit = smallCache.get(key);
    if (hit) { setOut(hit); return; }
    setOut(url);
    let alive = true;
    const im = new Image();
    im.onload = () => {
      const nw = im.naturalWidth, nh = im.naturalHeight;
      const k = Math.max((2 * z * FT_W) / nw, (2 * z * 118) / nh);
      if (!nw || !nh || k >= 0.9) return;
      let cw = nw, ch = nh;
      let src: CanvasImageSource = im;
      const tw = Math.max(1, Math.round(nw * k)), th = Math.max(1, Math.round(nh * k));
      while (cw > tw) {
        cw = Math.max(tw, Math.round(cw / 2)); ch = Math.max(th, Math.round(ch / 2));
        const c = document.createElement('canvas'); c.width = cw; c.height = ch;
        const g = c.getContext('2d'); if (!g) return;
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        g.drawImage(src, 0, 0, cw, ch);
        src = c;
      }
      // 줄이면 선이 뭉개져 흐려지므로 아주 살짝 선명하게 (언샤프)
      try {
        const cv = src as HTMLCanvasElement, g = cv.getContext('2d');
        if (g) {
          const W = cv.width, H = cv.height, d = g.getImageData(0, 0, W, H), o = g.createImageData(W, H), p = d.data, q = o.data, A = 0.55;
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
            const i = (y * W + x) * 4;
            for (let c = 0; c < 3; c++) {
              const v0 = p[i + c];
              const l = p[(y * W + Math.max(0, x - 1)) * 4 + c], r = p[(y * W + Math.min(W - 1, x + 1)) * 4 + c];
              const u = p[(Math.max(0, y - 1) * W + x) * 4 + c], dn = p[(Math.min(H - 1, y + 1) * W + x) * 4 + c];
              const v = v0 + (A * (4 * v0 - l - r - u - dn)) / 2;
              q[i + c] = v < 0 ? 0 : v > 255 ? 255 : v;
            }
            q[i + 3] = p[i + 3];
          }
          g.putImageData(o, 0, 0);
        }
      } catch { /* 보안·메모리 문제면 선명화만 건너뛴다 */ }
      (src as HTMLCanvasElement).toBlob(b => {
        if (!b) return;
        const u = URL.createObjectURL(b);
        smallCache.set(key, u);
        if (alive) setOut(u);
      }, 'image/png');
    };
    im.src = url;
    return () => { alive = false; };
  }, [url, z]);
  return out;
}
function PersonImg({ p }: { p: FtPerson }) {
  const raw = useBlobUrl(p.img);
  const url = useSmooth(raw ?? undefined, Math.min(4, Math.max(1, p.imgZ ?? 1)));
  return <div className="im">{url && <img src={url} alt="" draggable={false} style={imgStyle(p)} />}</div>;
}

/** 가계도 이름 — 최상단 가운데 */
export function FtTitle({ tree }: { tree: FamilyTree }) {
  const { familyOf } = useFonts();
  if (!tree.title.trim()) return null;
  const deco = [tree.tu && 'underline', tree.ts && 'line-through'].filter(Boolean).join(' ');
  return (
    <h2 className="ft-title" style={{
      fontFamily: tree.titleFont ? familyOf(tree.titleFont) : 'var(--serif)',
      fontSize: tree.titleSize ?? 44,
      fontWeight: tree.tb ? 700 : 400,
      fontStyle: tree.ti ? 'italic' : 'normal',
      textDecoration: deco || 'none',
    }}>{tree.title}</h2>
  );
}

export function FamilyTreeView({ tree, selectedId, onSelect, onContext }: {
  tree: FamilyTree;
  selectedId?: string | null;
  onSelect?: (pid: string) => void;   // 있으면 편집용 — 카드를 누르면 선택
  onContext?: (pid: string, x: number, y: number) => void;   // 카드 우클릭 (이미지 조절)
}) {
  const lay = useMemo(() => layoutTree(tree), [tree]);
  const vpRef = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);   // null = 자동 맞춤
  const [tip, setTip] = useState<{ id: string; note: string; x: number; y: number } | null>(null);

  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCw(el.clientWidth));
    ro.observe(el);
    setCw(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!tip) return;
    const off = () => setTip(null);
    window.addEventListener('scroll', off, true);
    return () => window.removeEventListener('scroll', off, true);
  }, [tip]);

  const fit = lay.w ? (cw - PAD * 2) / lay.w : 1;
  // 좁은 화면(모바일)은 전체를 욱여넣으면 글씨가 안 읽히므로 60%에서 멈추고 좌우로 밀어 보게 한다
  const auto = cw && cw < 640 ? Math.max(0.6, Math.min(1, fit)) : Math.min(1, fit);
  const scale = Math.min(1.6, Math.max(0.2, zoom ?? (cw ? auto : 1)));
  const stageW = Math.max(cw, lay.w * scale + PAD * 2);
  const left = Math.max(PAD, (stageW - lay.w * scale) / 2);
  const ch = lay.h + TOP * 2;
  const canHover = typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches;

  const showTip = (e: React.SyntheticEvent<HTMLElement>, p: FtPerson) => {
    if (!p.note?.trim()) { setTip(null); return; }
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ id: p.id, note: p.note, x: r.left + r.width / 2, y: r.top });
  };
  const tipLeft = tip && typeof window !== 'undefined' ? Math.min(Math.max(tip.x, 108), window.innerWidth - 108) : 0;

  return (
    <div className="ft-view">
      <FtTitle tree={tree} />
      {lay.w > 0 && (
        <div className="ft-zoom">
          <button type="button" onClick={() => setZoom(Math.max(0.2, scale - 0.1))} aria-label="축소">－</button>
          <button type="button" onClick={() => setZoom(null)}>맞춤</button>
          <button type="button" onClick={() => setZoom(Math.min(1.6, scale + 0.1))} aria-label="확대">＋</button>
        </div>
      )}
      <div className="ft-vp" ref={vpRef}>
        {lay.w === 0 ? (
          <div className="ft-empty">{onSelect ? '위의 「＋ 인물 추가」로 가계도를 시작하세요' : '가계도가 비어 있습니다'}</div>
        ) : (
          <div className="ft-stage" style={{ width: stageW, height: ch * scale + PAD }}>
            <div className="ft-canvas" style={{ left, top: 0, width: lay.w, height: ch, transform: `scale(${scale})` }}>
              {/* 선은 2px 막대로 — 끝을 1px씩 겹쳐 모서리가 이어지고, 끝 모양·번짐이 없다 */}
              <svg className="ft-lines" width={lay.w} height={ch} shapeRendering="crispEdges">
                {lay.lines.map((l, i) => {
                  const x1 = Math.round(Math.min(l.x1, l.x2)), x2 = Math.round(Math.max(l.x1, l.x2));
                  const y1 = Math.round(Math.min(l.y1, l.y2)) + TOP, y2 = Math.round(Math.max(l.y1, l.y2)) + TOP;
                  return x1 === x2
                    ? <rect key={i} x={x1 - 1} y={y1} width={2} height={y2 - y1} />
                    : <rect key={i} x={x1 - 1} y={y1 - 1} width={x2 - x1 + 2} height={2} />;
                })}
              </svg>
              {lay.cards.map(c => {
                const p = c.person;
                return (
                  <div key={p.id}
                    className={`ft-card${p.dead ? ' dead' : ''}${p.noImg ? ' noimg' : ''}${p.age ? '' : ' noage'}${onSelect ? ' edit' : ''}${selectedId === p.id ? ' sel' : ''}`}
                    style={{ ['--c' as string]: p.thin !== false ? p.thinColor ?? FT_THIN : p.color, ['--bw' as string]: p.thin !== false ? '1px' : '3px', left: c.x, top: c.y + TOP, height: c.h, background: p.bg ?? tree.cardBg ?? FT_BG }}
                    onContextMenu={onContext && p.img && !p.noImg ? e => { e.preventDefault(); onContext(p.id, e.clientX, e.clientY); } : undefined}
                    onMouseEnter={e => { if (canHover) showTip(e, p); }}
                    onMouseLeave={() => setTip(t => (t?.id === p.id ? null : t))}
                    onClick={e => {
                      onSelect?.(p.id);
                      if (!canHover) { if (tip?.id === p.id) setTip(null); else showTip(e, p); }
                    }}>
                    {!p.noImg && <PersonImg p={p} />}
                    <div className="nm" style={p.hl ? { background: p.hlColor ?? FT_HL[0], color: textOn(p.hlColor ?? FT_HL[0]) } : undefined}>{p.dead ? '† ' : ''}{p.name}</div>
                    {p.age ? <div className="ag">{p.age}</div> : null}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {tip && typeof document !== 'undefined' && createPortal(
        <div className="ft-tip" style={{ left: tipLeft, top: tip.y, ['--dx' as string]: `${tip.x - tipLeft}px` }}>{tip.note}</div>,
        document.body,
      )}
    </div>
  );
}

/* ---------- 편집 ---------- */
export function FamilyTreeEditor({ tree, onChange }: { tree: FamilyTree; onChange: (t: FamilyTree) => void }) {
  const { fonts, familyOf } = useFonts();
  const del = useConfirmDelete();
  const [sel, setSel] = useState<string | null>(null);
  const latest = useRef(tree);
  latest.current = tree;

  const found = sel ? findPerson(tree.roots, sel) : null;
  const person = found ? (found.slot === 'a' ? found.node.a : found.slot === 'b' ? found.node.b ?? null : found.node.side?.p ?? null) : null;
  const isSide = found?.slot === 's';   // 옆 자녀 — 말단이라 배우자·자녀·형제를 붙일 수 없다
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as HTMLElement)?.closest?.('.ft-imgmenu')) setMenu(null); };
    window.addEventListener('mousedown', close); window.addEventListener('keydown', close); window.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', close); window.removeEventListener('scroll', close, true); };
  }, [menu]);
  const set = (p: Partial<FamilyTree>) => onChange({ ...tree, ...p });
  const patch = (p: Partial<FtPerson>) => { if (person) onChange({ ...tree, roots: patchPerson(tree.roots, person.id, p) }); };

  const addRoot = () => { const n = newNode('새 인물'); onChange({ ...tree, roots: [...tree.roots, n] }); setSel(n.a.id); };
  // 배우자·자녀·형제를 붙여도 선택은 지금 인물에 그대로 둔다 (여러 명을 이어서 붙일 수 있게)
  const addSp = () => { if (!found || found.node.b) return; onChange({ ...tree, roots: addSpouse(tree.roots, found.node.id, newPerson('배우자')) }); };
  const addKid = () => { if (!found) return; onChange({ ...tree, roots: addChild(tree.roots, found.node.id, newNode('자녀')) }); };
  const addSideKid = (at: 'left' | 'right') => { if (!found || found.node.side) return; onChange({ ...tree, roots: addSide(tree.roots, found.node.id, newPerson('자녀'), at) }); };
  const addSib = () => { if (!found) return; onChange({ ...tree, roots: addSibling(tree.roots, found.node.id, newNode('형제')) }); };
  // 옆 자녀를 고른 상태에서는 ◀ ▶가 왼쪽/오른쪽 위치 전환, 아니면 같은 줄에서 순서 이동
  const move = (d: -1 | 1) => {
    if (!found) return;
    if (isSide) onChange({ ...tree, roots: setSideAt(tree.roots, found.node.id, d < 0 ? 'left' : 'right') });
    else onChange({ ...tree, roots: moveNode(tree.roots, found.node.id, d) });
  };
  const remove = () => {
    if (!found || !person) return;
    const goesWithKids = found.slot !== 's' && !found.node.b && ((found.node.kids?.length ?? 0) > 0 || !!found.node.side);
    const pid = person.id;
    del.ask(`「${person.name || '이름 없음'}」을(를) 삭제하시겠습니까?`, () => {
      onChange({ ...latest.current, roots: removePerson(latest.current.roots, pid) });
      setSel(null);
    }, goesWithKids ? `이 사람에게 이어진 자녀 ${countKids(found.node) + (found.node.side ? 1 : 0)}명도 함께 삭제됩니다.` : undefined);
  };
  const onFile = async (f?: File) => {
    if (!f || !person || !f.type.startsWith('image/')) return;
    const pid = person.id;
    const ref = await putBlob(f);
    onChange({ ...latest.current, roots: patchPerson(latest.current.roots, pid, { img: ref }) });
  };

  const fmt = (k: 'tb' | 'ti' | 'tu' | 'ts', label: React.ReactNode, tip: string, style?: React.CSSProperties) => (
    <button type="button" className={`ft-fmt${tree[k] ? ' on' : ''}`} data-tip={tip} style={style} onClick={() => set({ [k]: !tree[k] } as Partial<FamilyTree>)}>{label}</button>
  );

  return (
    <div className="ft-ed">
      <div className="ft-ed-main">
        <div className="ft-ed-bar">
          <KInput placeholder="가계도 이름 (가계도 맨 위 가운데에 표시)" value={tree.title} onChange={e => set({ title: e.target.value })} style={{ flex: 1, minWidth: 180 }} />
          <KSelect minWidth={150} value={tree.titleFont ?? ''} onChange={v => set({ titleFont: v || undefined })}
            options={[{ value: '', label: '기본 타이틀 폰트' }, ...fonts.map(f => ({ value: f.id, label: <span style={{ fontFamily: familyOf(f.id) }}>{f.name}</span> }))]} />
          <KStep value={tree.titleSize ?? 44} min={14} max={120} step={2} suffix="px" onChange={v => set({ titleSize: v })} />
          <span className="ft-fmts">
            {fmt('tb', <b>B</b>, '굵게')}
            {fmt('ti', <i>I</i>, '기울임')}
            {fmt('tu', <u>U</u>, '밑줄')}
            {fmt('ts', <s>S</s>, '취소선')}
          </span>
        </div>
        <div className="ft-ed-bar">
          <span className="k-label" style={{ margin: 0 }}>뻗는 방향</span>
          <span className="ft-seg">
            <button type="button" className={tree.dir === 'down' ? 'on' : ''} onClick={() => set({ dir: 'down' })}>▼ 위에서 아래로</button>
            <button type="button" className={tree.dir === 'up' ? 'on' : ''} onClick={() => set({ dir: 'up' })}>▲ 아래에서 위로</button>
          </span>
          <span className="k-label" style={{ margin: '0 0 0 8px' }}>카드 배경(전체)</span>
          <ColorField value={tree.cardBg ?? FT_BG} onChange={v => set({ cardBg: v })} />
          {tree.cardBg && tree.cardBg !== FT_BG && <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 10px', fontSize: 11 }} onClick={() => set({ cardBg: undefined })}>기본색으로</button>}
          <button type="button" className="btn btn-dark" style={{ marginLeft: 'auto', height: 30, padding: '0 14px', fontSize: 11.5 }} onClick={addRoot}>＋ 인물 추가</button>
        </div>
        <FamilyTreeView tree={tree} selectedId={sel} onSelect={setSel} onContext={(id, x, y) => { setSel(id); setMenu({ x, y }); }} />
      </div>

      <aside className="ft-side">
        <h4>인물 편집</h4>
        {!person ? (
          <p className="hint">카드를 눌러 선택하면 여기서 고칠 수 있어요.<br />＋ 인물 추가로 새 가계를 만들고, 선택한 인물에게 배우자·자녀를 이어 붙입니다.</p>
        ) : (
          <>
            <div className="ft-struct">
              <button type="button" className="btn btn-ghost" disabled={isSide || !!found?.node.b} onClick={addSp}>＋ 배우자</button>
              <button type="button" className="btn btn-ghost" disabled={isSide} onClick={addKid}>＋ 자녀</button>
              <button type="button" className="btn btn-ghost" disabled={isSide} onClick={addSib}>＋ 형제</button>
              <button type="button" className="btn btn-ghost" data-tip={isSide ? '왼쪽 옆으로' : '같은 줄에서 앞으로'} onClick={() => move(-1)}>◀</button>
              <button type="button" className="btn btn-ghost" data-tip={isSide ? '오른쪽 옆으로' : '같은 줄에서 뒤로'} onClick={() => move(1)}>▶</button>
              <button type="button" className="btn btn-ghost" onClick={remove}>삭제</button>
            </div>
            {!isSide && (
              <div className="ft-struct">
                <span className="k-label" style={{ margin: 0, alignSelf: 'center' }}>옆 자녀(같은 줄)</span>
                <button type="button" className="btn btn-ghost" disabled={!!found?.node.side} onClick={() => addSideKid('left')}>◀ 왼쪽</button>
                <button type="button" className="btn btn-ghost" disabled={!!found?.node.side} onClick={() => addSideKid('right')}>오른쪽 ▶</button>
              </div>
            )}
            <KCheck label="이미지 없는 카드 (이름·나이만)" checked={!!person.noImg} onChange={v => patch({ noImg: v })} />
            {!person.noImg && <div className="ft-imgrow">
              <PersonThumb img={person.img} />
              <label className="btn btn-ghost" style={{ cursor: 'var(--cur-pointer,pointer)' }}>
                ↑ 이미지
                <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {person.img && <button type="button" className="btn btn-ghost" onClick={() => patch({ img: undefined })}>제거</button>}
            </div>}
            {!person.noImg && person.img && <ImgAdjust p={person} patch={patch} />}
            <KCheck label="사망 표시 (이미지 흑백 + 이름 앞 †)" checked={!!person.dead} onChange={v => patch({ dead: v || undefined })} />
            <label className="k-label">이름<KInput value={person.name} onChange={e => patch({ name: e.target.value })} /></label>
            <label className="k-label">나이 / 표기<KInput placeholder="예: 42세 · 30세(36년 전 사망)" value={person.age ?? ''} onChange={e => patch({ age: e.target.value })} /></label>
            <div>
              <KCheck label="이름칸 배경 강조" checked={!!person.hl} onChange={v => patch({ hl: v, hlColor: person.hlColor ?? FT_HL[0] })} />
              {person.hl && (
                <div className="ft-colors">
                  {FT_HL.map(c => <button key={c} type="button" className={`ft-sw${person.hlColor === c ? ' on' : ''}`} style={{ background: c }} onClick={() => patch({ hlColor: c })} />)}
                  <ColorField value={person.hlColor ?? FT_HL[0]} onChange={v => patch({ hlColor: v })} />
                </div>
              )}
            </div>
            <div>
              {/* 기본은 얇은 선 테두리 — 체크하면 굵은 색 테두리 */}
              <KCheck label="굵은 테두리" checked={person.thin === false} onChange={v => patch({ thin: !v })} />
              {person.thin === false ? (
                <div className="ft-colors">
                  {FT_COLORS.map(c => <button key={c} type="button" className={`ft-sw${person.color === c ? ' on' : ''}`} style={{ background: c }} onClick={() => patch({ color: c })} />)}
                  <ColorField value={person.color} onChange={v => patch({ color: v })} />
                </div>
              ) : (
                <>
                  <div className="ft-colors"><ColorField value={person.thinColor ?? FT_THIN} onChange={v => patch({ thinColor: v })} /></div>
                  <p className="hint" style={{ margin: '4px 0 0' }}>얇은 선 테두리 · 위 색으로 조절 (굵은 테두리는 체크)</p>
                </>
              )}
            </div>
            <div>
              <KCheck label="이 인물만 다른 배경색" checked={!!person.bg} onChange={v => patch({ bg: v ? tree.cardBg ?? '#f3ecff' : undefined })} />
              {person.bg && <div className="ft-colors"><ColorField value={person.bg} onChange={v => patch({ bg: v })} /></div>}
            </div>
            <label className="k-label">주석 <span style={{ fontWeight: 400, color: 'var(--faint)' }}>(마우스를 올리면 말풍선으로)</span>
              <KTextarea maxRows={8} style={{ minHeight: 70 }} value={person.note ?? ''} onChange={e => patch({ note: e.target.value })} />
            </label>
          </>
        )}
      </aside>
      {menu && person?.img && !person.noImg && typeof document !== 'undefined' && createPortal(
        <div className="ft-imgmenu" style={{ left: Math.min(menu.x, window.innerWidth - 250), top: Math.min(menu.y, window.innerHeight - 190) }} onContextMenu={e => e.preventDefault()}>
          <ImgAdjust p={person} patch={patch} />
        </div>,
        document.body,
      )}
      {del.element}
    </div>
  );
}

/** 이미지 확대·축소 / 위치 조절 (카드 우클릭 팝업 · 인물 편집 패널 공용) */
function ImgAdjust({ p, patch }: { p: FtPerson; patch: (v: Partial<FtPerson>) => void }) {
  const row = (label: string, val: number, min: number, max: number, step: number, key: 'imgZ' | 'imgX' | 'imgY', show: string) => (
    <label className="ft-rng"><span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={val} onChange={e => patch({ [key]: Number(e.target.value) } as Partial<FtPerson>)} />
      <em>{show}</em></label>
  );
  const z = p.imgZ ?? 1, x = p.imgX ?? 50, y = p.imgY ?? 0;
  return (
    <div className="ft-adj">
      {row('확대', z, 0.5, 4, 0.05, 'imgZ', `${Math.round(z * 100)}%`)}
      {row('좌우', x, 0, 100, 1, 'imgX', `${x}`)}
      {row('상하', y, 0, 100, 1, 'imgY', `${y}`)}
      <button type="button" className="btn btn-ghost" style={{ height: 26, fontSize: 11, padding: '0 10px' }} onClick={() => patch({ imgZ: undefined, imgX: undefined, imgY: undefined })}>초기화</button>
    </div>
  );
}

function PersonThumb({ img }: { img?: string }) {
  const url = useBlobUrl(img);
  return <div className="ft-thumb">{url && <img src={url} alt="" />}</div>;
}

export { emptyTree };
