'use client';
// 메인 위젯 시스템 + 편집모드 상태 (기획서 4.0)
// 저장소: localStorage → 추후 Supabase site_settings 로 이전
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ConfirmModal } from '@/components/ui/Modal';
import { useAuth } from './auth';
import { getRawSetting, setSetting } from './settingStore';

export type WidgetType =
  | 'banner' | 'member'                 // 고정 요소 (삭제 불가)
  | 'menu' | 'memo' | 'diary' | 'latest'
  | 'dday' | 'todo' | 'upcoming' | 'freetext' | 'deco' | 'memoboard'
  | 'banners'   // 배너 교환 (아래 주석 참조)
  | 'ddaycard'  // 디데이 카운트 — 이미지 타일 위에 날짜(작게)·D-000 글자 (리스트형 dday와 별개)
  | 'clicker';  // 키캡 클리커 — 키를 누르면 키캡 이미지가 눌리고 소리가 나는 위젯 (티스토리 클리커 위젯 이식)
  // (B 디자인에서 가져온 위젯)   // 'image'는 deco(장식 이미지+링크)로 일원화 (v1.9) · 커미션 신청자(apply)는 v2.1에서 기능째 삭제

export interface WidgetConf {
  id: string;
  type: WidgetType;
  col: 1 | 2 | 3;                       // PC 배치 열
  enabled: boolean;
  fixed?: boolean;                      // 고정 요소 여부
  // 편집모드 배치값 (그리드 원점 = 첫 위치, v1.8)
  tx: number; ty: number;
  w?: number; h?: number; z?: number;
  freeMove?: boolean;   // 그리드 무시 요소 (v1.9 — 우클릭 토글, 텍스트·이미지 자유 배치용)
  mOff?: boolean;       // 모바일에서 제외 (v1.9 사용자 확정 — 토글은 모바일 표시만 제어, PC 제거는 우클릭 삭제)
  rot?: number;         // 기울기(도) — 이미지·자유 텍스트, 편집모드 왼쪽 위 핸들 드래그 (v1.9 사용자 요청)
  /** 'screen' = 메뉴 포함 가운데 정렬 (B 디자인 — 왼쪽 메뉴까지 친 화면 한가운데).
   *  ax는 본문 가운데 값으로 두고, 화면에서 메뉴 폭의 절반만큼 왼쪽으로 민다 (skin.css) — 창 크기가 달라도 늘 화면 가운데 */
  cMode?: 'screen';
  // PC 절대배치 좌표 (v1.9 사용자 확정 — PC 캔버스에는 문서 흐름이 없음: 겹칠 수 있고 서로 밀지 않음.
  // 흐름 스택은 모바일 뷰 전용). 기존 흐름+오프셋 배치는 최초 1회 이 좌표로 스냅샷 마이그레이션.
  ax?: number; ay?: number;
  settings: Record<string, unknown>;
}

export type LayoutMode = 'fixed' | 'fluid'; // 고정 캔버스(기본) / 반응형 (v1.9)

interface MainState {
  layoutMode: LayoutMode;
  widgets: WidgetConf[];
  mobileOrder: string[];                // 모바일 세로 나열 순서 (위젯 id)
  removedIds?: string[];                // 삭제한 기본 위젯 id — 로드 시 기본값 병합에서 되살아나지 않게 (v1.9)
}

export const WIDGET_META: Record<WidgetType, { title: string; desc: string }> = {
  banner: { title: '슬라이드 배너', desc: '고정 요소 — 최상단' },
  member: { title: '회원정보창', desc: '고정 요소 — 로그인/프로필' },
  menu: { title: '메뉴리스트', desc: '모바일 전용 — PC에서는 상단 메뉴가 대신함' },
  memo: { title: 'MEMO', desc: '관리자 메모 (클릭 시 관리 모달)' },
  diary: { title: 'DIARY', desc: '최근 일기 (무드 아이콘 · 비공개 미노출)' },
  latest: { title: 'LATEST', desc: '최신 그림 3장' },
  dday: { title: 'D-DAY', desc: '디데이 목록' },
  todo: { title: 'TO-DO', desc: '관리자 투두 (방문자는 열람만)' },
  upcoming: { title: 'UPCOMING', desc: '다가오는 일정' },
  freetext: { title: '자유 텍스트', desc: '패널 없이 문구만' },
  deco: { title: '이미지', desc: '패널 없이 이미지만' },
  memoboard: { title: 'STICKY', desc: '스티커 메모 미니보드 — 클릭 시 메모장 (4.6)' },
  banners: { title: 'BANNER', desc: '배너 교환 — 친구 홈 배너 + 내 배너 코드 복사' },
  ddaycard: { title: 'D-DAY 카운트', desc: '이미지 타일 + 날짜·D-000 글자 — 달력 디데이와 연동 가능' },
  clicker: { title: 'CLICKER', desc: '키캡 클리커 — 가로·세로 칸 수를 고르는 키캡 (최대 20칸), 키보드를 누르면 눌리고 소리가 납니다' },
};

