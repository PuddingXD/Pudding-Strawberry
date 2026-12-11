'use client';
// 메인 위젯 렌더러 (4.0) — DIARY/LATEST/UPCOMING 등은 해당 기능(2·3차) 전까지 데모 데이터
import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { WidgetConf, useMainStore, WIDGET_META, decoSlides, ddayListItems, ddayKey, ddayGroup, DDAY_EL_SIZE, type DdayCardSettings, type DdayEl, type DdayPos, clickerSlots, clickerGrid, clickerKeyOf, clickerKeyLabel, CLICKER_MAX } from '@/lib/mainStore';
import { useAuth } from '@/lib/auth';
import { boardEntries, useMenuSettings, buildMenu, canViewHref } from '@/lib/menuStore';
import { sectionHref, MAIN_SEC, useSections, sectionMenuEntries } from '@/lib/sectionStore';
import { useCustomLinks, linkEntries } from '@/lib/linkStore';
import { useBoards } from '@/lib/boardStore';
import { Modal } from '@/components/ui/Modal';
import { KTextarea, KSelect, KStep, KCheck } from '@/components/ui/Kit';
import { ColorField } from '@/components/ui/ColorField';
import { useFonts } from '@/lib/fontStore';
import { BannerEditor, BannerSlide, DEMO_SLIDES, DdayEditor, DdayCardEditor, DecoEditor, TodoEditor, TodoSetItem, BannersEditor, ClickerEditor, type XBanner } from '@/components/main/widgetEditors';
import { useToast } from '@/components/ui/Toast';
import { CroppedBlobImg, CropValue } from '@/components/ui/CropEditor';
import { useLocalList } from '@/lib/postStore';
import { RoadItem, ROAD_SEED, BackupPost, BACKUP_SEED } from '@/lib/galleryStore';
import { DiaryPost, DIARY_SEED, Mood, MOOD_SEED, moodTint } from '@/lib/diaryStore';
import { useSched, eventColor, nextOccurrence, type SchedEvent } from '@/lib/schedStore';
import { StickyMemo, MEMO_SEED, MEMO_SIZE_W, useMemoSettings } from '@/lib/memoStore';
import { BlobImg, useBlobUrl } from '@/lib/blobStore';
import { normalizeInternalLink } from '@/lib/link';
import { LockIcon } from '@/components/ui/LockIcon';

/** 볼 수 없는 메뉴의 위젯 — 위젯 틀(제목·테두리·크기)은 그대로 두고 내용만 가린다 (사용자 요청: 메인에 배치한 모양은 보이게) */
function LockedWidget({ title, style }: { title: string; style?: React.CSSProperties }) {
  return (
    <div className="panel widget wg-locked" style={{ margin: 0, ...style }}>
      <h4>{title}</h4>
      <p className="hint wg-lock-msg"><LockIcon title="멤버 공개" /> 멤버에게만 보여요</p>
    </div>
  );
}

/* 편집모드 우클릭 「설정」 → 해당 위젯의 설정 모달 열기 (v1.9 사용자 확정 — 이벤트로 연결) */
function useEditEvent(id: string, onOpen: () => void) {
  useEffect(() => {
    const h = (e: Event) => { if ((e as CustomEvent).detail?.id === id) onOpen(); };
    window.addEventListener('ohome-widget-edit', h);
    return () => window.removeEventListener('ohome-widget-edit', h);
  }, [id, onOpen]);
}

/* ---------- 슬라이드 배너 (고정 요소, 4.0) — 이미지·링크·간격·순서 관리 ---------- */

