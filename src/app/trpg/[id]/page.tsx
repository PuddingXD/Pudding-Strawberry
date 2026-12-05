'use client';
// RP LOG 상세 (옛 TRPG 로그, 4.3) — HTML이면 원본 스타일 그대로 격리 렌더(iframe 샌드박스, 스크립트 실행 안 됨),
// 일반 텍스트면 로그용 기본 서식으로 표시
import { NavLink } from '@/components/ui/NavLink';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PrevNext, pickByList, pickNeighbors, keyedById } from '@/components/ui/PrevNext';
import { nowIso } from '@/lib/order';
import { useParams, useRouter } from 'next/navigation';
import { useHrefBlock } from '@/components/shell/MenuGuard';
import { sectionHref, MAIN_SEC, secStamp, useSectionTitle } from '@/lib/sectionStore';
import { useAuth } from '@/lib/auth';
import { useLocalList, newId, useOneDoc } from '@/lib/postStore';
import { TrpgLog, TRPG_SEED, TrpgLogBody, bodyVisibility, showAsHtml, decodeLogText, logNo, saveLogBody, logPath } from '@/lib/galleryStore';
import { isValidSlug, slugify } from '@/lib/link';
import { Relation, REL_SEED, Character, CHAR_SEED, charGrant } from '@/lib/charStore';
import { applyLogSides, rpSpeakers, rpLogHtml, type RpLogSrc } from '@/lib/rpLog';
import type { RpMessage } from '@/lib/rpStore';
import { useMenuSettings } from '@/lib/menuStore';
import { useDeniedText } from '@/components/ui/PageText';
import { useMembers } from '@/lib/members';
import { canEditTrpg, trpgEditorIds, canAddTrpg } from '@/lib/trpgPerm';
import { WriteHere } from '@/components/shell/Shortcuts';
import { logViewChars, renderLogSrc } from '@/lib/rpLogSrc';
import { Modal, ConfirmModal } from '@/components/ui/Modal';
import { TagInput } from '@/components/ui/TagInput';
import { getBlob, putBlob, useBlobUrl, isVideoRef } from '@/lib/blobStore';
import { PageTitle, EditableDesc } from '@/components/ui/PageText';
import { KInput, KSelect, KDate, KTextarea, KCheck } from '@/components/ui/Kit';
import { ColorField } from '@/components/ui/ColorField';
import { CropEditor, CropImg, CropValue } from '@/components/ui/CropEditor';
import { useToast } from '@/components/ui/Toast';

/** 발화 수정 창에서 「지문(서술)」을 고르는 값 */
const DESC_KEY = '__desc';

/** 로그 렌더 프레임 — 대형 문서도 안정적으로 로드되도록 srcdoc 대신 Blob URL 사용 */
function LogFrame({ frameRef, html, title, onFrameLoad }: {
  frameRef: React.RefObject<HTMLIFrameElement | null>; html: string; title: string;
  onFrameLoad: () => void;
}) {
  // charset을 MIME에 명시 (v2.0) — 로그 파일의 <meta charset>은 주입 스크립트에 밀려 브라우저가
  // 인코딩을 찾아보는 앞부분 1024바이트 밖으로 나갈 수 있다. 그러면 브라우저에 따라 본문이 깨진다
  const url = useMemo(() => URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })), [html]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <iframe
      key={url}   /* 주소가 바뀌면 iframe을 새로 만든다 — src만 바꾸면 안쪽 이동 기록이 뒤로가기에 쌓여, 폐기된 옛 Blob 주소로 돌아가 "파일을 찾을 수 없어요"가 뜬다 */
      ref={frameRef}
      className="log-frame"
      sandbox="allow-scripts"
      src={url}
      title={title}
      onLoad={onFrameLoad}
    />
  );
}