/** 같은 종류를 여러 개 추가할 수 있는 위젯 (v1.9 사용자 확정 — 나머지는 하나만) */
export const MULTI_TYPES: WidgetType[] = ['freetext', 'deco', 'banner', 'ddaycard'];   // banner: v2.0 사용자 요청 — 슬라이드 배너 여러 개

/** 위젯 표시 이름 — 중복 추가 가능한 위젯이 2개 이상이면 번호를 붙여 구분 (v1.9) */
export function widgetLabel(widgets: WidgetConf[], w: WidgetConf): string {
  const t = WIDGET_META[w.type].title;
  if (!MULTI_TYPES.includes(w.type)) return t;
  const same = widgets.filter(x => x.type === w.type);
  return same.length > 1 ? `${t} ${same.findIndex(x => x.id === w.id) + 1}` : t;
}

// 기본 배치는 절대 좌표로 못 박음 (v1.9 사용자 피드백) — 예전에는 흐름 렌더를 측정해 스냅샷했는데
// 측정값이 위젯 최소 높이에 걸리면서 D-DAY·TO-DO가 간격 0으로 붙어버렸다. 세로 간격은 전부 10px.
const DEFAULT_STATE: MainState = {
  layoutMode: 'fixed',
  widgets: [
    // 배포 기본 — 더미 콘텐츠 없이 빈 위젯으로 시작 (v1.9)
    // 메뉴리스트는 모바일 전용(PC 숨김)이라 좌표는 의미 없음
    { id: 'menu', type: 'menu', col: 1, enabled: true, tx: 0, ty: 0, ax: 0, ay: 0, w: 230, h: 80, settings: {} },
    { id: 'memo', type: 'memo', col: 1, enabled: true, tx: 0, ty: 0, ax: 0, ay: 0, w: 230, h: 80, settings: { text: '' } },
    { id: 'banner', type: 'banner', col: 2, enabled: true, fixed: true, tx: 0, ty: 0, ax: 240, ay: 0, w: 610, h: 210, settings: {} },
    { id: 'diary', type: 'diary', col: 2, enabled: true, tx: 0, ty: 0, ax: 240, ay: 220, w: 300, h: 150, settings: {} },
    { id: 'latest', type: 'latest', col: 2, enabled: true, tx: 0, ty: 0, ax: 550, ay: 220, w: 300, h: 150, settings: {} },
    // 회원정보창은 로그인 상태 내용(프로필+버튼)에 딱 맞는 높이 — 더 키우면 아래가 비어 보임 (v1.9 사용자 확정)
    { id: 'member', type: 'member', col: 3, enabled: true, fixed: true, tx: 0, ty: 0, ax: 860, ay: 0, w: 260, h: 150, settings: {} },
    { id: 'dday', type: 'dday', col: 3, enabled: true, tx: 0, ty: 0, ax: 860, ay: 160, w: 260, h: 90, settings: { items: [] } },
    { id: 'todo', type: 'todo', col: 3, enabled: true, tx: 0, ty: 0, ax: 860, ay: 260, w: 260, h: 90, settings: { items: [] } },
    // UPCOMING은 기본 구성에서 제외 — 필요하면 [＋ 위젯]으로 추가 (v1.9: 켬/끔 대신 추가/삭제 모델)
  ],
  mobileOrder: ['menu', 'memo', 'diary', 'latest', 'dday', 'todo'],
};

