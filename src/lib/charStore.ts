// 캐릭터·자관 데이터 저장소 — localStorage (→ Supabase 이전 예정)
// 기획서 4.4(캐릭터), 4.5(자관)
export type Visibility = 'public' | 'member' | 'private'; // 공개범위 3단계

export interface ColorChip { hex: string; label: string }

/** 테마컬러 점 테두리 (v2.0 사용자 요청) — 미지정이면 지금까지의 옅은 테두리 그대로,
 *  'none'이면 없음, hex면 그 색으로 1px */
export const chipBorder = (bd?: string): string =>
  (bd === 'none' ? 'none' : `inset 0 0 0 1px ${bd ?? 'rgba(0,0,0,.1)'}`);

/** 추가 탭의 항목(기본 정보 항목처럼 라벨·값) */
export interface TabItem { id: string; label: string; value: string }
/** 항목 그룹 — 그룹이 다르면 사이에 작은 여백이 들어간다 */
export interface TabGroup { id: string; items: TabItem[] }

export interface CharTab {
  id: string;
  icon: string;          // 아이콘 문자 (업로드 아이콘은 후속)
  title: string;
  subtitle?: string;     // 제목 아래 작은 글씨 (선택)
  html: string;          // HTML 에디터 내용 (스크립트 불허 — 렌더 시 sanitize)
  fullRead?: boolean;    // 「전체 읽기」 화면을 쓰는 탭 — 켜면 탭에는 제목·소제목·항목만 보이고 본문은 읽기 화면에서
  size?: number;         // 본문 글자 크기(px) — 기본 10
  groups?: TabGroup[];   // 항목 그룹 (제목 아래, 본문 위에 표시) — 새 탭은 Like/Hate · Symbol/Tarot/MBTI가 기본
}

/** 기본 정보 항목 그룹 — 그룹 단위로 묶고, 그룹 사이에 여백이 들어간다. 옛 데이터(specs 한 줄 목록)는 한 그룹으로 읽는다 */
export const specGroupsOf = (c: { specs?: { label: string; value: string }[]; specGroups?: TabGroup[] }): TabGroup[] =>
  c.specGroups ?? (c.specs?.length ? [{ id: 'g0', items: c.specs.map((s, i) => ({ id: `s${i}`, label: s.label, value: s.value })) }] : []);

/** 새 캐릭터의 기본 정보 그룹 — 값은 비워 두고 수정·삭제·추가·순서 변경 가능 */
export const defaultSpecGroups = (mk: () => string): TabGroup[] => [['나이', '성별'], ['키', '체중', '혈액형', '생일']]
  .map(ls => ({ id: mk(), items: ls.map(label => ({ id: mk(), label, value: '' })) }));

/** 새 추가 탭의 기본 항목 그룹 — 값은 비워 두고 수정·삭제·추가·순서 변경 가능 */
export const defaultTabGroups = (mk: () => string): TabGroup[] => [['Like', 'Hate'], ['Wand', 'Symbol', 'Tarot', 'MBTI']]
  .map(ls => ({ id: mk(), items: ls.map(label => ({ id: mk(), label, value: '' })) }));

