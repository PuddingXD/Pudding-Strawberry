'use client';
// 자관 상세 (4.5) — 2인: 헤더 블러 + 대형 타이틀 + 좌우 카드 + 중앙 일러(전신/일러 토글) + AU
// 하단: TIMELINE / QUESTIONS 탭 (v1.8) + 역극·로그 연동 리스트 · 다인(3인+): 멤버 리스트형
// 관리자: 멤버 추가(내/상대 캐릭터) · 타임라인 항목 추가 · 질문 추가
import React, { useEffect, useMemo, useState, useRef } from 'react';
import { PrevNext, pickByList, pickNeighbors, keyedById } from '@/components/ui/PrevNext';
import { createPortal } from 'react-dom';
import { safeHref, normalizeInternalLink } from '@/lib/link';
import { TimelineExportModal } from '@/components/rels/TimelineExportModal';
import { StickerLayer } from '@/components/rels/StickerLayer';
import { useMainStore } from '@/lib/mainStore';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/ThemeProvider';
import { useLocalList, newId } from '@/lib/postStore';
import {
  Relation, REL_SEED, Character, CHAR_SEED, RelMember, QaEntry, QaAnswer, TlItem, TlSide, tlSidesOf, RelSticker, isLinkDoc, findChar, Visibility, CharGrant,
  auMember, auStyle, fullShadow, hasRelGrant, canManageRel,
  RelAu, RelCpTag, charWithAu, charGrant,
  QaAnswerRow, QA_KEY, QA_SEED, MergedAnswer, answersFor,
  findByKey, charPath, specGroupsOf,
} from '@/lib/charStore';
import { RelQuestionSet, CP_LABEL, useRelqSets } from '@/lib/relqStore';
import { putBlob } from '@/lib/blobStore';
import { GrantsEditor } from '@/components/chars/GrantsEditor';
import { TrpgLog, TRPG_SEED, logPath } from '@/lib/galleryStore';
import { RpRoom, RP_SEED, rpMemberIds } from '@/lib/rpStore';
import { useMembers, adminIdsOf } from '@/lib/members';
import { useFonts } from '@/lib/fontStore';
import { Tip, KInput, KTextarea, KSelect, KRadio, KCheck } from '@/components/ui/Kit';
import { Modal, ConfirmModal, useConfirmDelete } from '@/components/ui/Modal';
import { ColorField } from '@/components/ui/ColorField';
import { withAlpha } from '@/lib/color';
import { DragList } from '@/components/ui/DragList';
import { BlobImg, useBlobUrl } from '@/lib/blobStore';
import { CroppedBlobImg, CropEditor, type CropValue } from '@/components/ui/CropEditor';
import { Lightbox } from '@/components/ui/Lightbox';
import { useToast } from '@/components/ui/Toast';
import { PageTitle } from '@/components/ui/PageText';
import { NavLink, NavBox } from '@/components/ui/NavLink';

/** 전신 이미지 — 비율 유지, 하단 정렬, 크기 %는 자관 수정 미리보기에서 지정 (v1.9) */
// 전신 그림자는 「그림자 직접 지정」의 색·강도를 따른다 (v2.0 사용자 요청) — 자관명 그림자와 같은 설정
function FullImg({ refId, scale, offX = 0, offY = 0, shadow }: { refId: string; scale: number; offX?: number; offY?: number; shadow?: string }) {
  const url = useBlobUrl(refId);
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" draggable={false} style={{
      position: 'absolute', bottom: `${offY}%`, left: `calc(50% + ${offX}%)`, transform: 'translateX(-50%)',
      height: `${scale}%`, maxWidth: 'none',
      filter: shadow,
    }} />
  );
}

/** 얼굴칸(1:1) 크롭 편집기 — 파일 참조를 주소로 바꿔 CropEditor에 넘긴다 (v2.0) */
function FaceCropModal({ fileRef, crop, onClose, onApply }: {
  fileRef: string; crop?: CropValue; onClose: () => void; onApply: (c: CropValue) => void;
}) {
  const url = useBlobUrl(fileRef);
  if (!url) return null;
  return <CropEditor open src={url} aspect="1:1" initial={crop} onClose={onClose} onApply={onApply} />;
}

/** 캐릭터 대표 이미지 — 등록돼 있으면 실제 이미지, 없을 때만 기존 플레이스홀더 */
function CharFace({ c, className, style }: {
  c?: Character; className?: string; style?: React.CSSProperties;
}) {
  const rep = c?.thumbId ?? c?.arts?.[0];
  if (!rep) return <div className={`${className ?? ''} ph ${c?.thumbClass ?? ''}`} style={style} />;
  return (
    <div className={className} style={{ position: 'relative', overflow: 'hidden', ...style }}>
      <CroppedBlobImg fileRef={rep} crop={c?.thumbCrop} />
    </div>
  );
}

/** hex → "r,g,b" (말풍선 --cc 용) */
function rgbTriple(hex: string): string {
  const m = hex.replace('#', '');
  const f = m.length === 3 ? m.split('').map(c => c + c).join('') : m;
  return `${parseInt(f.slice(0, 2), 16)},${parseInt(f.slice(2, 4), 16)},${parseInt(f.slice(4, 6), 16)}`;
}

/** 프로필에 덧붙일 메모 — 「회원 ○○ 연결됨」처럼 알려 줄 게 있을 때만.
 *  예전엔 상대 캐릭터를 등록하면 「상대 캐릭터」라고 적어 뒀는데, 상대 캐릭터 자리에 있는 게
 *  상대 캐릭터인 건 굳이 적을 일이 아니라 뺐다 (v2.0 사용자 요청 — 이미 저장된 것도 안 보이게) */
/** 중앙 일러 위치 편집기 (v2.0) — 실제 표시 영역의 비율 그대로 열어야 보이는 대로 맞출 수 있다 */
function RelArtCropModal({ fileRef, ratio, crop, onClose, onApply }: {
  fileRef: string; ratio: number; crop?: CropValue; onClose: () => void; onApply: (c: CropValue) => void;
}) {
  const url = useBlobUrl(fileRef);
  if (!url) return null;
  return (
    <CropEditor open src={url} aspect={ratio} aspectLabel="상세 화면과 같은 비율"
      initial={crop} onClose={onClose} onApply={onApply} />
  );
}

/** 색 코드를 #RRGGBB(대문자 여섯 자리)로 — 3자리 표기는 펼쳐서 */
const hex6 = (h: string) => {
  let x = h.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(x)) x = x.split('').map(c => c + c).join('');
  return `#${x.toUpperCase()}`;
};

const noteOf = (m: RelMember) => (m.linkedNote === '상대 캐릭터' ? '' : m.linkedNote ?? '');

function MiniProf({ member, char, isAdmin, onGo, href, onRemove, auUnregistered, side, onMoveSide, onFaceCrop }: {
  member: RelMember; char?: Character; isAdmin: boolean; onGo: () => void; href?: string; onRemove: () => void;
  auUnregistered?: boolean;   // AU 선택 중인데 이 캐릭터의 AU 프로필이 미등록 (v1.9)
  side?: 'l' | 'r';           // 페어에서 지금 어느 자리인지 (좌우 옮기기 메뉴용, v2.0)
  onMoveSide?: () => void;
  onFaceCrop?: (ref: string) => void;   // 얼굴칸(1:1) 크롭 다시 잡기 (v2.0)
}) {
  const { familyOf } = useFonts();   // 이름은 캐릭터 프로필에서 지정한 폰트로
  const [lb, setLb] = useState<number | null>(null);
  // 멤버 제거는 우클릭 메뉴로 — 카드 아래에 상시 노출하면 정보가 아닌 것이 자리를 먹는다 (사용자 확정)
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtx(null); };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', key);
    };
  }, [ctx]);
  // 대표 이미지 = 프로필 사진 · 나머지 아트 = 아래 썸네일 줄 (없으면 줄 자체를 만들지 않는다)
  const arts = char?.arts ?? [];
  const rep = char?.thumbId ?? arts[0];
  const rest = arts.filter(a => a !== rep);
  const gallery = (rep ? [rep, ...rest] : rest).filter(Boolean);
  if (!char) return null;
  if (auUnregistered) {
    return (
      <NavBox tag="div" href={href} className="panel mini-prof" onGo={onGo} onClick={href ? undefined : onGo} style={{ cursor: 'var(--cur-pointer,pointer)', textAlign: 'center', padding: '44px 20px' }}>
        <b style={{ fontSize: 15, letterSpacing: '.08em', fontFamily: familyOf(char.fontId) }}>{char.name}</b>
        <p className="hint" style={{ marginTop: 10 }}>이 AU의 프로필이 아직 등록되지 않았습니다<br />카드를 누르면 캐릭터 페이지에서 등록할 수 있습니다</p>
      </NavBox>
    );
  }
  return (
    <NavBox tag="div" href={href} className="panel mini-prof" onGo={onGo} onClick={href ? undefined : onGo} style={{ cursor: 'var(--cur-pointer,pointer)' }}>
      <div className="hd">
        {/* 얼굴 사진 우클릭 = 관리자 메뉴(위치 조정·옮기기·제거) — 이름·카드 다른 자리는 브라우저 기본 메뉴(새 탭 열기) */}
        {rep ? (
          <div className="face" data-nonav=""
            style={{ position: 'relative', overflow: 'hidden', cursor: 'zoom-in' }}
            onContextMenu={e => { if (!isAdmin) return; e.preventDefault(); e.stopPropagation(); setCtx({ x: e.clientX, y: e.clientY }); }}
            onClick={e => { e.stopPropagation(); setLb(0); }}>
            {/* 얼굴칸은 1:1 — 캐릭터의 3:4 썸네일 크롭을 그대로 쓰면 어긋나므로
                자관에서 따로 잡아 둔 값이 있으면 그것을 쓴다 (우클릭 > 썸네일 위치) */}
            <CroppedBlobImg fileRef={rep} crop={member.faceCrop ?? char.thumbCrop} />
          </div>
        ) : (
          <div className={`face ph ${char.thumbClass}`}
            onContextMenu={e => { if (!isAdmin) return; e.preventDefault(); e.stopPropagation(); setCtx({ x: e.clientX, y: e.clientY }); }} />
        )}
        <div>
          {/* 이름 폰트는 캐릭터 프로필에서 지정한 것을 그대로 쓰고,
              크기는 이 자관에서 정한 값 (자관 수정의 「이름 크기」 — 기본 17px, v2.0) */}
          <b style={{
            fontFamily: familyOf(char.fontId), fontSize: member.nameSize ?? undefined,
            // 굵기는 끌 수 있다 (v2.0 사용자 요청) — 기본은 지금처럼 굵게(<b>)
            fontWeight: (member.nameBold ?? true) ? undefined : 400,
          }}>
            {char.name}
          </b>
          <small>{[char.sub, noteOf(member)].filter(Boolean).join(' · ')}</small>
        </div>
      </div>
      <div className="specs">
        {/* 기본 정보 그룹 — 캐릭터 프로필과 같은 그룹 나눔, 그룹 사이에 여백 */}
        {specGroupsOf(char).filter(g => g.items.length > 0).map(g => (
          <div key={g.id} className="spec-grp">
            {g.items.map(s => <div key={s.id}><b>{s.label}</b> {s.value}</div>)}
          </div>
        ))}
      </div>
      {/* 캐릭터의 지금 색 팔레트를 그대로 읽는다 (v2.0 사용자 발견).
          예전엔 멤버를 추가할 때 복사해 둔 member.palette 스냅샷을 보여 줘서, 캐릭터 쪽에서 색을
          지우거나 더 넣어도 자관 페이지는 추가 당시 상태에 멈춰 있었다("지웠는데 안 사라져",
          "더 등록해도 추가로 안 떠"의 원인). 옛 저장분은 캐릭터에 색이 하나도 없을 때만 fallback */}
      <div className="palette-row">
        {/* `?? `(nullish)로 판단 — 빈 배열은 "색을 다 지웠다"는 뜻이라 그대로 비워야 한다.
            length로 보면 전부 지웠을 때 옛 스냅샷이 되살아난다 (v2.0 사용자 재신고) */}
        {/* 색 점 테두리 — 캐릭터의 colorBd 설정을 여기서도 (v2.0 사용자 요청: 카드 배경과
            구분 안 되는 색이면 자관 상세에서도 테두리가 필요하다). 마름모(clip-path)라
            box-shadow가 잘리므로, 바깥 마름모를 테두리색으로 깔고 안쪽 마름모에 색을 얹는다 */}
        {(char.colors ?? member.palette).map(p => {
          const bd = char.colorBd === 'none' ? null : (char.colorBd ?? 'rgba(0,0,0,.14)');
          return (
            <Tip key={p.hex + p.label} tip={hex6(p.hex)}>
              <span className="gem" style={{ background: bd ?? p.hex }}>
                {bd && <i style={{ background: p.hex }} />}
              </span>
            </Tip>
          );
        })}
      </div>
      <div className="kw-row">
        {member.keywords.map(k => <span key={k} className="pill">{k}</span>)}
      </div>
      {member.desc && <div className="rel-desc">{member.desc}</div>}
      {/* 대표를 뺀 나머지 아트 — 없으면 줄 자체를 만들지 않는다 (빈 칸이 자리를 먹지 않게) */}
      {rest.length > 0 && (
        <div className="card-thumbs">
          {rest.map((r, i) => (
            <div key={r} className="t" data-nonav=""
              style={{ position: 'relative', overflow: 'hidden', cursor: 'zoom-in' }}
              onClick={e => { e.stopPropagation(); setLb((rep ? 1 : 0) + i); }}>
              {/* 칸에 꽉 채워 자르지 않고(cover) 그림 전체가 보이게(contain) — 세로·가로로 긴 그림도 안 잘린다 */}
              <BlobImg fileRef={r} ph="" label="" imgStyle={{ objectFit: 'contain' }} />
            </div>
          ))}
        </div>
      )}
      {lb !== null && <div onClick={e => e.stopPropagation()}><Lightbox srcs={gallery} index={lb} onClose={() => setLb(null)} /></div>}

      {/* 우클릭 메뉴 — 관리자만 (멤버 제거) */}
      {ctx && createPortal(
        <div className="ctx-menu on" style={{ left: ctx.x, top: ctx.y }} onClick={e => e.stopPropagation()}>
          <div className="ctx-ttl">{char.name}</div>
          {onFaceCrop && rep && (
            <button onClick={() => { setCtx(null); onFaceCrop(rep); }}>썸네일 위치 조정</button>
          )}
          {onMoveSide && (
            <button onClick={() => { setCtx(null); onMoveSide(); }}>
              {side === 'r' ? '왼쪽으로 옮기기' : '오른쪽으로 옮기기'}
            </button>
          )}
          <button className="danger" onClick={() => { setCtx(null); onRemove(); }}>멤버 제거</button>
        </div>,
        document.body,
      )}
    </NavBox>
  );
}

/** 페어에서 멤버가 비었을 때 자리 카드 */
function EmptyCard({ isAdmin, onAdd }: { isAdmin: boolean; onAdd: () => void }) {
  return (
    <div className="panel mini-prof" style={{
      display: 'grid', placeItems: 'center', minHeight: 320,
      border: '2px dashed var(--line)', background: 'rgba(252,252,253,.6)', cursor: isAdmin ? 'var(--cur-pointer,pointer)' : undefined,
    }} onClick={() => { if (isAdmin) onAdd(); }}>
      <div style={{ textAlign: 'center', color: 'var(--faint)', fontSize: 12.5, padding: 20 }}>
        {isAdmin ? <><b style={{ fontSize: 20, display: 'block', marginBottom: 6 }}>＋</b>멤버 추가<br /><small>내 캐릭터 또는 상대 캐릭터</small></> : '멤버 미정'}
      </div>
    </div>
  );
}