const STORAGE_KEY = 'ohome.main.v1';
/** 편집모드를 지원하는 페이지 (v1.9 — 카드 그리드 드래그 정렬 포함)
 *  /trpg 로그 백업이 빠져 있던 것은 실수 — 드래그 정렬·목록 숨김 확인 모두 이 토글이 있어야 켜진다
 *  (v2.0 사용자 발견 — 목록 숨김 기능을 만들다 보니 편집모드 자체가 이 페이지에서 켜지지 않는 걸 발견) */
const EDIT_PAGES = ['/', '/chars', '/pchars', '/rels', '/gallery', '/dotori', '/tchars', '/playlog', '/sheet', '/trpg'];   // /pchars: 상대 캐릭터 리스트 (v2.1 사용자 제보)
// 자관 상세(/rels/아이디)도 편집모드를 켤 수 있다 — 스티커 추가용
const isEditPage = (p: string) => EDIT_PAGES.includes(p) || (/^\/rels\/[^/]+$/.test(p) && p !== '/rels/new');
const EDIT_PAGE_NAMES = '메인 · 캐릭터 · 상대 캐릭터 · 자관(상세 페이지는 스티커) · 갤러리 · 도토리 · TRPG 캐릭터 · 플레이기록 · TRPG 로그';

interface MainCtx {
  state: MainState;
  editOn: boolean;
  editAvailable: boolean;               // 현재 페이지에서 편집모드를 켤 수 있는지 (메뉴 노출 조건)
  canEditHere: boolean;                 // 이 회원이 이 페이지에서 편집모드를 켤 수 있는가 — 관리자, 또는 자관 편집 권한을 받은 회원
  setPageEditGrant: (v: boolean) => void;   // 자관 상세 페이지가 "이 회원은 이 자관 편집 권한이 있음"을 알린다
  gridOn: boolean;
  setGridOn: (v: boolean) => void;
  toggleEdit: () => void;               // 프로필 드롭다운의 편집모드 항목
  requestExit: (pendingHref?: string) => void; // 편집중 표시 클릭·페이지 이동 시
  guardNav: (href: string) => boolean;  // true = 이동 차단(모달 표시)
  updateWidget: (id: string, patch: Partial<WidgetConf>, opts?: { persist?: boolean }) => void;
  addWidget: (type: WidgetType, col: 1 | 2 | 3) => string;   // 새 위젯 id 반환 (v1.9)
  removeWidget: (id: string) => void;
  setLayoutMode: (m: LayoutMode) => void;
  setMobileOff: (id: string, v: boolean) => void;  // 모바일에서 제외 토글 (v1.9 — PC 제거는 우클릭 삭제)
  setMobileOrder: (ids: string[]) => void;
  saveNow: () => void;                  // 환경설정 등 편집모드 밖에서의 변경 즉시 저장
  resetMain: () => void;                // 메인 페이지를 기본 구성으로 되돌리기 (v1.9 — 즉시 저장)
}

const Ctx = createContext<MainCtx | null>(null);