export interface Character {
  id: string;
  name: string;          // 대표 이름 (전용 폰트 적용 대상)
  sub: string;           // 한글명 · 소속 한 줄
  color: string;         // 대표 테마색 (말풍선·리스트 점)
  // 상세 페이지 테마 (v1.9 사용자 확정) — custom이면 대표 테마색으로 홈 팔레트 임시 전환 (4.18 방식)
  themeMode?: 'default' | 'custom';
  colors: ColorChip[];   // 테마 컬러 나열
  /** 테마컬러 점 테두리 (v2.0 사용자 요청) — 'none' = 없음 · hex = 그 색으로 1px.
   *  미지정이면 지금까지와 같은 옅은 테두리(안 정한 홈은 모습이 안 바뀐다) */
  colorBd?: string;
  colorTipMode?: 'hex' | 'both' | 'label'; // 색 점 툴팁 표기: hex / 이름+hex / 이름만
  specs: { label: string; value: string }[];     // 항목을 한 줄로 편 목록 (다른 화면용) — 그룹은 specGroups
  specGroups?: TabGroup[];                         // 기본 정보 항목 그룹 (없으면 specs를 한 그룹으로)
  tabs: CharTab[];       // 기본 정보 외 추가 탭
  basicHtml: string;     // 기본 정보 탭의 소개 본문 (HTML)
  visibility: Visibility;
  /** 페이지 주소 별명 (v2.0 사용자 요청) — /chars/{별명}. 만들 때 정하는 주소(id)와 달리
   *  **나중에 수정 화면에서 바꿀 수 있다.** 참조(자관 멤버·권한 등)는 언제나 id로 저장되므로
   *  바꿔도 아무것도 끊어지지 않고, 옛 주소(id)로도 계속 열린다. */
  slug?: string;
  /** 어느 캐릭터 목록 것인지 (v2.0 사용자 요청) — 없으면 기본 목록.
   *  **자관·역극이 캐릭터를 찾을 때는 소속을 보지 않는다** — 목록 화면에서만 갈린다 */
  secId?: string;
  thumbClass: string;    // 데모 플레이스홀더 클래스
  thumbId?: string;      // 리스트 썸네일 (IndexedDB, 3:4 크롭)
  thumbCrop?: import("@/components/ui/CropEditor").CropValue;
  /** 캐릭터 페이지 「원본」 AU 네모(1:1) 위치 (v2.1) — 리스트 썸네일(3:4)과 따로. 네모 우클릭 */
  chipCrop?: import("@/components/ui/CropEditor").CropValue;
  /** 상세 페이지 중앙 아트의 위치 (v2.0) — 리스트 썸네일과 보이는 크기·비율이 달라
   *  같은 크롭을 쓰면 원하는 부분이 안 나온다. 따로 잡으면 상세에서는 이 값을 쓴다. */
  artCrop?: import("@/components/ui/CropEditor").CropValue;
  arts?: string[];       // 아트 목록 (IndexedDB — 첫 장이 대표 풀 아트이자 썸네일 원본)
  artId?: string;        // (구) 단일 풀 아트
  artUrl?: string;       // (구) 풀 아트 URL
  fontId?: string;       // 전용 폰트 — 이름·타이틀 (5.1)
  /** 상세 페이지 큰 이름의 글씨 크기 px (v2.0) — 기본 38.
   *  이름 길이가 제각각이라 자동으로 줄이면 어중간해진다. 캐릭터마다 직접 정한다. */
  nameSize?: number;
  /** 상세 큰 이름 굵게 (v2.0 사용자 요청) — 기본 켜짐. 폰트에 따라 볼드가 안 어울릴 때 끈다 */
  nameBold?: boolean;
  /** 캐릭터 목록 카드의 이름 굵게 — 기본 꺼짐 (폰트가 너무 얇을 때 켠다) */
  listNameBold?: boolean;
  bodyFontId?: string;   // 본문 폰트 — 프로필 정보·소개 텍스트
  quote?: string;        // 한마디 — 대표 아트 위 가운데 (자관의 한마디와 같은 모양)
  quoteColor?: string;   // 한마디 글씨색 (미지정: 기본)
  quoteMarkColor?: string;   // 한마디 따옴표색 (미지정: 포인트 소프트)
  quoteSize?: number;        // 한마디 글자 크기 px (미지정: 12pt = 16px)
  quoteFontId?: string;      // 미지정이면 캐릭터 본문 폰트
  /** 아트별 상세 화면 보기 위치 (아트 ref → 크롭). 대표 썸네일 크롭과 별개 */
  artCrops?: Record<string, import("@/components/ui/CropEditor").CropValue>;
  own: boolean;          // true = 운영자 자캐 (리스트 노출), false = 상대 캐릭터
  // 회원-캐릭터 연결 (3차, v1.9) — 상대 캐릭터에 회원 권한 부여:
  // play = 역극에서 이 캐릭터로 발화 가능, edit = 캐릭터 편집까지 가능 (play 포함)
  grants?: CharGrant[];
  // AU별 캐릭터 프로필 (v1.9) — 키 `${relId}:${auId}`. 자관에 AU를 추가하면 멤버 캐릭터
  // 상세 우상단에 AU 리스트가 뜨고, 선택 시 프로필 전체가 이 값으로 전환.
  // 편집은 /chars/[id]/edit?au= — AU 전용 편집 페이지에서 아예 새 프로필처럼 작성 (사용자 확정)
  auProfiles?: Record<string, AuCharProfile>;
}

/** AU 캐릭터 프로필 (v1.9 전면 확장) — 이름·키·성별부터 전부 AU별로 달라질 수 있음.
 *  지정된 필드만 base를 대체 (구버전 basicHtml/arts만 있는 데이터도 그대로 동작) */
export interface AuCharProfile {
  basicHtml?: string;
  arts?: string[];
  name?: string;
  sub?: string;
  color?: string;
  themeMode?: 'default' | 'custom';
  colors?: ColorChip[];
  colorTipMode?: 'hex' | 'both' | 'label';
  specs?: { label: string; value: string }[];
  specGroups?: TabGroup[];
  quote?: string;
  quoteColor?: string;
  quoteMarkColor?: string;
  quoteSize?: number;
  quoteFontId?: string;
  artCrops?: Record<string, import("@/components/ui/CropEditor").CropValue>;
  tabs?: CharTab[];
  thumbId?: string;
  thumbCrop?: import("@/components/ui/CropEditor").CropValue;
  artCrop?: import("@/components/ui/CropEditor").CropValue;   // 상세 중앙 아트 위치 (v2.0)
  chipCrop?: import("@/components/ui/CropEditor").CropValue;  // 캐릭터 페이지 AU 네모(1:1) 위치 (v2.1) — 네모 우클릭
  fontId?: string;
  nameSize?: number;     // 상세 큰 이름 크기 px (v2.0)
  nameBold?: boolean;    // 상세 큰 이름 굵게 (v2.0 사용자 요청 — 폰트에 따라 볼드가 안 어울린다)
  listNameBold?: boolean; // 목록 카드 이름 굵게 — 기본 꺼짐
  bodyFontId?: string;
}