function TrpgDetailInner() {
  const { id: key } = useParams<{ id: string }>();   // id 또는 페이지 주소 별명 (커플홈 — 캐릭터·자관과 같게)
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const [logs, setLogs, loaded] = useLocalList<TrpgLog>('ohome.trpg.v1', TRPG_SEED);
  // 본문은 목록과 분리 저장 (v2.0 — 나만보기 로그도 목록엔 뜨게 하려고 목록 문서의 질의 조건이
  // listHidden으로 느슨해졌는데, 본문까지 같이 있으면 그 질의로 본문도 함께 새어 나간다).
  // 이 목록에 없는 id는 "권한이 없어 애초에 안 받아졌다"는 뜻 — 서버가 알아서 걸러 준다
  const [rels] = useLocalList<Relation>('ohome.rels.v1', REL_SEED);
  const [allChars] = useLocalList<Character>('ohome.chars.v1', CHAR_SEED);
  // 수정 권한 (커플홈 사용자 요청 — "수정 권한은 멤버에게도"): 관리자 · 등록한 본인 · 등록 권한이 있는 회원(editorIds, trpgPerm.ts)
  const [menuSet] = useMenuSettings();
  const members = useMembers();
  // 태그 자동완성 후보 — 모든 로그의 태그, 많이 쓰인 순 (커플홈)
  const allTags = useMemo(() => {
    const m: Record<string, number> = {};
    logs.forEach(x => (x.tags ?? []).forEach(t => { m[t] = (m[t] ?? 0) + 1; }));
    return Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  }, [logs]);
  const [delAsk, setDelAsk] = useState(false);
  const [bodyText, setBodyText] = useState<string | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const gotHeightRef = useRef(false);   // 안쪽에서 높이 보고가 왔는지 (안 오면 기본 높이로 되돌린다)

  // 별명을 방금 바꾸면 주소(옛 별명)로는 잠깐 못 찾는다 — 직전에 찾았던 id를 기억해 두고 그걸로 이어 받는다
  // (안 그러면 아래 「없음 → 홈」 효과가 새 주소로 옮기기 전에 먼저 튕겨 낸다)
  const lastIdRef = useRef<string | null>(null);
  const found = logs.find(x => x.id === key || (x.slug ?? '') === key);
  const l = found ?? (lastIdRef.current ? logs.find(x => x.id === lastIdRef.current) : undefined);
  useEffect(() => { if (found) lastIdRef.current = found.id; }, [found]);
  const id = l?.id ?? key;   // 아래는 전부 진짜 id로 (본문 문서·저장·비밀번호 열람 기억)
  // 본문은 **이 로그 한 건만** 읽고 쓴다 (커플홈 사용자 제보 — 전체 본문을 받느라 느렸다). 권한이 없으면 애초에 안 온다 (undefined)
  const [bd, saveBody, removeBody] = useOneDoc<TrpgLogBody>('ohome.trpgbody.v1', l ? l.id : undefined);
  const topUrl = useBlobUrl(bd?.topMediaId);   // 본문 맨 위 이미지·영상 (v2.1 사용자 요청)
  /* 이 글이 속한 곳이 비공개면 주소로 들어와도 열리지 않게 (v2.0 사용자 요청).
     글 주소에는 섹션이 없어 MenuGuard가 못 막는다 — 글을 읽어 소속을 알아낸 여기서 판정한다.
     **다른 early return보다 먼저 불러야 한다**(훅이므로 렌더마다 개수가 같아야 한다) */
  const blocked = useHrefBlock(l && sectionHref('trpg', l.secId ?? MAIN_SEC));
  // 큰 글씨 — 추가 섹션이면 그 이름, 눌렀을 때도 그 목록으로 (v2.0 사용자 제보)
  const tt = useSectionTitle('trpg', l?.secId, 'TRPG LOG');

  // 접근권한 (4.3) — 관리자 / 공개범위 충족 / 비밀번호 입력자 /
  // 연동 자관의 상대방(멤버 캐릭터에 권한이 부여된 회원)은 무조건 열람 (3차 회원-캐릭터 연결, v1.9)
  const logRel = rels.find(r => r.id === l?.relId);
  const isRelPartner = !!user && !!logRel && logRel.members.some(m => {
    const ch = allChars.find(c => c.id === m.charId);
    return ch ? !!charGrant(ch, user.id) : false;
  });
  const baseAllowed = !!l && (isAdmin || isRelPartner
    || l.visibility === 'public' || (l.visibility === 'member' && !!user)
    || (!!user && l.authorId === user.id));   // 내가 등록한 로그 (커플홈 — 회원도 등록한다)

  // 비밀번호 열람 (4.3) — 세션 동안 유지
  const [unlocked, setUnlocked] = useState(false);
  const [pwTry, setPwTry] = useState('');
  useEffect(() => {
    try { if (sessionStorage.getItem(`trpg-unlock:${id}`) === '1') setUnlocked(true); } catch { /* 무시 */ }
  }, [id]);

  // 이 로그를 볼 수 없으면(없거나, 권한도 비밀번호도 없으면) 홈으로 — 예전엔 이 자리에 "열람 권한이
  // 없습니다" 문구만 남아 있었는데, 로그아웃 등으로 권한을 잃은 직후엔 계속 그 화면에 머무를 이유가
  // 없다는 사용자 요청으로 홈으로 보낸다 (v2.0)
  const deniedText = useDeniedText();
  const leavingRef = useRef(false);   // 삭제해서 떠나는 중 — 「없는 로그 → 홈」으로 튕기지 않고 목록으로 가게 (커플홈)
  useEffect(() => {
    if (!loaded) return;
    if (!l) { if (!leavingRef.current) router.replace('/'); return; }
    // 권한이 없을 때는 홈으로 보내지 않고 안내 문구를 띄운다 (아래 렌더)
  }, [loaded, l, router]);
  const tryUnlock = () => {
    if (l?.password && pwTry === l.password) {
      setUnlocked(true);
      try { sessionStorage.setItem(`trpg-unlock:${id}`, '1'); } catch { /* 무시 */ }
    } else {
      toast('비밀번호가 올바르지 않습니다');
    }
  };

  // 로그 정보 수정 — 메타 + 본문 교체(파일/직접 입력) + 썸네일 교체(이미지 크롭/단색·그라데이션)
  const [eOpen, setEOpen] = useState(false);
  const [e, setE] = useState({
    noText: '', slug: '', tags: [] as string[], title: '', catchphrase: '', writer: '', withText: '',
    relId: 'none', auId: 'base', date: '', visibility: 'public' as TrpgLog['visibility'], password: '',
    listHidden: false,   // 목록 표시 여부 (v2.0 — 접근권한과 별개)
  });
  // 본문 교체
  const [bodyMode, setBodyMode] = useState<'keep' | 'file' | 'text'>('keep');
  // 본문 표시 방식 (v2.0) — 자동 판별이 직접 쓴 글을 HTML로 오판하는 경우가 있어 직접 고를 수 있게
  const [bodyDisp, setBodyDisp] = useState<'auto' | 'text' | 'html'>('auto');
  const [eFile, setEFile] = useState<File | null>(null);
  const [eTop, setETop] = useState<File | null>(null);       // 상단 이미지·영상 교체
  const [eTopDel, setETopDel] = useState(false);              // 상단 이미지·영상 빼기
  const eTopRef = useRef<HTMLInputElement>(null);
  const [eText, setEText] = useState('');
  const eFileRef = useRef<HTMLInputElement>(null);
  const eThumbRef = useRef<HTMLInputElement>(null);
  // 썸네일 교체
  const [thumbMode, setThumbMode] = useState<'keep' | 'image' | 'color'>('keep');
  const [eThumb, setEThumb] = useState<File | null>(null);
  const [eThumbUrl, setEThumbUrl] = useState('');
  const [eThumbCrop, setEThumbCrop] = useState<CropValue | undefined>(undefined);
  const curThumbUrl = useBlobUrl(l?.thumbId);   // 「현재 유지」로 위치만 조정할 때의 원본
  const [eCropOpen, setECropOpen] = useState(false);
  const [eColorMode, setEColorMode] = useState<'grad' | 'solid'>('grad');
  const [eC1, setEC1] = useState('#4c5a6e');
  const [eC2, setEC2] = useState('#242b36');
  // 모양 (원본 발화가 있는 역극 로그만) — EDIT에서 메신저/대본·HTML/텍스트·프로필 사진을 바꾸면 저장할 때 다시 그린다 (사용자 요청)
  const [eStyle, setEStyle] = useState<'script' | 'imsg'>('imsg');
  const [eFmt, setEFmt] = useState<'html' | 'text'>('html');
  const [eFaces, setEFaces] = useState(true);

  // 편집모드 (커플홈 사용자 요청 — "본문 편집을 따로 두지 말고 편집모드 버튼 … 개별 롤플을 편집 … 우클릭이나 호버로").
  // 원본 발화(src)가 있는 로그: 프레임 안에 심은 스크립트(아래 inject)가 발화 위 호버 도구(✎ ＋ ✕)와 우클릭 메뉴를 띄우고,
  // 고른 동작을 postMessage로 알려 오면 여기서 작은 수정 창을 열어 그 발화만 고친 뒤 같은 모양으로 다시 그린다
  // (널 오리진 샌드박스라 바깥은 프레임 문서를 직접 못 만진다). 원본이 없는 로그(파일·직접 작성)는 발화 단위가 없어 본문 글을 그대로 고치는 칸
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(false); editingRef.current = editing;
  // 화면에서 바로 고치기 (HTML 본문, 오탈자용) — 프레임 안을 글 쓰듯 고친다. false면 HTML 코드 칸
  const [codeMode, setCodeMode] = useState(false);
  // 코드 칸에서 화면 모드로 돌아올 때 아직 저장 전인 본문 — 저장하면 확정, CANCEL이면 버린다 (저장된 본문은 건드리지 않는다)
  const [draftBody, setDraftBody] = useState<string | null>(null);
  const freeIntentRef = useRef<'save' | 'toCode'>('save');
  const freeRef = useRef(false);
  const freeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [eBody, setEBody] = useState('');
  const [saving, setSaving] = useState(false);
  /** 발화 하나 수정·추가 창 — i는 원본 발화 번호(data-i), insert면 그 아래에 */
  const [msgEdit, setMsgEdit] = useState<{ mode: 'edit' | 'insert'; i: number; charId: string; text: string } | null>(null);
  const [msgDel, setMsgDel] = useState<number | null>(null);
  /** 편집 시작 — 발화 편집·본문 편집·로그 정보 수정이 한 화면에서 이루어진다 (사용자 요청: 편집/편집모드/EDIT 통합) */
  const toggleEdit = () => {
    if (editing) { cancelEdit(); return; }
    if (!l) return;
    setCodeMode(false); setDraftBody(null);
    if (!bd?.src) setEBody(bodyText ?? '');
    // 이 기능 전에 그린 본문에는 발화 번호(data-i)가 없다 — 켜는 김에 원본 발화로 한 번 다시 그려 저장 (같은 내용, 번호만 붙는다)
    else if (bd.src.fmt === 'html' && bodyText && !/ data-i="/.test(bodyText)) void commitSrc(bd.src);
    setE({
      noText: l.noText ?? '', slug: l.slug ?? '', tags: l.tags ?? [], title: l.title, catchphrase: l.catchphrase ?? '', writer: l.writer,
      withText: l.withText, relId: l.relId ?? 'none', auId: l.auId ?? 'base', date: l.date ?? '',
      visibility: l.visibility, password: l.password ?? '', listHidden: !!l.listHidden,
    });
    // 본문·썸네일 교체 상태 초기화 (기본: 현재 것 유지)
    setETop(null); setETopDel(false);
    setBodyMode('keep'); setEFile(null); setEText(bodyText ?? '');
    if (bd?.src) { setEStyle(bd.src.style); setEFmt(bd.src.fmt); setEFaces(bd.src.faces); }
    const bh = bd?.bodyHtml ?? l.bodyHtml;
    setBodyDisp(bh === undefined ? 'auto' : bh ? 'html' : 'text');
    // 「현재 유지」에서도 위치·확대를 조정할 수 있게 지금 크롭값에서 시작한다
    setThumbMode('keep'); setEThumb(null); setEThumbUrl(''); setEThumbCrop(l.thumbCrop);
    setEColorMode(l.thumbColor ? (l.thumbColor.c2 ? 'grad' : 'solid') : 'grad');
    if (l.thumbColor) { setEC1(l.thumbColor.c1); if (l.thumbColor.c2) setEC2(l.thumbColor.c2); }
    setEOpen(false);
    setEditing(true);
  };
  /** 편집 닫기 — 저장하지 않은 정보·본문 수정은 버린다 (발화 단위 수정은 고를 때마다 저장돼 있다) */
  const cancelEdit = () => {
    setEditing(false); setEOpen(false); setCodeMode(false); setDraftBody(null);
    setBodyMode('keep'); setEFile(null); setThumbMode('keep'); setEThumb(null); setEThumbUrl('');
  };
  /** 프레임에 편집모드 켜짐/꺼짐 알리기 — 토글할 때와 문서가 새로 뜰 때(onFrameLoad) */
  const sendEditMode = () => {
    try {
      frameRef.current?.contentWindow?.postMessage({ __logEditMode: editingRef.current && !!bd?.src }, '*');
      frameRef.current?.contentWindow?.postMessage({ __logFree: editingRef.current && freeRef.current }, '*');
    } catch { /* 무시 */ }
  };
  useEffect(() => { sendEditMode(); }, [editing, codeMode, bd?.src]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** 본문 문서 갈아 끼우기 (+ 목록 문서 일부) — 편집모드는 그대로 두고 본문만 다시 로드한다 */
  const saveBodyPatch = (patch: Partial<TrpgLogBody>, logPatch: Partial<TrpgLog>) => {
    if (!l) return;
    const editorIds = trpgEditorIds(menuSet, l.secId ?? MAIN_SEC, members, l.editorIds);
    const nextBody: TrpgLogBody = {
      id, ...bd, body: '', bodyId: undefined, ...patch,
      authorId: bd?.authorId ?? l.authorId, editorIds,
      visibility: bodyVisibility(l), ...secStamp(l.secId ?? MAIN_SEC),
    };
    // 본문 문서는 뒤에 붙인다 (기존 본문들의 자리가 밀려 재저장되지 않게 — saveEdit와 같은 이유)
    saveBody(nextBody);
    setLogs(logs.map(x => x.id === id ? { ...x, ...logPatch, editorIds } : x));
    setBodyText(null);   // 본문 다시 로드 — 프레임이 다시 뜨면 onFrameLoad가 편집모드를 다시 켠다
  };
  /** 원본 발화를 바꾼 뒤 저장 — 같은 모양으로 다시 그린다 */
  const commitSrc = async (nextSrc: RpLogSrc) => {
    if (!l || saving) return;
    if (!nextSrc.msgs.length) { toast('발화가 하나도 없습니다 — 한 줄은 남겨 주세요'); return; }
    setSaving(true);
    try {
      const r = await renderLogSrc(nextSrc, l.title, allChars, rels, l.relId, l.auId);
      const logPatch: Partial<TrpgLog> = {};
      // 「동행」 칸이 자동값(말한 캐릭터 이름)이었으면 바뀐 발화자에 맞춘다 — 직접 고쳐 둔 것은 그대로
      const prevAuto = bd?.src
        ? rpSpeakers(bd.src.msgs, logViewChars(allChars, rels, l.relId, l.auId).viewChars).map(c => c.name).join(' · ')
        : undefined;
      if (!l.withText || l.withText === prevAuto) logPatch.withText = r.withText;
      saveBodyPatch({ ...(await saveLogBody(r.bodyText)), bodyHtml: nextSrc.fmt === 'html', src: nextSrc }, logPatch);
      toast('저장했습니다');
    } finally {
      setSaving(false);
    }
  };
  /** 화면에서 직접 고친 HTML 저장 — 프레임에 현재 문서를 달라고 하고, 답이 오면(__logFreeHtml) 저장 */
  const requestFree = (intent: 'save' | 'toCode') => {
    if (saving) return;
    freeIntentRef.current = intent;
    setSaving(true);
    try { frameRef.current?.contentWindow?.postMessage({ __logFreeGet: true }, '*'); } catch { /* 아래 시간 초과로 처리 */ }
    if (freeTimerRef.current) clearTimeout(freeTimerRef.current);
    freeTimerRef.current = setTimeout(() => { setSaving(false); toast('본문을 가져오지 못했습니다 — 다시 시도해 주세요'); }, 5000);
  };
  const freeSaveRef = useRef<(h: string | null) => void>(() => {});
  freeSaveRef.current = async (h) => {
    if (freeTimerRef.current) { clearTimeout(freeTimerRef.current); freeTimerRef.current = null; }
    if (!l) return;
    const intent = freeIntentRef.current; freeIntentRef.current = 'save';
    if (typeof h !== 'string' || !h.trim()) { setSaving(false); toast('본문을 가져오지 못했습니다 — 다시 시도해 주세요'); return; }
    if (intent === 'toCode') { setEBody(h); setCodeMode(true); setSaving(false); return; }   // 화면에서 고친 내용을 HTML 코드로 넘긴다
    try { await saveEdit(h); } finally { setSaving(false); }
  };
  const blankMsg = (prev?: RpMessage): RpMessage =>
    ({ id: newId(), kind: 'desc', authorId: '', text: '', date: prev?.date ?? nowIso() });
  /** 수정·추가 창 SAVE */
  const saveMsgEdit = () => {
    const s = bd?.src, me = msgEdit;
    if (!s || !me) return;
    if (!me.text.trim()) { toast('내용을 입력해 주세요'); return; }
    const base = me.mode === 'edit' ? s.msgs[me.i] : blankMsg(s.msgs[me.i]);
    const next: RpMessage = me.charId === DESC_KEY
      ? { ...base, kind: 'desc', charId: undefined, text: me.text }
      : { ...base, kind: 'char', charId: me.charId, text: me.text };
    const msgs = [...s.msgs];
    if (me.mode === 'edit') msgs[me.i] = next; else msgs.splice(me.i + 1, 0, next);
    setMsgEdit(null);
    void commitSrc({ ...s, msgs });
  };
  /** 프레임 안에서 고른 동작(수정·아래에 추가·삭제) — onMsg는 한 번만 등록되므로 ref로 최신 함수를 본다 */
  const editActRef = useRef<(action: string, i: number) => void>(() => {});
  editActRef.current = (action, i) => {
    const s = bd?.src;
    if (!s || !editingRef.current) return;
    const m = s.msgs[i];
    if (!m) return;
    const charId = m.kind === 'char' ? (m.charId ?? '') : DESC_KEY;
    if (action === 'delete') setMsgDel(i);
    else if (action === 'insert') setMsgEdit({ mode: 'insert', i, charId, text: '' });
    else setMsgEdit({ mode: 'edit', i, charId, text: m.text });
  };

  /** 저장 — 로그 정보 + 본문을 한 번에. rawBody가 있으면(화면/코드에서 직접 고친 본문) 그 본문으로 교체 */
  const saveEdit = async (rawBody?: string) => {
    if (saving && rawBody === undefined) return;
    const bodyModeX = rawBody !== undefined ? 'text' : bodyMode;
    const textX = rawBody ?? eText;
    if (!e.title.trim()) { setEOpen(true); toast('시나리오 타이틀을 입력해 주세요'); setSaving(false); return; }
    // 페이지 주소 별명 (커플홈) — 캐릭터와 같은 규칙, 다른 로그의 id·별명과 겹치면 안 된다
    const slug = e.slug.trim();
    if (slug && slug !== (l?.slug ?? '')) {
      if (!isValidSlug(slug)) { setEOpen(true); toast('주소는 영문 소문자·숫자·하이픈만 쓸 수 있습니다'); setSaving(false); return; }
      if (logs.some(x => x.id !== id && (x.id === slug || x.slug === slug))) { setEOpen(true); toast('이미 사용 중인 주소입니다 — 다른 주소를 입력해 주세요'); setSaving(false); return; }
    }
    // 본문 교체 준비 — 본문은 목록과 분리 저장이라(v2.0) 이제 TrpgLogBody 조각으로 만든다
    let bodyPatch: Partial<TrpgLogBody> = {};
    const nextRelId = e.relId === 'none' ? undefined : e.relId;
    const nextAuId = e.relId !== 'none' && e.auId !== 'base' ? e.auId : undefined;
    setSaving(true);
    try {
    if (bodyModeX === 'keep' && bd?.src) {
      // 원본 발화가 있는 로그 — 모양이나 자관·AU가 바뀌었으면 그 설정으로 다시 그린다 (AU가 바뀌면 이름·사진도 그 AU 것)
      const s = bd.src;
      const changed = s.style !== eStyle || s.fmt !== eFmt || s.faces !== eFaces
        || (l?.relId ?? undefined) !== nextRelId || (l?.auId ?? undefined) !== nextAuId;
      if (changed) {
        const nextSrc = { ...s, style: eStyle, fmt: eFmt, faces: eFaces };
        const r = await renderLogSrc(nextSrc, e.title.trim(), allChars, rels, nextRelId, nextAuId);
        bodyPatch = { ...(await saveLogBody(r.bodyText)), bodyHtml: eFmt === 'html', src: nextSrc };
      }
    }
    if (bodyModeX === 'file' && eFile) {
      const text = await decodeLogText(eFile);
      bodyPatch = {
        ...(await saveLogBody(text)),
        originalFileId: await putBlob(eFile), originalName: eFile.name,
      };
    } else if (bodyModeX === 'text' && textX.trim()) {
      bodyPatch = await saveLogBody(textX);
    }
    // 상단 이미지·영상 — 새 파일이면 교체, 빼기면 비운다, 아니면 그대로
    const topPatch: Partial<TrpgLogBody> = eTop
      ? { topMediaId: await putBlob(eTop), topMediaName: eTop.name }
      : eTopDel ? { topMediaId: undefined, topMediaName: undefined } : {};
    // 썸네일 교체 준비
    let thumbPatch: Partial<TrpgLog> = {};
    if (thumbMode === 'image' && eThumb) {
      thumbPatch = { thumbId: await putBlob(eThumb), thumbCrop: eThumbCrop, thumbColor: undefined };
    } else if (thumbMode === 'keep' && l?.thumbId) {
      // 이미지는 그대로 두고 위치·확대만 바꾼 경우 (사용자 요청)
      thumbPatch = { thumbCrop: eThumbCrop };
    } else if (thumbMode === 'color') {
      thumbPatch = { thumbId: undefined, thumbCrop: undefined, thumbColor: { c1: eC1, c2: eColorMode === 'grad' ? eC2 : undefined } };
    }
    const nextLog: TrpgLog = {
      ...(l as TrpgLog),
      noText: e.noText.trim() || undefined,
      slug: slug || undefined,
      tags: e.tags.length ? e.tags : undefined,   // 태그 (커플홈)
      title: e.title.trim(), catchphrase: e.catchphrase.trim() || undefined,
      writer: e.writer.trim(), withText: e.withText.trim(),
      relId: e.relId === 'none' ? undefined : e.relId,
      auId: e.relId !== 'none' && e.auId !== 'base' ? e.auId : undefined,
      date: e.date || undefined,
      visibility: e.visibility, password: e.password.trim() || undefined,
      listHidden: e.listHidden,
      editorIds: trpgEditorIds(menuSet, l?.secId ?? MAIN_SEC, members, l?.editorIds),   // 등록 권한이 있는 회원 = 수정 가능 (저장할 때마다 최신으로)
      ...thumbPatch,
      // 예전엔 본문이 이 문서에 있었다 — 저장할 때마다 확실히 비워서(구버전 잔재 정리),
      // 나만보기 로그가 목록엔 뜨면서 본문까지 같이 새어 나가는 일이 없게 한다 (v2.0)
      body: undefined, bodyId: undefined, bodyHtml: undefined,
      originalFileId: undefined, originalName: undefined,
    };
    setLogs(logs.map(x => x.id === id ? nextLog : x));
    // 본문은 별도 문서에 upsert — 「현재 유지」면 기존 값(분리된 게 있으면 그것, 없으면 구버전 로그의
    // 내장 값)을 그대로 옮겨 담아, 한 번이라도 수정하면 자동으로 분리 저장 쪽으로 옮겨지게 한다
    const nextBody: TrpgLogBody = {
      id,
      body: bd?.body ?? l?.body ?? '',
      bodyId: bd?.bodyId ?? l?.bodyId,
      originalFileId: bd?.originalFileId ?? l?.originalFileId,
      originalName: bd?.originalName ?? l?.originalName,
      topMediaId: bd?.topMediaId, topMediaName: bd?.topMediaName,
      ...topPatch,
      bodyHtml: bodyDisp === 'auto' ? undefined : bodyDisp === 'html',
      // 원본 발화는 본문을 그대로 둘 때만 유지 — 파일·직접 입력으로 갈아 끼우면 더는 맞지 않는다
      src: bodyModeX === 'keep' ? bd?.src : undefined,
      authorId: bd?.authorId ?? l?.authorId,
      editorIds: nextLog.editorIds,
      ...bodyPatch,
      visibility: bodyVisibility(nextLog),
      ...secStamp(nextLog.secId ?? MAIN_SEC),   // 소속 (v2.0) — 본문 문서도 비공개 판정을 받게
    };
    // 새 본문 문서는 뒤에 붙인다 (v2.0 포크 제보) — 앞에 끼우면 기존 본문 전체의 자리가 밀려
    // 재저장 대상이 되고, 큰 본문이 쌓인 홈에서는 그 합이 쓰기 한도를 넘어 저장이 실패했다
    saveBody(nextBody);
    if (bodyModeX !== 'keep') setBodyText(null); // 본문 다시 로드
    // 별명을 바꿨으면 지금 주소(옛 별명)로는 더 못 찾으니 새 주소로 — id 주소에서 바꾼 경우에도 별명 주소를 보여 준다
    if ((nextLog.slug ?? '') !== (l?.slug ?? '')) router.replace(logPath(nextLog));
    cancelEdit();   // 저장하면 편집을 닫는다 (본문·정보 모두 반영됨)
    setEThumbCrop(undefined); setEText('');
    toast('저장되었습니다');
    } finally {
      setSaving(false);
    }
  };

  // 본문 로드 — 분리 저장된 본문(bd) 우선, 없으면 구버전 로그의 내장 본문(l.body/bodyId)로 fallback (v2.0)
  const [bodyFailed, setBodyFailed] = useState(false);   // 본문 파일을 읽지 못함 (아래 원본 파일 fallback)
  useEffect(() => {
    if (!l) return;
    const src = bd ?? l;   // bd가 없으면(아직 분리 전인 구버전 로그) l 자신에서 읽는다
    setBodyFailed(false);
    if (src.body) { setBodyText(src.body); return; }
    if (src.bodyId) {
      getBlob(src.bodyId)
        .then(async b => { if (b) setBodyText(await b.text()); else { setBodyText(''); setBodyFailed(true); } })
        .catch(() => { setBodyText(''); setBodyFailed(true); });
    } else setBodyText('');
  }, [l, bd]);

  // 샌드박스 안 높이 리포터 수신 → iframe 높이 자동 맞춤 (널 오리진이라 직접 측정 불가)
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      // 편집모드 — 프레임 안에서 고른 발화 동작 (커플홈)
      const ed = (e.data as { __logEdit?: { action?: unknown; i?: unknown } })?.__logEdit;
      if (ed && typeof ed.action === 'string' && typeof ed.i === 'number') { editActRef.current(ed.action, ed.i); return; }
      const fh = (e.data as { __logFreeHtml?: unknown })?.__logFreeHtml;
      if (fh !== undefined) { freeSaveRef.current(typeof fh === 'string' ? fh : null); return; }
      const h = (e.data as { __logH?: unknown })?.__logH;
      if (typeof h === 'number' && isFinite(h) && frameRef.current) {
        // scrollHeight는 최소한 뷰포트(=현재 iframe 높이)만큼 보고되므로 여기에 여백을
        // 더하면 "설정 → 커진 값 보고 → 재설정" 무한 성장 루프가 됨 — 보고값 그대로,
        // 그리고 현재 높이와 사실상 같으면(±2px) 재설정하지 않음
        const next = Math.min(5000000, Math.max(200, Math.round(h)));
        gotHeightRef.current = true;
        const cur = frameRef.current.getBoundingClientRect().height;
        if (Math.abs(next - cur) > 2) frameRef.current.style.height = `${next}px`;
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  /** 문서가 뜨는 순간 일단 낮게 줄인다 — 안쪽 높이 계산이 뷰포트(현재 iframe 높이)에 끌려
   *  커지는 것을 막기 위해서다. 곧 오는 보고값으로 내용 높이에 맞춘다.
   *  보고가 오지 않는 문서(스크립트가 없거나 막힌 경우)는 기본 높이로 되돌려 내부 스크롤로 읽게 한다. */
  const onFrameLoad = () => {
    if (!frameRef.current) return;
    gotHeightRef.current = false;
    frameRef.current.style.height = '240px';
    sendEditMode();   // 새로 뜬 문서에 편집모드 상태 알리기 (저장 뒤 다시 그려져도 편집모드가 이어진다)
    // 보고가 하나도 안 오는 문서(스크립트가 막힌 경우)만 기본 높이로 되돌린다.
    // 3초로 늘렸다 — 리포터가 2초마다 같은 값이라도 다시 알려 오므로, 그 사이에 제자리를 찾는다
    setTimeout(() => {
      if (!gotHeightRef.current && frameRef.current) frameRef.current.style.height = '';
    }, 3000);
  };

  // 없거나 볼 수 없으면 위 useEffect가 홈으로 보낸다 — 그 사이엔 빈 화면만 (v2.0)
  // 막힌 곳이면 여기서 되돌아간다 — 훅을 모두 부른 뒤여야 렌더마다 개수가 같다
  if (blocked) return blocked;
  if (!loaded || !l) return <section className="page" />;
  if (!baseAllowed && !unlocked) {
    if (!l.password) return (
      <section className="page">
        <div className="page-head"><PageTitle href={tt.href}>{tt.title}</PageTitle><p>{deniedText}</p></div>
      </section>
    );
    // 비밀번호 게이트 — 맞으면 이 세션 동안 열람 유지
    return (
      <section className="page">
        {/* 안내 문구는 환경설정 > TRPG에서 수정 — 관리자는 이 화면을 볼 수 없다 */}
        <div className="page-head"><PageTitle href={tt.href}>{tt.title}</PageTitle>
          <EditableDesc k="trpg-lock-desc" def="비밀번호를 입력하면 열람할 수 있습니다" always /></div>
        <div className="panel" style={{ maxWidth: 420, margin: '0 auto', padding: 26, display: 'grid', gap: 10 }}>
          <KInput type="password" placeholder="비밀번호" value={pwTry} onChange={e => setPwTry(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') tryUnlock(); }} />
          <button className="btn btn-dark" style={{ justifyContent: 'center', padding: 9 }} onClick={tryUnlock}>확인</button>
        </div>
      </section>
    );
  }

  const rel = rels.find(r => r.id === l.relId);
  const canEdit = canEditTrpg(l, { loggedIn: !!user, isAdmin, id: user?.id });
  const canDelete = isAdmin || (!!user && l.authorId === user.id);   // 삭제는 본인과 관리자만
  const srcChars = logViewChars(allChars, rels, l.relId, l.auId);   // 편집모드 수정 창의 발화자 목록 (자관 멤버 먼저)
  const msgCharOptions = (() => {
    const base = [
      ...srcChars.members.map(c => ({ value: c.id, label: c.name })),
      ...srcChars.others.map(c => ({ value: c.id, label: `그 밖 · ${c.name}` })),
      { value: DESC_KEY, label: '지문(서술)' },
    ];
    // 지워진 캐릭터의 발화 — 고르는 목록엔 없지만 지금 값은 보여 준다
    return msgEdit && !base.some(o => o.value === msgEdit.charId) ? [{ value: msgEdit.charId, label: '(삭제된 캐릭터)' }, ...base] : base;
  })();
  // 프레임 안 편집 도구의 색 — 홈의 포인트색을 따른다 (프레임 문서에는 CSS 변수가 없어 값으로 넣는다)
  const accent = (typeof window !== 'undefined' && getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()) || '#5d636d';
  const body = draftBody ?? bodyText ?? '';
  // 지정값이 있으면 그대로 — 직접 쓴 글이 태그처럼 보이는 문자 때문에 HTML로 오판되던 것 방지
  /* 메신저 모양 역극 로그의 좌우는 보는 사람 기준 (커플홈 사용자 요청) — 관리자는 자캐가 오른쪽, 역극 참여 회원은
     자기 캐릭터가 오른쪽, 그 밖(방문자·참여 안 한 회원)은 관리자의 캐릭터가 오른쪽. 좌우가 이미 박힌 옛 본문은 그대로 */
  const ownIds = allChars.filter(c => c.own).map(c => c.id);
  const grantedIds = user && !isAdmin ? allChars.filter(c => !!charGrant(c, user.id)).map(c => c.id) : [];
  const html = showAsHtml({ bodyHtml: bd?.bodyHtml ?? l.bodyHtml }, body);
  const sidedBody = html ? applyLogSides(body, grantedIds.length ? grantedIds : ownIds) : body;
  // 원본 파일도 분리 저장된 쪽 우선, 없으면 구버전 로그의 내장 값 (v2.0)
  const origFileId = bd?.originalFileId ?? l.originalFileId;
  const origName = bd?.originalName ?? l.originalName;
  // 본문이 없을 때 대신 띄울 수 있는 서버 파일 주소 (v2.0 포크 제보 — 본문 저장 실패 대비)
  const fallbackUrl = [bd?.bodyId, l.bodyId, origFileId]
    .find(x => typeof x === 'string' && /^https?:/.test(x));
  // iframe 기본 body 마진 제거(흰 테두리 방지) + 높이 리포터 주입
  // 크리스탈리아/크릿 계열 로그는 본문을 JS로 그리므로 스크립트 실행이 필요 —
  // 널 오리진 샌드박스(allow-scripts만)라 사이트 쿠키·DOM 접근은 불가 (6.3의 격리 목적 유지)
  // 심(shim)+높이 리포터는 문서 앞쪽에 둔다 — 로그 문서가 파싱 도중 어떤 상태가 되어도
  // 인터벌 리포터는 계속 동작 (뒤에 붙이면 일부 대형 로그에서 실행되지 않는 사례 있음).
  // **다만 <!DOCTYPE>보다 앞에 두면 안 된다** (v2.0 사용자 발견 — 긴 로그 아래 빈 공간):
  // doctype 앞에 무엇이든 있으면 문서가 **쿼크 모드**로 파싱되고, 쿼크 모드에서는 body가
  // 스크롤 요소라 `body.scrollHeight`가 **최소한 뷰포트(=지금 iframe 높이)**를 돌려준다.
  // 그러면 리포터가 자기 프레임 높이를 그대로 되읽어 「어긋난 높이가 스스로를 정당화」한다 —
  // 한 번 크게 잡히면 영영 줄지 않는다. 아래 injectAfterDoctype가 doctype 바로 뒤에 끼워 넣는다.
  // <meta charset>도 함께 주입 — decodeLogText가 이미 문자열로 만들었으므로 Blob은 언제나 UTF-8이다.
  // 원본 문서의 charset 선언(euc-kr 등)이 뒤에 남아 있어도 먼저 온 선언이 이긴다
  const inject = `<meta charset="utf-8"><script>
// 널 오리진에서 localStorage 접근이 예외를 던져 로그 스크립트가 죽는 것 방지 (무동작 심)
try{void window.localStorage}catch(e){var __m={getItem:function(){return null},setItem:function(){},removeItem:function(){},clear:function(){},key:function(){return null},length:0};
try{Object.defineProperty(window,'localStorage',{value:__m});Object.defineProperty(window,'sessionStorage',{value:__m});}catch(e2){}}
// 높이 리포터 — 타이머 대신 MutationObserver+load 이벤트 (백그라운드 탭 스로틀링 회피).
// documentElement.scrollHeight는 뷰포트(=iframe 현재 높이)보다 작아지지 않아, 한 번 커지면
// 내용이 짧아도 줄어들지 못한다(짧은 로그 아래에 빈 공간이 남던 원인) → body 기준으로 잰다.
(function(){var p=0,n=0,x=0,hid=0;function r(force){try{
var b=document.body,d=document.documentElement;if(!b||!d)return;
// html(documentElement)은 내용이 짧아도 뷰포트(=iframe 현재 높이)만큼 늘어나므로 기준으로 쓰지 않는다.
// scrollHeight든 offsetHeight든 마찬가지라, 늘어나지 않는 body만 본다.
var bh=Math.max(b.scrollHeight||0,b.offsetHeight||0,Math.ceil(b.getBoundingClientRect().height)||0);
// 뷰포트(=지금 iframe 높이)를 넘치는 만큼은 body가 못 잰다 — 마지막 글의 아래 여백이 body 밖으로 겹치거나(margin collapse) 본문이 absolute 상자에
// 들어 있으면 body는 그만큼 짧게 나오고, 프레임이 몇 px~전부 모자란 그 차이만큼 안쪽에 스크롤이 남는다 (v2.1 사용자 제보: 이중 스크롤이 그대로).
// 넘침(documentElement.scrollHeight > 뷰포트)이 **보일 때만** 그 차이를 기억해 더한다 — 넘침이 없을 때는 뷰포트 값을 쓰지 않으므로 자기 높이를 되읽는 일은 없다
var v=d.clientHeight||window.innerHeight||0,o=d.scrollHeight||0,ov=!!v&&o>v+1;
if(ov)x=Math.max(x,o-bh);
if(!bh&&!ov)return;
var h=bh+x;
// **0이면 아무것도 알리지 않는다** (v2.0 사용자 발견 — 긴 로그 아래 빈 공간).
// 예전에는 여기서 documentElement.scrollHeight로 넘어갔는데, 그 값은 최소한 뷰포트(=지금 iframe
// 높이)만큼이라 **자기 높이를 그대로 되읽는다.** 아직 레이아웃이 안 된 순간(탭이 뒤에 있거나
// 첫 그림 전)에 그 값이 나가면 바깥은 그것을 「내용 높이」로 믿고 그대로 고정해 버리고,
// 그 뒤로는 같은 값이 계속 보고되어 **어긋난 높이가 스스로를 정당화한다** — 되돌릴 방법이 없었다
if(!h)return;
// 값이 그대로여도 가끔은 다시 알린다 (v2.0) — 바깥이 다른 이유로 높이를 되돌려 놓았을 수 있다.
// 예전에는 「같으면 안 보냄」이라, 한 번 어긋나면 되돌릴 방법이 아예 없었다
if(h!==p||force){p=h;parent.postMessage({__logH:h},'*');
// 높이를 한 번 알렸으면 문서 자체의 세로 스크롤은 끈다 — 바깥 프레임이 그 높이로 맞춰 주므로 안쪽 스크롤바가 남을 이유가 없다 (v2.1).
// 가로는 그대로(넓은 표·그림은 가로 스크롤로 본다). 보고가 아예 안 되는 문서는 손대지 않아 기본 높이 안에서 스크롤로 읽을 수 있다
if(!hid){hid=1;try{d.style.setProperty('overflow-y','hidden','important');d.style.setProperty('overflow-x','auto','important');}catch(e8){}}}}catch(e3){}}
// 안쪽 스크롤 상자 풀기 (v2.1 사용자 제보 — 「로그 본문에 스크롤이 이중으로」): 로그 파일이 본문을 고정 높이·overflow:auto 상자에
// 담아 두면 바깥 프레임을 내용 높이로 맞춰도 상자 안에서 또 스크롤이 생긴다. 넘치는 스크롤 상자는 높이 제한을 풀어 내용만큼 늘린다
function u(){try{var els=document.body?document.body.getElementsByTagName('*'):[];for(var i=0;i<els.length;i++){var el=els[i];var tg=el.tagName;if(tg==='TEXTAREA'||tg==='SELECT'||tg==='IFRAME')continue;
// 넘치는 상자만 본다 (값싼 검사 먼저 — 큰 로그에서 getComputedStyle을 모든 요소에 부르지 않도록)
if(!(el.scrollHeight>el.clientHeight+2&&el.clientHeight>=60))continue;
var cs=getComputedStyle(el);var oy=cs.overflowY;if(oy!=='auto'&&oy!=='scroll'&&oy!=='overlay')continue;
var s=el.style;s.setProperty('height','auto','important');s.setProperty('max-height','none','important');s.setProperty('overflow','visible','important');
// 화면에 붙박인 상자(absolute/fixed — 채팅 앱 모양의 로그 틀)는 아래 끝을 풀어 내용만큼 늘어나게, fixed는 absolute로 바꿔 문서와 함께 스크롤되게 (v2.1)
var ps=cs.position;if(ps==='fixed')s.setProperty('position','absolute','important');if(ps==='fixed'||ps==='absolute')s.setProperty('bottom','auto','important');
}}catch(e6){}}
document.addEventListener('DOMContentLoaded',function(){u();r(1)});addEventListener('load',function(){u();r(1)});setTimeout(function(){u();r(1)},1500);setTimeout(function(){u();r(1)},4000);addEventListener('resize',function(){r(1)});
// **이미지·폰트는 첫 그림 뒤에 붙으면서 높이를 바꾼다** (v2.0 사용자 발견 — 긴 로그 아래 빈 공간).
// 개별 이미지의 load/error까지 잡으려면 캡처 단계로 들어야 한다(이 이벤트들은 위로 올라오지 않는다).
// 그림이 수천 장인 로그(롤20 채팅 로그 등)는 load/error가 장마다 와서, 매번 문서 전체 배치를 다시 재고 바깥에 알리느라 홈페이지가 멈췄다 (v2.1 사용자 제보) —
// 한 번에 모아 0.15초에 한 번만 잰다
var ct=0;function rq(){if(ct)return;ct=setTimeout(function(){ct=0;r(1)},150)}
addEventListener('load',rq,true);
addEventListener('error',rq,true);
try{if(document.fonts&&document.fonts.ready)document.fonts.ready.then(function(){r(1)});}catch(e5){}
var ut=0,mt=0;try{new MutationObserver(function(){if(!mt)mt=setTimeout(function(){mt=0;r(0)},100);if(!ut)ut=setTimeout(function(){ut=0;u();r(0)},300);}).observe(document.documentElement,{childList:true,subtree:true,attributes:true});}catch(e4){}
// 0.4초마다 확인하고, 2초마다는 값이 같아도 다시 알린다 (숨김 상태에선 레이아웃이 0이라 스킵됨)
setInterval(function(){n++;r(n%5===0);},400);
r(1);})();
</scr${''}ipt><style>
/* height:auto — 로그 문서가 html/body에 100%를 걸어 두면 내용과 무관하게 뷰포트만큼 커진다 */
html,body{margin:0!important;padding:0!important;height:auto!important;min-height:0!important;max-height:none!important} /* max-height도 — body를 뷰포트 높이 상자로 만들어 그 안에서 스크롤하는 로그 (v2.1) */
</style><scr${''}ipt>
// 편집모드 (커플홈) — 바깥(상세 페이지)이 {__logEditMode:true}를 보내면 발화([data-i]) 위 호버 도구(✎ ＋ ✕)와 우클릭 메뉴를 켠다.
// 고른 동작은 {__logEdit:{action,i}}로 바깥에 알리고, 바깥이 그 발화만 고쳐 문서를 다시 그린다 (널 오리진이라 바깥은 이 문서를 못 만진다)
(function(){var on=false,tools=null,menu=null;
function send(a,i){parent.postMessage({__logEdit:{action:a,i:i}},'*')}
function tgt(e){var t=e.target;while(t&&t.nodeType===1&&!t.hasAttribute('data-i'))t=t.parentNode;return t&&t.nodeType===1?t:null}
function hide(){if(menu){if(menu.parentNode)menu.parentNode.removeChild(menu);menu=null}}
function mk(label,act,i,cls){var b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls||'';
b.onmousedown=function(ev){ev.preventDefault();ev.stopPropagation()};b.onclick=function(ev){ev.stopPropagation();ev.preventDefault();hide();send(act,i)};return b}
document.addEventListener('contextmenu',function(e){if(!on)return;var t=tgt(e);if(!t)return;e.preventDefault();hide();var i=+t.getAttribute('data-i');
menu=document.createElement('div');menu.className='lg-menu';menu.appendChild(mk('✎ 수정하기','edit',i));menu.appendChild(mk('＋ 아래에 추가','insert',i));menu.appendChild(mk('✕ 삭제하기','delete',i,'danger'));
document.body.appendChild(menu);var w=menu.offsetWidth,maxX=document.documentElement.scrollWidth-w-6;menu.style.left=Math.max(4,Math.min(e.pageX,maxX))+'px';menu.style.top=e.pageY+'px'});
document.addEventListener('mousedown',function(e){if(menu&&!menu.contains(e.target))hide()});
document.addEventListener('keydown',function(e){if(e.key==='Escape')hide()});
document.addEventListener('mouseover',function(e){if(!on)return;var t=tgt(e);if(!t)return;if(tools&&tools.parentNode===t)return;
if(!tools){tools=document.createElement('div');tools.className='lg-tools'}tools.innerHTML='';var i=+t.getAttribute('data-i');
tools.appendChild(mk('✎','edit',i));tools.appendChild(mk('＋','insert',i));tools.appendChild(mk('✕','delete',i,'danger'));t.appendChild(tools)});
window.addEventListener('message',function(e){var d=e.data||{};if(typeof d.__logEditMode==='boolean'){on=d.__logEditMode;document.documentElement.classList.toggle('lg-edit',on);
if(!on){hide();if(tools&&tools.parentNode)tools.parentNode.removeChild(tools)}}});
})();
</scr${''}ipt><style>
/* 편집모드 도구 (커플홈) — 바깥이 켤 때만 (html.lg-edit) */
.lg-edit [data-i]{position:relative;cursor:pointer}
.lg-edit [data-i]:hover{outline:1.5px dashed color-mix(in srgb,${accent} 55%,transparent);outline-offset:4px;border-radius:10px}
.lg-tools{position:absolute;top:-14px;right:0;display:none;gap:2px;z-index:9;background:#fff;border:1px solid #d9dbe0;border-radius:8px;padding:2px;box-shadow:0 2px 8px rgba(0,0,0,.12)}
.lg-edit [data-i]:hover>.lg-tools{display:flex}
.lg-tools button,.lg-menu button{border:0;background:transparent;cursor:pointer;font:inherit;font-size:11px;line-height:1;padding:5px 7px;border-radius:6px;color:#3c434d;white-space:nowrap}
.lg-tools button:hover,.lg-menu button:hover{background:color-mix(in srgb,${accent} 10%,#fff);color:${accent}}
.lg-tools button.danger:hover,.lg-menu button.danger:hover{background:rgba(200,60,60,.1);color:#b23a3a}
.lg-menu{position:absolute;z-index:99;display:flex;flex-direction:column;background:#fff;border:1px solid #d9dbe0;border-radius:9px;padding:4px;box-shadow:0 6px 18px rgba(0,0,0,.15);min-width:132px}
.lg-menu button{text-align:left;padding:7px 10px;font-size:12px}
</style><script>
// 화면에서 바로 고치기 — 바깥이 {__logFree:true}를 보내면 문서 전체를 글 쓰듯 고칠 수 있게 하고(designMode),
// {__logFreeGet:true}를 받으면 주입한 것들(data-lg-x)을 뺀 문서 HTML을 {__logFreeHtml}로 돌려준다
(function(){
var free=false,bar=null,cur=null;
// 이미지 크기(%) 조절 — 고치는 중에 이미지를 누르면 위쪽에 작은 막대(슬라이더·버튼)가 뜬다. 막대는 data-lg-x라 저장에는 들어가지 않는다
function hideBar(){if(bar&&bar.parentNode)bar.parentNode.removeChild(bar);bar=null;if(cur){cur.classList.remove('lg-sel');if(!cur.getAttribute('class'))cur.removeAttribute('class');cur=null}}
function pct(im){var p=im.parentNode;while(p&&p.nodeType===1&&!(p.clientWidth>0))p=p.parentNode;var pw=(p&&p.clientWidth)||document.documentElement.clientWidth||1;return Math.max(5,Math.min(100,Math.round(im.getBoundingClientRect().width/pw*100)))}
function setW(im,v){v=Math.max(5,Math.min(100,Math.round(v)));im.style.width=v+'%';im.style.height='auto';im.removeAttribute('width');im.removeAttribute('height');return v}
function showBar(im){hideBar();cur=im;im.classList.add('lg-sel');
bar=document.createElement('div');bar.className='lg-imgbar';bar.setAttribute('data-lg-x','');bar.setAttribute('contenteditable','false');
var lab=document.createElement('span');lab.textContent='크기';
var rg=document.createElement('input');rg.type='range';rg.min=5;rg.max=100;rg.step=5;rg.value=pct(im);
var val=document.createElement('span');val.style.minWidth='34px';val.style.textAlign='right';val.textContent=rg.value+'%';
rg.oninput=function(){val.textContent=setW(im,+rg.value)+'%'};
function btn(txt,fn){var b=document.createElement('button');b.type='button';b.textContent=txt;b.onmousedown=function(ev){ev.preventDefault()};b.onclick=function(ev){ev.preventDefault();ev.stopPropagation();fn()};return b}
function go(v){rg.value=setW(im,v);val.textContent=rg.value+'%'}
bar.appendChild(lab);bar.appendChild(btn('−',function(){go(+rg.value-5)}));bar.appendChild(rg);bar.appendChild(btn('＋',function(){go(+rg.value+5)}));bar.appendChild(val);
bar.appendChild(btn('원본',function(){im.style.removeProperty('width');im.style.removeProperty('height');if(!im.getAttribute('style'))im.removeAttribute('style');rg.value=pct(im);val.textContent=rg.value+'%'}));
document.body.appendChild(bar);
var r=im.getBoundingClientRect();bar.style.left=Math.max(4,r.left+window.pageXOffset+6)+'px';bar.style.top=(r.top+window.pageYOffset+6)+'px'}
document.addEventListener('mousedown',function(e){if(!free)return;if(bar&&bar.contains(e.target))return;if(e.target&&e.target.tagName==='IMG')showBar(e.target);else hideBar()},true);
window.addEventListener('message',function(e){var d=e.data||{};
if(typeof d.__logFree==='boolean'){free=d.__logFree;if(!free)hideBar();try{document.designMode=d.__logFree?'on':'off'}catch(x){}document.documentElement.classList.toggle('lg-free',d.__logFree)}
if(d.__logFreeGet){var out=null;try{var c=document.documentElement.cloneNode(true);
var xs=c.querySelectorAll('[data-lg-x]');for(var i=0;i<xs.length;i++)xs[i].parentNode.removeChild(xs[i]);
var ss=c.querySelectorAll('.lg-sel');for(var j=0;j<ss.length;j++){ss[j].classList.remove('lg-sel');if(!ss[j].getAttribute('class'))ss[j].removeAttribute('class')}
c.classList.remove('lg-free');c.classList.remove('lg-edit');if(!c.getAttribute('class'))c.removeAttribute('class');
c.style.removeProperty('overflow-y');c.style.removeProperty('overflow-x');if(!c.getAttribute('style'))c.removeAttribute('style');
out='<!DOCTYPE html>'+c.outerHTML}catch(x2){out=null}
parent.postMessage({__logFreeHtml:out},'*')}});
})();
</scr${''}ipt><style>
html.lg-free body{outline:2px dashed ${accent};outline-offset:-2px;cursor:text}
html.lg-free img{cursor:pointer}
html.lg-free img.lg-sel{outline:2px solid ${accent};outline-offset:2px}
.lg-imgbar{position:absolute;z-index:99999;display:flex;align-items:center;gap:6px;background:#fff;border:1px solid #d9dbe0;border-radius:9px;padding:5px 9px;box-shadow:0 2px 10px rgba(0,0,0,.18);font:12px/1 sans-serif;color:#3c434d;user-select:none;-webkit-user-select:none}
.lg-imgbar input[type=range]{width:120px;margin:0}
.lg-imgbar button{border:0;background:transparent;cursor:pointer;font:inherit;padding:4px 7px;border-radius:6px;color:#3c434d}
.lg-imgbar button:hover{background:#eef0f3}
</style>`;
  // 주입한 태그에 표시를 달아 둔다 — 화면에서 고친 문서를 저장할 때 이것들만 걷어 낸다
  const injectM = inject.replace(/<(script|style)>/g, '<$1 data-lg-x>').replace('<meta charset="utf-8">', '<meta charset="utf-8" data-lg-x>');
  /** 주입 위치 — <!DOCTYPE ...> 가 있으면 그 **바로 뒤**에, 없으면 doctype을 만들어 앞에.
   *  표준 모드를 지켜야 body 높이가 진짜 내용 높이가 된다 (위 주석 참조) */
  const buildDoc = (doc: string) => {
    const dt = /^\s*<!doctype[^>]*>/i.exec(doc);
    return dt ? doc.slice(0, dt[0].length) + injectM + doc.slice(dt[0].length) : `<!DOCTYPE html>${injectM}${doc}`;
  };
  const srcDoc = buildDoc(sidedBody);
  // 화면에서 바로 고치기 — HTML 본문이고 스크립트가 없을 때만 (스크립트가 그리는 로그는 저장하면 내용이 겹쳐 그려진다 → 코드 칸)
  const canFree = html && !/<script[\s>]/i.test(body);
  const freeEdit = editing && !bd?.src && canFree && !codeMode;
  freeRef.current = freeEdit;
  const rawEdit = editing && !bd?.src && !freeEdit;           // 본문을 글자/HTML 코드로 직접 고치는 칸
  const viewCode = editing && !!bd?.src && codeMode && html;   // 발화 로그의 HTML 코드 — 보기 전용 (원본 발화에서 자동으로 그려지는 문서)
  /** 저장 — 어느 방식으로 고치고 있든 같은 SAVE 하나 */
  const saveAll = () => {
    if (saving) return;
    if (freeEdit) { requestFree('save'); return; }
    if (rawEdit) { void saveEdit(eBody); return; }
    void saveEdit();
  };
  // 화면 ↔ HTML 모드 전환 (본문이 HTML일 때만)
  const toHtmlMode = () => {
    if (freeEdit) { requestFree('toCode'); return; }   // 화면에서 고친 내용을 그대로 코드로
    if (bd?.src) { setCodeMode(true); return; }
    setCodeMode(true);
  };
  const toScreenMode = () => {
    if (rawEdit && canFree) setDraftBody(eBody);        // 코드에서 고친 내용을 화면에 반영 (저장 전까지는 임시)
    setCodeMode(false);
  };
  const editBar = editing && (
    <div className="lsrc-bar" style={{ marginBottom: 12 }}>
      <button className="btn btn-dark" disabled={saving} onClick={saveAll}>{saving ? '저장 중…' : 'SAVE'}</button>
      <button className="btn btn-ghost" disabled={saving} onClick={cancelEdit}>CANCEL</button>
      <button className={`btn ${eOpen ? 'btn-dark' : 'btn-ghost'}`} onClick={() => setEOpen(o => !o)}>로그 정보 {eOpen ? '▴' : '▾'}</button>
      {html && (codeMode || rawEdit
        ? ((canFree || bd?.src) && <button className="btn btn-ghost" disabled={saving} onClick={toScreenMode}>화면 모드</button>)
        : <button className="btn btn-ghost" disabled={saving} onClick={toHtmlMode}>HTML 모드</button>)}
      <small className="hint" style={{ margin: 0 }}>
        {freeEdit ? '점선 안 본문을 글 쓰듯 바로 고칠 수 있습니다 (엔터·지우기 가능) · 이미지를 누르면 크기(%) 조절'
          : rawEdit ? (html ? 'HTML 원문을 그대로 고칩니다' : '본문을 그대로 고칩니다')
          : viewCode ? '원본 발화로 그려진 HTML입니다 — 보기 전용 (발화는 화면 모드에서 ✎로 고칩니다)'
          : '발화 위에 마우스를 올리면 ✎(수정) ＋(아래에 추가) ✕(삭제) · 우클릭 메뉴로도 됩니다'}
        {' · 정보·본문 변경은 SAVE로 한 번에 저장'}
      </small>
    </div>
  );
  // 텍스트 모양으로 저장된 역극 로그도 편집모드에서는 임시로 대본 모양 HTML로 그려 발화 단위로 고칠 수 있게 (저장은 텍스트 그대로)
  const editDoc = editing && bd?.src && !html
    ? buildDoc(rpLogHtml({ title: l.title, sub: l.withText }, bd.src.msgs, srcChars.viewChars,
        { time: bd.src.time, forBoard: true, style: 'script', rightIds: [], neutralSides: true, noMeta: bd.src.noMeta }))
    : null;

  // 이전글/다음글 — 같은 로그 백업 목록에서 번호(№) 순서대로, 내가 열 수 있는 로그만 (비밀번호 로그는 눌렀을 때 비밀번호 화면)
  const pnb = pickByList(
    [...logs].filter(x => (x.secId ?? MAIN_SEC) === (l.secId ?? MAIN_SEC)
      && (isAdmin || !!x.password || x.visibility === 'public' || (x.visibility === 'member' && !!user)))
      .sort((a, b) => a.no - b.no),
    l.id);
  const pnOf = (x: TrpgLog | null) => (x ? { href: logPath(x), title: x.title } : null);

  // W 단축키 → 이 로그 게시판의 ADD LOG (v2.1) — 목록 페이지가 ?add=1을 받으면 추가 창을 연다
  const wBase = sectionHref('trpg', l.secId ?? MAIN_SEC);
  const wHref = canAddTrpg(menuSet, l.secId ?? MAIN_SEC, { loggedIn: !!user, isAdmin, id: user?.id })
    ? `${wBase}${wBase.includes('?') ? '&' : '?'}add=1` : null;
  return (
    <section className="page">
      <WriteHere href={wHref} />
      <div className="page-head">
        <PageTitle href={tt.href}>{tt.title}</PageTitle>
        <p>{logNo(l)}{[l.writer, l.withText].filter(Boolean).map(x => ` · ${x}`).join('')}{l.date ? ` · ${l.date.replace(/-/g, '.')}` : ''}{l.tags?.length ? ` · ${l.tags.map(t => '#' + t).join(' ')}` : ''}</p>
        <div className="head-actions">
          {/* AU 로그면 AU 이름까지, 누르면 그 AU 페이지로 (커플홈) */}
          {rel && (() => {
            const au = l.auId ? rel.aus.find(a => a.id === l.auId && a.id !== 'base') : undefined;
            const href = au ? `/rels/${rel.id}?au=${encodeURIComponent(au.id)}` : `/rels/${rel.id}`;
            return <NavLink className="btn btn-dark" href={href}>{au ? `${rel.name} · ${au.label || 'AU'}` : rel.name} ›</NavLink>;
          })()}
          {/* 편집 — 발화 단위 수정·본문 직접 수정(화면/HTML 모드)·로그 정보 수정을 한 화면에서 (사용자 요청) */}
          {canEdit && <button className={`btn ${editing ? 'btn-dark' : 'btn-ghost'}`} onClick={toggleEdit}>{editing ? '편집 취소' : 'EDIT'}</button>}
          {canDelete && <button className="btn btn-dark" onClick={() => setDelAsk(true)}>DELETE</button>}
        </div>
      </div>

      {editing && <div style={{ marginBottom: 12 }}>{editBar}</div>}
      {/* 본문만 폭 제한 — 헤더는 풀폭 위치 유지 */}
      {/* 카드는 가름선 길이만큼, 글 폭은 그대로 672 (사용자 요청 — .body-card.wide) */}
      {/* 본문 | 로그 정보 — 정보 열은 「로그 정보」를 누르면 본문 옆(오른쪽)에 열린다 (사용자 요청) */}
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 480px', minWidth: 0 }}>
      <div className="panel body-card wide" style={{ padding: 24, ['--bc-in' as string]: '624px' } as React.CSSProperties}>
        <h2 style={{
          fontFamily: l.serifTitle ? 'var(--serif)' : "'Noto Serif KR',serif",
          fontSize: 24, fontWeight: 700,
          marginBottom: l.catchphrase ? 2 : 18, // 캐치프레이즈가 없으면 본문과 붙지 않게 여백
          letterSpacing: l.serifTitle ? '.12em' : '.04em',
        }}>{l.title}</h2>
        {l.catchphrase && (
          <p style={{ fontSize: 11.5, color: 'var(--faint)', letterSpacing: '.14em', marginBottom: 16 }}>{/* 목록 티켓에서 줄을 나누려고 넣은 <br>은 여기선 한 줄로 */}{l.catchphrase.replace(/<br\s*\/?>/gi, ' ')}</p>
        )}
        {/* 본문 맨 위 이미지·영상 — HTML·글 본문과 별개, 엔터 한 번 친 정도(한 줄)의 간격 — 제목과 사이에도 한 줄 — HTML 본문은 문서 자체 위쪽 여백(약 23px)이 있어 그만큼 더해 이미지 없을 때와 같게 맞춘다 (v2.1 사용자 요청) */}
        {topUrl && (
          <div style={{ margin: `${html ? 37 : 14}px 0 1.7em`, textAlign: 'center' }}>
            {(isVideoRef(bd?.topMediaId) || /\.(mp4|webm|mov|m4v|ogv)$/i.test(bd?.topMediaName ?? ''))
              ? <video src={topUrl} controls playsInline preload="metadata" style={{ maxWidth: '100%', height: 'auto', display: 'inline-block' }} />
              // eslint-disable-next-line @next/next/no-img-element
              : <img src={topUrl} alt="" style={{ maxWidth: '100%', height: 'auto', display: 'inline-block' }} />}
          </div>
        )}
        {/* 상단 이미지·영상이 없어도 제목과 본문(HTML 포함) 사이에 한 줄 간격 (v2.1 사용자 요청) */}
        {!topUrl && <div aria-hidden style={{ height: '1.1em' }} />}
        {freeEdit ? (
          /* 원본 발화가 없는 HTML 로그 — 보이는 화면 위에서 바로 오탈자를 고친다 (엔터·지우기 그대로) */
          <LogFrame frameRef={frameRef} html={srcDoc} title={l.title} onFrameLoad={onFrameLoad} />
        ) : rawEdit ? (
          /* 원본 발화가 없는 로그(파일·직접 작성) — 본문 글/HTML 코드를 그대로 고친다 */
          <KTextarea maxRows={40} value={eBody} onChange={ev => setEBody(ev.target.value)}
            style={{ minHeight: 320, ...(html ? { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 } : {}) }} />
        ) : viewCode ? (
          <KTextarea maxRows={40} readOnly value={bodyText ?? ''}
            style={{ minHeight: 320, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12 }} />
        ) : html || editDoc ? (
          <LogFrame frameRef={frameRef} html={editDoc ?? srcDoc} title={l.title} onFrameLoad={onFrameLoad} />
        ) : (
          body
            ? <div className="log-plain">{body}</div>
            : fallbackUrl
              /* 본문 문서가 없거나 못 읽어도, 보관된 원본 파일이 서버에 있으면 그걸 그대로 보여 준다
                 (v2.0 포크 제보 — 본문 저장이 실패한 로그도 원본만 있으면 읽을 수 있게).
                 주입이 없어 높이 자동 맞춤은 안 되지만 기본 높이(65vh) 안에서 스크롤로 읽힌다 */
              ? (
                <>
                  <iframe className="log-frame" sandbox="allow-scripts" src={fallbackUrl} title={l.title} />
                  <p className="hint" style={{ marginTop: 6 }}>본문 문서를 불러오지 못해 보관된 원본 파일로 표시하고 있습니다 — 수정 화면에서 본문을 다시 저장하면 원래대로 돌아갑니다</p>
                </>
              )
              : (
                <p className="hint">
                  {bodyFailed
                    ? '본문 파일을 불러오지 못했습니다 — 새로고침해도 계속되면 수정 화면에서 본문을 다시 등록해 주세요'
                    : '본문이 비어 있습니다 — 이전 버전에서 등록된 항목이면 삭제 후 다시 등록해 주세요'}
                </p>
              )
        )}
        {/* 설명문 없이 원본 파일 다운로드 링크만 (4.3 백업) */}
        <p className="hint" style={{ marginTop: 10 }}>
          {origFileId && (
            /^https?:/.test(origFileId)
              // 서버에 올라간 파일은 링크로 연다 — fetch로 받으면 버킷 CORS 설정이 필요해진다
              ? (
                <a href={origFileId} target="_blank" rel="noreferrer" download={origName}
                  style={{ color: 'var(--accent)', fontWeight: 600, textDecoration: 'none' }}>
                  ⤓ 원본 파일 ({origName})
                </a>
              ) : (
                <span style={{ color: 'var(--accent)', cursor: 'var(--cur-pointer,pointer)', fontWeight: 600 }}
                  onClick={async () => {
                    // 이 브라우저에 보관된 원본 파일 (4.3 — 백업 목적)
                    const b = await getBlob(origFileId);
                    if (!b) return;
                    const u = URL.createObjectURL(b);
                    const a = document.createElement('a');
                    a.href = u; a.download = origName ?? 'log.txt';
                    a.click();
                    URL.revokeObjectURL(u);
                  }}>
                  ⤓ 원본 파일 ({origName})
                </span>
              )
          )}
        </p>
        {/* 이전글/다음글 — 본문 카드 안 (사용자 요청) */}
        <PrevNext prev={pnOf(pnb.prev)} next={pnOf(pnb.next)} />
      </div>
        </div>
          {editing && eOpen && (
            <div className="panel" style={{ padding: 18, flex: '0 0 340px', maxWidth: '100%', position: 'sticky', top: 12, maxHeight: 'calc(100vh - 24px)', overflowY: 'auto' }}>
        <div style={{ display: 'grid', gap: 9 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <KInput placeholder="시나리오 타이틀 (필수)" value={e.title} onChange={ev => setE(s => ({ ...s, title: ev.target.value }))} />
            {/* № 자리 표시 텍스트 전체를 직접 입력 — 비우면 자동 № 0XX */}
            <KInput placeholder="№ 표기 (선택 — 비우면 자동)" value={e.noText} onChange={ev => setE(s => ({ ...s, noText: ev.target.value }))}
              style={{ maxWidth: 200 }} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <KInput placeholder="캐치프레이즈 (선택 · 티켓에서 줄을 나누려면 <br>)" value={e.catchphrase} onChange={ev => setE(s => ({ ...s, catchphrase: ev.target.value }))} />
            {/* 페이지 주소 별명 (커플홈 사용자 요청 — 무작위 id 대신 /trpg/별명) — id 주소는 계속 열린다 */}
            <KInput placeholder={`페이지 주소 (비우면 ${l.id})`} value={e.slug} onChange={ev => setE(s => ({ ...s, slug: slugify(ev.target.value) }))}
              style={{ maxWidth: 220 }} />
          </div>
          {/* 태그 (커플홈) — 다른 로그의 태그가 입력 중 아래에 자동완성 */}
          <TagInput value={e.tags} onChange={v => setE(s => ({ ...s, tags: v }))} suggestions={allTags} placeholder="태그 (Enter로 추가 · 기존 태그는 아래에 자동완성)" />
          <div style={{ display: 'flex', gap: 8 }}>
            <KInput placeholder="라이터 (선택)" value={e.writer} onChange={ev => setE(s => ({ ...s, writer: ev.target.value }))} />
            <KInput placeholder="같이 간 사람 (선택)" value={e.withText} onChange={ev => setE(s => ({ ...s, withText: ev.target.value }))} />
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <KSelect minWidth={140} value={e.relId} onChange={v => setE(s => ({ ...s, relId: v, auId: 'base' }))}
              options={[{ value: 'none', label: '자관 연동 없음' }, ...rels.map(r => ({ value: r.id, label: r.name }))]} />
            {/* 고른 자관에 AU가 있으면 어느 AU의 로그인지 — 자관 페이지에서 AU별로 따로 보인다 */}
            {e.relId !== 'none' && (rels.find(r => r.id === e.relId)?.aus ?? []).some(a => a.id !== 'base') && (
              <KSelect minWidth={120} value={e.auId} onChange={v => setE(s => ({ ...s, auId: v }))}
                options={[{ value: 'base', label: '원본' },
                  ...(rels.find(r => r.id === e.relId)?.aus ?? []).filter(a => a.id !== 'base').map(a => ({ value: a.id, label: a.label }))]} />
            )}
            <KDate value={e.date} onChange={v => setE(s => ({ ...s, date: v }))} style={{ flex: 1 }} />
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <KSelect minWidth={140} value={e.visibility} onChange={v => setE(s => ({ ...s, visibility: v as TrpgLog['visibility'] }))}
              options={[
                { value: 'public', label: '전체공개' },
                { value: 'member', label: '멤버공개' },
                { value: 'private', label: '나만보기' },
              ]} />
            <KInput placeholder="열람 비밀번호 (선택)" value={e.password} onChange={ev => setE(s => ({ ...s, password: ev.target.value }))} style={{ flex: 1 }} />
          </div>
          {/* 목록 표시 — 접근권한과 별개 (v2.0 사용자 요청) */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end' }}>
            <span className="cp-lb">목록</span>
            <KSelect minWidth={140} value={e.listHidden ? 'hidden' : 'show'}
              onChange={v => setE(s => ({ ...s, listHidden: v === 'hidden' }))}
              options={[
                { value: 'show', label: '목록에 표시' },
                { value: 'hidden', label: '목록에서 숨기기' },
              ]} />
          </div>

          {/* 썸네일 교체 — 기본은 현재 썸네일 유지 */}
          <label className="k-label" style={{ margin: '4px 0 0' }}>썸네일</label>
          <div className="mini-seg" style={{ justifySelf: 'start' }}>
            <button className={thumbMode === 'keep' ? 'on' : ''} onClick={() => setThumbMode('keep')}>현재 유지</button>
            <button className={thumbMode === 'image' ? 'on' : ''} onClick={() => { setThumbMode('image'); if (!eThumb) eThumbRef.current?.click(); }}>이미지 교체</button>
            <button className={thumbMode === 'color' ? 'on' : ''} onClick={() => setThumbMode('color')}>색으로 교체</button>
          </div>
          <input ref={eThumbRef} type="file" accept="image/*" style={{ display: 'none' }}
            onChange={ev => {
              const f = ev.target.files?.[0];
              if (f) { setEThumb(f); setEThumbUrl(URL.createObjectURL(f)); setEThumbCrop(undefined); setECropOpen(true); }
              ev.target.value = '';
            }} />
          {thumbMode === 'image' && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: 128, aspectRatio: '16/9', borderRadius: 8, overflow: 'hidden', cursor: 'var(--cur-pointer,pointer)',
                  border: '1.5px dashed var(--line)', flexShrink: 0, position: 'relative',
                }}
                onClick={() => eThumbRef.current?.click()}>
                {eThumbUrl && <CropImg src={eThumbUrl} crop={eThumbCrop} />}
              </div>
              {eThumb && (
                <button className="btn btn-ghost" style={{ padding: '5px 11px', fontSize: 11 }}
                  onClick={() => setECropOpen(true)}>✂ 위치·확대 조정</button>
              )}
            </div>
          )}
          {/* 현재 유지 — 이미지는 그대로 두고 위치·확대만 조정 (사용자 요청) */}
          {thumbMode === 'keep' && l.thumbId && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{
                width: 128, aspectRatio: '16/9', borderRadius: 8, overflow: 'hidden',
                border: '1.5px solid var(--line)', flexShrink: 0, position: 'relative',
              }}>
                {curThumbUrl && <CropImg src={curThumbUrl} crop={eThumbCrop} />}
              </div>
              <button className="btn btn-ghost" style={{ padding: '5px 11px', fontSize: 11 }}
                disabled={!curThumbUrl} onClick={() => setECropOpen(true)}>✂ 위치·확대 조정</button>
            </div>
          )}
          {thumbMode === 'color' && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{
                width: 128, aspectRatio: '16/9', borderRadius: 8, flexShrink: 0,
                border: '1.5px solid var(--line)',
                background: eColorMode === 'grad' ? `linear-gradient(135deg, ${eC1} 0%, ${eC2} 100%)` : eC1,
              }} />
              <div className="mini-seg">
                <button className={eColorMode === 'grad' ? 'on' : ''} onClick={() => setEColorMode('grad')}>그라데이션</button>
                <button className={eColorMode === 'solid' ? 'on' : ''} onClick={() => setEColorMode('solid')}>단색</button>
              </div>
              <ColorField value={eC1} onChange={setEC1} />
              {eColorMode === 'grad' && (
                <>
                  <span style={{ color: 'var(--faint)', fontSize: 11 }}>→</span>
                  <ColorField value={eC2} onChange={setEC2} />
                </>
              )}
            </div>
          )}

          {/* 모양 (원본 발화가 있는 역극 로그) — 저장하면 원본 발화로 다시 그린다 (사용자 요청: "대본/메신저도 에딧에서 수정") */}
          {bd?.src && bodyMode === 'keep' && (
            <>
              <label className="k-label" style={{ margin: '4px 0 0' }}>모양 (역극 로그)</label>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div className="mini-seg">
                  <button className={eStyle === 'imsg' ? 'on' : ''} onClick={() => setEStyle('imsg')}>메신저</button>
                  <button className={eStyle === 'script' ? 'on' : ''} onClick={() => setEStyle('script')}>대본</button>
                </div>
                <div className="mini-seg">
                  <button className={eFmt === 'html' ? 'on' : ''} onClick={() => setEFmt('html')}>HTML</button>
                  <button className={eFmt === 'text' ? 'on' : ''} onClick={() => setEFmt('text')}>텍스트</button>
                </div>
                {eFmt === 'html' && <KCheck label="프로필 사진" checked={eFaces} onChange={setEFaces} />}
                <small className="hint" style={{ margin: 0 }}>바꾸고 저장하면 원본 발화로 다시 그려집니다</small>
              </div>
            </>
          )}
          {/* 본문 맨 위 이미지·영상 (v2.1 사용자 요청) — 본문(HTML·글)과 별개 */}
          <label className="k-label" style={{ margin: '4px 0 0' }}>상단 이미지·영상</label>
          <input ref={eTopRef} type="file" accept="image/*,video/*" style={{ display: 'none' }}
            onChange={ev => { const f = ev.target.files?.[0]; if (f) { setETop(f); setETopDel(false); } ev.target.value = ''; }} />
          <div className="upzone" style={{ marginBottom: 0 }} onClick={() => eTopRef.current?.click()}
            onDragOver={ev => ev.preventDefault()}
            onDrop={ev => { ev.preventDefault(); const f = ev.dataTransfer.files?.[0]; if (f && /^(image|video)\//.test(f.type)) { setETop(f); setETopDel(false); } }}>
            {eTop
              ? <b>{eTop.name} — 저장 시 이 파일로 바뀝니다</b>
              : eTopDel
                ? <b>저장 시 상단 이미지·영상을 뺍니다</b>
                : bd?.topMediaId
                  ? <b>{bd.topMediaName ?? '현재 파일'} — 바꾸려면 클릭하거나 끌어다 놓기</b>
                  : <><b style={{ display: 'block', marginBottom: 3 }}>png · jpg · gif · mp4 등을 끌어다 놓거나 클릭</b>본문 맨 위에 한 줄 띄우고 들어갑니다</>}
          </div>
          {(eTop || eTopDel || bd?.topMediaId) && (
            <div style={{ justifySelf: 'start', display: 'flex', gap: 8 }}>
              {(eTop || eTopDel) && <button className="btn btn-ghost" onClick={() => { setETop(null); setETopDel(false); }}>되돌리기</button>}
              {!eTopDel && bd?.topMediaId && <button className="btn btn-ghost" onClick={() => { setETop(null); setETopDel(true); }}>빼기</button>}
            </div>
          )}
          {/* 본문 교체 — 기본은 현재 본문 유지 */}
          <label className="k-label" style={{ margin: '4px 0 0' }}>본문 파일 교체 <span style={{ fontWeight: 400, color: 'var(--faint)' }}>— 직접 고치기는 위 화면·HTML 모드에서</span></label>
          <div className="mini-seg" style={{ justifySelf: 'start' }}>
            <button className={bodyMode === 'keep' ? 'on' : ''} onClick={() => setBodyMode('keep')}>현재 유지</button>
            {/* 아래 표시 방식 세그는 본문 교체와 별개 — 저장하면 항상 반영된다 */}
            <button className={bodyMode === 'file' ? 'on' : ''} onClick={() => setBodyMode('file')}>파일 업로드</button>
          </div>
          {bodyMode === 'file' && (
            <>
              <input ref={eFileRef} type="file" accept=".txt,.html,.htm,text/*" style={{ display: 'none' }}
                onChange={ev => { const f = ev.target.files?.[0]; if (f) setEFile(f); ev.target.value = ''; }} />
              <div className="upzone" style={{ marginBottom: 0 }} onClick={() => eFileRef.current?.click()}
                onDragOver={ev => ev.preventDefault()}
                onDrop={ev => { ev.preventDefault(); const f = ev.dataTransfer.files?.[0]; if (f) setEFile(f); }}>
                {eFile
                  ? <b>{eFile.name} — 저장 시 이 파일로 본문이 교체됩니다</b>
                  : <b>.txt / .html 파일을 끌어다 놓거나 클릭</b>}
              </div>
            </>
          )}

          {/* 본문 표시 방식 (v2.0) — 자동 판별이 직접 쓴 글을 HTML로 오판하는 경우가 있어 직접 고를 수 있게 */}
          <label className="k-label" style={{ margin: '4px 0 0' }}>본문 표시</label>
          <div className="mini-seg" style={{ justifySelf: 'start' }}>
            <button className={bodyDisp === 'auto' ? 'on' : ''} onClick={() => setBodyDisp('auto')}>자동</button>
            <button className={bodyDisp === 'text' ? 'on' : ''} onClick={() => setBodyDisp('text')}>글자 그대로</button>
            <button className={bodyDisp === 'html' ? 'on' : ''} onClick={() => setBodyDisp('html')}>HTML로</button>
          </div>
          <p className="hint" style={{ margin: 0 }}>
            자동은 내용을 보고 판단합니다 — 직접 쓴 글에 &lt;태그&gt;처럼 보이는 문자가 있으면 HTML로 잘못 볼 수 있으니, 그럴 때 「글자 그대로」를 고르세요.
          </p>
        </div>
            </div>
          )}
      </div>


      {/* 썸네일 크롭 편집기 (6.1 — 16:9 티켓 규격) */}
      {/* 새로 고른 이미지가 있으면 그것을, 「현재 유지」면 지금 썸네일을 대상으로 */}
      {(eThumbUrl || (thumbMode === 'keep' && curThumbUrl)) && (
        <CropEditor open={eCropOpen} src={eThumbUrl || curThumbUrl!} aspect="16:9" initial={eThumbCrop}
          onClose={() => setECropOpen(false)}
          onApply={c => { setEThumbCrop(c); setECropOpen(false); }} />
      )}

      {/* 편집모드 — 발화 하나 수정·추가 창 */}
      <Modal open={!!msgEdit} onClose={() => setMsgEdit(null)} title={msgEdit?.mode === 'insert' ? '발화 추가 (아래에)' : '발화 수정'} small
        actions={<>
          <button className="btn btn-ghost" onClick={() => setMsgEdit(null)}>CANCEL</button>
          <button className="btn btn-dark" disabled={saving} onClick={saveMsgEdit}>{saving ? '저장 중…' : 'SAVE'}</button>
        </>}>
        {msgEdit && (
          <div style={{ display: 'grid', gap: 9 }}>
            <KSelect minWidth={170} value={msgEdit.charId} onChange={v => setMsgEdit(s => (s ? { ...s, charId: v } : s))} options={msgCharOptions} />
            <KTextarea maxRows={18} value={msgEdit.text} onChange={ev => setMsgEdit(s => (s ? { ...s, text: ev.target.value } : s))}
              placeholder={msgEdit.charId === DESC_KEY ? '지문(서술)' : '대사'} style={{ minHeight: 120 }} />
          </div>
        )}
      </Modal>
      <ConfirmModal open={msgDel !== null} title="이 발화를 삭제할까요?" body="삭제한 발화는 되돌릴 수 없습니다."
        onClose={() => setMsgDel(null)}
        buttons={[
          { label: 'DELETE', kind: 'accent', onClick: () => {
            const s = bd?.src, i = msgDel;
            setMsgDel(null);
            if (s && i !== null) void commitSrc({ ...s, msgs: s.msgs.filter((_, j) => j !== i) });
          } },
          { label: 'CANCEL', kind: 'ghost', onClick: () => setMsgDel(null) },
        ]} />


      <ConfirmModal open={delAsk} title="로그를 삭제하시겠습니까?" body="삭제한 로그는 복구할 수 없습니다."
        onClose={() => setDelAsk(false)}
        buttons={[
          { label: 'DELETE', kind: 'accent', onClick: () => {
            leavingRef.current = true;
            setLogs(logs.filter(x => x.id !== l.id));
            removeBody();   // 분리 저장된 본문도 함께 삭제 (v2.0)
            router.push(tt.href);
          } },
          { label: 'CANCEL', kind: 'ghost', onClick: () => setDelAsk(false) },
        ]} />
    </section>
  );
}

export default keyedById(TrpgDetailInner);