export function MainStoreProvider({ children }: { children: React.ReactNode }) {
  const { isAdmin } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [state, setState] = useState<MainState>(DEFAULT_STATE);
  const [editOn, setEditOn] = useState(false);
  const [gridOn, setGridOn] = useState(false);
  const [pageEditGrant, setPageEditGrant] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const pendingNav = useRef<string | null>(null);
  const snapshot = useRef<MainState | null>(null);

  // 로드
  useEffect(() => {
    try {
      const raw = getRawSetting(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as MainState;
        // 새 위젯 타입이 추가돼도 기본값과 병합 · 제거된 'image' 위젯은 걸러냄 (v1.9 — deco로 일원화)
        // 구 enabled:false(전체 숨김)는 삭제로 이관 — 토글은 이제 모바일 표시만 제어 (v1.9 사용자 확정)
        const removed = new Set(parsed.removedIds ?? []);
        const kept: WidgetConf[] = [];
        for (const w of parsed.widgets) {
          if ((w.type as string) === 'image') continue;
          if (!w.enabled && !w.fixed) { removed.add(w.id); continue; }
          kept.push(w.enabled ? w : { ...w, enabled: true });
        }
        const ids = new Set(kept.map(w => w.id));
        // 삭제한 기본 위젯은 병합으로 되살리지 않음
        const merged = [...kept, ...DEFAULT_STATE.widgets.filter(w => !ids.has(w.id) && !removed.has(w.id))];
        setState({ ...DEFAULT_STATE, ...parsed, widgets: merged, removedIds: [...removed] });
      }
    } catch { /* 기본값 사용 */ }
  }, []);

  const persist = useCallback((s: MainState) => {
    try { setSetting(STORAGE_KEY, s); } catch { /* 무시 */ }
  }, []);

  // 고정 캔버스 body 클래스 (v1.9 — 메인은 항상 고정, 반응형 옵션 제거: PC/모바일 두 가지만)
  useEffect(() => {
    document.body.classList.toggle('main-fixed', pathname === '/');
  }, [pathname]);

  useEffect(() => {
    document.body.classList.toggle('edit-on', editOn);
  }, [editOn]);

  const startEdit = useCallback(() => {
    if (window.matchMedia('(max-width:620px)').matches) {
      setNotice('모바일에서는 편집모드를 사용할 수 없습니다. PC에서 해주세요.');
      return;
    }
    if (!isEditPage(pathname)) {
      setNotice(`이 페이지에서는 편집모드를 켤 수 없습니다.\n가능한 페이지: ${EDIT_PAGE_NAMES}`);
      return;
    }
    snapshot.current = JSON.parse(JSON.stringify(state));
    setEditOn(true);
  }, [pathname, state]);

  const endEdit = useCallback((save: boolean) => {
    if (save && isAdmin) persist(state);   // 홈 설정은 관리자만 저장 (지정 회원은 스티커만 — 스티커는 바로 저장됨)
    // 되돌릴 때도 저장 — 편집 중 위젯 설정 모달이 즉시 저장한 값까지 스냅샷으로 원복 (v1.9)
    else if (snapshot.current) { setState(snapshot.current); if (isAdmin) persist(snapshot.current); }
    snapshot.current = null;
    setEditOn(false);
    setGridOn(false); // 편집 종료 시 그리드 자동 해제 (v1.8)
    setExitOpen(false);
    if (pendingNav.current) {
      const t = pendingNav.current;
      pendingNav.current = null;
      router.push(t);
    }
  }, [state, persist, router, isAdmin]);

  const toggleEdit = useCallback(() => {
    if (!isAdmin && !(pageEditGrant && /^\/rels\/[^/]+$/.test(pathname))) return;
    if (editOn) setExitOpen(true);
    else startEdit();
  }, [isAdmin, pageEditGrant, pathname, editOn, startEdit]);

  const requestExit = useCallback((pendingHref?: string) => {
    pendingNav.current = pendingHref ?? null;
    setExitOpen(true);
  }, []);

  const guardNav = useCallback((href: string) => {
    if (!editOn) return false;
    requestExit(href);
    return true;
  }, [editOn, requestExit]);

  // opts.persist: 상태 갱신과 동시에 저장 (모달 SAVE 등 — saveNow는 클로저가 이전 상태를 보므로 사용 금지)
  const updateWidget = useCallback((id: string, patch: Partial<WidgetConf>, opts?: { persist?: boolean }) => {
    setState(s => {
      const n = { ...s, widgets: s.widgets.map(w => (w.id === id ? { ...w, ...patch } : w)) };
      if (opts?.persist) persist(n);
      return n;
    });
  }, [persist]);

  const addWidget = useCallback((type: WidgetType, col: 1 | 2 | 3): string => {
    const id = `${type}-${Date.now().toString(36)}`;
    setState(s => {
      // 중복 추가 방지 (v1.9) — 이미지·자유 텍스트 외에는 종류당 하나만 (UI에서도 막지만 안전장치)
      if (!MULTI_TYPES.includes(type) && s.widgets.some(w => w.type === type)) return s;
      // 절대배치 기본 좌표 (v1.9) — 선택한 열 상단 근처, 기존 위젯들 아래
      const colX = { 1: 0, 2: 240, 3: 880 } as const;
      const maxY = Math.max(60, ...s.widgets.filter(w => w.enabled && w.col === col && w.ay != null)
        .map(w => (w.ay ?? 0) + (w.h ?? 200) + 10));
      const w: WidgetConf = {
        id, type, col, enabled: true, tx: 0, ty: 0,
        ax: colX[col], ay: maxY,
        // 클리커는 키보드 위젯이라 폰에서는 기본으로 빼 둔다 (설정 > 위젯에서 켤 수 있음) · 5×2 키캡이 들어갈 기본 크기
        ...(type === 'clicker' ? { w: 360, h: 190, mOff: true } : {}),
        ...(type === 'ddaycard' ? { w: 200, h: 60 } : {}),
        settings: type === 'freetext' ? { text: '자유 텍스트' } : {},
      };
      return { ...s, widgets: [...s.widgets, w], mobileOrder: [...s.mobileOrder, id] };
    });
    return id;   // 추가 위젯으로 스크롤 안내용 (v1.9)
  }, []);

  const removeWidget = useCallback((id: string) => {
    setState(s => ({
      ...s,
      widgets: s.widgets.filter(w => w.id !== id || w.fixed),
      mobileOrder: s.mobileOrder.filter(x => x !== id),
      removedIds: [...(s.removedIds ?? []), id],   // 기본 위젯이면 다음 로드의 병합에서도 제외 (v1.9)
    }));
  }, []);

  const setLayoutMode = useCallback((m: LayoutMode) => {
    setState(s => { const n = { ...s, layoutMode: m }; persist(n); return n; });
  }, [persist]);

  // 토글은 모바일 표시만 제어 (v1.9 사용자 확정) — PC 메인에서 빼려면 편집모드 우클릭 삭제
  const setMobileOff = useCallback((id: string, v: boolean) => {
    setState(s => {
      const n = { ...s, widgets: s.widgets.map(w => (w.id === id ? { ...w, mOff: v } : w)) };
      persist(n); return n;
    });
  }, [persist]);

  const setMobileOrder = useCallback((ids: string[]) => {
    setState(s => { const n = { ...s, mobileOrder: ids }; persist(n); return n; });
  }, [persist]);

  const saveNow = useCallback(() => persist(state), [persist, state]);

  // 메인 페이지 기본 구성으로 되돌리기 (v1.9 사용자 요청) — 위젯 구성·배치·크기·모바일 순서 전부 초기화
  const resetMain = useCallback(() => {
    const fresh: MainState = JSON.parse(JSON.stringify(DEFAULT_STATE));
    setState(fresh);
    persist(fresh);
  }, [persist]);

  return (
    <Ctx.Provider value={{
      state, editOn, editAvailable: isEditPage(pathname), canEditHere: isAdmin || pageEditGrant, setPageEditGrant, gridOn, setGridOn, toggleEdit, requestExit, guardNav,
      updateWidget, addWidget, removeWidget, setLayoutMode, setMobileOff, setMobileOrder, saveNow, resetMain,
    }}>
      {children}

      {/* 편집 종료 확인 (v1.8 — 3버튼) */}
      <ConfirmModal
        open={exitOpen}
        title="편집을 종료하시겠습니까?"
        body="저장하지 않고 종료하면 이번 편집에서 바꾼 배치·크기·순서가 편집 시작 시점으로 복원됩니다."
        onClose={() => { pendingNav.current = null; setExitOpen(false); }}
        buttons={[
          { label: '저장 후 종료', kind: 'dark', onClick: () => endEdit(true) },
          { label: '저장하지 않고 종료', kind: 'ghost', onClick: () => endEdit(false) },
          { label: 'CANCEL', kind: 'ghost', onClick: () => { pendingNav.current = null; setExitOpen(false); } },
        ]}
      />

      {/* 편집모드 진입 불가 안내 (v1.9) */}
      <ConfirmModal
        open={notice !== null}
        title="편집모드"
        body={<span style={{ whiteSpace: 'pre-line' }}>{notice}</span>}
        onClose={() => setNotice(null)}
        buttons={[{ label: '확인', kind: 'dark', onClick: () => setNotice(null) }]}
      />
    </Ctx.Provider>
  );
}