/** AU 프로필을 합성한 표시용 캐릭터 — AU에서 지정한 필드만 대체 (상세·편집 프리필 공용) */
export function charWithAu(c: Character, auKey?: string | null): Character {
  const p = auKey ? c.auProfiles?.[auKey] : undefined;
  if (!p) return c;
  return {
    ...c,
    ...(p.name !== undefined ? { name: p.name } : {}),
    ...(p.sub !== undefined ? { sub: p.sub } : {}),
    ...(p.color !== undefined ? { color: p.color } : {}),
    ...(p.themeMode !== undefined ? { themeMode: p.themeMode } : {}),
    ...(p.colors !== undefined ? { colors: p.colors } : {}),
    ...(p.colorTipMode !== undefined ? { colorTipMode: p.colorTipMode } : {}),
    ...(p.specs !== undefined ? { specs: p.specs, specGroups: p.specGroups } : {}),
    ...(p.tabs !== undefined ? { tabs: p.tabs } : {}),
    // 한마디는 AU마다 따로 — AU 프로필에 한마디 칸이 있으면(비워도) 그것, 없으면 원본
    ...(p.quote !== undefined ? { quote: p.quote, quoteColor: p.quoteColor, quoteMarkColor: p.quoteMarkColor, quoteSize: p.quoteSize, quoteFontId: p.quoteFontId } : {}),
    ...(p.basicHtml !== undefined ? { basicHtml: p.basicHtml } : {}),
    // 이미지는 **물려받지 않는다** (v2.0 사용자 요청) — AU 프로필에 안 넣었으면 비워 둔다.
    // 글씨(이름·소개·스펙)는 AU에서 안 고쳤으면 base를 쓰는 게 자연스럽지만, 그림은 다르다:
    // 학원 AU를 만들어 놓고 그림을 아직 안 넣었는데 원본 그림이 그대로 떠 있으면
    // 그 AU의 그림인 줄 알게 된다. 자관 전신이 이미 같은 규칙이다(「AU는 자기 전신만」).
    arts: p.arts ?? [],
    artId: p.arts?.[0],
    thumbId: p.thumbId,
    thumbCrop: p.thumbCrop,
    // 상세 대표 아트 위치도 AU 자기 것 (루넬갠홈에서 이식 — 「이미지 위치 조정이 안 돼」). 저장은 AU 프로필에 하는데
    // 여기서 빠져 있어서, AU 화면은 원본 캐릭터의 위치(대개 없음 = 가운데)를 계속 썼다. 그림처럼 물려받지 않는다
    artCrop: p.artCrop,
    artCrops: p.artCrops,
    ...(p.fontId !== undefined ? { fontId: p.fontId } : {}),
    ...(p.bodyFontId !== undefined ? { bodyFontId: p.bodyFontId } : {}),
    // nameSize는 여태 병합에 빠져 있었다 — AU에 저장은 되는데 표시가 base 크기를 따랐다 (v2.0 수정)
    ...(p.nameSize !== undefined ? { nameSize: p.nameSize } : {}),
    ...(p.nameBold !== undefined ? { nameBold: p.nameBold } : {}),
  };
}

export interface CharGrant { userId: string; level: 'play' | 'edit' }

/** 이 자관을 관리(수정·멤버/타임라인 편집)할 수 있는 회원인가 — 관리자 또는 지정된 회원 */
export function canManageRel(rel: { grants?: CharGrant[] } | undefined | null, userId?: string): boolean {
  return !!rel && !!userId && !!rel.grants?.some(g => g.userId === userId && g.level === 'edit');
}

/** 이 자관의 멤버 캐릭터 중 하나라도 권한을 받은 회원인가 (v2.0) — 문답 숨김 판정 */
export function hasRelGrant(
  members: { charId: string }[], chars: Character[], userId?: string,
): boolean {
  if (!userId) return false;
  return members.some(m => !!charGrant(chars.find(c => c.id === m.charId) ?? { grants: [] } as unknown as Character, userId));
}

/** 회원의 캐릭터 권한 — edit는 play를 포함 */
export function charGrant(c: Character, userId?: string): 'play' | 'edit' | null {
  if (!userId) return null;
  const g = c.grants?.find(x => x.userId === userId);
  return g?.level ?? null;
}

export interface RelMember {
  charId: string;
  quote: string;                 // 캐릭터별 한마디
  keywords: string[];            // 키워드 뱃지
  desc: string;                  // 소개글
  palette: ColorChip[];          // 컬러 팔레트 아이콘
  linkedNote?: string;           // "회원 ○○ 연결됨" 등
  fullImgId?: string;            // 전신 이미지 (v1.9 — 자관 수정에서 등록, 중앙 전신 모드)
  fullScale?: number;            // 전신 크기 % (비율 유지, 미리보기 휠로 조절 — 기본 90)
  fullOffX?: number;             // 전신 가로 위치 오프셋 % (미리보기 드래그 — 기본 0, v1.9)
  fullOffY?: number;             // 전신 세로 위치 오프셋 % (기본 0 = 하단 밀착)
  /** 멤버 카드 얼굴칸(1:1) 크롭 (v2.0) — 캐릭터의 리스트 썸네일은 3:4라
   *  정사각 칸에 그대로 쓰면 어긋난다. 자관에서 따로 잡아 저장한다. */
  faceCrop?: import('@/components/ui/CropEditor').CropValue;
  /** 멤버 카드 이름 굵게 (v2.0 사용자 요청) — 기본 켜짐 */
  nameBold?: boolean;
  /** 멤버 카드 이름 크기 px (v2.0) — 기본 17. 카드 폭이 좁아 이름마다 알맞은 크기가 다르다 */
  nameSize?: number;
  quoteColor?: string;           // 히어로 대사 글씨색 (페어, v1.9 — 기본 #d7dae0)
  quoteMarkColor?: string;       // 히어로 대사 따옴표색 (기본 포인트 소프트)
  quoteSize?: number;            // 히어로 대사 글자 크기 px (사용자 요청 — 미지정: 12pt = 16px)
  quoteFontId?: string;          // 히어로 대사 폰트 (미지정: 자관 본문 폰트, 굵게)
}