// 한마디 문구 — <br>을 쓰면 그 자리에서 줄을 바꾼다 (자캐 한마디와 같은 방식)
function quoteLines(q?: string): React.ReactNode {
  if (!q) return q;
  return q.split(/<br\s*\/?>/i).map((s, i) => <React.Fragment key={i}>{i > 0 && <br />}{s}</React.Fragment>);
}

function RelDetailInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, isAdmin: siteAdmin } = useAuth();
  const { editOn, setPageEditGrant } = useMainStore();
  const [pngOpen, setPngOpen] = useState(false);   // 홈과 같은 편집모드 (프로필 메뉴 > 편집모드 켜기) — 스티커 편집
  const toast = useToast();
  const { familyOf } = useFonts();
  const [rels, setRels, loaded] = useLocalList<Relation>('ohome.rels.v1', REL_SEED);
  const [chars, setChars, charsLoaded] = useLocalList<Character>('ohome.chars.v1', CHAR_SEED);
  const [logs] = useLocalList<TrpgLog>('ohome.trpg.v1', TRPG_SEED);
  const [rooms] = useLocalList<RpRoom>('ohome.rp.v1', RP_SEED);
  const membersAll = useMembers();
  const adminIds = adminIdsOf(membersAll);   // 자관 기반 방은 운영자 자캐가 있으면 관리자도 당사자 (JN 이식)
  const [tab, setTab] = useState<'tl' | 'qa'>('tl');
  const [auId, setAuId] = useState('base');
  const [oneMode, setOneMode] = useState<boolean | null>(null);
  const [qaNo, setQaNo] = useState<number | null>(null);
  const [qaQuery, setQaQuery] = useState('');
  const [qaText, setQaText] = useState('');
  // 답변 수정·오너 부연 모달 (v1.9) — 훅은 early return 앞에
  const [ansEdit, setAnsEdit] = useState<{ qNo: number; idx: number; text: string; note: string } | null>(null);
  // 질문에 대한 오너 설명 입력 모달 (v2.0)
  const [qNote, setQNote] = useState<{ no: number; text: string } | null>(null);
  // 멤버 얼굴칸(1:1) 크롭 편집 (v2.0)
  const [faceEdit, setFaceEdit] = useState<{ charId: string; ref: string; crop?: CropValue } | null>(null);
  // 다인관 멤버 줄 우클릭 메뉴 (썸네일 위치 조정)
  const [mrowCtx, setMrowCtx] = useState<{ x: number; y: number; charId: string; ref: string; crop?: CropValue } | null>(null);
  useEffect(() => {
    if (!mrowCtx) return;
    const close = () => setMrowCtx(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setMrowCtx(null); };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('click', close); window.removeEventListener('scroll', close, true); window.removeEventListener('keydown', key); };
  }, [mrowCtx]);
  // AU 네모(원본·AU) 썸네일 위치 편집 (v2.1 사용자 요청) — 네모 우클릭
  const [chipEdit, setChipEdit] = useState<{ auId: string; ref: string; crop?: CropValue } | null>(null);
  // 타임라인 항목 우클릭 메뉴 (v2.0 사용자 요청) — 수정·삭제. 늘 떠 있는 [삭제] 글자는 없앴다
  const [tlCtx, setTlCtx] = useState<{ x: number; y: number; idx: number } | null>(null);
  const [tlEditIdx, setTlEditIdx] = useState<number | null>(null);   // null이면 새로 추가
  useEffect(() => {
    if (!tlCtx) return;
    const close = () => setTlCtx(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setTlCtx(null); };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', key);
    };
  }, [tlCtx]);
  // 질문 우클릭 메뉴 (v2.0 사용자 요청) — 바로 되돌리지 않고 메뉴를 거쳐 확인 모달로
  const [qaCtx, setQaCtx] = useState<{ x: number; y: number; no: number } | null>(null);
  useEffect(() => {
    if (!qaCtx) return;
    const close = () => setQaCtx(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setQaCtx(null); };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', key);
    };
  }, [qaCtx]);
  // 답변 우클릭 메뉴 (v2.0) — 수정·부연·삭제
  const [ansCtx, setAnsCtx] = useState<{ x: number; y: number; idx: number } | null>(null);
  useEffect(() => {
    if (!ansCtx) return;
    const close = () => setAnsCtx(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setAnsCtx(null); };
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', key);
    };
  }, [ansCtx]);
  const [qaChar, setQaChar] = useState<string | null>(null);
  // 다인관 — 입력 캐릭터 드롭다운 (v1.9): body 포털(fixed)로 위에 표시 — qa-today 스크롤 영역에 잘리지 않게
  const [qaPickPos, setQaPickPos] = useState<{ left: number; top: number } | null>(null);
  // 관리자 추가 모달
  const [memberOpen, setMemberOpen] = useState(false);
  const [mMode, setMMode] = useState<'exist' | 'new'>('exist');
  const [mCharId, setMCharId] = useState('');
  const [mQuery, setMQuery] = useState('');   // 기존 캐릭터 검색어
  const [mQuote, setMQuote] = useState('');
  const [mName, setMName] = useState('');
  const [mSub, setMSub] = useState('');
  const [mColor, setMColor] = useState('#8a7f70');
  const [mGrants, setMGrants] = useState<CharGrant[]>([]); // 새 상대 캐릭터 회원 권한 (v1.9)
  const [tlOpen, setTlOpen] = useState(false);
  const emptySide = { era: '', title: '', desc: '' };
  const [tL, setTL] = useState(emptySide);   // 왼쪽(관리자 캐릭터) 글
  const [tR, setTR] = useState(emptySide);   // 오른쪽(상대 캐릭터) 글
  const [tWho, setTWho] = useState('');       // 다인관: 이 사건의 주인 캐릭터 (비우면 함께 겪은 사건)
  // 한마디는 핑퐁식으로 여러 개 (사용자 요청)
  const [tSays, setTSays] = useState<{ id: string; charId: string; text: string }[]>([]);
  const [tlSort, setTlSort] = useState(false); // 타임라인 정렬 모드 (드래그앤드롭)
  const [artIdx, setArtIdx] = useState(0);
  /* 중앙 일러 우클릭 → 상세에 보일 위치 조정 (v2.0 사용자 요청).
     리스트 썸네일 좌표만 잡을 수 있고 상세는 못 잡던 것 — 여러 장이면 보고 있는 장을 잡는다.
     표시 영역은 화면 높이에 따라 달라지므로 고정 비율이 아니라 **실제 상자 비율**로 연다. */
  const [artCtx, setArtCtx] = useState<{ x: number; y: number; ref: string } | null>(null);
  const [artCropOpen, setArtCropOpen] = useState<{ ref: string; ratio: number } | null>(null);
  const artBoxRef = useRef<HTMLDivElement>(null);
  const artBoxRatio = () => {
    const r = artBoxRef.current?.getBoundingClientRect();
    return r && r.height > 1 ? r.width / r.height : 3 / 4;
  };
  useEffect(() => {
    if (!artCtx) return;
    const close = () => setArtCtx(null);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setArtCtx(null); };
    window.addEventListener('click', close);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('click', close); window.removeEventListener('keydown', key); };
  }, [artCtx]);
  const [qOpen, setQOpen] = useState(false);
  const [qText, setQText] = useState('');
  const [auOpen, setAuOpen] = useState(false);
  const [auLabel, setAuLabel] = useState('');
  const [auCatch, setAuCatch] = useState('');
  const [auCp, setAuCp] = useState<RelCpTag>('cp');       // 새 AU의 CP/NCP (v1.9)
  const [qsets] = useRelqSets(); // 자관 질문 세트 (환경설정 — 사이트 설정으로 저장, v2.1)
  // 문답 답변은 자관과 따로 저장한다 (v2.0) — 자관 안에 두면 답할 때 자관을 UPDATE 해야 해서
  // 관리자가 만든 자관에 일반 회원이 답을 달 수 없었다 (댓글과 같은 뿌리)
  const [qaRows, setQaRows] = useLocalList<QaAnswerRow>(QA_KEY, QA_SEED);
  const [qsetOpen, setQsetOpen] = useState(false);        // QUESTIONS 섹션 추가 — 질문 리스트 선택 모달
  const [delAsk, setDelAsk] = useState(false);   // 자관 삭제 확인
  const [auDelAsk, setAuDelAsk] = useState<string | null>(null);  // AU 삭제 확인 (v2.0 — 자관 삭제와 별개)
  const del = useConfirmDelete();                // 멤버·타임라인 등 개별 삭제 확인

  // 별명 주소로도 열린다 (v2.0 사용자 요청 — 주소를 나중에 바꿔도 옛 주소가 살아 있게)
  const rel = findByKey(rels, id);
  // 관리자이거나 이 자관의 수정 가능 회원으로 지정된 회원이면 이 화면의 편집 기능을 쓸 수 있다
  const isAdmin = siteAdmin || canManageRel(rel, user?.id);
  // 편집모드(스티커)는 관리자 + 이 자관 편집 권한을 받은 회원
  useEffect(() => {
    setPageEditGrant(isAdmin);
    return () => setPageEditGrant(false);
  }, [isAdmin, setPageEditGrant]);
  // 주소의 ?au=<AU id>로 들어오면 그 AU를 펼친 채 시작 (JN 이식 — 로그 백업 상세의 자관·AU 버튼이 여기로 온다)
  useEffect(() => {
    if (!rel) return;
    const p = new URLSearchParams(window.location.search).get('au');
    if (!p) return;
    const a = rel.aus.find(x => x.id !== 'base' && x.id === p);
    if (a) setAuId(a.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rel?.id, loaded]);

  // 자관별 페이지 테마 (4.18 방식) — 별도 테마컬러면 홈 전체 팔레트를 임시 전환, 벗어나면 원복.
  // AU별 (v1.9): AU에 테마를 지정했으면 그것, 미지정이면 base(원본) 테마 따라가기
  const { setPageTheme, setPageBg } = useTheme();
  const themeAu = rel?.aus.find(a => a.id === auId);
  const auTheme = themeAu && themeAu.id !== 'base' ? themeAu.theme : undefined;
  const effThemeMode = auTheme?.mode ?? rel?.themeMode;
  const effThemeColor = auTheme ? auTheme.color : rel?.themeColor;
  const pageColor = effThemeMode === 'custom' && effThemeColor ? effThemeColor : null;
  const pageTone = auTheme ? auTheme.tone : rel?.themeTone;
  useEffect(() => {
    setPageTheme(pageColor, pageTone);
    return () => setPageTheme(null);
  }, [pageColor, pageTone, setPageTheme]);

  // 자관별 페이지 배경 (v2.0 사용자 요청) — 이 페이지에 있는 동안만, 벗어나면 원래 배경으로
  // 색·배경은 AU마다 따로 정할 수 있다 (v2.0 사용자 요청) — 정한 게 없으면 자관 기본
  const themeAuStyle = rel ? auStyle(rel, rel.aus.find(a => a.id === auId)) : undefined;
  const bgG1 = themeAuStyle?.pageBgG1;
  const bgG2 = themeAuStyle?.pageBgG2;
  const bgAngle = themeAuStyle?.pageBgAngle;
  useEffect(() => {
    if (!bgG1 && !bgG2) return;
    setPageBg({ g1: bgG1 ?? '#2b3038', g2: bgG2 ?? '#121418', angle: bgAngle ?? 180 });
    return () => setPageBg(null);
  }, [bgG1, bgG2, bgAngle, setPageBg]);

  // 삭제된 캐릭터를 가리키는 멤버 자동 정리 — 카드도 안 뜨고 [＋ 멤버 추가]도
  // 안 나오는 유령 슬롯이 남지 않게 (캐릭터 삭제 기능 도입에 따른 정합성 보정)
  useEffect(() => {
    if (!loaded || !charsLoaded || !rel) return;
    const alive = rel.members.filter(m => chars.some(c => c.id === m.charId));
    if (alive.length !== rel.members.length) {
      setRels(rels.map(r => (r.id === rel.id ? { ...r, members: alive } : r)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, charsLoaded, rel?.id, rel?.members.length, chars.length]);

  const isDuo = rel ? (rel.kind ? rel.kind === 'pair' : rel.members.length === 2) : false;
  const au = rel?.aus.find(a => a.id === auId) ?? rel?.aus[0];
  // AU별 프로필 데이터 (v1.9) — base(원본)는 Relation 최상위, 그 외 AU는 aus 항목에 저장
  const isBaseAu = (au?.id ?? 'base') === 'base';
  const auArts = (isBaseAu ? rel?.arts : au?.arts) ?? [];
  // AU별 이름/본문 폰트·전신 앞뒤 (v2.0 사용자 제보 — 분리가 안 되던 것) — 미지정이면 자관 기본
  const auFont = (isBaseAu ? undefined : au?.fontId) ?? rel?.fontId;
  const auBodyFont = (isBaseAu ? undefined : au?.bodyFontId) ?? rel?.bodyFontId;
  const auFullFront = (isBaseAu ? undefined : au?.fullFront) ?? rel?.fullFront;
  const auTimeline = (isBaseAu ? rel?.timeline : au?.timeline) ?? [];
  const auQuestions = (isBaseAu ? rel?.questions : au?.questions) ?? [];
  const curArt = auArts[Math.min(artIdx, Math.max(0, auArts.length - 1))];
  /** 이 장의 위치만 저장 — 참조를 키로 두어 다른 장·AU 것은 그대로 (v2.0) */
  const saveArtCrop = (ref: string, c: CropValue | undefined) => updateRel({
    artCrops: (() => {
      const next = { ...(rel!.artCrops ?? {}) };
      if (c) next[ref] = c; else delete next[ref];
      return next;
    })(),
  });
  const auQaPool = (isBaseAu ? rel?.qaPool : au?.qaPool) ?? [];   // 대기 질문 풀 (v1.9)
  const auCpTag: RelCpTag | undefined = au?.cp ?? rel?.cp;
  const qaOn = (isBaseAu ? rel?.qaEnabled : au?.qaEnabled) ?? auQuestions.length > 0;
  const curQa: QaEntry | undefined = auQuestions.find(q => q.no === (qaNo ?? auQuestions[0]?.no));
  /** 질문 하나의 답변 — 옛 자관 안의 것 + 따로 저장된 것 (v2.0). 화면·수정·삭제는 이 목록의 순번을 쓴다 */
  const answersOf = (no: number): MergedAnswer[] =>
    answersFor(qaRows, rel?.id ?? '', au?.id ?? 'base', no, auQuestions.find(q => q.no === no)?.answers ?? []);
  const curAnswers = curQa ? answersOf(curQa.no) : [];
  /* 답변 내용 가리기 (v2.0 사용자 요청) — 질문은 그대로 두고 말풍선 안만 가린다.
     화면에서 가리는 것일 뿐 완전한 차단이 아니라는 점은 설정 화면에 적어 두었다.
     관리자와 그 답변을 쓴 본인에게는 늘 보인다 — 자기가 쓴 걸 못 보게 하면 고칠 수도 없다. */
  /* 답변 영역을 통째로 가릴지 (v2.0 사용자 확정) — 말풍선을 하나씩 가리면 몇 명이 무슨 순서로
     답했는지가 그대로 드러난다. 아예 「비공개 답변」 한 줄만 보여 준다.
     **관리자와 이 자관 캐릭터에 권한을 받은 회원은 전부 본다** — 답을 달 수 있는 사람이
     곧 권한자이므로, 자기 답변을 못 보는 경우는 생기지 않는다. */
  const qaHidden = !!rel?.qaHide && !isAdmin && !hasRelGrant(rel.members, chars, user?.id);

  /* 새 답변이 달리면 아래로 내려 최신 것을 보여 준다 (v2.0 사용자 요청 — 역극 채팅과 같은 동작).
     다만 **위로 올려 예전 답변을 읽는 중이면 끌어내리지 않는다** — 읽던 자리를 뺏기면 성가시다.
     바닥 근처에 있을 때만 따라 내려가고, 질문을 바꾸면 무조건 맨 아래(최신)에서 시작한다. */
  const ansRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const onAnsScroll = () => {
    const el = ansRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };
  useEffect(() => {
    const el = ansRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;   // 질문을 바꾸거나 탭을 열면 최신 답변부터
    stickRef.current = true;
  }, [curQa?.no, tab]);
  useEffect(() => {
    const el = ansRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [curAnswers.length]);
  // 전신이 하나도 등록되지 않았으면 전신 모드를 두지 않는다 —
  // 빈 자리에 「○○ 전신」 자리표시자를 세우는 대신 대표 일러스트만 보여 준다 (사용자 확정)
  const fullRefOf = (cid: string) =>
    (isBaseAu ? rel?.members.find(x => x.charId === cid)?.fullImgId : au?.fulls?.[cid]);
  const hasFull = !!rel?.members.some(m => fullRefOf(m.charId));
  // 처음 보이는 쪽 — AU에 정한 값이 있으면 그것, 없으면 자관 기본 (v2.1 사용자 요청 — 수정 화면에서 정한다)
  const single = hasFull ? (oneMode ?? ((isBaseAu ? rel?.illustMode : (au?.illustMode ?? rel?.illustMode)) === 'one')) : true;

  // 멤버 캐릭터 — AU 선택 시 그 캐릭터의 AU 프로필(이름·사진 등)로 합성해 표시 (v1.9)
  const auCharKey = rel && !isBaseAu && au ? `${rel.id}:${au.id}` : null;
  const charOf = (cid: string) => {
    const c = findChar(chars, cid);
    return c && auCharKey ? charWithAu(c, auCharKey) : c;
  };
  // AU 선택 중 그 캐릭터의 AU 프로필 미등록 여부 + 캐릭터 페이지 링크(au 유지) (v1.9)
  const auUnregOf = (cid: string) => !!auCharKey && !findChar(chars, cid)?.auProfiles?.[auCharKey];
  // 캐릭터 별명 주소 우선 (v2.0) — 없으면 id 그대로
  const charHref = (cid: string) => {
    const base = charPath(charOf(cid) ?? { id: cid });
    return auCharKey ? `${base}?au=${encodeURIComponent(auCharKey)}` : base;
  };
  const sideOf = (cid: string) => (isDuo && rel?.members[1]?.charId === cid ? 'r' : 'l');
  // 타임라인의 좌우 — 페어: 화면에서 오른쪽 자리에 있는 캐릭터가 오른쪽 / 다인: 상대 캐릭터가 오른쪽, 내 캐릭터는 왼쪽
  const tlSideOf = (cid: string): 'l' | 'r' => {
    if (!rel) return 'l';
    if (isDuo) {
      const right = rel.pairRight ?? rel.members[1]?.charId;
      return right === cid ? 'r' : 'l';
    }
    const c = findChar(chars, cid);
    return c && !c.own ? 'r' : 'l';
  };

  // AU 전환으로 QUESTIONS 섹션이 없는 AU에 오면 타임라인 탭으로 (v1.9)
  useEffect(() => { if (!qaOn && tab === 'qa') setTab('tl'); }, [qaOn, tab]);

  const qaFiltered = useMemo(
    () => auQuestions.filter(q => !qaQuery || q.q.includes(qaQuery) || String(q.no).includes(qaQuery)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rel, auId, qaQuery],
  );
  // 역극·로그는 **보고 있는 AU의 것만** (JN 이식 — AU 역극이 원본 페이지에도 떠서 뒤섞였다).
  // auId가 없는 방·로그는 원본(base) 것이다. 없거나 지워진 AU도 원본으로
  const auKeyOf = (id?: string) => (id && id !== 'base' && rel?.aus.some(x => x.id === id) ? id : 'base');
  const relLogs = useMemo(() => logs.filter(l => l.relId === rel?.id && auKeyOf(l.auId) === auId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logs, rel, auId]);
  // 역극 연동 (4.9) — 내가 참여한 방 + 공개 전환된 완결 방만 (비참여 방은 존재 자체 비노출).
  // 참여자는 역극 페이지와 같은 계산(rpMemberIds)으로 — 자관 기반 방은 저장된 memberIds에 개설자만 있어서
  // 상대 오너에게는 자기가 참여한 역극이 이 목록에 뜨지 않았다 (JN 이식)
  const relRooms = useMemo(() => rooms.filter(rm => rm.relId === rel?.id && auKeyOf(rm.auId) === auId
    && ((user && rpMemberIds(rm, rels, chars, adminIds).includes(user.id)) || (rm.status === 'done' && rm.isPublic))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rooms, rel, user, rels, chars, auId, adminIds]);

  if (!loaded) return <section className="page" />;
  if (!rel || (rel.visibility === 'private' && !isAdmin) || (rel.visibility === 'member' && !user)) {
    return (
      <section className="page">
        <div className="page-head"><PageTitle>RELATIONS</PageTitle><p>자관을 찾을 수 없거나 열람 권한이 없습니다</p></div>
      </section>
    );
  }

  // 이전글/다음글 — 자관 목록에 저장된 순서대로, 내가 열 수 있는 자관만
  const pnb = pickByList(rels.filter(x => !(x.visibility === 'private' && !isAdmin) && !(x.visibility === 'member' && !user)), rel.id);
  const pnOf = (x: Relation | null) => (x ? { href: `/rels/${x.id}`, title: x.name } : null);

  const updateRel = (patch: Partial<Relation>) =>
    setRels(rels.map(r => (r.id === rel.id ? { ...r, ...patch } : r)));
  // AU별 프로필 데이터 갱신 (v1.9) — base는 최상위 필드, 그 외 AU는 aus 항목에
  const patchAuData = (p: { stickers?: RelSticker[]; arts?: string[]; timeline?: TlItem[]; questions?: QaEntry[]; qaEnabled?: boolean; qaPool?: string[] }) => {
    if (isBaseAu) updateRel(p);
    else updateRel({ aus: rel.aus.map(a => (a.id === au!.id ? { ...a, ...p } : a)) });
  };

  /* ---------- 멤버 추가 (내 캐릭터 or 새 상대 캐릭터) ---------- */
  const candidates = chars.filter(c => !rel.members.some(m => m.charId === c.id));
  const addMember = () => {
    let cid = mCharId;
    if (mMode === 'new') {
      if (!mName.trim()) { toast('상대 캐릭터 이름을 입력해 주세요'); return; }
      // 상대 캐릭터 간단 등록 (own:false — 내 캐릭터 리스트에는 표시되지 않음, 4.4)
      const nc: Character = {
        id: newId(), name: mName.trim(), sub: mSub.trim(), color: mColor,
        // 입력한 색은 대표 테마색(color)으로만 쓴다 — 예전엔 팔레트(colors)에도 「테마색」이라는
        // 이름으로 한 칸 자동 등록해서, 포인트 컬러로 넣은 값이 팔레트에 멋대로 들어가 있었다
        // (v2.0 사용자 요청). 팔레트는 캐릭터 수정에서 직접 넣는다
        colors: [], specs: [], tabs: [],
        basicHtml: '', visibility: 'public', thumbClass: '', own: false,
        grants: mGrants.length ? mGrants : undefined, // 회원 권한 — 역극 플레이/편집 (v1.9)
      };
      setChars([...chars, nc]);
      cid = nc.id;
    }
    if (!cid) { toast('추가할 캐릭터를 선택해 주세요'); return; }
    const ch = chars.find(c => c.id === cid);
    updateRel({
      members: [...rel.members, {
        charId: cid, quote: mQuote.trim(), keywords: [], desc: '',
        // 팔레트는 캐릭터 쪽을 그대로 읽어 쓴다 — 여기서 복사해 두면 나중에 캐릭터 색을 바꿔도
        // 자관 페이지가 따라오지 않는다. 입력한 색을 「테마색」이라는 이름으로 팔레트에 자동
        // 등록하던 것도 없앴다 (v2.0 사용자 요청 — 포인트 컬러로 넣은 값이 테마색으로 들어가 버림)
        palette: [],
        // linkedNote는 「회원 ○○ 연결됨」처럼 알려 줄 게 있을 때만 — 상대 캐릭터라고 적어 두던 건 없앴다 (v2.0)
      }],
    });
    setMemberOpen(false);
    setMCharId(''); setMQuery(''); setMQuote(''); setMName(''); setMSub('');
    toast('멤버가 추가되었습니다');
  };

  /* ---------- 타임라인 항목 추가·수정 (설명/한마디 중 하나 필수 — 4.5) ---------- */
  const closeTl = () => { setTlOpen(false); setTlEditIdx(null); setTL(emptySide); setTR(emptySide); setTWho(''); setTSays([]); };
  const addTlItem = () => {
    const says = tSays.filter(x => x.charId && x.text.trim()).map(({ charId, text }) => ({ charId, text: text.trim() }));
    const clean = (v: { era: string; title: string; desc: string }): TlSide | undefined => {
      const o: TlSide = { era: v.era.trim() || undefined, title: v.title.trim() || undefined, desc: v.desc.trim() || undefined };
      return o.era || o.title || o.desc ? o : undefined;
    };
    // 한 캐릭터만의 사건이면 그 캐릭터가 있는 쪽 글만 남긴다
    const who = tWho;
    const whoSide = who ? tlSideOf(who) : null;
    const l = whoSide === 'r' ? undefined : clean(tL), r = whoSide === 'l' ? undefined : clean(tR);
    if (!l && !r && says.length === 0) { toast('사건·설명·한마디 중 하나는 입력해 주세요'); return; }
    const item: TlItem = { says, ...(l ? { l } : {}), ...(r ? { r } : {}), ...(who ? { charId: who } : { all: true }) };
    const editing = tlEditIdx;
    patchAuData({
      timeline: editing == null
        ? [...auTimeline, item]
        : auTimeline.map((x, i) => (i === editing ? item : x)),
    });
    closeTl();
    toast(editing == null ? '타임라인 항목이 추가되었습니다' : '타임라인 항목이 수정되었습니다');
  };

  /* 우클릭 > 수정 — 그 항목을 추가 모달에 그대로 올려 놓는다 */
  const openTlEdit = (i: number) => {
    const it = auTimeline[i];
    if (!it) return;
    const sd = tlSidesOf(it, tlSideOf);
    setTWho(it.charId ?? '');
    setTL({ era: sd.l.era ?? '', title: sd.l.title ?? '', desc: sd.l.desc ?? '' });
    setTR({ era: sd.r.era ?? '', title: sd.r.title ?? '', desc: sd.r.desc ?? '' });
    setTSays(it.says.map(sy => ({ id: newId(), charId: sy.charId, text: sy.text })));
    setTlEditIdx(i);
    setTlOpen(true);
  };

  /* ---------- 질문 추가 (현재 AU에) ---------- */
  const addQuestion = () => {
    if (!qText.trim()) { toast('질문을 입력해 주세요'); return; }
    const no = Math.max(0, ...auQuestions.map(q => q.no)) + 1;
    const entry: QaEntry = { no, q: qText.trim(), date: new Date().toISOString().slice(0, 10), answers: [] };
    patchAuData({ questions: [entry, ...auQuestions], qaEnabled: true });
    setQOpen(false); setQText(''); setQaNo(no); setTab('qa');
    toast('질문이 등록되었습니다');
  };

  /* ---------- QUESTIONS 질문 리스트 (v1.9 사용자 확정 — 큐 방식) ----------
     리스트를 추가하면 전체가 바로 출제되는 게 아니라 이 자관(AU)의 숨은 대기 풀에 담김.
     이미 출제됐거나 풀에 있는 질문은 검색해서 제외(중복 방지). 출제는 한 번에 하나 —
     현재 질문을 완료하면 풀에서 랜덤으로 다음 질문이 나온다. */
  const addQuestionSet = (set: RelQuestionSet | null) => {
    if (!set) {
      patchAuData({ qaEnabled: true });
      setQsetOpen(false); setTab('qa'); setQaNo(null);
      toast('QUESTIONS 섹션이 추가되었습니다');
      return;
    }
    const seen = new Set([...auQuestions.map(q => q.q), ...auQaPool]);
    const fresh = set.questions.filter(q => !seen.has(q));
    const skipped = set.questions.length - fresh.length;
    // 리스트를 넣으면 대기 풀에만 담는다 — 출제는 [질문 받기]를 눌렀을 때만 (v2.0 사용자 요청).
    // 예전엔 출제 중인 질문이 없으면 여기서 곧바로 한 문항을 뽑아 버렸다
    patchAuData({ qaPool: [...auQaPool, ...fresh], questions: auQuestions, qaEnabled: true });
    setQsetOpen(false); setTab('qa'); setQaNo(null);
    toast(fresh.length
      ? `「${set.name}」에서 새 질문 ${fresh.length}개가 대기 리스트에 담겼습니다${skipped ? ` (중복 ${skipped}개 제외)` : ''} — [질문 받기]로 출제합니다`
      : `「${set.name}」의 질문은 전부 이미 담겨 있습니다`);
  };

  /* 현재 질문 완료 → 대기 풀에서 랜덤으로 다음 질문 출제 (v1.9) */
  const drawNextQuestion = () => {
    if (auQaPool.length === 0) { toast('대기 중인 질문이 없습니다 — 질문 리스트를 추가해 주세요'); return; }
    const i = Math.floor(Math.random() * auQaPool.length);
    const q = auQaPool[i];
    const no = Math.max(0, ...auQuestions.map(x => x.no)) + 1;
    patchAuData({
      qaPool: auQaPool.filter((_, j) => j !== i),
      questions: [{ no, q, date: new Date().toISOString().slice(0, 10), answers: [] }, ...auQuestions],
      qaEnabled: true,
    });
    setQaNo(no);
    toast('다음 질문이 출제되었습니다');
  };

  /* 질문 지우기 — 이미 나온 질문을 **대기 리스트로 되돌린다** (v2.0 사용자 요청).
     건너뛰기와 다른 점: 버리는 게 아니라 풀로 돌아가므로 **나중에 다시 나올 수 있다**.
     다음 질문을 자동으로 뽑지도 않는다 — 「지금은 이 질문 말고」라는 뜻이라 고르는 건 사용자 몫. */
  const returnQuestion = (cur: QaEntry) => {
    const n = answersOf(cur.no).length;
    del.ask('이 질문을 리스트로 되돌리시겠습니까?', () => {
      const rest = auQuestions.filter(q => q.no !== cur.no);
      patchAuData({ questions: rest, qaPool: [...auQaPool, cur.q], qaEnabled: true });
      // 답변은 질문에 딸린 것이라 함께 정리한다 (주인 없는 답이 남지 않게)
      setQaRows(qaRows.filter(r => !(r.relId === rel.id && r.auId === (au?.id ?? 'base') && r.no === cur.no)));
      setQaNo(rest[0]?.no ?? null);
      toast('질문을 리스트로 되돌렸습니다 — 다시 나올 수 있습니다');
    }, n > 0
      ? `이미 달린 답변 ${n}개는 함께 사라집니다. 질문은 대기 리스트로 돌아가 다시 나올 수 있습니다.`
      : '질문이 대기 리스트로 돌아가 다시 나올 수 있습니다.',
    '되돌리기');
  };

  /* 질문 건너뛰기 (v2.0 사용자 요청) — 마음에 안 드는 질문을 아예 버린다.
     대기 풀로 되돌리지 않으므로 다시 나오지 않는다. 이어서 다음 질문을 출제. */
  const skipQuestion = () => {
    const cur = curQa;
    if (!cur) return;
    del.ask('이 질문을 건너뛰시겠습니까?', () => {
      const rest = auQuestions.filter(q => q.no !== cur.no);
      let questions = rest;
      let qaPool = auQaPool;
      if (auQaPool.length > 0) {
        const i = Math.floor(Math.random() * auQaPool.length);
        const no = cur.no;   // 건너뛴 번호를 새 질문이 물려받는다 (v2.1 사용자 요청 — 건너뛰기로 번호가 늘지 않게)
        questions = [{ no, q: auQaPool[i], date: new Date().toISOString().slice(0, 10), answers: [] }, ...rest];
        qaPool = auQaPool.filter((_, j) => j !== i);
      }
      patchAuData({ questions, qaPool, qaEnabled: true });
      setQaRows(qaRows.filter(r => !(r.relId === rel.id && r.auId === (au?.id ?? 'base') && r.no === cur.no)));
      setQaNo(questions[0]?.no ?? null);
      toast(auQaPool.length > 0 ? '건너뛰고 다음 질문을 출제했습니다' : '건너뛰었습니다 — 대기 중인 질문이 없습니다');
    }, answersOf(cur.no).length > 0
      ? `이미 달린 답변 ${answersOf(cur.no).length}개도 함께 사라집니다. 건너뛴 질문은 다시 나오지 않습니다.`
      : '건너뛴 질문은 다시 나오지 않습니다.',
    '건너뛰기');
  };

  // 이 캐릭터로 답할 수 있는가 — 관리자 전부, 회원은 권한(play/edit) 부여된 캐릭터만 (v1.9)
  const canAnswerAs = (cid: string) => {
    if (isAdmin) return true;
    const c = findChar(chars, cid);
    return !!user && !!c && charGrant(c, user.id) !== null;
  };
  const answerableIds = rel.members.map(m => m.charId).filter(canAnswerAs);

  const submitQa = () => {
    const text = qaText.trim();
    const cid = qaChar ?? answerableIds[0];
    if (!text || !cid || !curQa) return;
    if (!canAnswerAs(cid)) { toast('이 캐릭터로 답할 권한이 없습니다'); return; }
    // 자관은 건드리지 않는다 — 답변만 자기 행으로 (v2.0)
    setQaRows([...qaRows, {
      id: newId(), relId: rel.id, auId: au?.id ?? 'base', no: curQa.no,
      charId: cid, text, authorId: user?.id, date: new Date().toISOString(),
    }]);
    setQaText('');
  };

  /* ---------- 답변 수정·삭제·오너 부연 (v1.9 사용자 요청) ----------
     수정: 작성자 본인(구버전 무기록 답변은 관리자) · 삭제: 본인+관리자 · 부연(note): 관리자만 */
  /* 질문에 대한 오너 설명 저장 (v2.0) — 비우면 지운다 */
  const saveQNote = () => {
    if (!qNote) return;
    patchAuData({
      questions: auQuestions.map(q => (q.no === qNote.no ? { ...q, note: qNote.text.trim() || undefined } : q)),
    });
    setQNote(null);
    toast('질문 설명을 저장했습니다');
  };

  const canEditAns = (a: QaAnswer) => (a.authorId ? a.authorId === user?.id : isAdmin);
  const canDelAns = (a: QaAnswer) => isAdmin || (!!a.authorId && a.authorId === user?.id);
  // 분리 저장분(rowId)과 옛 자관 안의 답변(legacyIdx)을 모두 다룬다 (v2.0)
  const saveAnsEdit = () => {
    if (!ansEdit) return;
    const target = answersOf(ansEdit.qNo)[ansEdit.idx];
    if (!target) { setAnsEdit(null); return; }
    const patch = { text: ansEdit.text.trim() || target.text, note: ansEdit.note.trim() || undefined };
    if (target.rowId) {
      setQaRows(qaRows.map(r => (r.id === target.rowId ? { ...r, ...patch } : r)));
    } else {
      patchAuData({
        questions: auQuestions.map(q => q.no === ansEdit.qNo
          ? { ...q, answers: q.answers.map((a, i) => (i === target.legacyIdx ? { ...a, ...patch } : a)) }
          : q),
      });
    }
    setAnsEdit(null);
  };
  const deleteAns = (qNo: number, idx: number) => {
    const target = answersOf(qNo)[idx];
    if (!target) return;
    del.ask('이 답변을 삭제하시겠습니까?', () => {
      if (target.rowId) setQaRows(qaRows.filter(r => r.id !== target.rowId));
      else patchAuData({
        questions: auQuestions.map(q => q.no === qNo
          ? { ...q, answers: q.answers.filter((_, i) => i !== target.legacyIdx) }
          : q),
      });
    });
  };

  const removeMember = (cid: string) => {
    const c = charOf(cid);
    const name = c?.name ?? '멤버';
    del.ask(`멤버 「${name}」를 제거하시겠습니까?`,
      () => updateRel({
        members: rel.members.filter(m => m.charId !== cid),
        // 오른쪽 지정이 걸려 있던 캐릭터가 빠지면 지정도 함께 푼다
        pairRight: rel.pairRight === cid ? undefined : rel.pairRight,
      }),
      c?.own
        // 내 캐릭터 — 이 자관에 등록한 정보만 지운다 (사용자 확정)
        ? '이 자관에 등록한 정보(한마디·키워드·소개·전신·색)만 지웁니다. 캐릭터 자체와 다른 자관의 정보는 그대로입니다.'
        : '자관에서만 빠지며 캐릭터 자체는 삭제되지 않습니다.');
  };

  /* 페어 좌우 배치 (v2.0 사용자 요청) — 예전에는 등록 순서가 곧 자리라, 처음 넣은 캐릭터는
     오른쪽 카드에서 추가해도 무조건 왼쪽에 들어갔다. pairRight로 오른쪽에 둘 캐릭터를 지정한다. */
  // 한마디·대사 색·전신 위치는 AU마다 다를 수 있다 (v2.0) — 이 AU 값이 있으면 그것으로 갈아 끼운다
  const asAu = (m: RelMember | null) => (m && !isBaseAu ? auMember(m, au) : m);
  // 색·배경도 AU마다 따로 (v2.0 사용자 요청) — AU에 정해 둔 게 없으면 자관 기본이 그대로 나온다
  const auSt = auStyle(rel, au);
  // 상단 한마디 — 크기·폰트 (사용자 요청). 기본은 자관 본문 폰트 굵게 12pt (자캐 한마디와 같음)
  const quoteFontOf = (m: RelMember) => ({
    fontFamily: familyOf(m.quoteFontId) ?? familyOf(auBodyFont) ?? 'inherit',
    fontWeight: 700,
    fontSize: `calc(${m.quoteSize ?? 16}px * var(--fs, 1))`,
  });
  // 헤더 밝게 (사용자 요청) — 페이지 바탕색을 덮어 환하게. 30% 이상이면 글자를 테마색으로 (.tone-up)
  const headerTone = auSt.headerTone ?? 50;
  const pairSlots: (RelMember | null)[] = isDuo
    ? (rel.pairRight
      ? [asAu(rel.members.find(m => m.charId !== rel.pairRight) ?? null),
        asAu(rel.members.find(m => m.charId === rel.pairRight) ?? null)]
      : [asAu(rel.members[0] ?? null), asAu(rel.members[1] ?? null)])
    : [];

  /** 이 멤버를 반대쪽 자리로 (좌 ↔ 우).
   *  오른쪽을 왼쪽으로 옮길 때는 **반대쪽 캐릭터를 오른쪽으로 지정**한다 (v2.0 사용자 제보) —
   *  예전에는 지정을 지우기만 해서, 등록 순서상 원래 오른쪽이던 캐릭터(보통 두 번째로 넣은
   *  상대 캐릭터)는 지워도 그대로 오른쪽이라 아무 일도 일어나지 않았다. */
  const moveSide = (cid: string) => {
    const nowRight = pairSlots[1]?.charId === cid;
    const other = rel.members.find(m => m.charId !== cid)?.charId;
    updateRel({ pairRight: nowRight ? other : cid });
  };

  /** 얼굴칸(1:1) 크롭 다시 잡기 — 캐릭터의 3:4 썸네일과 별개로 이 자관에만 저장 (v2.0) */
  /** AU 네모 썸네일 위치 저장 (v2.1) — 원본 네모는 자관의 chipCrop, 그 밖은 그 AU의 thumbCrop (자관 수정 AU의 ✂ 썸네일 크롭과 같은 값) */
  const saveChipCrop = (auIdX: string, c: CropValue) => {
    if (auIdX === 'base') updateRel({ chipCrop: c });
    else updateRel({ aus: rel.aus.map(a => (a.id === auIdX ? { ...a, thumbCrop: c } : a)) });
  };
  const saveFaceCrop = (cid: string, c: CropValue) => {
    /* AU를 보는 중이면 **그 AU에만** 저장 (v2.0 사용자 제보 — 원본에서 위치를 바꾸면 AU도
       같이 바뀌었다). 표시는 auMember가 mset 값을 우선하므로, 정하지 않은 AU는 원본을 따른다 */
    if (!isBaseAu && au) {
      updateRel({
        aus: rel.aus.map(a => (a.id === au.id
          ? { ...a, mset: { ...a.mset, [cid]: { ...a.mset?.[cid], faceCrop: c } } }
          : a)),
      });
      setFaceEdit(null);
      return;
    }
    updateRel({ members: rel.members.map(m => (m.charId === cid ? { ...m, faceCrop: c } : m)) });
    setFaceEdit(null);
  };

  return (
    <section className={`page page-rel-detail ${headerTone >= 30 ? 'tone-up' : ''}`}
      style={{ position: 'relative', ['--rel-veil' as string]: `${headerTone}%` } as React.CSSProperties}>
      <TimelineExportModal open={pngOpen} onClose={() => setPngOpen(false)}
        filename={`${rel.name || 'timeline'}-timeline.png`}
        getList={() => document.querySelector<HTMLElement>('.panel.timeline .tl-list')}
        auHeaderId={(isBaseAu ? rel.headerImgId : (au?.headerImgId ?? undefined)) ?? undefined}
        hasStickers={((isBaseAu ? rel.stickers : au?.stickers) ?? []).length > 0}
        base={(() => {
          const theme = pageColor ?? 'var(--accent)';
          const per = (m: RelMember | null) => (m ? { name: charOf(m.charId)?.name ?? '', font: familyOf(charOf(m.charId)?.fontId) } : undefined);
          return {
            left: isDuo ? per(pairSlots[0]) : undefined,
            right: isDuo ? per(pairSlots[1]) : undefined,
            theme,
          };
        })()} />
      <StickerLayer stickers={(isBaseAu ? rel.stickers : au?.stickers) ?? []} editable={editOn && isAdmin}
        onChange={next => patchAuData({ stickers: next })} />
      {/* 헤더 이미지 (v1.5) — 풀폭 블러 + 아래로 페이드아웃.
          AU별 완전 분리 (v1.9 사용자 확정): AU는 자기 헤더만 — base 것을 물려받지 않음.
          이미지가 없으면 아무것도 안 그리는 게 기본(v2.0) — 다만 자관 수정에서 배경 그라데이션을
          직접 지정해 뒀으면(base 소관, AU 무관) 그걸로 대신한다 */}
      {(() => {
        const hdrId = isBaseAu ? rel.headerImgId : (au?.headerImgId ?? undefined);
        const hdrCrop = isBaseAu ? rel.headerCrop : au?.headerCrop;
        if (hdrId) {
          return (
            <div className="rel-backdrop">
              <div className="img custom">
                <CroppedBlobImg fileRef={hdrId} crop={hdrCrop} ph="" />
              </div>
            </div>
          );
        }
        if (!auSt.headerBgG1 && !auSt.headerBgG2) return null;
        return (
          <div className="rel-backdrop">
            <div className="img custom" style={{
              background: `linear-gradient(${auSt.headerBgAngle ?? 180}deg, ${auSt.headerBgG1 ?? '#3a4150'}, ${auSt.headerBgG2 ?? '#1a1d22'})`,
            }} />
          </div>
        );
      })()}

      {(rel.aus.length > 1 || isAdmin) && (
        <div className="au-list">
          {/* AU 네모에 대표 이미지를 넣는다 (v2.0 사용자 요청 — 색만 들어가 있어 밋밋했다).
              원본은 자관 썸네일(잡아 둔 크롭 그대로), 그 외 AU는 그 AU의 첫 아트 = 대표 이미지.
              등록된 이미지가 없으면 예전처럼 색 플레이스홀더가 그대로 나온다 */}
          {rel.aus.map((a, i) => {
            const isBase = a.id === 'base';
            const thumb = isBase ? (rel.thumbId ?? rel.arts?.[0]) : a.arts?.[0];
            return (
              <div key={a.id} className={`au-item ${auId === a.id ? 'on' : ''}`}
                data-tip={isAdmin && thumb ? '우클릭: 썸네일 위치 조정' : undefined}
                onClick={() => { setAuId(a.id); setArtIdx(0); setQaNo(null); setOneMode(null); }}   /* AU를 바꾸면 그 AU의 처음 보이는 쪽으로 */
                onContextMenu={e => {
                  // 네모(1:1) 안에서 보일 위치를 따로 잡는다 (v2.1 사용자 제보 — 4:3 리스트 크롭·가운데 기본값으로는 윗부분이 잘렸다)
                  if (!isAdmin || !thumb) return;
                  e.preventDefault();
                  setChipEdit({ auId: a.id, ref: thumb, crop: isBase ? (rel.chipCrop ?? rel.thumbCrop) : a.thumbCrop });
                }}>
                <CroppedBlobImg fileRef={thumb} crop={isBase ? (rel.chipCrop ?? rel.thumbCrop) : a.thumbCrop}
                  ph={['cool', 'pale', 'red'][i % 3]} />
                <small>{a.label}</small>
              </div>
            );
          })}
          {isAdmin && (
            <div className="au-item add" data-tip="AU 추가/관리" onClick={() => setAuOpen(true)}>＋</div>
          )}
        </div>
      )}

      {/* 관리자 액션 (좌상단) */}
      {isAdmin && (
        <div className="rel-admin-actions">
          {/* AU 선택 중이면 그 AU의 일러·캐치프레이즈를 편집 (v1.9) */}
          <NavLink className="btn btn-dark" style={{ height: 30, padding: '0 13px', fontSize: 11 }}
            href={`/rels/${rel.id}/edit${isBaseAu ? '' : `?au=${au!.id}`}`}>
            {isBaseAu ? 'EDIT' : `EDIT ${au!.label}`}
          </NavLink>
          {/* AU를 보는 중이면 지워지는 것도 그 AU다 (v2.0 사용자 발견 — 자관이 통째로 지워졌다).
              EDIT은 AU를 따라가는데 DELETE만 안 따라가서, AU 화면에서 누르면 자관 전체가 날아갔다.
              버튼 글씨에도 무엇이 지워지는지 그대로 쓴다 */}
          {/* 자관 전체 삭제는 관리자만 — 지정된 수정 회원은 AU 삭제까지 */}
          {(siteAdmin || !isBaseAu) && (
          <button className="btn btn-dark" style={{ height: 30, padding: '0 13px', fontSize: 11 }}
            onClick={() => (isBaseAu ? setDelAsk(true) : setAuDelAsk(au!.id))}>
            {isBaseAu ? 'DELETE' : `DELETE ${au!.label}`}
          </button>
          )}
        </div>
      )}

      {/* AU 하나만 삭제 (v2.0 사용자 발견) — 자관 삭제와 확실히 구분되게 무엇이 남는지까지 적는다 */}
      <ConfirmModal open={auDelAsk !== null}
        title={`AU 「${rel.aus.find(a => a.id === auDelAsk)?.label ?? ''}」를 삭제하시겠습니까?`}
        body="이 AU의 일러·타임라인·문답이 함께 삭제되며 복구할 수 없습니다. 자관과 다른 AU는 그대로 남습니다."
        onClose={() => setAuDelAsk(null)}
        buttons={[
          { label: 'DELETE', kind: 'accent', onClick: () => {
            const gone = auDelAsk!;
            updateRel({ aus: rel.aus.filter(a => a.id !== gone) });
            // 이 AU에 달렸던 문답 답변도 함께 (주인 없는 줄이 남지 않게)
            setQaRows(qaRows.filter(r => !(r.relId === rel.id && r.auId === gone)));
            if (auId === gone) setAuId('base');
            setAuDelAsk(null);
          } },
          { label: 'CANCEL', kind: 'ghost', onClick: () => setAuDelAsk(null) },
        ]} />

      <ConfirmModal open={delAsk} title="자관을 삭제하시겠습니까?"
        body={`「${rel.name}」 자관 전체가 삭제됩니다 — 타임라인·문답·AU ${rel.aus.length}개가 모두 함께 사라지며 복구할 수 없습니다. 연동된 캐릭터 자체는 삭제되지 않습니다.`}
        onClose={() => setDelAsk(false)}
        buttons={[
          { label: 'DELETE', kind: 'accent', onClick: () => {
            setRels(rels.filter(r => r.id !== rel.id));
            // 자관에 달렸던 문답 답변도 함께 (v2.0 — 따로 저장이라 남기면 주인 없는 줄이 된다)
            setQaRows(qaRows.filter(r => r.relId !== rel.id));
            router.push('/rels');
          } },
          { label: 'CANCEL', kind: 'ghost', onClick: () => setDelAsk(false) },
        ]} />

      <div className="rel-hero">
        {isDuo && pairSlots[0] && (
          <div className={`quote l ${auSt.quoteLine ? 'q-line' : ''}`} style={{
            color: pairSlots[0].quoteColor ?? charOf(pairSlots[0].charId)?.color,
            ...quoteFontOf(pairSlots[0]),
            ['--q-mark' as string]: pairSlots[0].quoteMarkColor ?? charOf(pairSlots[0].charId)?.color,
          } as React.CSSProperties}>{quoteLines(pairSlots[0].quote)}</div>
        )}
        {/* CP/NCP 뱃지 — 자관명 위 가운데 (v2.0 사용자 요청) · 색은 자관 수정에서 */}
        {auCpTag && (
          <div className="cp-top">
            <span className="pill" style={auSt.cpTagBg || auSt.cpTagFg
              ? { background: auSt.cpTagBg, color: auSt.cpTagFg, borderColor: auSt.cpTagBg }
              : undefined}>{CP_LABEL[auCpTag]}</span>
          </div>
        )}
        {/* 자관명·캐치프레이즈 글씨색 — 직접 지정 시 (v1.9 사용자 요청, 미지정: 테마) */}
        {/* 이름 그림자 — 색·강도 직접 지정 (v2.0 사용자 요청, 미지정: 검정 60% · 기존과 동일) */}
        {/* 이름 자체는 AU마다 다르게 붙일 수 있다 (v2.0 사용자 요청) — 안 정했으면 자관 이름 그대로 */}
        <h1 style={{
          fontFamily: familyOf(auFont), color: auSt.nameColor,
          textShadow: `0 4px 30px ${withAlpha(auSt.nameShadowColor ?? '#000000', 0.6 * ((auSt.nameShadow ?? 100) / 100))}`,
        }}>{(!isBaseAu && au?.name?.trim()) || rel.name}</h1>
        <div className="catch" style={{ color: auSt.cpColor }}>
          {au?.catchphrase || rel.catchphrase}
        </div>
        {isDuo && pairSlots[1] && (
          <div className={`quote r ${auSt.quoteLine ? 'q-line' : ''}`} style={{
            color: pairSlots[1].quoteColor ?? charOf(pairSlots[1].charId)?.color,
            ...quoteFontOf(pairSlots[1]),
            ['--q-mark' as string]: pairSlots[1].quoteMarkColor ?? charOf(pairSlots[1].charId)?.color,
          } as React.CSSProperties}>{quoteLines(pairSlots[1].quote)}</div>
        )}
      </div>

      {isDuo ? (
        <div className="rel-body" style={{
          fontFamily: familyOf(auBodyFont),
          // 멤버 카드 글씨색 (사용자 요청) — 안 정했으면 CSS 자동값
          ['--mc-cp' as string]: auSt.mcCpColor, ['--mc-key' as string]: auSt.mcKeyColor, ['--mc-val' as string]: auSt.mcValColor,
        } as React.CSSProperties}>
          {pairSlots[0]
            ? <MiniProf member={pairSlots[0]} char={charOf(pairSlots[0].charId)} isAdmin={isAdmin}
                auUnregistered={auUnregOf(pairSlots[0].charId)}
                side="l" onMoveSide={() => moveSide(pairSlots[0]!.charId)}
                onFaceCrop={ref => setFaceEdit({ charId: pairSlots[0]!.charId, ref, crop: pairSlots[0]!.faceCrop })}
                onGo={() => router.push(charHref(pairSlots[0]!.charId))} href={charHref(pairSlots[0]!.charId)}
                onRemove={() => removeMember(pairSlots[0]!.charId)} />
            : <EmptyCard isAdmin={isAdmin} onAdd={() => setMemberOpen(true)} />}
          <div className={`rel-center ${single ? 'one-mode' : ''}`}
            style={{ background: 'rgba(255,255,255,.04)', border: '1px solid var(--line-dark)' }}>
            {/* 전신 — 등록 이미지(AU별 우선) + 크기/앞뒤는 자관 수정의 미리보기에서 (v1.9) */}
            {pairSlots.map((sl, i) => {
              const cid = sl?.charId ?? '';
              // 전신 위치·크기도 AU 값 우선 (v2.0) — sl이 이미 AU 값으로 갈아 끼운 멤버다
              const m = sl ?? rel.members.find(x => x.charId === cid);
              // AU는 자기 전신만 — base 전신을 물려받지 않음 (v1.9 사용자 확정)
              const fullRef = isBaseAu ? m?.fullImgId : au?.fulls?.[cid];
              if (!fullRef) return null;   // 등록 안 된 전신은 자리도 만들지 않는다
              const front = (auFullFront ?? pairSlots[1]?.charId) === cid;
              return (
                <div key={i} className={`fb fb-${i === 0 ? 'l' : 'r'}`}
                  style={{ background: 'transparent', zIndex: front ? 3 : 2 }}>
                  <FullImg refId={fullRef} scale={m?.fullScale ?? 90} offX={m?.fullOffX ?? 0} offY={m?.fullOffY ?? 0}
                    shadow={fullShadow(auSt.nameShadowColor, auSt.nameShadow)} />
                </div>
              );
            })}
            <div className="single" ref={artBoxRef} style={{ cursor: auArts.length > 1 ? 'var(--cur-pointer,pointer)' : undefined }}
              onClick={() => { const n = auArts.length; if (n > 1) setArtIdx(i => (i + 1) % n); }}
              onContextMenu={e => {
                if (!isAdmin || !curArt) return;
                e.preventDefault();
                setArtCtx({ x: e.clientX, y: e.clientY, ref: curArt });
              }}>
              {auArts.length > 0 ? (
                <>
                  {/* 잡아 둔 위치가 있으면 그대로 (v2.0) — 없으면 예전처럼 통째로 */}
                  <CroppedBlobImg fileRef={auArts[Math.min(artIdx, auArts.length - 1)]} crop={rel.artCrops?.[curArt]} ph="" label="MAIN ILLUST" />
                  {auArts.length > 1 && (
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 44, display: 'flex', justifyContent: 'center', gap: 5, zIndex: 3 }}>
                      {auArts.map((_, i) => (
                        <i key={i} style={{ width: i === Math.min(artIdx, auArts.length - 1) ? 16 : 6, height: 6, borderRadius: 4, background: i === Math.min(artIdx, auArts.length - 1) ? '#fff' : 'rgba(255,255,255,.45)', transition: '.2s' }} />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="ph" style={{ position: 'absolute', inset: 0 }}><span>MAIN ILLUST</span></div>
              )}
            </div>
            {/* 스위치 색 — 자관별 지정(EDIT) 없으면 테마·포인트색 (v1.9).
                전신이 하나도 없으면 고를 것이 없으므로 스위치 자체를 숨긴다 */}
            {hasFull && (
              <div className="illu-toggle seg" style={{
                ['--illu-bg' as string]: auSt.illuBg,
                ['--illu-on' as string]: auSt.illuOn,
              } as React.CSSProperties}>
                <button className={!single ? 'on' : ''} onClick={() => setOneMode(false)}>전신</button>
                <button className={single ? 'on' : ''} onClick={() => setOneMode(true)}>일러스트</button>
              </div>
            )}
          </div>
          {pairSlots[1]
            ? <MiniProf member={pairSlots[1]} char={charOf(pairSlots[1].charId)} isAdmin={isAdmin}
                auUnregistered={auUnregOf(pairSlots[1].charId)}
                side="r" onMoveSide={() => moveSide(pairSlots[1]!.charId)}
                onFaceCrop={ref => setFaceEdit({ charId: pairSlots[1]!.charId, ref, crop: pairSlots[1]!.faceCrop })}
                onGo={() => router.push(charHref(pairSlots[1]!.charId))} href={charHref(pairSlots[1]!.charId)}
                onRemove={() => removeMember(pairSlots[1]!.charId)} />
            : <EmptyCard isAdmin={isAdmin} onAdd={() => setMemberOpen(true)} />}
        </div>
      ) : (
        /* 다인 자관 — 프로토타입 multi-body: 좌 멤버 리스트(430px) + 우 그룹 일러 */
        <div className="multi-body" style={{ fontFamily: familyOf(auBodyFont) }}>
          <div className="panel flush" style={{ padding: '6px 0' }}>
            {rel.members.map(m => {
              const c = charOf(m.charId);
              if (!c) return null;
              const unreg = auUnregOf(m.charId);
              const mm = asAu(m) ?? m;
              const rep = c.thumbId ?? c.arts?.[0];
              return (
                <NavBox key={m.charId} tag="div" href={charHref(m.charId)} className="mrow" style={{ ['--cc' as string]: rgbTriple(c.color) }}>
                  {/* 이미지가 있으면 어두운 자리표시 배경(ph)을 깔지 않는다 — 투명 PNG가 검게 보이던 것.
                      2인 자관 카드와 같이 밝은 바탕에 얹고, 위치는 1:1 얼굴칸 크롭(우클릭 > 썸네일 위치 조정) */}
                  <div className={`face ${rep && !unreg ? 'has-img' : `ph ${c.thumbClass}`}`}
                    onContextMenu={e => {
                      if (!isAdmin || !rep) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setMrowCtx({ x: e.clientX, y: e.clientY, charId: m.charId, ref: rep, crop: mm.faceCrop });
                    }}>
                    {!unreg && rep && (
                      <CroppedBlobImg fileRef={rep} crop={mm.faceCrop ?? c.thumbCrop} ph={c.thumbClass} />
                    )}
                  </div>
                  <div className="nm">
                    {unreg ? (
                      /* AU 프로필 미등록 (v1.9) — 원본 프로필 대신 등록 안내 */
                      <>
                        <b style={{ fontFamily: familyOf(findChar(chars, m.charId)?.fontId) }}>{findChar(chars, m.charId)?.name}</b>
                        <small>이 AU의 프로필 미등록 — 눌러서 등록</small>
                      </>
                    ) : (
                      <>
                        <b style={{ fontFamily: familyOf(c.fontId) }}>{c.name}</b><i>{c.sub}</i>
                        <small>{c.specs.slice(0, 3).map(s => s.value).join(' · ')}</small>
                        {(m.quote || noteOf(m) || m.keywords[0]) && (
                          <span className="ext">{m.quote || noteOf(m) || m.keywords[0]}</span>
                        )}
                      </>
                    )}
                  </div>
                  <div className="gem-mini">
                    {(c.colors ?? []).slice(0, 3).map(p => <i key={p.hex + p.label} style={{ background: p.hex }} />)}
                  </div>
                  {isAdmin && (
                    <span className="rm" data-nonav="" onClick={e => { e.stopPropagation(); removeMember(m.charId); }}>제거</span>
                  )}
                </NavBox>
              );
            })}
            {isAdmin && rel.members.length < 6 && (
              <div className="mrow add" onClick={() => setMemberOpen(true)}>＋ ADD MEMBER (최대 6인)</div>
            )}
          </div>

          {/* 우: 그룹 일러 — 여러 장이면 클릭 넘김 + 도트 */}
          <div className="multi-illust" ref={artBoxRef}
            style={{ cursor: auArts.length > 1 ? 'var(--cur-pointer,pointer)' : undefined }}
            onClick={() => { const n = auArts.length; if (n > 1) setArtIdx(i => (i + 1) % n); }}
            onContextMenu={e => {
              if (!isAdmin || !curArt) return;
              e.preventDefault();
              setArtCtx({ x: e.clientX, y: e.clientY, ref: curArt });
            }}>
            {auArts.length > 0 ? (
              <>
                <CroppedBlobImg fileRef={auArts[Math.min(artIdx, auArts.length - 1)]} crop={rel.artCrops?.[curArt]} ph="" label="GROUP ILLUST" />
                {auArts.length > 1 && (
                  <div style={{ position: 'absolute', left: 0, right: 0, bottom: 14, display: 'flex', justifyContent: 'center', gap: 5, zIndex: 3 }}>
                    {auArts.map((_, i) => (
                      <i key={i} style={{ width: i === Math.min(artIdx, auArts.length - 1) ? 16 : 6, height: 6, borderRadius: 4, background: i === Math.min(artIdx, auArts.length - 1) ? '#fff' : 'rgba(255,255,255,.45)', transition: '.2s' }} />
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="ph" style={{ position: 'absolute', inset: 0 }}><span>GROUP ILLUST</span></div>
            )}
          </div>
        </div>
      )}

      {/* 문서 — 별도 네모 아이콘. 누르면 바로 전체 읽기 화면 (자캐의 아이콘 탭과 같은 모양) */}
      {/* 문서 아이콘 — 전체 읽기 화면으로 / 「링크」 방식이면 걸어 둔 주소를 새 창으로 */}
      {(() => {
        const shown = (rel.docs ?? []).filter(d => (isLinkDoc(d) ? !!d.linkUrl?.trim() : d.html.trim() && d.html.trim() !== '<p></p>'));
        if (!shown.length) return null;
        return (
          <div className="rel-doc-icons">
            {shown.map(d => (
              isLinkDoc(d) ? (
                // 「링크」 문서 — 걸어 둔 주소를 새 탭으로 (진짜 링크라 우클릭 > 새 창 열기도 된다)
                safeHref(normalizeInternalLink(d.linkUrl ?? '')) === '#'
                  ? <button key={d.id} data-tip={d.linkTip?.trim() || d.title || '문서'}>{d.icon}</button>
                  : <NavLink key={d.id} href={safeHref(normalizeInternalLink(d.linkUrl ?? ''))} target="_blank" rel="noopener noreferrer"
                      data-tip={d.linkTip?.trim() || d.title || '문서'}>{d.icon}</NavLink>
              ) : (
                <NavLink key={d.id} href={`/rels/${rel.id}/read?doc=${d.id}`} data-tip={d.title || '문서'}>{d.icon}</NavLink>
              )
            ))}
          </div>
        );
      })()}

      {/* 타임라인 / 페어 문답 탭 (v1.8) */}
      <div className={`panel timeline ${!isDuo ? 'multi' : ''}`} style={{ fontFamily: familyOf(auBodyFont) }}>
        <div className="rel-tabs">
          <button className={tab === 'tl' ? 'on' : ''} onClick={() => setTab('tl')}><span className="lb-pc">TIMELINE</span><span className="lb-m">T</span></button>
          {/* QUESTIONS 섹션은 ＋로 추가해야 생김 (v1.9) — 처음에는 타임라인만 */}
          {qaOn && <button className={tab === 'qa' ? 'on' : ''} onClick={() => setTab('qa')}><span className="lb-pc">QUESTIONS</span><span className="lb-m">Q</span></button>}
          {/* QUESTIONS 탭 숨기기 (v2.1 사용자 요청 — 타임라인만 보이게 되돌리기). 문답 자료는 남고 ＋로 다시 켠다 */}
          {isAdmin && qaOn && (
            <button data-tip="QUESTIONS 탭 숨기기 — 질문·답변은 지워지지 않고 ＋로 다시 켤 수 있습니다" style={{ color: 'var(--faint)', fontSize: 12, padding: '0 6px' }}
              onClick={() => del.ask('QUESTIONS 탭을 숨기시겠습니까?', () => { patchAuData({ qaEnabled: false }); setTab('tl'); },
                '질문·답변 자료는 그대로 남고, 탭 옆 ＋ 로 다시 켤 수 있습니다.', '숨기기')}>✕</button>
          )}
          {isAdmin && !qaOn && (
            <button data-tip="QUESTIONS 섹션 추가" style={{ color: 'var(--faint)', fontSize: 14, padding: '0 6px' }}
              onClick={() => setQsetOpen(true)}>＋</button>
          )}
          {isAdmin && (
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
              {/* 이 줄의 버튼은 홈 공통 버튼과 같은 세로 크기(35px)로 — 탭 줄에서만 작아 보이던 것 */}
              {/* 완성한 타임라인을 이미지(PNG)로 저장 */}
              {tab === 'tl' && auTimeline.length > 0 && !tlSort && (
                <button className="btn btn-ghost" style={{ height: 35, padding: '0 14px', fontSize: 11.5 }} data-tip="타임라인을 PNG 이미지로 저장"
                  onClick={() => setPngOpen(true)}>
                  <span className="lb-pc">⤓ PNG</span><span className="lb-m">⤓</span>
                </button>
              )}
              {tab === 'tl' && auTimeline.length > 1 && (
                <button className={`btn ${tlSort ? 'btn-accent' : 'btn-ghost'}`}
                  style={{ height: 35, padding: '0 14px', fontSize: 11.5 }}
                  onClick={() => setTlSort(v => !v)}>
                  <span className="lb-pc">{tlSort ? '정렬 완료' : '⠿ 정렬'}</span>
                  <span className="lb-m">⠿</span>
                </button>
              )}
              {tab === 'tl'
                ? <button className="btn btn-dark" style={{ height: 35, padding: '0 14px', fontSize: 11.5 }} data-tip="기록 추가" onClick={() => setTlOpen(true)}><span className="lb-pc">＋ ADD RECORD</span><span className="lb-m">＋</span></button>
                : <>
                  <button className="btn btn-ghost" style={{ height: 35, padding: '0 14px', fontSize: 11.5 }} data-tip="질문 리스트 추가" onClick={() => setQsetOpen(true)}><span className="lb-pc">＋ 질문 리스트</span><span className="lb-m">≡</span></button>
                  {/* 되돌리기는 오른쪽 질문 리스트에서 우클릭 (v2.0 사용자 요청) — 여기엔 건너뛰기만 */}
                  {curQa && (
                    <button className="btn btn-ghost" style={{ height: 35, padding: '0 14px', fontSize: 11.5 }}
                      data-tip="이 질문을 아주 버리고 다음 질문으로 — 다시 나오지 않음 (되돌리려면 오른쪽 리스트에서 우클릭)"
                      onClick={skipQuestion}><span className="lb-pc">질문 건너뛰기</span><span className="lb-m">⏭</span></button>
                  )}
                  {/* 대기 풀에서 랜덤 출제 (v1.9) — 리스트를 넣어도 자동 출제되지 않으므로(v2.0)
                      아직 받은 질문이 없을 때는 「질문 받기」로 문구를 바꿔 이 버튼이 시작점임을 알린다 */}
                  {auQaPool.length > 0 && (
                    <button className={curQa ? 'btn btn-ghost' : 'btn btn-dark'} style={{ height: 35, padding: '0 14px', fontSize: 11.5 }}
                      data-tip={`대기 질문 ${auQaPool.length}개`}
                      onClick={drawNextQuestion}>
                      <span className="lb-pc">{curQa ? '완료 — 다음 질문' : '질문 받기'}</span>
                      <span className="lb-m">↻</span>
                    </button>
                  )}
                  <button className="btn btn-dark" style={{ height: 35, padding: '0 14px', fontSize: 11.5 }} data-tip="질문 추가" onClick={() => setQOpen(true)}><span className="lb-pc">＋ ADD QUESTION</span><span className="lb-m">＋</span></button>
                </>}
            </span>
          )}
        </div>

        {tab === 'tl' ? (
          tlSort ? (
            /* 정렬 모드 — 드래그앤드롭으로 순서 변경 (4.5) */
            <DragList
              items={auTimeline.map((item, i) => ({ item, key: `tl-${i}` }))}
              keyOf={x => x.key}
              onReorder={list => patchAuData({ timeline: list.map(x => x.item) })}
              render={({ item }) => (
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', padding: '8px 6px', border: '1.5px dashed var(--line)', borderRadius: 9, marginBottom: 6, background: '#fff' }}>
                  <span className="drag-h">⠿</span>
                  <div style={{ minWidth: 0 }}>
                    {(() => {
                      const sd = tlSidesOf(item, tlSideOf);
                      const era = sd.l.era || sd.r.era;
                      const text = [sd.l.title, sd.r.title].filter(Boolean).join(' / ') || sd.l.desc || sd.r.desc || item.says.map(s => s.text).join(' / ');
                      return (<>
                        {era && <div className="era">{era}</div>}
                        <div style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{text}</div>
                      </>);
                    })()}
                  </div>
                </div>
              )} />
          ) : (
          <div className="tl-list">
            {auTimeline.map((item, i) => {
              /* 수정·삭제는 우클릭 메뉴로 (v2.0 사용자 요청) — 늘 떠 있는 [삭제] 글자는 없앴다 */
              const sd = tlSidesOf(item, tlSideOf);
              const lSays = item.says.filter(sy => tlSideOf(sy.charId) === 'l');
              const rSays = item.says.filter(sy => tlSideOf(sy.charId) === 'r');
              const hasSide = (v: TlSide, n: number) => !!(v.era || v.title || v.desc) || n > 0;
              let hasL = hasSide(sd.l, lSays.length), hasR = hasSide(sd.r, rSays.length);
              if (!hasL && !hasR) { hasL = true; hasR = true; }
              // 원 색 — 한 캐릭터만의 사건: 그 캐릭터 테마색 / 함께 겪은 사건: 페어는 두 캐릭터 색 반반, 다인은 자관 테마색
              //   (예전 페어 항목은 이 선택이 없어서 글이 있는 쪽으로 판단)
              const lCol = charOf(pairSlots[0]?.charId ?? '')?.color ?? '#5d636d';
              const rCol = charOf(pairSlots[1]?.charId ?? '')?.color ?? '#5d636d';
              const themeCol = pageColor ?? 'var(--accent)';
              const half = `linear-gradient(90deg, ${lCol} 50%, ${rCol} 50%)`;
              const dot = item.charId ? (charOf(item.charId)?.color ?? themeCol)
                : !isDuo ? themeCol
                : item.all ? half
                : hasL && hasR ? half : hasL ? lCol : rCol;
              // 칸 맞춤 — 같은 종류(시기·사건·설명·한마디)는 상대가 비어 있어도 좌우가 같은 줄에 놓인다.
              //  한마디: 페어는 왼쪽 n번째·오른쪽 n번째가 같은 줄 / 다인은 한마디마다 차례대로 한 줄씩 아래로
              type Row = { l?: React.ReactNode; r?: React.ReactNode };
              const rows: Row[] = [];
              const textRow = (cls: string, k: 'era' | 'title' | 'desc') => {
                if (!sd.l[k] && !sd.r[k]) return;
                rows.push({
                  l: sd.l[k] ? <div className={cls}>{sd.l[k]}</div> : undefined,
                  r: sd.r[k] ? <div className={cls}>{sd.r[k]}</div> : undefined,
                });
              };
              textRow('era', 'era'); textRow('ttl', 'title'); textRow('desc', 'desc');
              const bub = (s: { charId: string; text: string }, side: 'l' | 'r', j: number) => (
                <div key={j} className={`tl-say ${side}`} style={{ ['--cc' as string]: rgbTriple(charOf(s.charId)?.color ?? '#5d636d') }}>
                  <div className="bub">{s.text}</div>
                </div>
              );
              if (isDuo) {
                for (let k = 0; k < Math.max(lSays.length, rSays.length); k++) {
                  rows.push({ l: lSays[k] ? bub(lSays[k], 'l', k) : undefined, r: rSays[k] ? bub(rSays[k], 'r', k) : undefined });
                }
              } else {
                item.says.forEach((sy, k) => {
                  const side = tlSideOf(sy.charId);
                  rows.push(side === 'l' ? { l: bub(sy, 'l', k) } : { r: bub(sy, 'r', k) });
                });
              }
              return (
                <div className="tl-item" key={i}
                  onContextMenu={e => {
                    if (!isAdmin) return;
                    e.preventDefault();
                    setTlCtx({ x: e.clientX, y: e.clientY, idx: i });
                  }}>
                  <i className="tl-dot" style={{ background: dot, gridRow: 1, gridColumn: 2 }} />
                  {rows.map((row, n) => (
                    <React.Fragment key={n}>
                      {row.l && <div className="tl-cell l" style={{ gridRow: n + 1, gridColumn: 1 }}>{row.l}</div>}
                      {row.r && <div className="tl-cell r" style={{ gridRow: n + 1, gridColumn: 3 }}>{row.r}</div>}
                    </React.Fragment>
                  ))}
                </div>
              );
            })}
            {auTimeline.length === 0 && <p className="hint">타임라인이 비어 있습니다 — 우상단 [＋ ADD RECORD]로 추가</p>}
          </div>
          )
        ) : (
          <div className="qa-wrap">
            <div className="qa-today">
              {curQa ? (
                <>
                  {/* 스크롤은 여기까지 — 입력란은 밖에 두어 답변이 길어져도 자리를 지킨다 (v2.0 사용자 발견) */}
                  <div className="qa-answers" ref={ansRef} onScroll={onAnsScroll}>
                  <div className="qa-no">TODAY&apos;S QUESTION · Q.{String(curQa.no).padStart(3, '0')}
                    {/* 질문에 대한 오너 설명 — 관리자만 작성 (v2.0 사용자 요청) */}
                    {isAdmin && (
                      <small style={{ cursor: 'var(--cur-pointer,pointer)', color: 'var(--accent)', marginLeft: 8, fontWeight: 400, letterSpacing: 0 }}
                        onClick={() => setQNote({ no: curQa.no, text: curQa.note ?? '' })}>
                        {curQa.note ? '설명 수정' : '＋ 설명'}
                      </small>
                    )}
                  </div>
                  <div className="qa-q">{curQa.q}</div>
                  {curQa.note && <div className="qa-note">{curQa.note}</div>}
                  {/* 날짜만, 오른쪽 정렬 (v1.9 사용자 피드백) */}
                  <div className="qa-date" style={{ textAlign: 'right' }}>{curQa.date.replace(/-/g, '.')}</div>
                  {qaHidden && <div className="qa-locked">비공개 답변</div>}
                  {!qaHidden && curAnswers.map((a, i) => {
                    const c = charOf(a.charId);
                    return (
                      <div key={i} className={`qa-ans ${sideOf(a.charId) === 'r' ? 'r' : ''}`}
                        style={{ ['--cc' as string]: rgbTriple(c?.color ?? '#5d636d') }}
                        /* 수정·부연·삭제는 우클릭 메뉴로 — 늘 떠 있으면 답변 줄이 난잡해진다 (사용자 확정) */
                        onContextMenu={e => {
                          if (!(canEditAns(a) || isAdmin || canDelAns(a))) return;
                          e.preventDefault();
                          setAnsCtx({ x: e.clientX, y: e.clientY, idx: i });
                        }}>
                        {/* 같은 캐릭터가 연달아 답하면 이름을 한 번만 (v2.0 사용자 요청) */}
                        {curAnswers[i - 1]?.charId !== a.charId && (
                          <div className="who" style={{ fontFamily: familyOf(c?.fontId) }}>{c?.name}</div>
                        )}
                        <div className="bub" {...(a.note ? { 'data-note': a.note } : {})}>{a.text}</div>
                      </div>
                    );
                  })}
                  </div>
                  {!qaHidden && answerableIds.length > 0 && (
                    <div className="qa-input">
                      {/* 페어: 클릭 순환 · 다인: 드롭다운으로 선택 (v1.9 사용자 확정) — 권한 있는 캐릭터만 */}
                      <div className="char-pick" onClick={e => {
                        if (isDuo && answerableIds.length > 1) {
                          const cur = qaChar ?? answerableIds[0];
                          setQaChar(answerableIds[(answerableIds.indexOf(cur) + 1) % answerableIds.length]);
                        } else if (answerableIds.length > 1) {
                          if (qaPickPos) { setQaPickPos(null); return; }
                          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                          const h = answerableIds.length * 34 + 10;
                          setQaPickPos({ left: r.left, top: Math.max(8, r.top - h - 6) });
                        }
                      }}>
                        <CharFace c={charOf(qaChar ?? answerableIds[0])} className="f" />
                        <small style={{ fontFamily: familyOf(charOf(qaChar ?? answerableIds[0])?.fontId) }}>
                          {charOf(qaChar ?? answerableIds[0])?.name}{answerableIds.length > 1 ? ' ▾' : ''}
                        </small>
                        {qaPickPos && createPortal(
                          <div className="k-sel-pop" style={{ position: 'fixed', left: qaPickPos.left, top: qaPickPos.top, minWidth: 150, zIndex: 120 }}>
                            {answerableIds.map(cid => {
                              const c = charOf(cid);
                              return (
                                <div key={cid} style={{ display: 'flex', gap: 8, alignItems: 'center' }}
                                  onClick={e2 => { e2.stopPropagation(); setQaChar(cid); setQaPickPos(null); }}>
                                  <CharFace c={c} style={{ width: 20, height: 20, borderRadius: 6, flexShrink: 0 }} />
                                  <span style={{ fontFamily: familyOf(c?.fontId) }}>{c?.name}</span>
                                </div>
                              );
                            })}
                          </div>,
                          document.body,
                        )}
                      </div>
                      <textarea
                        className="k-textarea" style={{ minHeight: 42 }}
                        placeholder="줄바꿈은 Shift+Enter · Enter로 등록"
                        value={qaText}
                        onChange={e => setQaText(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitQa(); }
                        }}
                      />
                    </div>
                  )}
                </>
              ) : (
                <p className="hint">등록된 문답이 없습니다 — 우상단 [＋ 질문 추가]로 시작해 보세요</p>
              )}
            </div>
            <div className="qa-list">
              <div className="qa-search">
                <span>⌕</span>
                <input placeholder="질문 검색" value={qaQuery} onChange={e => setQaQuery(e.target.value)} />
              </div>
              <div className="qa-scroll">
                {qaFiltered.map(q => (
                  /* 우클릭 — 메뉴에서 「리스트로 되돌리기」를 고르면 확인 모달이 뜬다 (v2.0 사용자 요청 —
                     바로 모달이 뜨는 것보다 한 단계 거치는 쪽이 실수로 우클릭했을 때 안전하다).
                     지금 보고 있는 질문이 아니어도 리스트에서 바로 고를 수 있다 */
                  <div key={q.no} className={`qa-item ${curQa?.no === q.no ? 'on' : ''}`} onClick={() => setQaNo(q.no)}
                    data-tip={isAdmin ? '우클릭 — 리스트로 되돌리기' : undefined}
                    onContextMenu={e => { if (!isAdmin) return; e.preventDefault(); setQaCtx({ x: e.clientX, y: e.clientY, no: q.no }); }}>
                    <b>Q.{String(q.no).padStart(3, '0')} {q.q}</b>
                    <small>{q.date.slice(5).replace('-', '.')} · 답변 {answersOf(q.no).length}</small>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 역극 · 로그 연동 리스트 (4.5) — 역극: 내 참여 방 + 공개 전환된 완결 방.
          AU마다 숨길 수 있다 (v2.0 사용자 요청 — AU 관리의 체크박스). 둘 다 숨기면 칸 자체가 없다 */}
      {!(au?.hideRp && au?.hideLog) && (
      <div className="g2" style={{ marginTop: 16 }}>
        {!au?.hideRp && (
        <div className="panel widget" style={{ margin: 0, ...(au?.hideLog ? { gridColumn: '1/-1' } : null) }}>
          <h4>역극 <NavLink className="more" href="/rp">더보기 ›</NavLink></h4>
          {relRooms.length > 0 ? (() => {
            // 가장 최근 방 하나만 — 나머지는 「외 n개」 (줄이 늘어나 옆 칸까지 길어지는 것을 막는다)
            const top = [...relRooms].sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''))[0];
            return (
              <>
                <NavBox key={top.id} tag="div" href="/rp" className="dday-row" style={{ cursor: 'var(--cur-pointer,pointer)', borderBottom: 'none' }}>
                  <span style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{top.title}</span>
                    {relRooms.length > 1 && <small style={{ fontSize: 10.5, color: 'var(--faint)', flexShrink: 0 }}>외 {relRooms.length - 1}개</small>}
                  </span>
                  <b style={{ fontSize: 11, color: 'var(--faint)', flexShrink: 0 }}>
                    {top.status === 'done' ? (top.isPublic ? '완결 · 공개' : '완결') : '진행중'}
                  </b>
                </NavBox>
              </>
            );
          })() : (
            <p className="hint" style={{ margin: 0 }}>이 자관 기반으로 진행된 역극이 여기에 표시됩니다</p>
          )}
        </div>
        )}
        {!au?.hideLog && (
        <div className="panel widget" style={{ margin: 0, ...(au?.hideRp ? { gridColumn: '1/-1' } : null) }}>
          <h4>로그 <NavLink className="more" href={`/trpg?rel=${rel.id}&au=${auId}`}>더보기 ›</NavLink></h4>
          {relLogs.length > 0 ? (() => {
            // 가장 최근 로그 하나만 (날짜 최신순, 날짜가 같거나 없으면 목록 앞쪽) — 나머지는 「외 n개」
            const top = relLogs.map((l, i) => ({ l, i })).sort((a, b) => (b.l.date ?? '').localeCompare(a.l.date ?? '') || a.i - b.i)[0].l;
            return (
              <>
                <NavBox key={top.id} tag="div" href={logPath(top)} className="dday-row" style={{ cursor: 'var(--cur-pointer,pointer)', borderBottom: 'none' }}>
                  {/* 번호 없이 제목만 — 연동 리스트에서는 순번이 의미가 없다 (사용자 확정) */}
                  <span style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{top.title}</span>
                    {relLogs.length > 1 && <small style={{ fontSize: 10.5, color: 'var(--faint)', flexShrink: 0 }}>외 {relLogs.length - 1}개</small>}
                  </span>
                  <b style={{ fontSize: 11, color: 'var(--faint)', flexShrink: 0 }}>{top.date?.replace(/-/g, '.') ?? ''}</b>
                </NavBox>
              </>
            );
          })() : <p className="hint" style={{ margin: 0 }}>연동된 로그가 없습니다 — 로그 등록 시 자관을 선택하면 여기에 표시</p>}
        </div>
        )}
      </div>
      )}

      {/* ---------- 멤버 추가 모달 ---------- */}
      <Modal open={memberOpen} onClose={() => setMemberOpen(false)} small title="멤버 추가"
        dirty={!!(mCharId || mName || mQuote)}
        desc="내 캐릭터를 연동하거나, 상대(타인) 캐릭터를 간단 등록 — 상대 캐릭터는 내 캐릭터 리스트에 표시되지 않음"
        actions={<>
          <button className="btn btn-ghost" onClick={() => setMemberOpen(false)}>CANCEL</button>
          <button className="btn btn-dark" onClick={addMember}>ADD</button>
        </>}>
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 16 }}>
            <KRadio name="mm" value="exist" current={mMode} onChange={v => setMMode(v as 'exist')} label="기존 캐릭터" />
            <KRadio name="mm" value="new" current={mMode} onChange={v => setMMode(v as 'new')} label="새 상대 캐릭터" />
          </div>
          {mMode === 'exist' ? (
            <div>
              {/* 검색형 선택 — 인풋으로 거르고 아래 리스트에서 클릭 */}
              <KInput placeholder="캐릭터 검색" value={mQuery} onChange={e => setMQuery(e.target.value)} />
              <div style={{ marginTop: 6, maxHeight: 190, overflowY: 'auto', border: '1.5px solid var(--line)', borderRadius: 9 }}>
                {candidates
                  .filter(c => {
                    const s = mQuery.trim().toLowerCase();
                    return !s || c.name.toLowerCase().includes(s) || (c.sub ?? '').toLowerCase().includes(s);
                  })
                  .map(c => (
                    <div key={c.id} onClick={() => setMCharId(mCharId === c.id ? '' : c.id)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 8, padding: '8px 11px', cursor: 'var(--cur-pointer,pointer)',
                        background: mCharId === c.id ? 'rgba(127,127,127,.12)' : undefined,
                        borderBottom: '1px dashed var(--line)', transition: '.13s',
                      }}>
                      <i style={{ width: 9, height: 9, borderRadius: '50%', background: c.color, fontStyle: 'normal', flexShrink: 0 }} />
                      <b style={{ fontSize: 12.5 }}>{c.name}</b>
                      <small style={{ color: 'var(--faint)', fontSize: 10.5 }}>{c.sub}{!c.own && ' · 상대'}</small>
                      {mCharId === c.id && <span style={{ marginLeft: 'auto', color: 'var(--accent)', fontWeight: 700 }}>✓</span>}
                    </div>
                  ))}
                {candidates.length === 0 && <p className="hint" style={{ padding: 10 }}>추가할 수 있는 캐릭터가 없습니다</p>}
              </div>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8 }}>
                <KInput placeholder="이름" value={mName} onChange={e => setMName(e.target.value)} />
                <KInput placeholder="한 줄 소개 (선택)" value={mSub} onChange={e => setMSub(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end' }}>
                <span className="cp-lb">테마색</span>
                <ColorField value={mColor} onChange={setMColor} />
              </div>
              {/* 회원 권한 — 역극 플레이 / 편집까지 (3차 회원-캐릭터 연결, v1.9) */}
              <div>
                <label className="k-label" style={{ marginBottom: 7 }}>회원 권한 (선택)</label>
                <GrantsEditor value={mGrants} onChange={setMGrants} />
              </div>
            </>
          )}
          <KInput placeholder="캐릭터 한마디 (선택 — 타이틀 옆 인용구)" value={mQuote} onChange={e => setMQuote(e.target.value)} />
        </div>
      </Modal>

      {/* ---------- 타임라인 항목 추가 모달 (가운데 · 한마디 핑퐁 다중) ---------- */}
      <Modal open={tlOpen} onClose={closeTl} title={tlEditIdx == null ? '타임라인 항목 추가' : '타임라인 항목 수정'}
        desc="왼쪽(관리자 캐릭터)·오른쪽(상대 캐릭터) 글을 따로 적습니다 — 한쪽만 채우면 그쪽에만 표시 · 시기 라벨은 선택"
        dirty={!!(tL.era || tL.title || tL.desc || tR.era || tR.title || tR.desc || tSays.some(x => x.text))}
        actions={<>
          <button className="btn btn-ghost" onClick={closeTl}>CANCEL</button>
          <button className="btn btn-dark" onClick={addTlItem}>{tlEditIdx == null ? 'ADD' : 'SAVE'}</button>
        </>}>
        <div style={{ display: 'grid', gap: 10 }}>
          {/* 누구의 사건인지 — 함께 겪은 사건 / 한 캐릭터의 사건 (원 색이 달라진다) */}
          <KSelect value={tWho} onChange={v => setTWho(v)}
            options={[
              { value: '', label: '함께 겪은 사건' },
              ...(isDuo ? pairSlots.filter((m): m is RelMember => !!m) : rel.members)
                .map(m => ({ value: m.charId, label: `${charOf(m.charId)?.name ?? m.charId}의 사건` })),
            ]} />
          {([['l', tL, setTL], ['r', tR, setTR]] as const).filter(([sd]) => !tWho || tlSideOf(tWho) === sd).map(([sd, v, set]) => {
            const nm = isDuo ? charOf(pairSlots[sd === 'l' ? 0 : 1]?.charId ?? '')?.name : (tWho ? charOf(tWho)?.name : undefined);
            return (
              <div key={sd} style={{ display: 'grid', gap: 7, padding: 10, border: '1.5px solid var(--line)', borderRadius: 9 }}>
                <label className="k-label" style={{ margin: 0 }}>
                  {sd === 'l' ? '왼쪽' : '오른쪽'} — {nm ?? (sd === 'l' ? '관리자 캐릭터' : '상대 캐릭터')}
                </label>
                <KInput placeholder="시기 라벨 (선택)" value={v.era} onChange={e => set({ ...v, era: e.target.value })} />
                <KInput placeholder="사건 (볼드로 표시)" value={v.title} onChange={e => set({ ...v, title: e.target.value })} />
                <KTextarea placeholder="설명 (작은 글씨)" value={v.desc} onChange={e => set({ ...v, desc: e.target.value })} style={{ minHeight: 64 }} />
              </div>
            );
          })}
          <label className="k-label" style={{ margin: 0 }}>한마디 — 캐릭터를 바꿔가며 주고받는 대화로 쌓을 수 있습니다</label>
          {tSays.map(s => (
            <div key={s.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <KSelect minWidth={130} value={s.charId} placeholder="발화 캐릭터"
                onChange={v => setTSays(l => l.map(x => x.id === s.id ? { ...x, charId: v } : x))}
                options={rel.members.map(m => {
                  const c = charOf(m.charId);
                  return { value: m.charId, label: c?.name ?? m.charId };
                })} />
              <KInput placeholder="대사" value={s.text}
                onChange={e => setTSays(l => l.map(x => x.id === s.id ? { ...x, text: e.target.value } : x))} />
              <span className="fx" onClick={() => setTSays(l => l.filter(x => x.id !== s.id))}>✕</span>
            </div>
          ))}
          <button className="btn btn-ghost" style={{ padding: '5px 12px', fontSize: 11, justifySelf: 'center' }}
            onClick={() => {
              // 새 줄의 기본 화자는 직전 화자와 번갈아 (핑퐁)
              const last = tSays[tSays.length - 1]?.charId;
              const ids = rel.members.map(m => m.charId);
              const next = last ? ids[(ids.indexOf(last) + 1) % ids.length] : ids[0] ?? '';
              setTSays(l => [...l, { id: newId(), charId: next, text: '' }]);
            }}>＋ ADD LINE</button>
        </div>
      </Modal>

      {/* ---------- 질문 추가 모달 ---------- */}
      {/* ---------- AU 추가/관리 모달 (v1.8 — AU별 이미지·카드 분리는 후속) ---------- */}
      <Modal open={auOpen} onClose={() => setAuOpen(false)} small title="AU 관리"
        dirty={!!(auLabel || auCatch)}
        desc="AU를 클릭하면 프로필 전체(일러·타임라인·문답·CP/NCP)가 그 AU의 것으로 전환됩니다 — 일러·캐치프레이즈는 그 AU를 선택한 상태에서 EDIT"
        actions={<button className="btn btn-dark" onClick={() => setAuOpen(false)}>닫기</button>}>
        <div style={{ display: 'grid', gap: 8 }}>
          {rel.aus.map(a => (
            <div key={a.id} style={{ display: 'grid', gap: 7, padding: '9px 11px', border: '1.5px solid var(--line)', borderRadius: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {/* AU 이름·캐치프레이즈는 등록할 때만 받고 그 뒤로는 고칠 곳이 없었다 (v2.0 사용자 발견).
                    등록 폼과 같은 자리에서 바로 고치게 한다 — 자관 질문 세트 이름과 같은 방식 */}
                <KInput value={a.label}
                  onChange={e => updateRel({ aus: rel.aus.map(x => (x.id === a.id ? { ...x, label: e.target.value } : x)) })}
                  style={{ width: 110, fontSize: 12, padding: '5px 9px', flexShrink: 0 }} />
                <KInput value={a.id === 'base' ? rel.catchphrase : a.catchphrase} placeholder="캐치프레이즈"
                  onChange={e => {
                    const v = e.target.value;
                    // 원본의 캐치프레이즈는 자관 본체에 있다 — 둘이 어긋나지 않게 함께 고친다
                    updateRel({
                      ...(a.id === 'base' ? { catchphrase: v } : {}),
                      aus: rel.aus.map(x => (x.id === a.id ? { ...x, catchphrase: v } : x)),
                    });
                  }}
                  style={{ fontSize: 11.5, padding: '5px 9px', minWidth: 0, flex: 1 }} />
                {/* AU별 CP/NCP — 이름 줄 오른쪽 정렬 (v1.9 사용자 요청) */}
                <div className="mini-seg" style={{ marginLeft: 'auto', flexShrink: 0 }}>
                  {(['cp', 'ncp'] as RelCpTag[]).map(t => (
                    <button key={t} className={(a.cp ?? rel.cp) === t ? 'on' : ''}
                      onClick={() => updateRel({ aus: rel.aus.map(x => (x.id === a.id ? { ...x, cp: t } : x)) })}>{CP_LABEL[t]}</button>
                  ))}
                </div>
                {a.id !== 'base' && (
                  <>
                    {/* 순서 변경 (v2.0 사용자 요청) — 원본(base)은 항상 맨 앞 고정 */}
                    <span className="fx" style={{ flexShrink: 0, opacity: rel.aus.indexOf(a) <= 1 ? .3 : 1 }}
                      data-tip="위로"
                      onClick={() => {
                        const i = rel.aus.findIndex(x => x.id === a.id);
                        if (i <= 1) return;   // 0 = base
                        const next = [...rel.aus];
                        [next[i - 1], next[i]] = [next[i], next[i - 1]];
                        updateRel({ aus: next });
                      }}>▲</span>
                    <span className="fx" style={{ flexShrink: 0, opacity: rel.aus.indexOf(a) >= rel.aus.length - 1 ? .3 : 1 }}
                      data-tip="아래로"
                      onClick={() => {
                        const i = rel.aus.findIndex(x => x.id === a.id);
                        if (i < 1 || i >= rel.aus.length - 1) return;
                        const next = [...rel.aus];
                        [next[i], next[i + 1]] = [next[i + 1], next[i]];
                        updateRel({ aus: next });
                      }}>▼</span>
                    <span className="fx" style={{ flexShrink: 0 }}
                      onClick={() => del.ask(`AU 「${a.label}」를 삭제하시겠습니까?`, () => {
                        updateRel({ aus: rel.aus.filter(x => x.id !== a.id) });
                        if (auId === a.id) setAuId('base');
                      }, '이 AU의 일러·타임라인·문답이 함께 삭제되며 복구할 수 없습니다.')}>✕</span>
                  </>
                )}
              </div>
              {/* 상세 하단의 연동 리스트 숨김 (v2.0 사용자 요청) — 이 AU를 보는 동안만 적용 */}
              <div style={{ display: 'flex', gap: 16 }}>
                <KCheck label={<span style={{ fontSize: 11.5 }}>역극 리스트 숨김</span>} checked={!!a.hideRp}
                  onChange={v => updateRel({ aus: rel.aus.map(x => (x.id === a.id ? { ...x, hideRp: v || undefined } : x)) })} />
                <KCheck label={<span style={{ fontSize: 11.5 }}>로그 리스트 숨김</span>} checked={!!a.hideLog}
                  onChange={v => updateRel({ aus: rel.aus.map(x => (x.id === a.id ? { ...x, hideLog: v || undefined } : x)) })} />
              </div>
            </div>
          ))}
          <div style={{ display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <KInput placeholder="AU 이름" value={auLabel} onChange={e => setAuLabel(e.target.value)} style={{ maxWidth: 130 }} />
              <KInput placeholder="캐치프레이즈" value={auCatch} onChange={e => setAuCatch(e.target.value)} />
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <div className="mini-seg">
                {(['cp', 'ncp'] as RelCpTag[]).map(t => (
                  <button key={t} className={auCp === t ? 'on' : ''} onClick={() => setAuCp(t)}>{CP_LABEL[t]}</button>
                ))}
              </div>
              <button className="btn btn-dark" style={{ whiteSpace: 'nowrap', marginLeft: 'auto' }} onClick={() => {
                if (!auLabel.trim()) { toast('AU 이름을 입력해 주세요'); return; }
                const na: RelAu = { id: newId(), label: auLabel.trim(), catchphrase: auCatch.trim(), cp: auCp, timeline: [], questions: [] };
                updateRel({ aus: [...rel.aus, na] });
                setAuLabel(''); setAuCatch('');
              }}>＋ ADD AU</button>
            </div>
          </div>
        </div>
      </Modal>

{/* 중앙 일러 우클릭 — 상세에 보일 위치 (v2.0 사용자 요청). 여러 장이면 보고 있는 장 */}
      {artCtx && createPortal(
        <div className="ctx-menu on" style={{ left: artCtx.x, top: artCtx.y }} onClick={e => e.stopPropagation()}>
          <div className="ctx-ttl">중앙 일러{auArts.length > 1 ? ` ${Math.min(artIdx, auArts.length - 1) + 1}/${auArts.length}` : ''}</div>
          <button onClick={() => { setArtCropOpen({ ref: artCtx.ref, ratio: artBoxRatio() }); setArtCtx(null); }}>
            이미지 위치 조정
          </button>
          {rel.artCrops?.[artCtx.ref] && (
            <button onClick={() => { saveArtCrop(artCtx.ref, undefined); setArtCtx(null); }}>위치 지정 해제</button>
          )}
        </div>,
        document.body,
      )}
      {artCropOpen && (
        <RelArtCropModal fileRef={artCropOpen.ref} ratio={artCropOpen.ratio} crop={rel.artCrops?.[artCropOpen.ref]}
          onClose={() => setArtCropOpen(null)}
          onApply={c => { saveArtCrop(artCropOpen.ref, c); setArtCropOpen(null); }} />
      )}

      {/* ---------- QUESTIONS 섹션 추가 — 질문 리스트 선택 (v1.9) ---------- */}
      <Modal open={qsetOpen} onClose={() => setQsetOpen(false)} small title="질문 리스트 추가"
        desc="환경설정 > 자관 질문의 세트에서 골라 현재 AU의 QUESTIONS에 넣습니다"
        actions={<button className="btn btn-ghost" onClick={() => setQsetOpen(false)}>CANCEL</button>}>
        <div style={{ display: 'grid', gap: 8 }}>
          {[...qsets].sort((a, b) => (a.cat === (auCpTag ?? 'cp') ? -1 : 0) - (b.cat === (auCpTag ?? 'cp') ? -1 : 0)).map(s => (
            <button key={s.id} type="button" onClick={() => addQuestionSet(s)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 13px', textAlign: 'left',
                border: '1.5px solid var(--line)', borderRadius: 9, transition: '.13s', width: '100%',
              }}>
              <span className="pill dark">{CP_LABEL[s.cat]}</span>
              <b style={{ fontSize: 12.5 }}>{s.name}</b>
              <small style={{ marginLeft: 'auto', color: 'var(--faint)', fontSize: 10.5 }}>질문 {s.questions.length}개</small>
            </button>
          ))}
          {qsets.length === 0 && <p className="hint" style={{ margin: 0 }}>환경설정 &gt; 자관 질문에서 세트를 먼저 만들어 주세요</p>}
          {/* QUESTIONS 섹션이 아직 없을 때만 — 이미 있으면 리스트 추가 용도뿐 (v1.9 사용자 지적) */}
          {!qaOn && (
            /* 세트 버튼과 같은 세로폭 (v1.9 사용자 피드백) */
            <button type="button" className="btn btn-ghost"
              style={{ padding: '10px 13px', fontSize: 12, justifyContent: 'center', width: '100%' }}
              onClick={() => addQuestionSet(null)}>빈 섹션으로 시작</button>
          )}
        </div>
      </Modal>

      <Modal open={qOpen} onClose={() => setQOpen(false)} small title="질문 추가"
        dirty={!!qText}
        desc="이 자관의 문답 질문을 등록 — 문항 풀·랜덤 출제 관리는 환경설정에서 (후속)"
        actions={<>
          <button className="btn btn-ghost" onClick={() => setQOpen(false)}>CANCEL</button>
          <button className="btn btn-dark" onClick={addQuestion}>ADD</button>
        </>}>
        <KTextarea placeholder="질문" value={qText}
          onChange={e => setQText(e.target.value)} style={{ minHeight: 60 }} />
      </Modal>
      {/* 답변 수정·오너 부연 (v1.9) — 텍스트는 작성자 본인, 부연설명은 관리자 */}
      <Modal open={ansEdit !== null} onClose={() => setAnsEdit(null)} small
        title={ansEdit && canEditAns(curAnswers[ansEdit.idx] ?? { charId: '', text: '' }) ? '답변 수정 · 부연설명' : '부연설명'}
        dirty={!!ansEdit}
        actions={<>
          <button className="btn btn-ghost" onClick={() => setAnsEdit(null)}>CANCEL</button>
          <button className="btn btn-dark" onClick={saveAnsEdit}>SAVE</button>
        </>}>
        {ansEdit && (
          <div style={{ display: 'grid', gap: 9 }}>
            {canEditAns(curAnswers[ansEdit.idx] ?? { charId: '', text: '' }) && (
              <KTextarea value={ansEdit.text} onChange={e => setAnsEdit(s => s && { ...s, text: e.target.value })}
                style={{ minHeight: 60 }} />
            )}
            {/* 부연설명은 **답변을 고칠 수 있는 사람**이면 쓸 수 있다 (v2.0 사용자 발견).
                예전엔 관리자만 가능해서, 캐릭터 권한을 받아 답변을 단 회원은 자기 답변에조차
                부연을 못 달았다 — 답변은 되는데 설명만 안 되는 건 앞뒤가 안 맞는다 */}
            {(isAdmin || canEditAns(curAnswers[ansEdit.idx] ?? { charId: '', text: '' })) && (
              <div>
                <label className="k-label" style={{ marginBottom: 5 }}>부연설명 — 말풍선에 마우스를 올리면 표시 (비우면 없음)</label>
                <KTextarea value={ansEdit.note} onChange={e => setAnsEdit(s => s && { ...s, note: e.target.value })}
                  style={{ minHeight: 46 }} />
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* 질문에 대한 오너 설명 (v2.0) — 답변의 부연과 달리 질문 아래에 그대로 보인다 */}
      <Modal open={qNote !== null} onClose={() => setQNote(null)} small title="질문 설명"
        desc="이 질문이 왜 나왔는지, 어떤 맥락인지 — 질문 아래에 그대로 표시됩니다"
        dirty={!!qNote?.text}
        actions={<>
          <button className="btn btn-ghost" onClick={() => setQNote(null)}>CANCEL</button>
          <button className="btn btn-dark" onClick={saveQNote}>SAVE</button>
        </>}>
        {qNote && (
          <div>
            <label className="k-label" style={{ marginBottom: 5 }}>설명 (비우면 표시하지 않습니다)</label>
            <KTextarea value={qNote.text} onChange={e => setQNote(s => s && { ...s, text: e.target.value })}
              style={{ minHeight: 70 }} />
          </div>
        )}
      </Modal>

      {/* 답변 우클릭 메뉴 (v2.0) — 수정·부연·삭제 */}
      {/* 타임라인 우클릭 메뉴 (v2.0) */}
      {tlCtx && auTimeline[tlCtx.idx] && createPortal(
        <div className="ctx-menu on" style={{ left: tlCtx.x, top: tlCtx.y }} onClick={e => e.stopPropagation()}>
          <div className="ctx-ttl">{auTimeline[tlCtx.idx].era || '타임라인 항목'}</div>
          <button onClick={() => { const i = tlCtx.idx; setTlCtx(null); openTlEdit(i); }}>수정</button>
          <button className="danger" onClick={() => {
            const i = tlCtx.idx;
            setTlCtx(null);
            del.ask('타임라인 항목을 삭제하시겠습니까?',
              () => patchAuData({ timeline: auTimeline.filter((_, j) => j !== i) }));
          }}>삭제</button>
        </div>,
        document.body,
      )}

      {/* 질문 우클릭 메뉴 (v2.0 사용자 요청) — 여기서 골라야 확인 모달이 뜬다 */}
      {qaCtx && createPortal(
        <div className="ctx-menu on" style={{ left: qaCtx.x, top: qaCtx.y }} onClick={e => e.stopPropagation()}>
          <div className="ctx-ttl">Q.{String(qaCtx.no).padStart(3, '0')}</div>
          <button className="danger" onClick={() => {
            const q = auQuestions.find(x => x.no === qaCtx.no);
            setQaCtx(null);
            if (q) returnQuestion(q);
          }}>리스트로 되돌리기</button>
        </div>,
        document.body,
      )}

      {ansCtx && curQa && curAnswers[ansCtx.idx] && createPortal(
        (() => {
          const a = curAnswers[ansCtx.idx];
          return (
            <div className="ctx-menu on" style={{ left: ansCtx.x, top: ansCtx.y }} onClick={e => e.stopPropagation()}>
              <div className="ctx-ttl">{charOf(a.charId)?.name ?? '답변'}</div>
              {(canEditAns(a) || isAdmin) && (
                <button onClick={() => {
                  setAnsEdit({ qNo: curQa.no, idx: ansCtx.idx, text: a.text, note: a.note ?? '' });
                  setAnsCtx(null);
                }}>{canEditAns(a) ? '수정 · 부연설명' : '부연설명'}</button>
              )}
              {canDelAns(a) && (
                <button className="danger" onClick={() => { const i = ansCtx.idx; setAnsCtx(null); deleteAns(curQa.no, i); }}>삭제</button>
              )}
            </div>
          );
        })(),
        document.body,
      )}

      {/* 멤버 얼굴칸(1:1) 크롭 — 캐릭터의 3:4 썸네일과 별개로 이 자관에만 저장 (v2.0) */}
      {mrowCtx && createPortal(
        <div className="ctx-menu on" style={{ left: mrowCtx.x, top: mrowCtx.y }} onClick={e => e.stopPropagation()}>
          <div className="ctx-ttl">{charOf(mrowCtx.charId)?.name}</div>
          <button onClick={() => { setFaceEdit({ charId: mrowCtx.charId, ref: mrowCtx.ref, crop: mrowCtx.crop }); setMrowCtx(null); }}>썸네일 위치 조정</button>
        </div>,
        document.body,
      )}
      {faceEdit && (
        <FaceCropModal fileRef={faceEdit.ref} crop={faceEdit.crop}
          onClose={() => setFaceEdit(null)}
          onApply={c => saveFaceCrop(faceEdit.charId, c)} />
      )}
      {/* AU 네모 썸네일 위치 (v2.1 사용자 요청) — 네모 우클릭 */}
      {chipEdit && (
        <FaceCropModal fileRef={chipEdit.ref} crop={chipEdit.crop}
          onClose={() => setChipEdit(null)}
          onApply={c => { saveChipCrop(chipEdit.auId, c); setChipEdit(null); }} />
      )}

      {/* 삭제 확인 — DOM 마지막에 렌더해 다른 모달(AU 관리 등) 위에 뜨게 */}
      <PrevNext ltr prev={pnOf(pnb.prev)} next={pnOf(pnb.next)} />

      {del.element}
    </section>
  );
}

export default keyedById(RelDetailInner);