export function useMainStore(): MainCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useMainStore must be used within MainStoreProvider');
  return ctx;
}

/* ---------- 이미지 위젯 슬라이드 (v2.0) ---------- */

/* ---------- 키캡 클리커 위젯 (settings) ---------- */
/** 칸 수 — 가로·세로는 위젯 설정에서 고르고, 가로×세로 합계는 최대 CLICKER_MAX칸 */
export const CLICKER_MAX = 20, CLICKER_DEF_COLS = 6, CLICKER_DEF_ROWS = 2;
export function clickerGrid(settings: Record<string, unknown>): { cols: number; rows: number; n: number } {
  const num = (v: unknown, d: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) && x >= 1 ? x : d; };
  const cols = Math.min(CLICKER_MAX, num(settings.cols, CLICKER_DEF_COLS));
  const rows = Math.max(1, Math.min(num(settings.rows, CLICKER_DEF_ROWS), Math.floor(CLICKER_MAX / cols)));
  return { cols, rows, n: cols * rows };
}
/** 기본 키 순서 — 윗줄 숫자 1 2 3 4 5 6 7 8 9 0 다음에 오른쪽 숫자 패드 1~0 (키 이름 num1 … num0) */
export const CLICKER_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'num1', 'num2', 'num3', 'num4', 'num5', 'num6', 'num7', 'num8', 'num9', 'num0'];
/** 눌린 키 이름 — 숫자 패드는 NumLock이 꺼져 있어도(key가 End·ArrowDown 등으로 옴) code로 숫자를 알아낸다.
    윗줄 숫자는 '1', 숫자 패드는 'num1'로 서로 구분한다 */