export interface TlSay { charId: string; text: string }
/** 타임라인 한쪽(왼쪽=관리자 캐릭터 / 오른쪽=상대 캐릭터)에 들어가는 글 — 시기 라벨(선택) · 사건(볼드) · 설명(작게) */
/** 자관 페이지 스티커 — 편집모드에서 올린 이미지. x: 페이지 폭 대비 왼쪽 위치(0~1) · y: 페이지 맨 위에서 px · w: 페이지 폭 대비 너비(0~1) */
export interface RelSticker { id: string; imgId: string; x: number; y: number; w: number; rot?: number }

export interface TlSide { era?: string; title?: string; desc?: string }
export interface TlItem {
  era?: string; desc?: string; says: TlSay[];   // era·desc: 옛 저장분 (새 항목은 l·r에 저장)
  l?: TlSide; r?: TlSide;
  all?: boolean;     // 「함께 겪은 사건」으로 직접 고른 항목 (페어: 두 캐릭터 색 반반 원)
  charId?: string;   // 한 캐릭터만의 사건이면 그 캐릭터 (원 색 = 그 캐릭터 테마색). 다인관: 이 사건이 한 캐릭터만의 것이면 그 캐릭터 (원 색 = 그 캐릭터 테마색). 없으면 다 함께 겪은 사건 (원 색 = 자관 테마색)
}

/** 항목의 왼쪽·오른쪽 글 — 옛 항목(era·desc만 있음)은 한마디를 한 쪽이 전부 하면 그쪽, 아니면 왼쪽에 둔다 */
export function tlSidesOf(item: TlItem, sideOf: (charId: string) => 'l' | 'r'): { l: TlSide; r: TlSide } {
  if (item.l || item.r) return { l: item.l ?? {}, r: item.r ?? {} };
  const old: TlSide = { era: item.era, desc: item.desc };
  const onlyR = item.says.length > 0 && item.says.every(s => sideOf(s.charId) === 'r');
  return onlyR ? { l: {}, r: old } : { l: old, r: {} };
}

export interface QaAnswer {
  charId: string; text: string;
  note?: string;      // 오너 부연설명 — 말풍선 호버 툴팁 (수정 모달에서 관리자가 작성, v1.9)
  authorId?: string;  // 작성 회원 (v1.9 — 본인 수정, 본인·관리자 삭제 판정)
}
export interface QaEntry {
  no: number; q: string; date: string; answers: QaAnswer[];
  note?: string;   // 질문에 대한 오너 설명 — 질문 아래에 표시 (관리자만 작성, v2.0)
}

/**
 * 문답 답변 한 줄 = 자기 문서 하나 (v2.0).
 *
 * 예전에는 답변이 자관(Relation) 문서 안 배열에 들어 있었다. 그래서 **답변을 달려면 자관을
 * UPDATE 해야 했고**, 「수정은 작성자 또는 관리자만」 규칙에 걸려 관리자가 만든 자관에는
 * 일반 회원이 답을 달 수 없었다 — 댓글이 지워지던 것과 똑같은 뿌리다 (v2.0 사용자 발견).
 *
 * 답변을 따로 저장하면 자관을 건드릴 필요가 없고, 각 답변이 자기 authorId를 가지므로
 * 「내 답변은 내가 수정·삭제」가 규칙 그대로 성립한다.
 */
export const QA_KEY = 'ohome.qaanswers.v1';

export interface QaAnswerRow extends QaAnswer {
  id: string;
  relId: string;   // 자관 id
  auId: string;    // AU id (원본은 'base')
  no: number;      // 질문 번호
  date: string;    // 정렬용
}

export const QA_SEED: QaAnswerRow[] = [];

/** 화면에서 다루는 답변 — 어디에 저장돼 있는지(분리 행 / 옛 자관 안 배열)를 함께 들고 다닌다 */
export type MergedAnswer = QaAnswer & { rowId?: string; legacyIdx?: number };

/** 질문 하나의 답변 — 옛 자관 안의 것 먼저, 그 뒤 분리 저장분 (달린 순서) */
export function answersFor(
  rows: QaAnswerRow[], relId: string, auId: string, no: number, legacy: QaAnswer[] = [],
): MergedAnswer[] {
  return [
    ...legacy.map((a, i) => ({ ...a, legacyIdx: i })),
    ...rows
      .filter(r => r.relId === relId && r.auId === auId && r.no === no)
      .sort((a, b) => a.date.localeCompare(b.date))
      .map(r => ({ ...r, rowId: r.id })),
  ];
}

/** CP/NCP 구분 (v1.9) — CP=커플, NCP=커플 아님. 자관 기본값 + AU마다 별개 지정 가능 */
export type RelCpTag = 'cp' | 'ncp';

/** AU 한 항목 (v1.9 확장) — 캐치프레이즈만이 아니라 프로필 전체가 AU별로 분리:
 *  중앙 일러(arts)·타임라인·문답·CP/NCP. base(원본)는 Relation 최상위 필드를 그대로 사용 (기존 데이터 호환) */
/**
 * AU에서만 다르게 보여 줄 멤버 값 (v2.0 사용자 발견).
 *
 * 전신 위치·크기, 한마디, 대사 색, 이름 크기는 **자관 멤버(RelMember)에만** 있었다. AU 수정
 * 화면에서 고쳐도 결국 자관 공통 값을 고치는 것이라 **다른 AU 페이지까지 같이 바뀌었다.**
 * AU 쪽에 따로 담아 두고, 여기 없는 값만 자관 기본을 그대로 쓴다(→ `auMember`).
 */
