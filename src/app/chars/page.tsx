'use client';
// EditableDesc 주입
// 캐릭터 리스트 (4.4) — 한 줄 5개 · 3:4 썸네일(크롭 반영) · 전용 폰트 · ＋ ADD CHARACTER
import { NavBox, NavLink } from '@/components/ui/NavLink';
import React, { Suspense, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useLocalList } from '@/lib/postStore';
import { Character, CHAR_SEED, charPath, charGrant } from '@/lib/charStore';
import { backend, isServerMode } from '@/lib/backend';
import { useSectionParam, filterSection, sectionSetter, secQuery } from '@/lib/sectionStore';
import { useMenuSettings, canWriteAt, writeKeyOf, writeDefaultOf } from '@/lib/menuStore';
import { SearchBar } from '@/components/ui/Kit';
import { CharName } from '@/components/ui/CharName';
import { CroppedBlobImg } from '@/components/ui/CropEditor';

import { useToast } from '@/components/ui/Toast';
import { EditableDesc, PageTitle } from '@/components/ui/PageText';
import { useMainStore } from '@/lib/mainStore';
import { useCardSort, mergeOrder } from '@/lib/cardSort';
import { useThumbEdit } from '@/components/ui/ThumbEdit';

function CharsInner() {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const toast = useToast();
  const { editOn } = useMainStore();
  // 등록 권한 (v2.1) — 환경설정 「권한」에서 (기본: 관리자) · 회원이 등록한 캐릭터는 그 회원에게 편집 권한이 붙는다
  const [menuSet] = useMenuSettings();
  const [charsAll, setCharsAll] = useLocalList<Character>('ohome.chars.v1', CHAR_SEED);
  // 여러 개로 만든 캐릭터 목록 (v2.0 사용자 요청) — 주소의 ?s= 가 가리키는 것만
  const sec = useSectionParam('chars');
  const chars = filterSection(charsAll, sec.id);
  // 저장은 이 목록 자리만 교체 — 걸러진 목록을 그대로 넘겨도 다른 목록이 지워지지 않는다
  const setChars = sectionSetter(charsAll, sec.id, setCharsAll);
  const [q, setQ] = useState('');

  /* 편집 권한 문서 자가 치유 (v2.0 포크 제보 — 「권한을 줬는데 그 회원의 저장이 거부된다」).
     업데이트 전에 준 권한은 문서에 규칙이 읽는 평평한 목록(editorIds)이 없어, 최신 규칙을
     넣어도 서버가 그 회원의 저장을 계속 거부한다. 관리자가 이 목록을 열면 권한 있는 캐릭터의
     editorIds를 서버에서 한 번 다시 계산해 둔다 — 세션당 1회, 조용히. */
  useEffect(() => {
    if (!isAdmin || !isServerMode()) return;
    const withGrants = charsAll.filter(c => c.grants?.some(g => g.level === 'edit'));
    if (!withGrants.length) return;
    try {
      if (sessionStorage.getItem('ohome.editorids.healed') === '1') return;
      sessionStorage.setItem('ohome.editorids.healed', '1');
    } catch { /* 무시 */ }
    void backend()?.refreshVis('characters', withGrants as unknown as { id: string }[], null)
      .catch(() => { /* 무시 — 다음 세션에 다시 */ });
  }, [isAdmin, charsAll]);

  const visible = chars
    .filter(c => c.own)
    // 회원이 등록한(권한 있는) 캐릭터는 비공개여도 본인에게는 보인다 (v2.1)
    .filter(c => isAdmin || c.visibility === 'public' || (!!user && !!charGrant(c, user.id)))
    .filter(c => !q || c.name.toLowerCase().includes(q.toLowerCase()) || c.sub.includes(q));

  // 편집모드 카드 드래그 정렬 (v1.9)
  const sort = useCardSort(visible, next => setChars(mergeOrder(chars, next)), editOn && isAdmin);
  // 이미지 우클릭 → 썸네일 수정 (관리자·편집 권한 회원) — 이름 쪽 우클릭은 브라우저 기본 메뉴
  const thumb = useThumbEdit<Character>({
    aspect: '3:4',
    refOf: c => c.arts?.[0] ?? c.thumbId,
    cropOf: c => c.thumbCrop,
    titleOf: c => c.name,
    canEdit: c => isAdmin || (!!user && charGrant(c, user.id) === 'edit'),
    onApply: (c, crop) => setChars(chars.map(x => (x.id === c.id ? { ...x, thumbCrop: crop } : x))),
  });

  return (
    <section className="page">
      <div className="page-head">
        <PageTitle>{sec.id === 'main' ? 'CHARACTERS' : sec.name}</PageTitle>
        <EditableDesc k="chars-desc" def="운영자의 자캐 목록 · 3:4 두상 썸네일 · 클릭 시 프로필로 이동" />
        <div className="head-actions">
          <SearchBar onSearch={setQ} />
          {canWriteAt(menuSet, writeKeyOf('/chars', sec.id), { loggedIn: !!user, isAdmin, id: user?.id }, writeDefaultOf('/chars')) && (
            <NavLink className="btn btn-dark" href={'/chars/new' + secQuery('chars', sec.id)}>＋ ADD CHARACTER</NavLink>
          )}
        </div>
      </div>
      <div className="g5 chars-grid">
        {visible.map((c, i) => {
          const priv = c.visibility === 'private';
          const sp = sort(i) as { style?: React.CSSProperties };
          return (
            <NavBox key={c.id} className="char-card" {...sort(i)} href={editOn ? undefined : charPath(c)}
              style={{ ...(priv ? { opacity: .45 } : undefined), ...sp.style }}>
              <div className="thumb" style={{ position: 'relative' }} onContextMenu={(e: React.MouseEvent) => thumb.open(e, c)}>
                <CroppedBlobImg fileRef={c.arts?.[0] ?? c.thumbId} crop={c.thumbCrop} ph={c.thumbClass}
                  label={priv ? '비공개' : '3:4'} />
              </div>
              {/* 대표 색 점 — 이름 칸을 넓게 쓰도록 이미지 우측 상단으로 */}
              <i className="cdot" style={{ background: c.color }} />
              <div className="nm">
                {/* 이름은 캐릭터마다 정해 둔 이름 폰트·굵기로 (v2.2 사용자 요청 — 예전엔 기본 폰트로 통일).
                    길면 한 줄에서 …로 자르지 않고 두 줄까지 나눠 보여 준다 (CSS .nm b) */}
                <CharName name={c.name} fontId={c.fontId} bold={c.listNameBold} />
              </div>
            </NavBox>
          );
        })}
        {visible.length === 0 && (
          <p style={{ gridColumn: '1/-1', textAlign: 'center', color: 'var(--page-desc)', fontSize: 13, padding: 40 }}>
            표시할 캐릭터가 없습니다
          </p>
        )}
      </div>
      {thumb.node}
    </section>
  );
}

export default function CharsPage() {
  // useSearchParams는 Suspense 경계 필요 (Next App Router)
  return <Suspense fallback={<section className="page" />}><CharsInner /></Suspense>;
}