export function clickerKeyOf(e: { key: string; code: string }): string {
  const m = /^Numpad(\d)$/.exec(e.code);
  return m ? `num${m[1]}` : e.key.toLowerCase();
}
/** 화면에 보이는 키 이름 — num1 → NUM 1 */
export function clickerKeyLabel(k: string): string {
  if (k === ' ') return 'Space';
  const m = /^num(\d)$/.exec(k);
  return m ? `NUM ${m[1]}` : k.toUpperCase();
}
export interface ClickerSlot { imgId?: string; key: string }
/** 기본 키 — 위아래가 이어지게 세로로 센다 (첫 줄이 1이면 그 아래 칸이 2, 다음 칸 첫 줄이 3, 그 아래가 4 …) */
export function clickerDefaultKey(i: number, cols: number, rows: number): string {
  const idx = (i % cols) * rows + Math.floor(i / cols);
  return CLICKER_KEYS[idx] ?? CLICKER_KEYS[i] ?? '';
}
/** 저장된 칸 원본 — 키를 건드리지 않은 칸은 key가 비어 있다.
    예전 방식(가로로 1 2 3 4 5 / 6 7 8 9 0)의 기본 키가 그대로 저장돼 있으면 안 바꾼 것으로 보고 키를 비운다 */
export function clickerRaw(settings: Record<string, unknown>): { imgId?: string; key?: string }[] {
  const list = ((settings.slots as { imgId?: string; key?: string }[] | undefined) ?? []).map(s => ({ imgId: s?.imgId || undefined, key: s?.key ? s.key.toLowerCase() : undefined }));
  const untouched = list.every((s, i) => !s.key || s.key === CLICKER_KEYS[i]);
  return untouched ? list.map(s => ({ imgId: s.imgId })) : list;
}
/** 저장된 칸을 CLICKER_MAX칸까지 읽는다 — 키가 비어 있으면 위아래 순서의 기본 키 (칸 수를 줄였다 늘려도 이미지가 남도록 전부 돌려준다) */
export function clickerAllSlots(settings: Record<string, unknown>): ClickerSlot[] {
  const raw = clickerRaw(settings);
  const { cols, rows, n } = clickerGrid(settings);
  return Array.from({ length: CLICKER_MAX }, (_, i) => ({
    imgId: raw[i]?.imgId || undefined,
    key: raw[i]?.key || (i < n ? clickerDefaultKey(i, cols, rows) : CLICKER_KEYS[i]),
  }));
}
/** 지금 보이는 칸들 (가로×세로) */
export function clickerSlots(settings: Record<string, unknown>): ClickerSlot[] {
  return clickerAllSlots(settings).slice(0, clickerGrid(settings).n);
}

/** 위젯 최소 크기 — 이미지형(장식 이미지·디데이 카운트)은 200×40 같은 얇은 띠도 되도록 작게, 패널형은 기존 그대로 */
export const minSizeOf = (type: WidgetType): { w: number; h: number } =>
  type === 'deco' || type === 'ddaycard' ? { w: 40, h: 20 } : { w: 160, h: 80 };