export interface RelAuMember {
  quote?: string;
  fullScale?: number;
  fullOffX?: number;
  fullOffY?: number;
  nameSize?: number;
  nameBold?: boolean;
  quoteColor?: string;
  quoteMarkColor?: string;
  quoteSize?: number;
  quoteFontId?: string;
  /** 멤버 카드 얼굴칸 위치 — AU마다 따로 (v2.0 사용자 제보 — 원본에서 바꾸면 AU도 같이 바뀌었다).
   *  안 정한 AU는 자관 기본(faceCrop)을 그대로 따른다 */
  faceCrop?: import('@/components/ui/CropEditor').CropValue;
}

/** 이 AU에서 이 멤버를 어떻게 보여 줄지 — AU에 정해 둔 값이 있으면 그것, 없으면 자관 기본.
 *  base(원본) AU이거나 정해 둔 게 없으면 자관 멤버를 그대로 돌려준다. */
export function auMember(m: RelMember, au?: RelAu): RelMember {
  const o = au?.mset?.[m.charId];
  if (!o) return m;
  const out = { ...m };
  // undefined는 「안 정했다」는 뜻 — 그대로 덮으면 자관 기본까지 지워진다
  (Object.keys(o) as (keyof RelAuMember)[]).forEach(k => {
    const v = o[k];
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  });
  return out;
}

/**
 * AU에서만 다르게 쓸 색·배경 (v2.0 사용자 요청 — 「AU 페이지에서도 색상 테마 같은 걸 다 따로」).
 *
 * 값이 있으면 그것, 없으면 자관 기본을 그대로 쓴다(→ `auStyle`). 자관 쪽 「직접 지정」 체크를
 * 끄면 그 값들이 사라지듯, AU에서도 체크를 끄면 여기서 지워져 자관 값으로 되돌아간다.
 */
export interface RelAuStyle {
  nameColor?: string;
  cpColor?: string;
  /** 멤버 카드 글씨색 (사용자 요청 — 자동 색이 배경에 묻힐 때) — 캐치프레이즈 · 정보 항목명 · 항목값 */
  mcCpColor?: string; mcKeyColor?: string; mcValColor?: string;
  cpTagBg?: string;
  cpTagFg?: string;
  nameShadowColor?: string;
  nameShadow?: number;
  headerBgG1?: string; headerBgG2?: string; headerBgAngle?: number;
  /** 헤더 배경 밝게 0~80 (사용자 요청 — 어두운 헤더에 글자가 묻힌다). 미지정: 50 · 0이면 예전 그대로 */
  headerTone?: number;
  /** 상단 한마디 1px 테두리 (사용자 요청 — 글씨색보다 조금 어둡게 자동). 미지정: 끔 */
  quoteLine?: boolean;
  pageBgG1?: string; pageBgG2?: string; pageBgAngle?: number;
  illuBg?: string; illuOn?: string;
}

/** 이 AU에서 실제로 쓸 색·배경 — AU에 정해 둔 값이 있으면 그것, 없으면 자관 기본 */
export function auStyle(rel: Relation, au?: RelAu): RelAuStyle {
  const s = au?.style;
  const base: RelAuStyle = {
    nameColor: rel.nameColor, cpColor: rel.cpColor,
    mcCpColor: rel.mcCpColor, mcKeyColor: rel.mcKeyColor, mcValColor: rel.mcValColor,
    cpTagBg: rel.cpTagBg, cpTagFg: rel.cpTagFg,
    nameShadowColor: rel.nameShadowColor, nameShadow: rel.nameShadow,
    headerBgG1: rel.headerBgG1, headerBgG2: rel.headerBgG2, headerBgAngle: rel.headerBgAngle,
    headerTone: rel.headerTone, quoteLine: rel.quoteLine,
    pageBgG1: rel.pageBgG1, pageBgG2: rel.pageBgG2, pageBgAngle: rel.pageBgAngle,
    illuBg: rel.illuBg, illuOn: rel.illuOn,
  };
  if (!s) return base;
  const out = { ...base };
  // 「자관 색·배경 묶음」 단위로 갈아 끼운다 — 한 묶음이라도 AU에 정해 뒀으면 그 묶음 전체를 AU 것으로.
  // 색 하나만 AU 값이고 나머지는 자관 값이면 어울리지 않는 조합이 나온다
  if (s.nameColor !== undefined || s.cpColor !== undefined) {
    out.nameColor = s.nameColor; out.cpColor = s.cpColor;
  }
  if (s.cpTagBg !== undefined || s.cpTagFg !== undefined) {
    out.cpTagBg = s.cpTagBg; out.cpTagFg = s.cpTagFg;
  }
  if (s.nameShadowColor !== undefined || s.nameShadow !== undefined) {
    out.nameShadowColor = s.nameShadowColor; out.nameShadow = s.nameShadow;
  }
  if (s.headerBgG1 !== undefined || s.headerBgG2 !== undefined) {
    out.headerBgG1 = s.headerBgG1; out.headerBgG2 = s.headerBgG2; out.headerBgAngle = s.headerBgAngle;
  }
  if (s.headerTone !== undefined) out.headerTone = s.headerTone;
  if (s.mcCpColor !== undefined || s.mcKeyColor !== undefined || s.mcValColor !== undefined) {
    out.mcCpColor = s.mcCpColor; out.mcKeyColor = s.mcKeyColor; out.mcValColor = s.mcValColor;
  }
  if (s.quoteLine !== undefined) out.quoteLine = s.quoteLine;
  if (s.pageBgG1 !== undefined || s.pageBgG2 !== undefined) {
    out.pageBgG1 = s.pageBgG1; out.pageBgG2 = s.pageBgG2; out.pageBgAngle = s.pageBgAngle;
  }
  if (s.illuBg !== undefined || s.illuOn !== undefined) {
    out.illuBg = s.illuBg; out.illuOn = s.illuOn;
  }
  return out;
}