export function BannerWidget({ conf }: { conf: WidgetConf }) {
  const { isAdmin } = useAuth();
  const { editOn, updateWidget } = useMainStore();
  const router = useRouter();
  const [cur, setCur] = useState(0);
  const [mngOpen, setMngOpen] = useState(false);
  useEditEvent(conf.id, () => setMngOpen(true));   // 편집모드 우클릭 → 설정 (v1.9)
  const slides = ((conf.settings.slides as BannerSlide[]) ?? []).length > 0
    ? (conf.settings.slides as BannerSlide[]) : DEMO_SLIDES;
  const interval = (conf.settings.interval as number) ?? 4;
  // 캡션·부제 글자색 (v2.1 사용자 요청) — 배너 관리에서. 비우면 CSS 기본(흰색·연회색)
  const capColor = conf.settings.capColor as string | undefined;
  const subColor = conf.settings.subColor as string | undefined;

  useEffect(() => {
    if (slides.length < 2) return;
    const t = setInterval(() => setCur(c => (c + 1) % slides.length), Math.max(2, interval) * 1000);
    return () => clearInterval(t);
  }, [slides.length, interval]);

  const s = slides[Math.min(cur, slides.length - 1)];
  const go = () => {
    if (editOn || !s.link) return;
    // 기존 저장분에 풀주소가 있어도 같은 사이트면 내부 이동으로 (v1.9)
    const l = normalizeInternalLink(s.link);
    if (/^https?:\/\//.test(l)) window.open(l, '_blank', 'noopener,noreferrer');
    else router.push(l);
  };

  return (
    <div className={`banner ${conf.settings.noBorder ? 'no-bd' : ''}`} style={{ cursor: s.link && !editOn ? 'var(--cur-pointer,pointer)' : undefined }} onClick={go}>
      {slides.map((sl, i) => (
        <div key={sl.id} className={`slide ${i === Math.min(cur, slides.length - 1) ? 'on' : ''}`}>
          {sl.imgId
            /* 업로드 이미지 — 원본 보존 + 위치 크롭만 적용 (배너 크기가 바뀌어도 비율 좌표로 재현) */
            ? <CroppedBlobImg fileRef={sl.imgId} crop={sl.crop} ph="" />
            : sl.img
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={sl.img} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
              : <div className={`ph ${sl.cls ?? ''}`} style={{ position: 'absolute', inset: 0 }}><span>SLIDE BANNER {String(i + 1).padStart(2, '0')}</span></div>}
        </div>
      ))}
      {/* 글자색 — 이 슬라이드에 정한 색, 없으면 배너 기본색, 그것도 없으면 CSS 기본 (v2.1 사용자 요청 — 이미지마다 따로) */}
      <div className="cap">
        <b style={s.capColor || capColor ? { color: s.capColor || capColor } : undefined}>{s.cap}</b>
        <span style={s.subColor || subColor ? { color: s.subColor || subColor } : undefined}>{s.sub}</span>
      </div>
      {/* 좌·우 중앙 화살표 — 누르면 바로 이전/다음 슬라이드 (사용자 요청). 배너에 마우스를 올렸을 때만 보인다 */}
      {slides.length > 1 && !editOn && (['prev', 'next'] as const).map(dir => (
        <button key={dir} className="hv-actions" aria-label={dir === 'prev' ? '이전 슬라이드' : '다음 슬라이드'}
          style={{
            position: 'absolute', top: '50%', [dir === 'prev' ? 'left' : 'right']: 10, transform: 'translateY(-50%)', zIndex: 4,
            width: 34, height: 44, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'none', border: 'none', color: '#fff', fontSize: 34, lineHeight: 1,
            textShadow: '0 0 4px rgba(0,0,0,.55), 0 1px 2px rgba(0,0,0,.5)',
          }}
          onClick={e => { e.stopPropagation(); setCur(c => (c + (dir === 'prev' ? -1 : 1) + slides.length) % slides.length); }}>
          {dir === 'prev' ? '‹' : '›'}
        </button>
      ))}
      <div className="dots" onClick={e => e.stopPropagation()}>
        {slides.map((sl, i) => (
          <i key={sl.id} className={i === Math.min(cur, slides.length - 1) ? 'on' : ''} onClick={() => setCur(i)} />
        ))}
      </div>
      {/* 배너 관리 (관리자) — 배너에 마우스를 올렸을 때만 표시 */}
      {isAdmin && !editOn && (
        <button className="hv-actions"
          style={{
            position: 'absolute', top: 10, right: 10, zIndex: 4, fontSize: 10.5, letterSpacing: '.06em',
            padding: '5px 11px', borderRadius: 999, background: 'rgba(15,17,20,.55)', color: '#dfe2e7',
          }}
          onClick={e => { e.stopPropagation(); setMngOpen(true); }}>MANAGE</button>
      )}
      <div onClick={e => e.stopPropagation()}>
        <Modal open={mngOpen} onClose={() => setMngOpen(false)} title="슬라이드 배너 관리"
          desc="이미지 업로드 · 캡션 · 링크(내부 경로 또는 외부 URL) · ⠿ 드래그로 순서 · 원본은 잘리지 않음">
          {mngOpen && <BannerEditor conf={conf} onSaved={() => setMngOpen(false)} onClose={() => setMngOpen(false)} />}
        </Modal>
      </div>
    </div>
  );
}

/* ---------- 메뉴리스트 (모바일 전용, 8장) ---------- */
export function MenuListWidget() {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [menuSet, , menuLoaded] = useMenuSettings(); // 메뉴 관리 (5.2) 반영
  const { boards, loaded: boardsLoaded } = useBoards(); // 다중 게시판 (5.2)
  const { user: wUser, isAdmin: wIsAdmin } = useAuth(); // 공개범위 필터 (v1.9)
  const { map: wSecMap } = useSections();      // 여러 개로 만든 섹션 (v2.0 — 빠져 있었다)
  const { links: wLinks } = useCustomLinks();  // 커스텀 링크 (v2.0)
  return (
    <div className="panel menu-list wgt-menu">
      {(menuLoaded && boardsLoaded
        ? buildMenu(menuSet, [...boardEntries(boards), ...sectionMenuEntries(wSecMap), ...linkEntries(wLinks)], { loggedIn: !!wUser, isAdmin: wIsAdmin, id: wUser?.id })
        : []).map(m =>
        m.children ? (
          <div key={m.label} className={`mgrp ${open === m.label ? 'open' : ''}`}>
            <a onClick={() => setOpen(o => (o === m.label ? null : m.label))}>{m.label}</a>
            <div className="msub">
              {/* 커스텀 링크의 외부 주소는 새 창 (v2.0) — 상단 메뉴와 같은 규칙 */}
              {m.children.map(c => (
                <a key={c.href} onClick={() => (/^https?:\/\//.test(c.href) ? window.open(c.href, '_blank', 'noopener,noreferrer') : router.push(c.href))}>{c.label}</a>
              ))}
            </div>
          </div>
        ) : (
          <a key={m.label} onClick={() => (/^https?:\/\//.test(m.href!) ? window.open(m.href!, '_blank', 'noopener,noreferrer') : router.push(m.href!))}>{m.label}</a>
        )
      )}
    </div>
  );
}

/* ---------- MEMO — 관리자 클릭 시 큰 편집 모달 (4.12 v1.8) ---------- */
export function MemoWidget({ conf }: { conf: WidgetConf }) {
  const { isAdmin } = useAuth();
  const { editOn, updateWidget } = useMainStore();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const text = (conf.settings.text as string) ?? '';
  useEditEvent(conf.id, () => { setDraft(text); setOpen(true); });   // 편집모드 우클릭 → 설정 (v1.9)
  return (
    <div className="panel widget" style={{ cursor: isAdmin ? 'var(--cur-pointer,pointer)' : undefined }}
      onClick={e => { if ((e.target as HTMLElement).closest('.modal-ov')) return; if (isAdmin && !editOn) { setDraft(text); setOpen(true); } }}>
      <h4>MEMO {isAdmin && <span className="more">관리 ›</span>}</h4>
      <p style={{ fontSize: 12, lineHeight: 1.7, color: '#3a3f47', whiteSpace: 'pre-line' }}>{text || '메모가 비어 있습니다'}</p>

      <Modal open={open} onClose={() => setOpen(false)} title="메모 관리" desc="메인 메모 위젯 내용 — 관리자 전용"
        actions={<>
          <button className="btn btn-ghost" onClick={() => setOpen(false)}>CANCEL</button>
          <button className="btn btn-dark" onClick={() => {
            updateWidget(conf.id, { settings: { ...conf.settings, text: draft } }, { persist: true }); setOpen(false);
          }}>SAVE</button>
        </>}>
        <KTextarea value={draft} onChange={e => setDraft(e.target.value)} />
      </Modal>
    </div>
  );
}

/* ---------- DIARY (최근 일기 — 실데이터, 4.14) ---------- */
export function DiaryWidget() {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const [posts] = useLocalList<DiaryPost>('ohome.diary.v1', DIARY_SEED);
  const [moods] = useLocalList<Mood>('ohome.moods.v1', MOOD_SEED);
  // 메뉴에서 비공개로 둔 다이어리는 위젯에도 안 나온다 (v2.0 사용자 발견 — 위젯으로 새던 것)
  const [menuSet] = useMenuSettings();
  const viewer = { loggedIn: !!user, isAdmin, id: user?.id };
  const canSee = canViewHref(menuSet, '/diary', viewer);
  // 비공개 일기는 위젯에 절대 노출되지 않음 — 관리자여도 (4.14)
  const latest = posts
    .filter(p => canViewHref(menuSet, sectionHref('diary', p.secId ?? MAIN_SEC), viewer))
    .filter(p => p.visibility === 'public' || (p.visibility === 'member' && !!user))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3);
  if (!canSee) return <LockedWidget title="DIARY" />;   // 메뉴가 비공개면 틀만 보이고 내용은 가린다
  return (
    <div className="panel widget" style={{ margin: 0 }}>
      <h4>DIARY <span className="more" onClick={() => router.push('/diary')}>더보기 ›</span></h4>
      {latest.map(p => {
        const m = moods.find(x => x.id === p.moodId);
        return (
          <div key={p.id} className="diary-mini" onClick={() => router.push(`/diary#${p.id}`)}>
            <div className="mood" style={{ background: moodTint(m?.color ?? '#888'), color: m?.color }}>{m?.icon ?? '·'}</div>
            <div className="t"><span className="tt">{p.title}</span> <small>{p.date.slice(5).replace('-', '.')}{m ? ` · ${m.name}` : ''}</small></div>
          </div>
        );
      })}
      {latest.length === 0 && <p className="hint">공개된 일기가 없습니다</p>}
    </div>
  );
}

/* ---------- LATEST (최신 그림 — 로드비 + 갤러리 통합 최신 3장, v1.9 사용자 피드백) ---------- */
export function LatestWidget() {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const [roads] = useLocalList<RoadItem>('ohome.road.v1', ROAD_SEED);
  const [backups] = useLocalList<BackupPost>('ohome.backup.v1', BACKUP_SEED);
  /* 메뉴에서 비공개로 둔 곳은 빼고 모은다 (v2.0 사용자 발견) — 로드비와 갤러리를 함께 보여 주는
     위젯이라 **소스별로** 따진다. 한쪽만 비공개면 나머지는 그대로 나온다. */
  const [menuSet] = useMenuSettings();
  const viewer = { loggedIn: !!user, isAdmin, id: user?.id };
  const seeRoad = canViewHref(menuSet, '/loadb', viewer);
  const seeGal = canViewHref(menuSet, '/gallery', viewer);
  const latest = [
    ...(seeRoad ? roads : []).filter(it => canViewHref(menuSet, sectionHref('roadview', it.secId ?? MAIN_SEC), viewer)).map(it => ({
      id: `r-${it.id}`, date: it.date, ref: it.imgId ?? it.imgUrl, ph: it.ph,
      href: '/loadb', tip: `로드비 · No.${String(it.no ?? 0).padStart(3, '0')}`,
    })),
    // 갤러리 — 전체공개 + 접기 없는 게시물의 대표(첫) 이미지
    ...(seeGal ? backups : [])
      .filter(p => canViewHref(menuSet, sectionHref('gallery', p.secId ?? MAIN_SEC), viewer))
      .filter(p => p.visibility === 'public' && !p.fold).map(p => ({
      id: `b-${p.id}`, date: p.date, ref: p.thumbId ?? p.images[0], ph: p.phList[0] ?? 'cool',
      href: `/gallery/${p.id}`, tip: `갤러리 · ${p.title}`,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  const phFallback = ['cool', 'warm', 'red'];
  if (!seeRoad && !seeGal) return <LockedWidget title="LATEST" />;   // 둘 다 비공개면 틀만 보이고 내용은 가린다
  return (
    <div className="panel widget" style={{ margin: 0 }}>
      <h4>LATEST <span className="more" onClick={() => router.push('/gallery')}>더보기 ›</span></h4>
      <div className="latest-grid">
        {[0, 1, 2].map(i => {
          const it = latest[i];
          return (
            <div key={it?.id ?? i} style={{ aspectRatio: '1', borderRadius: 9, overflow: 'hidden', position: 'relative', cursor: it ? 'var(--cur-pointer,pointer)' : undefined }}
              onClick={() => { if (it) router.push(it.href); }}>
              <BlobImg fileRef={it?.ref} ph={it?.ph || phFallback[i]} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- D-DAY (4.12 — 스케줄러 연동은 3차) ---------- */
interface DdayItem { title: string; date: string; plusOne?: boolean }
function ddayLabel(date: string, plusOne?: boolean): { label: string; passed: boolean; near: boolean } {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(date + 'T00:00:00');
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  // +1 Day: 시작일을 1일로 세는 기념일 카운트 (커플 기념일 등) — 당일 = D+1
  if (plusOne && diff <= 0) return { label: `D+${-diff + 1}`, passed: true, near: false };
  if (diff === 0) return { label: 'D-DAY', passed: false, near: true };
  return diff > 0
    ? { label: `D-${diff}`, passed: false, near: diff <= 7 }
    : { label: `D+${-diff}`, passed: true, near: false };
}

/* ---------- D-DAY 카운트 (이미지 타일형) ----------
   장식 이미지처럼 이미지 타일 위에 날짜(작게)와 D-000 글자를 얹는다. 리스트형 D-DAY 위젯과는 별개.
   날짜는 직접 입력하거나, 리스트형 D-DAY(달력에서 「D-day로 등록」한 항목 포함)의 한 항목에 연동한다. */
export function DdayCardWidget({ conf }: { conf: WidgetConf }) {
  const { state } = useMainStore();
  const { familyOf } = useFonts();
  const [open, setOpen] = useState(false);
  useEditEvent(conf.id, () => setOpen(true));
  const s = conf.settings as DdayCardSettings;
  const rounded = s.rounded ?? true;
  // 연동이면 리스트형의 그 항목 값을, 못 찾으면(지워짐) 직접 입력값을 쓴다
  const linked = s.src === 'link' ? ddayListItems(state.widgets).find(it => ddayKey(it) === s.linkKey) : undefined;
  const date = linked?.date ?? s.date;
  const plusOne = linked ? linked.plusOne : s.plusOne;
  const d = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? ddayLabel(date, plusOne) : null;
  const text: Record<DdayEl, string> = {
    cnt: d ? (s.pad ? d.label.replace(/(\d+)$/, m => m.padStart(3, '0')) : d.label) : 'D-000',
    txt: s.label ?? linked?.title ?? '',
    date: date && (s.showDate ?? true) ? date.replace(/^\d{2}(\d{2})-(\d{2})-(\d{2})$/, '$1$2$3') : '',   // 2025-05-25 → 250525
  };
  const shown = (['cnt', 'txt', 'date'] as DdayEl[]).filter(e => text[e]);
  const sh = s.shadow ? '0 1px 4px rgba(0,0,0,.55)' : undefined;
  const wph = conf.w && conf.h ? `${conf.w}/${conf.h}` : '200/60';
  const POS: DdayPos[] = ['c', 'tl', 'bl', 'tr', 'br'];
  return (
    <div className={`deco-wgt ${s.noBorder ? 'no-bd' : ''}`}
      style={{
        position: 'relative', overflow: 'hidden', width: '100%', height: '100%',
        aspectRatio: wph,   // 폰 세로 나열에서는 높이가 비어 있어도 정한 가로세로 비율을 지킨다
        borderRadius: rounded ? 'var(--radius)' : 0,
      }}>
      <div style={{ position: 'absolute', inset: 0 }}>
        <CroppedBlobImg fileRef={s.imgId} crop={s.crop} ph="" />
      </div>
      {!!s.dim && <div style={{ position: 'absolute', inset: 0, background: `rgba(0,0,0,${s.dim / 100})`, pointerEvents: 'none' }} />}
      {/* 위치(정중앙·네 모서리)마다 한 묶음 — 같은 위치에 겹쳐 둔 글자는 정한 순서대로 위에서 아래로 쌓인다 */}
      {POS.map(pos => {
        const els = ddayGroup(s, pos, shown);
        if (!els.length) return null;
        const left = pos === 'tl' || pos === 'bl', right = pos === 'tr' || pos === 'br';
        return (
          <div key={pos} style={{
            position: 'absolute', inset: 0, padding: '7px 12px', display: 'flex', flexDirection: 'column', pointerEvents: 'none', overflow: 'hidden',
            fontFamily: familyOf(s.fontId ?? 'serif'),
            justifyContent: pos === 'c' ? 'center' : pos === 'tl' || pos === 'tr' ? 'flex-start' : 'flex-end',
            alignItems: left ? 'flex-start' : right ? 'flex-end' : 'center',
            textAlign: left ? 'left' : right ? 'right' : 'center',
          }}>
            {els.map(el => (
              <span key={el} style={{
                fontSize: s[`${el}Size` as const] ?? DDAY_EL_SIZE[el], color: s[`${el}Color` as const] ?? '#ffffff',
                fontWeight: el === 'cnt' ? 700 : undefined, lineHeight: 1.2, textShadow: sh, whiteSpace: 'nowrap', maxWidth: '100%',
                overflow: 'hidden', textOverflow: 'ellipsis', letterSpacing: el === 'date' ? '.04em' : undefined,
              }}>{text[el]}</span>
            ))}
          </div>
        );
      })}
      <div onClick={e => e.stopPropagation()}>
        <Modal open={open} onClose={() => setOpen(false)} small title="D-DAY 카운트"
          desc="이미지 위에 카운트·내용·시작 날짜를 얹습니다 — 달력 디데이와 연동할 수 있어요">
          {open && <DdayCardEditor conf={conf} onClose={() => setOpen(false)} />}
        </Modal>
      </div>
    </div>
  );
}

export function DdayWidget({ conf }: { conf: WidgetConf }) {
  const { isAdmin } = useAuth();
  const { editOn } = useMainStore();
  const { familyOf } = useFonts();
  const [open, setOpen] = useState(false);
  const items = (conf.settings.items as DdayItem[]) ?? [];
  // 날짜 표시(D-2·D+3 등) 폰트·색 — 미지정이면 기존 세리프 기본값 그대로 (v2.0 사용자 요청)
  // 'serif'는 폰트 라이브러리의 실제(잠금) 폰트라 편집기의 기본 옵션과 값이 늘 일치한다
  const dFontId = (conf.settings.fontId as string | undefined) ?? 'serif';
  const dColor = conf.settings.color as string | undefined;
  useEditEvent(conf.id, () => setOpen(true));   // 편집모드 우클릭 → 설정 (v1.9)
  return (
    <div className="panel widget" style={{ cursor: isAdmin ? 'var(--cur-pointer,pointer)' : undefined }}
      onClick={e => { if ((e.target as HTMLElement).closest('.modal-ov')) return; if (isAdmin && !editOn) setOpen(true); }}>
      <h4>D-DAY {isAdmin && <span className="more">관리 ›</span>}</h4>
      {items.map(it => {
        const d = ddayLabel(it.date, it.plusOne);
        return (
          <div className="dday-row" key={it.title}>
            <span>{it.title}</span>
            <b className={d.near && !dColor ? 'd-red' : ''}
              style={{ fontFamily: familyOf(dFontId), color: dColor }}>{d.label}</b>
          </div>
        );
      })}
      {items.length === 0 && <p className="hint">등록된 D-day가 없습니다</p>}

      <Modal open={open} onClose={() => setOpen(false)} title="D-day 관리"
        desc="추가 · 수정 · 삭제 · ⠿ 드래그로 순서 조정 — 환경설정 「위젯」에서도 관리 가능"
        actions={<button className="btn btn-dark" onClick={() => setOpen(false)}>CLOSE</button>}>
        {open && <DdayEditor conf={conf} />}
      </Modal>
    </div>
  );
}

/* ---------- TO-DO — 관리자 클릭 시 관리 모달 (4.12 확정) ---------- */
export function TodoWidget({ conf }: { conf: WidgetConf }) {
  const { isAdmin } = useAuth();
  const { editOn, updateWidget } = useMainStore();
  const [open, setOpen] = useState(false);
  const items = (conf.settings.items as TodoSetItem[]) ?? [];
  useEditEvent(conf.id, () => setOpen(true));   // 편집모드 우클릭 → 설정 (v1.9)

  const setItems = (next: TodoSetItem[]) => {
    updateWidget(conf.id, { settings: { ...conf.settings, items: next } }, { persist: true });
  };

  return (
    <div className="panel widget" style={{ cursor: isAdmin ? 'var(--cur-pointer,pointer)' : undefined }}
      onClick={e => {
        if (!isAdmin || editOn) return;
        if ((e.target as HTMLElement).closest('.k-check') || (e.target as HTMLElement).closest('.modal-ov')) return;
        setOpen(true);
      }}>
      <h4>TO-DO {isAdmin && <span className="more">관리 ›</span>}</h4>
      {items.map((it, i) => (
        <label className={`todo-row k-check ${it.done ? 'done' : ''}`} key={`${it.text}-${i}`}
          style={!isAdmin ? { pointerEvents: 'none' } : undefined}>
          <input type="checkbox" checked={it.done}
            onChange={ev => setItems(items.map((x, j) => (j === i ? { ...x, done: ev.target.checked } : x)))} />
          <span className="box" /><span>{it.text}</span>
        </label>
      ))}
      {items.length === 0 && <p className="hint">할 일이 없습니다</p>}

      <Modal open={open} onClose={() => setOpen(false)} title="투두 관리"
        desc="추가 · 체크 · 삭제 · ⠿ 드래그로 순서 조정 — 환경설정 「위젯」에서도 관리 가능">
        {open && <TodoEditor conf={conf} />}
        <div className="modal-actions">
          <button className="btn btn-dark" onClick={() => setOpen(false)}>CLOSE</button>
        </div>
      </Modal>
    </div>
  );
}

/* ---------- UPCOMING (다가오는 일정 — 스케줄러 실데이터, 4.12) ---------- */
export function UpcomingWidget() {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const { st } = useSched();   // 인자 없이 = 모든 스케줄러 (v2.0 — 어느 것이든 다가오는 일정은 다가온다)
  /* 메뉴에서 비공개로 둔 스케줄러는 위젯에도 안 나온다 (v2.0).
     스케줄러를 여러 개 만들 수 있으므로 **일정마다 그 스케줄러 기준**으로 따지고,
     볼 수 있는 스케줄러가 하나도 없을 때만 위젯을 통째로 감춘다. */
  const [menuSet] = useMenuSettings();
  const { list } = useSections();
  const viewer = { loggedIn: !!user, isAdmin, id: user?.id };
  const seeSec = (secId?: string) => canViewHref(menuSet, sectionHref('sched', secId ?? MAIN_SEC), viewer);
  const canSee = list('sched').some(s => seeSec(s.id));
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  // 오늘 포함 이후 일정 — 매년 반복은 올해 날짜로 환산해 가장 가까운 3개
  const upcoming = st.events
    .filter(e => seeSec(e.secId))
    .filter(e => isAdmin || e.visibility === 'public' || (e.visibility === 'member' && !!user))
    .map(e => ({ e, d: nextOccurrence(e, todayStr) }))   // 매년·매주 반복은 다음에 오는 날로 (v2.1)
    .filter((x): x is { e: SchedEvent; d: string } => x.d !== null)
    .sort((a, b) => a.d.localeCompare(b.d))
    .slice(0, 3);
  if (!canSee) return <LockedWidget title="UPCOMING" />;   // 메뉴가 비공개면 틀만 보이고 내용은 가린다
  return (
    <div className="panel widget" style={{ cursor: 'var(--cur-pointer,pointer)' }} onClick={() => router.push('/cal')}>
      <h4>UPCOMING <span className="more">더보기 ›</span></h4>
      {upcoming.map(({ e, d }) => (
        <div key={e.id} className="dday-row">
          <span>{d.slice(5).replace('-', '.')} · {e.title}</span>
          <b style={{ fontSize: 11, color: eventColor(e, st.cats) }}>●</b>
        </div>
      ))}
      {upcoming.length === 0 && <p className="hint">다가오는 일정이 없습니다</p>}
    </div>
  );
}

/* ---------- 자유 텍스트 (v1.9 개편 — 사용자 확정) ----------
   패널 없이 문구만 — 폰트·크기·색·정렬을 지정해 장식처럼 아무 곳에나 배치(위젯 드래그·크기 공통).
   편집은 편집모드에서만 — 우클릭 「설정」 (v1.9 사용자 확정: 평상시 클릭 편집 제거). */
export function FreeTextWidget({ conf }: { conf: WidgetConf }) {
  const { isAdmin } = useAuth();
  const { updateWidget } = useMainStore();
  const { fonts, familyOf } = useFonts();
  const [open, setOpen] = useState(false);
  const s = conf.settings as { text?: string; fontId?: string; size?: number; color?: string; align?: 'left' | 'center' | 'right'; bold?: boolean };
  const [draft, setDraft] = useState(s);
  useEditEvent(conf.id, () => { setDraft({ ...s }); setOpen(true); });
  return (
    <div>
      <p style={{
        fontFamily: familyOf(s.fontId) ?? 'var(--sans)',
        fontSize: s.size ?? 15, color: s.color ?? 'var(--page-desc)',
        textAlign: s.align ?? 'left', fontWeight: s.bold ? 700 : 400,
        lineHeight: 1.7, whiteSpace: 'pre-line', margin: 0, wordBreak: 'keep-all',
      }}>
        {s.text || (isAdmin ? '자유 텍스트 — 편집모드에서 우클릭 → 설정' : '')}
      </p>
      <Modal open={open} onClose={() => setOpen(false)} title="자유 텍스트"
        desc="패널 없이 문구만 표시 — 폰트·크기·색·정렬 지정, 배치는 편집모드에서 드래그"
        actions={<>
          <button className="btn btn-ghost" onClick={() => setOpen(false)}>CANCEL</button>
          <button className="btn btn-dark" onClick={() => {
            updateWidget(conf.id, { settings: { ...conf.settings, ...draft } }, { persist: true }); setOpen(false);
          }}>SAVE</button>
        </>}>
        <div style={{ display: 'grid', gap: 10 }}>
          <KTextarea value={draft.text ?? ''} onChange={e => setDraft(d => ({ ...d, text: e.target.value }))} />
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <KSelect minWidth={170} value={draft.fontId ?? 'default'}
              onChange={v => setDraft(d => ({ ...d, fontId: v }))}
              options={fonts.map(f => ({ value: f.id, label: <span style={{ fontFamily: familyOf(f.id) }}>{f.name}</span> }))} />
            <span className="cp-lb">크기</span>
            <KStep value={draft.size ?? 15} min={10} max={64} step={1} suffix="px"
              onChange={v => setDraft(d => ({ ...d, size: v }))} />
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="cp-lb">글씨색</span>
            <ColorField value={draft.color ?? '#5d636d'} onChange={hex => setDraft(d => ({ ...d, color: hex }))} />
            <div className="mini-seg">
              {(['left', 'center', 'right'] as const).map(a => (
                <button key={a} className={(draft.align ?? 'left') === a ? 'on' : ''}
                  onClick={() => setDraft(d => ({ ...d, align: a }))}>
                  {a === 'left' ? '왼쪽' : a === 'center' ? '가운데' : '오른쪽'}
                </button>
              ))}
            </div>
            <KCheck label="굵게" checked={!!draft.bold} onChange={v => setDraft(d => ({ ...d, bold: v }))} />
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ---------- 장식 이미지 — 패널 없이 이미지만 (장식용) ---------- */
/** 비율 유지(안 잘림) 렌더 — cover(크롭)와 선택제 (v1.9 사용자 요청)
 *  둥근 모서리는 위젯 박스가 아니라 **이미지 크기**에 맞춰 적용 (v1.9 사용자 피드백 — 여백까지 둥글면 티가 안 남) */
function ContainImg({ fileRef, rounded, onActivate }: {
  fileRef: string; rounded: boolean; onActivate?: () => void;
}) {
  const url = useBlobUrl(fileRef);
  const imgRef = useRef<HTMLImageElement>(null);
  // 투명 픽셀 판독용 캔버스 — 이미지마다 한 번만 그린다
  const cacheRef = useRef<{ url: string; c: HTMLCanvasElement } | null>(null);
  if (!url) return null;
  /* 클릭이 실제 그림 위인지 (v2.0 사용자 요청 — 「투명 영역은 클릭 영역이 아니게」).
     장식 이미지는 배경이 투명한 PNG가 많다 — 빈 데를 눌러도 링크로 가면 이상하다.
     픽셀의 투명도를 읽어 거의 투명하면 클릭으로 치지 않는다. 외부 주소 이미지처럼
     판독이 막히면(캔버스 보안) 이미지 사각형 기준으로만 제한한다. */
  const hitTest = (e: React.MouseEvent): boolean => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth) return true;
    const r = img.getBoundingClientRect();
    const x = Math.floor((e.clientX - r.left) / r.width * img.naturalWidth);
    const y = Math.floor((e.clientY - r.top) / r.height * img.naturalHeight);
    try {
      if (!cacheRef.current || cacheRef.current.url !== url) {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        c.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0);
        cacheRef.current = { url, c };
      }
      return cacheRef.current.c.getContext('2d')!.getImageData(x, y, 1, 1).data[3] > 8;
    } catch { return true; }
  };
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={imgRef} src={url} alt="" draggable={false}
        onClick={e => { if (onActivate && hitTest(e)) onActivate(); }}
        style={{
          maxWidth: '100%', maxHeight: '100%', width: 'auto', height: 'auto', display: 'block',
          borderRadius: rounded ? 'var(--radius)' : 0,
          cursor: onActivate ? 'var(--cur-pointer,pointer)' : undefined,
        }} />
    </div>
  );
}

export function DecoWidget({ conf }: { conf: WidgetConf }) {
  const { isAdmin } = useAuth();
  const { editOn } = useMainStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rounded = (conf.settings.rounded as boolean) ?? true;
  const fit = (conf.settings.fit as 'cover' | 'contain') ?? 'cover';   // 꽉 채움(잘림) / 비율 유지 (v1.9)
  // 여러 장 슬라이드 (v2.0) — 한 장만 넣던 옛 저장분도 같은 목록으로 읽힌다
  const slides = decoSlides(conf.settings);
  const sec = (conf.settings.interval as number) ?? 5;
  const [idx, setIdx] = useState(0);
  const cur = slides[Math.min(idx, slides.length - 1)];
  // 자동 넘김 — 편집 중이거나 설정 모달이 열려 있으면 멈춘다 (위치를 맞추는 중이라)
  useEffect(() => {
    if (slides.length < 2 || editOn || open) return;
    const t = setInterval(() => setIdx(i => (i + 1) % slides.length), Math.max(1, sec) * 1000);
    return () => clearInterval(t);
  }, [slides.length, sec, editOn, open]);
  useEffect(() => { if (idx >= slides.length) setIdx(0); }, [slides.length, idx]);
  useEditEvent(conf.id, () => setOpen(true));   // 편집은 편집모드 우클릭 「설정」 전용 (v1.9 사용자 확정)
  // 링크 이동 (v1.9 — 이미지+링크를 위젯 테두리 없이) — 링크는 장면마다 따로 (v2.0)
  const onBody = () => {
    if (editOn) return;
    if (cur?.link) {
      const l = normalizeInternalLink(cur.link);
      if (/^https?:\/\//.test(l)) window.open(l, '_blank', 'noopener,noreferrer');
      else router.push(l);
    }
  };
  // 직접 정한 크기 (v2.0 사용자 요청) — 비우면 지금까지처럼 자리(그리드 칸)를 따라간다
  const wPx = conf.settings.wPx as number | undefined;
  const hPx = conf.settings.hPx as number | undefined;
  const canGo = !editOn && !!cur?.link;
  return (
    <div className={`deco-wgt ${conf.settings.noBorder ? 'no-bd' : ''}`}
      style={{
        position: 'relative', overflow: 'hidden',
        width: wPx ? `${wPx}px` : '100%', maxWidth: '100%',
        height: hPx ? `${hPx}px` : '100%', minHeight: hPx || conf.h ? undefined : 80,   // 칸 크기를 정했으면(얇은 띠 포함) 그 높이 그대로
        margin: wPx ? '0 auto' : undefined,
        aspectRatio: conf.h == null && !hPx ? '1/1' : undefined, // 크기 동결 전 기본 정사각
        borderRadius: rounded ? 'var(--radius)' : 0,
      }}>
      {/* 클릭은 이미지 위에서만 (v2.0 사용자 요청) — 예전에는 위젯 칸 전체가 눌렸다.
          꽉 채움은 이미지가 칸을 채우므로 그대로 칸 전체, 비율 유지는 그림 픽셀 기준(투명 제외) */}
      {cur
        ? (fit === 'contain'
          ? <ContainImg key={cur.id} fileRef={cur.imgId} rounded={rounded} onActivate={canGo ? onBody : undefined} />
          : (
            <div style={{ position: 'absolute', inset: 0, cursor: canGo ? 'var(--cur-pointer,pointer)' : undefined }}
              onClick={canGo ? onBody : undefined}>
              <CroppedBlobImg key={cur.id} fileRef={cur.imgId} crop={cur.crop} ph="" />
            </div>
          ))
        : (
          <div className="ph" style={{ position: 'absolute', inset: 0 }}>
            <span style={{ fontSize: 10 }}>{isAdmin ? 'DECO — 편집모드에서 우클릭 → 설정' : 'DECO'}</span>
          </div>
        )}
      {/* 여러 장일 때만 지금 몇 번째인지 표시 — 눌러서 바로 넘길 수도 있다 (v2.0) */}
      {slides.length > 1 && !editOn && (
        <div className="deco-dots" onClick={e => e.stopPropagation()}>
          {slides.map((sl, i) => (
            <i key={sl.id} className={i === idx ? 'on' : ''} onClick={() => setIdx(i)} />
          ))}
        </div>
      )}
      <div onClick={e => e.stopPropagation()}>
        <Modal open={open} onClose={() => setOpen(false)} small title="장식 이미지"
          desc="여러 장을 넣으면 순서대로 넘어갑니다 — 위치 크롭은 현재 위젯 비율 기준, 원본은 잘리지 않음">
          {open && <DecoEditor conf={conf} onClose={() => setOpen(false)} />}
        </Modal>
      </div>
    </div>
  );
}

/* ---------- 스티커 메모 미니보드 (4.6) — 읽기 전용 축소 보드, 클릭 시 /memo ---------- */
export function MemoBoardWidget() {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const [memos] = useLocalList<StickyMemo>('ohome.memo.v1', MEMO_SEED);
  const [settings] = useMemoSettings();
  // 메뉴에서 비공개로 둔 메모장은 위젯에도 안 나온다 (v2.0)
  const [menuSet] = useMenuSettings();
  if (!canViewHref(menuSet, '/memo', { loggedIn: !!user, isAdmin, id: user?.id })) return <LockedWidget title="STICKY" style={{ display: 'flex', flexDirection: 'column' }} />;
  return (
    <div className="panel widget" style={{ display: 'flex', flexDirection: 'column' }}>
      <h4>STICKY</h4>
      <div className="memo-mini" onClick={() => router.push('/memo')}>
        {memos.map(m => (
          <div key={m.id} className="postit"
            style={{
              left: `${m.x}%`, top: `${m.y}%`, zIndex: m.z,
              transform: `rotate(${m.rot}deg)`, background: m.color,
              width: Math.round(MEMO_SIZE_W[m.size] * 0.53),
            }}>
            {settings.showAuthor && <b>{m.author}</b>}
            {m.text}
          </div>
        ))}
      </div>
    </div>
  );
}


/* ---------- 배너 교환 (B 디자인) — 친구 홈 배너 줄 + 내 배너(누르면 코드 복사) ---------- */
function XBannerImg({ b, h }: { b: XBanner; h: number }) {
  const url = useBlobUrl(b.img || undefined);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={b.title} style={{ height: h }} draggable={false} /> : null;
}
export function BannersWidget({ conf }: { conf: WidgetConf }) {
  const { isAdmin } = useAuth();
  const { editOn } = useMainStore();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  useEditEvent(conf.id, () => setOpen(true));
  const items = ((conf.settings.items as XBanner[]) ?? []).filter(b => b.img);
  const own = (conf.settings.own as string) ?? '';
  const h = (conf.settings.h as number) ?? 40;
  const ownUrl = useBlobUrl(own || undefined);
  const copyOwn = async () => {
    if (!ownUrl) return;
    const code = `<a href="${location.origin}" target="_blank"><img src="${ownUrl}" alt="${document.title.replace(/"/g, '')}"></a>`;
    try { await navigator.clipboard.writeText(code); toast('내 배너 코드를 복사했습니다'); }
    catch { toast('복사하지 못했습니다 — 브라우저가 막았어요'); }
  };
  return (
    <div className="panel widget">
      <h4>BANNER {isAdmin && <span className="more" onClick={() => { if (!editOn) setOpen(true); }}>관리 ›</span>}</h4>
      <div className="xbanners">
        {ownUrl && (
          <button type="button" className="xb own" data-tip="눌러서 내 배너 코드 복사" onClick={() => void copyOwn()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ownUrl} alt="내 배너" style={{ height: h }} draggable={false} />
          </button>
        )}
        {items.map(b => {
          const link = /^https?:\/\//.test(b.link) ? b.link : '';
          return link
            ? <a key={b.id} className="xb" href={link} target="_blank" rel="noopener noreferrer" data-tip={b.title || undefined}><XBannerImg b={b} h={h} /></a>
            : <span key={b.id} className="xb" data-tip={b.title || undefined}><XBannerImg b={b} h={h} /></span>;
        })}
        {!ownUrl && items.length === 0 && <p className="hint">등록된 배너가 없습니다</p>}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="배너 교환"
        desc="친구 홈 배너(이미지 + 주소) · ⠿ 드래그로 순서 — 환경설정 「위젯」에서도 관리 가능"
        actions={<button className="btn btn-dark" onClick={() => setOpen(false)}>CLOSE</button>}>
        {open && <BannersEditor conf={conf} />}
      </Modal>
    </div>
  );
}


/* ---------- 키캡 클리커 (티스토리 클리커 위젯 이식) ----------
   가로×세로(설정에서 고름, 최대 20칸) 키캡 이미지. 홈이 열려 있을 때 지정한 키를 누르면(또는 키캡을 누르면) 그 칸이 눌리고 소리가 난다.
   소리는 내장 클릭음(합성)이 기본, 설정에 주소를 넣으면 그 파일들 중 무작위. 음량은 이 브라우저에 기억. */
const CLK_VOL = 'ohome-clicker-vol';
let clkCtx: AudioContext | null = null;

/** 내장 클릭음 — 짧은 잡음 + 낮은 울림, 누를 때마다 음높이를 조금씩 달리한다 */
function synthClick(vol: number) {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    clkCtx = clkCtx ?? new AC();
    const ctx = clkCtx;
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.05);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800 + Math.random() * 1600; bp.Q.value = 0.9;
    const g = ctx.createGain(); g.gain.value = vol * 0.9;
    src.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start(t);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(190 + Math.random() * 60, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.06);
    const og = ctx.createGain(); og.gain.setValueAtTime(vol * 0.5, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(og); og.connect(ctx.destination); o.start(t); o.stop(t + 0.08);
  } catch { /* 소리를 못 내도 위젯은 그대로 */ }
}

function ClickerKeycap({ imgId, label, down, onPress }: { imgId?: string; label: string; down: boolean; onPress: () => void }) {
  const url = useBlobUrl(imgId);
  return (
    <div onPointerDown={onPress}
      style={{
        borderRadius: 10, overflow: 'hidden', minHeight: 0, userSelect: 'none', touchAction: 'manipulation',
        filter: down ? 'brightness(0.95)' : undefined, transform: down ? 'scaleY(0.95)' : undefined, transformOrigin: 'bottom',
        background: url ? undefined : 'rgba(0,0,0,.06)', display: 'grid', placeItems: 'center',
      }}>
      {url
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={url} alt="" draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
        : <span style={{ fontSize: 11, opacity: .45 }}>{label.toUpperCase()}</span>}
    </div>
  );
}

export function ClickerWidget({ conf }: { conf: WidgetConf }) {
  const { editOn } = useMainStore();
  const [open, setOpen] = useState(false);
  const slots = clickerSlots(conf.settings);
  const { cols } = clickerGrid(conf.settings);
  const title = (conf.settings.title as string | undefined) ?? 'CLICKER.exe';
  const tabColor = (conf.settings.tabColor as string | undefined) ?? '#525252';
  const tabText = (conf.settings.tabText as string | undefined) ?? '#ffffff';
  const bg = (conf.settings.bg as string | undefined) ?? 'var(--wg-bg)';   // 안 정하면 다른 위젯과 같은 배경
  const sounds = ((conf.settings.sounds as string | undefined) ?? '').split('\n').map(s => s.trim()).filter(s => /^https?:\/\//.test(s));
  const [vol, setVol] = useState(0.5);
  const [down, setDown] = useState<boolean[]>(() => Array(CLICKER_MAX).fill(false));
  const [hint, setHint] = useState(true);
  const timers = useRef<(ReturnType<typeof setTimeout> | null)[]>([]);
  const lastSnd = useRef(-1);
  useEditEvent(conf.id, () => setOpen(true));
  useEffect(() => {
    try { const v = localStorage.getItem(CLK_VOL); if (v != null) setVol(Math.min(1, Math.max(0, parseFloat(v)))); } catch { /* 무시 */ }
    try { if (sessionStorage.getItem('ohome-clicker-hint') === '1') setHint(false); } catch { /* 무시 */ }
  }, []);

  const press = (i: number) => {
    setDown(d => d.map((x, j) => (j === i ? true : x)));
    const old = timers.current[i];
    if (old) clearTimeout(old);
    timers.current[i] = setTimeout(() => setDown(d => d.map((x, j) => (j === i ? false : x))), 100);
    if (hint) { setHint(false); try { sessionStorage.setItem('ohome-clicker-hint', '1'); } catch { /* 무시 */ } }
    if (sounds.length) {
      // 직전과 같은 소리는 피해서 무작위
      let k = 0;
      if (sounds.length > 1) do { k = Math.floor(Math.random() * sounds.length); } while (k === lastSnd.current);
      lastSnd.current = k;
      const a = new Audio(sounds[k]); a.volume = vol; void a.play().catch(() => { /* 재생 막힘 무시 */ });
    } else synthClick(vol);
  };
  // 키보드 — 최신 값을 ref로 들고 한 번만 등록
  const pressRef = useRef(press); pressRef.current = press;
  const keysRef = useRef(slots.map(s => s.key)); keysRef.current = slots.map(s => s.key);
  const lockRef = useRef(false); lockRef.current = editOn || open;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (lockRef.current || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"], .modal-ov')) return;
      const i = keysRef.current.indexOf(clickerKeyOf(e));
      if (i >= 0) {
        if (e.code.startsWith('Numpad')) e.preventDefault();   // NumLock이 꺼진 숫자 패드가 화면을 스크롤하지 않게
        pressRef.current(i);   // 꾹 눌러도(반복) 계속 눌린 느낌 + 소리
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const showInfo = conf.settings.showInfo !== false;
  const keysText = slots.map(s => clickerKeyLabel(s.key)).join(' ');
  return (
    <div style={{
      position: 'relative', width: '100%', height: '100%', minHeight: 110, display: 'flex', flexDirection: 'column',
      // 다른 위젯과 같은 모서리(--radius)·테두리(디자인 탭 「위젯 > 테두리」, 설정에서 이 위젯만 끌 수 있음) · 그림자 없음
      background: bg, color: 'var(--wg-fg)', borderRadius: 'var(--radius)', overflow: 'hidden',
      border: conf.settings.noBorder ? 'none' : 'var(--wg-bd-w) solid var(--wg-bd)',
    }}>
      {/* 상단 탭 — 이름 · 음량 */}
      <div style={{ height: 22, flex: '0 0 22px', display: 'flex', alignItems: 'center', background: tabColor, color: tabText, fontSize: 12 }}>
        <span style={{ marginLeft: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{title}</span>
        <input type="range" min={0} max={1} step={0.01} value={vol} aria-label="음량"
          onChange={e => { const v = parseFloat(e.target.value); setVol(v); try { localStorage.setItem(CLK_VOL, String(v)); } catch { /* 무시 */ } }}
          style={{ width: 52, height: 4, margin: '0 10px', accentColor: tabText, cursor: 'var(--cur-pointer,pointer)' }} />
      </div>
      <div style={{
        flex: 1, minHeight: 0, padding: '10px 12px 6px', display: 'grid', gap: 4,
        gridTemplateColumns: `repeat(${cols}, 1fr)`, gridAutoRows: '1fr',
      }}>
        {slots.map((s, i) => (
          <ClickerKeycap key={i} imgId={s.imgId} label={s.key} down={down[i]} onPress={() => { if (!editOn) press(i); }} />
        ))}
      </div>
      {showInfo && (
        <div style={{ flex: '0 0 auto', textAlign: 'center', fontSize: 10.5, padding: '0 8px 7px', opacity: hint ? .6 : 0, transition: 'opacity .3s', pointerEvents: 'none' }}>
          &apos; {keysText} &apos; 키를 눌러주세요!
        </div>
      )}
      <div onClick={e => e.stopPropagation()}>
        <Modal open={open} onClose={() => setOpen(false)} title="키캡 클리커" desc="키캡 칸 수·이미지와 키·색·소리 설정">
          {open && <ClickerEditor conf={conf} onClose={() => setOpen(false)} />}
        </Modal>
      </div>
    </div>
  );
}

/* ---------- 타입 → 렌더러 ---------- */
export function renderWidget(conf: WidgetConf) {
  // 없어진 종류(커미션 신청자 등)가 옛 배치에 남아 있으면 그리지 않는다 (v2.1 — 커미션 기능 삭제)
  if (!(conf.type in WIDGET_META)) return null;
  switch (conf.type) {
    case 'banner': return <BannerWidget conf={conf} />;
    case 'menu': return <MenuListWidget />;
    case 'memo': return <MemoWidget conf={conf} />;
    case 'diary': return <DiaryWidget />;
    case 'latest': return <LatestWidget />;
    case 'dday': return <DdayWidget conf={conf} />;
    case 'todo': return <TodoWidget conf={conf} />;
    case 'upcoming': return <UpcomingWidget />;
    case 'freetext': return <FreeTextWidget conf={conf} />;
    case 'deco': return <DecoWidget conf={conf} />;
    case 'ddaycard': return <DdayCardWidget conf={conf} />;
    case 'memoboard': return <MemoBoardWidget />;
    case 'banners': return <BannersWidget conf={conf} />;
    case 'clicker': return <ClickerWidget conf={conf} />;
    default: return <div className="panel widget"><h4>{WIDGET_META[conf.type]?.title ?? conf.type}</h4></div>;
  }
}