/** 디데이 카운트(ddaycard) 위젯이 가리키는 값 — 리스트형 D-DAY 위젯의 항목(달력에서 「D-day로 등록」한 것 포함)을 고르거나 직접 입력 */
export interface DdayListItem { title: string; date: string; plusOne?: boolean }
export const ddayKey = (it: DdayListItem) => `${it.title}|${it.date}`;
/** 리스트형 D-DAY 위젯에 들어 있는 항목들 (달력 연동의 원천) */
export function ddayListItems(widgets: WidgetConf[]): DdayListItem[] {
  const w = widgets.find(x => x.type === 'dday');
  return ((w?.settings.items as DdayListItem[] | undefined) ?? []).filter(it => it?.date);
}

/** 디데이 카운트 위젯 설정 — 글자 세 가지(카운트 D-000 · 내용 · 시작 날짜)를 각각 색·크기·위치로 */
export type DdayPos = 'c' | 'tl' | 'bl' | 'tr' | 'br';
export const DDAY_POS_LABEL: Record<DdayPos, string> = { c: '정중앙', tl: '좌측 상단', bl: '좌측 하단', tr: '우측 상단', br: '우측 하단' };
export type DdayEl = 'cnt' | 'txt' | 'date';
export const DDAY_EL_LABEL: Record<DdayEl, string> = { cnt: '카운트 (D-000)', txt: '내용', date: '시작 날짜' };
/** 글자 크기 기본값 — 카운트 > 내용 > 시작 날짜 */
export const DDAY_EL_SIZE: Record<DdayEl, number> = { cnt: 26, txt: 13, date: 10 };
export const DDAY_EL_POS: Record<DdayEl, DdayPos> = { cnt: 'c', txt: 'tl', date: 'br' };
export interface DdayCardSettings {
  src?: 'manual' | 'link'; linkKey?: string; date?: string; plusOne?: boolean;
  label?: string;              // 내용 — 무엇에 대한 디데이인지 (연동이면 비웠을 때 연동한 항목의 제목)
  showDate?: boolean;          // 시작 날짜 표시 (기본 켬)
  imgId?: string; crop?: import('@/components/ui/CropEditor').CropValue; dim?: number; rounded?: boolean; noBorder?: boolean;
  fontId?: string; pad?: boolean; shadow?: boolean;
  cntColor?: string; txtColor?: string; dateColor?: string;
  cntSize?: number; txtSize?: number; dateSize?: number;
  cntPos?: DdayPos; txtPos?: DdayPos; datePos?: DdayPos;
  cntOrd?: number; txtOrd?: number; dateOrd?: number;   // 같은 위치에 겹쳐 놓았을 때 위→아래 순서
}
const DDAY_EL_ORD: Record<DdayEl, number> = { cnt: 0, txt: 1, date: 2 };
export const ddayElPos = (s: DdayCardSettings, el: DdayEl): DdayPos => s[`${el}Pos` as const] ?? DDAY_EL_POS[el];
export const ddayElOrd = (s: DdayCardSettings, el: DdayEl): number => s[`${el}Ord` as const] ?? DDAY_EL_ORD[el];
/** 같은 위치에 놓인 글자들을 위→아래 순서로 (보이는 것만 넘기면 보이는 것끼리) */
export function ddayGroup(s: DdayCardSettings, pos: DdayPos, els: DdayEl[] = ['cnt', 'txt', 'date']): DdayEl[] {
  return els.filter(e => ddayElPos(s, e) === pos)
    .sort((a, b) => ddayElOrd(s, a) - ddayElOrd(s, b) || DDAY_EL_ORD[a] - DDAY_EL_ORD[b]);
}

export interface DecoSlide {
  id: string;
  imgId: string;
  crop?: import('@/components/ui/CropEditor').CropValue;
  link?: string;
}

/**
 * 이미지 위젯의 장면 목록.
 * 예전에는 이미지 한 장(imgId/crop/link)만 담았다 — 그 저장분도 한 장짜리 목록으로 읽어
 * 화면·편집기가 슬라이드 하나로만 다루면 되게 한다.
 */
export function decoSlides(settings: Record<string, unknown>): DecoSlide[] {
  const list = settings.slides as DecoSlide[] | undefined;
  if (Array.isArray(list) && list.length) return list.filter(s => s?.imgId);
  const imgId = settings.imgId as string | undefined;
  if (!imgId) return [];
  return [{
    id: 'legacy',
    imgId,
    crop: settings.crop as DecoSlide['crop'],
    link: settings.link as string | undefined,
  }];
}