/** 전신 이미지에 깔 그림자 (v2.0 사용자 요청) — 「그림자 직접 지정」의 색·강도를 그대로 따른다.
 *  미지정이면 예전과 같은 검정 35%. 강도를 0으로 두면 그림자를 아예 빼서 또렷하게 둘 수 있다.
 *  geom은 자리마다 다르다 — 상세는 크게(0 8px 18px), 수정 미리보기는 작게(0 6px 14px). */
export function fullShadow(color?: string, strength?: number, geom = '0 8px 18px'): string | undefined {
  const pct = strength ?? 100;
  if (pct <= 0) return undefined;
  const a = 0.35 * (pct / 100);
  const hex = (color ?? '#000000').replace('#', '');
  const f = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16) || 0);
  return `drop-shadow(${geom} rgba(${r},${g},${b},${a}))`;
}

export interface RelAu {
  id: string;
  stickers?: RelSticker[];   // 이 AU 페이지의 스티커
  label: string;
  catchphrase: string;
  /** AU별 자관명 (v2.0 사용자 요청) — 비우면 자관 이름을 그대로 쓴다 */
  name?: string;
  /** AU별 이름/본문 폰트 (v2.0 사용자 제보 — 여태 AU 편집의 폰트가 원본에 저장돼 전체가 같이 바뀌었다).
   *  미지정이면 자관 기본 폰트 */
  fontId?: string;
  bodyFontId?: string;
  /** AU별 전신 앞뒤 (v2.0) — AU 편집의 앞으로/뒤로가 원본 배치를 바꾸지 않게. 미지정: 자관 기본 */
  fullFront?: string;
  /** 처음 보이는 이미지 — 전신(duo) / 일러스트(one) (v2.1 사용자 요청) — 비우면 자관 기본(Relation.illustMode) */
  illustMode?: 'duo' | 'one';
  /** AU별 색·배경 — 없으면 자관 기본 (위 RelAuStyle 설명 참조) */
  style?: RelAuStyle;
  /** AU별 멤버 표시값 — 없으면 자관 기본 (위 RelAuMember 설명 참조) */
  mset?: Record<string, RelAuMember>;
  quotes?: string[];
  cp?: RelCpTag;          // 없으면 자관 기본(Relation.cp)
  arts?: string[];        // AU별 중앙/그룹 일러 (base는 Relation.arts)
  /** AU 네모(1:1) 썸네일 위치 (v2.1 사용자 요청 — AU 일러 윗부분이 잘렸다) — 자관 수정(AU)의 ✂ 썸네일 크롭 · 자관 페이지 AU 네모 우클릭 */
  thumbCrop?: import("@/components/ui/CropEditor").CropValue;
  timeline?: TlItem[];    // base는 Relation.timeline
  questions?: QaEntry[];  // base는 Relation.questions
  qaPool?: string[];      // 대기 질문 풀 (v1.9 — 리스트에서 담은 미출제 질문, 랜덤 출제 대기)
  qaEnabled?: boolean;    // QUESTIONS 섹션 사용 여부 (＋로 추가해야 생김, base는 Relation.qaEnabled)
  fulls?: Record<string, string>;  // AU별 전신 이미지 (charId → blob id, 없으면 멤버 공통 전신)
  headerImgId?: string | null;     // AU별 헤더 이미지 (v1.9) — base를 물려받지 않음, 이 AU 것만
  headerCrop?: import("@/components/ui/CropEditor").CropValue;
  // AU별 페이지 테마 (v1.9 사용자 확정) — 미지정이면 base(원본) 테마 따라가기
  theme?: { mode: 'site' | 'custom'; color?: string; tone?: 'dark' | 'light' };
  /** 상세 하단의 역극/로그 연동 리스트 숨김 (v2.0 사용자 요청) — AU마다 따로.
   *  원본(base)의 설정은 aus의 base 항목에 담긴다 */
  hideRp?: boolean;
  hideLog?: boolean;
}

/** 자관 문서 탭 — 긴 글. 아이콘을 누르면 바로 전체 읽기 화면으로 간다 (자캐 추가 탭과 같은 읽기 화면) */
export interface RelDoc {
  id: string; icon: string; title: string; subtitle?: string; html: string; size?: number;
  /** 아이콘을 눌렀을 때 — 'read'(기본): 전체 읽기 화면 / 'link': 걸어 둔 주소를 새 창으로 */
  mode?: 'read' | 'link';
  linkUrl?: string;   // mode 'link'일 때 열 주소 (http(s)·사이트 내부 경로만)
  linkTip?: string;   // 아이콘에 마우스를 올렸을 때 툴팁 (비우면 문서 제목)
}
/** 새 창 링크로 동작하는 문서인가 — 주소가 있어야 한다 */
export const isLinkDoc = (d: RelDoc) => d.mode === 'link';

export interface Relation {
  id: string;
  stickers?: RelSticker[];   // 스티커 (이 자관 원본 페이지 — AU 페이지는 RelAu.stickers)
  /** 이 자관을 수정할 수 있는 회원 (관리자가 지정, level 'edit'). 등록한 회원도 자동으로 들어간다. 서버 편집 권한(editorIds)도 여기서 만들어진다 */
  grants?: CharGrant[];
  /** 페이지 주소 별명 (v2.0 사용자 요청) — /rels/{별명}. 나중에 수정 화면에서 바꿀 수 있다.
   *  참조(AU 프로필 키·로그 연동 등)는 언제나 id로 저장되므로 바꿔도 끊어지지 않는다. */
  slug?: string;
  name: string;
  catchphrase: string;
  kind?: 'pair' | 'multi';         // 페어(2인) / 다인(3인+) — 등록 시 선택
  fontId?: string;               // 자관 이름 폰트 (4.5 필수 요구 — 5.1 라이브러리)
  bodyFontId?: string;           // 본문 폰트 — 카드 소개·타임라인·문답 텍스트
  arts?: string[];               // 아트 목록 (첫 장 = 대표 = 리스트 썸네일 원본)
  headerImgId?: string;          // 헤더 이미지 (v1.5 — 상단 풀폭 블러 + 페이드아웃)
  headerCrop?: import("@/components/ui/CropEditor").CropValue; // 헤더 이미지 위치 크롭 (원본 무손실)
  themeMode?: 'site' | 'custom'; // 페이지 테마: 홈페이지 그대로 / 별도 테마컬러 (4.18 방식)
  themeColor?: string;           // 별도 테마컬러 (custom일 때)
  themeTone?: 'dark' | 'light';  // 테마컬러의 다크/라이트 느낌
  illuBg?: string;               // 전신/일러 스위치 배경색 (v1.9 — 미지정: 테마 진한 버튼색 기반)
  illuOn?: string;               // 전신/일러 스위치 선택색 (미지정: 포인트색)
  nameColor?: string;            // 자관명(히어로 타이틀) 글씨색 (v1.9 — 미지정: 테마)
  cpColor?: string;              // 캐치프레이즈 글씨색 (미지정: 테마)
  mcCpColor?: string;            // 멤버 카드 캐치프레이즈 글씨색 (사용자 요청 — 미지정: 자동)
  mcKeyColor?: string;           // 멤버 카드 정보 항목명(나이·성별…) 글씨색
  mcValColor?: string;           // 멤버 카드 정보 항목값 글씨색
  cpTagBg?: string;              // CP/NCP 뱃지 배경색 (v2.0 — 미지정: 기본 pill)
  cpTagFg?: string;              // CP/NCP 뱃지 글씨색 (v2.0)
  nameShadowColor?: string;      // 자관명 그림자 색 (v2.0 — 미지정: 검정)
  nameShadow?: number;           // 자관명 그림자 강도 % — 0~200, 미지정 100(기존 세기와 동일)
  // 헤더 이미지가 없을 때 대신 깔 배경 그라데이션 (v2.0 사용자 요청) — 색 2개 + 각도.
  // 미지정이면 예전처럼 아무것도 안 그린다 (배경 강제 없음)
  headerBgG1?: string;
  headerBgG2?: string;
  headerBgAngle?: number;
  /** 헤더 배경 밝게 0~80 (사용자 요청) — 미지정: 50 */
  headerTone?: number;
  /** 상단 한마디 1px 테두리 (사용자 요청) — 미지정: 끔 */
  quoteLine?: boolean;
  // 이 자관 페이지 전체의 배경 그라데이션 (v2.0 사용자 요청) — 색 2개 + 각도.
  // 위 headerBg*는 상단 헤더 자리에만 깔리는 것이고, 이건 페이지 바탕 전체다.
  pageBgG1?: string;
  pageBgG2?: string;
  pageBgAngle?: number;
  thumbId?: string;              // 리스트 썸네일 (IndexedDB, 4:3 크롭)
  thumbCrop?: import("@/components/ui/CropEditor").CropValue;
  /** 자관 페이지 「원본」 네모(1:1) 위치 (v2.1) — 리스트 썸네일(4:3)과 따로. 네모 우클릭 「썸네일 위치 조정」 */
  chipCrop?: import("@/components/ui/CropEditor").CropValue;
  members: RelMember[];          // 2인 = 좌/우, 3인+ = 다인 리스트
  visibility: Visibility;
  thumbClass: string;
  illustMode: 'duo' | 'one';     // 2인: 전신 2장 / 일러 1장 (v1.8)
  aus: RelAu[];                  // AU 리스트 (첫 항목 = 원본 base)
  cp?: RelCpTag;                 // 자관 기본 CP/NCP (등록 시 선택, v1.9)
  fullFront?: string;            // 전신 모드에서 앞에 보일 캐릭터 id (v1.9 — 미리보기에서 클릭 선택)
  pairRight?: string;            // 페어에서 오른쪽 자리에 둘 캐릭터 id (v2.0 — 없으면 등록 순서대로)
  /** 상세 중앙 일러가 어디를 보여 줄지 (v2.0 사용자 요청) — 리스트 썸네일(thumbCrop)과 별개.
    *  **이미지 참조를 키로** 두어 여러 장을 각각 잡을 수 있고, AU의 일러도 같은 자리에 담긴다
    *  (참조가 다르므로 섞이지 않는다). 원본은 건드리지 않는다. */
   artCrops?: Record<string, import('@/components/ui/CropEditor').CropValue>;
  timeline: TlItem[];            // base AU의 타임라인
  questions: QaEntry[];          // base AU의 문답
  qaPool?: string[];             // base AU의 대기 질문 풀 (v1.9 — 랜덤 출제 대기)
  qaEnabled?: boolean;           // base AU의 QUESTIONS 섹션 사용 여부 (구버전은 questions 존재로 판정)
  /** 문답 답변 숨기기 (v2.0 사용자 요청) — 질문은 그대로 두고 **답변 내용만** 가린다.
   *  켜면 **관리자와 이 자관 캐릭터에 권한을 받은 회원만** 볼 수 있다(사용자 확정).
   *  **화면에서 가리는 것일 뿐 완전한 차단이 아니다** — 답변은 공개로 저장돼 있어 주소를 직접
   *  다루는 사람에게는 보일 수 있다. 설정 화면에도 그대로 적어 둔다. */
  qaHide?: boolean;
  docs?: RelDoc[];               // 문서 탭 (긴 글 — 소설·설정 등)
}

export const CHAR_SEED: Character[] = [];

export const REL_SEED: Relation[] = [];

export const findChar = (chars: Character[], id: string) => chars.find(c => c.id === id);

/* ---------- 페이지 주소 별명 (v2.0 사용자 요청) ---------- */
/** 주소로 항목 찾기 — id로도, 별명으로도 열린다 (별명을 바꿔도 옛 주소가 살아 있게) */
export const findByKey = <T extends { id: string; slug?: string }>(list: T[], key: string) =>
  list.find(x => x.id === key || (x.slug ?? '') === key);
/** 이 캐릭터의 주소 — 별명을 정했으면 그것, 아니면 id */
export const charPath = (c: { id: string; slug?: string }) => `/chars/${c.slug?.trim() || c.id}`;
/** 이 자관의 주소 — 별명을 정했으면 그것, 아니면 id */
export const relPath = (r: { id: string; slug?: string }) => `/rels/${r.slug?.trim() || r.id}`;

/** AU 안에서의 캐릭터 (JN 이식) — JN은 자관의 AU 멤버 설정에 적힌 AU 이름까지 입히지만, 이 홈에는 그 설정이 없어
 *  캐릭터의 AU 프로필(charWithAu)만 입힌다. rels는 호출부(rpLogSrc)와 모양을 맞추려고 받는다 */
export function charInAu(c: Character, rels: Relation[], auKey?: string | null): Character {
  void rels;
  return auKey ? charWithAu(c, auKey) : c;
}

/** 자관 안에서 쓰는 1:1 얼굴칸 크롭 (JN 이식) — 자관 페이지 우클릭 「썸네일 위치 조정」으로 잡은 값.
 *  AU에 따로 정한 값 > 자관 기본(멤버) > 캐릭터의 3:4 썸네일 크롭. 역극 등 자관 밖에서 같은 얼굴칸을
 *  그릴 때도 이 함수로 — 예전엔 캐릭터 크롭만 봐서 자관에서 맞춘 위치가 역극에서는 안 먹었다 */
export function relFaceCrop(
  rel: Relation | undefined, auId: string | undefined, char: Character,
): import('@/components/ui/CropEditor').CropValue | undefined {
  if (!rel) return char.thumbCrop;
  const m = rel.members.find(x => x.charId === char.id);
  const au = auId && auId !== 'base' ? rel.aus.find(a => a.id === auId) : undefined;
  return au?.mset?.[char.id]?.faceCrop ?? m?.faceCrop ?? char.thumbCrop;
}

/** relFaceCrop의 다른 입구 — relId를 주면 그 자관, 없으면 캐릭터가 속한 첫 자관 ·
 *  auKey(「자관id:AU id」)를 주면 그 AU에서 따로 잡은 값부터 본다 */
export function faceCropOf(
  c: Character | undefined, rels: Relation[], opt?: { relId?: string; auKey?: string },
): import('@/components/ui/CropEditor').CropValue | undefined {
  if (!c) return undefined;
  const rel = (opt?.relId ? rels.find(r => r.id === opt.relId) : undefined)
    ?? rels.find(r => r.members.some(m => m.charId === c.id));
  let auId: string | undefined;
  if (rel && opt?.auKey) {
    const i = opt.auKey.indexOf(':');
    if (opt.auKey.slice(0, i) === rel.id) auId = opt.auKey.slice(i + 1);
  }
  return relFaceCrop(rel, auId, c);
}

/** 페어 자관의 왼쪽·오른쪽 캐릭터 id (v2.1 — 다이어리 두 사람 칸). pairRight가 있으면 그 캐릭터가 오른쪽, 없으면 등록 순서.
 *  페어가 아니면(3인+ 또는 멤버 2명 미만) null */
export function pairSides(rel?: Relation): [string, string] | null {
  if (!rel) return null;
  const isPair = rel.kind ? rel.kind === 'pair' : rel.members.length === 2;
  if (!isPair || rel.members.length < 2) return null;
  const [a, b] = rel.members;
  if (rel.pairRight && rel.members.some(m => m.charId === rel.pairRight)) {
    const right = rel.pairRight;
    return [(a.charId === right ? b : a).charId, right];
  }
  return [a.charId, b.charId];
}
