'use client';
// 캐릭터 프로필 상세 (4.4) — 좌측 아이콘 탭 · 중앙 스티키 아트 · 우측 정보 패널
// 스크롤: 정보가 길면 페이지가 이어지고 탭·아트는 스티키 (v1.9)
// AU 선택 시 프로필 전체(이름·스펙·아트·탭·소개)가 그 AU의 값으로 전환 (charWithAu) —
// 편집은 EDIT → /chars/[id]/edit?au= 전용 페이지에서 새 프로필처럼 작성 (v1.9 사용자 확정)
import { NavLink } from '@/components/ui/NavLink';
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { PrevNext, pickByList, pickNeighbors, keyedById } from '@/components/ui/PrevNext';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useLocalList } from '@/lib/postStore';
import { Character, CHAR_SEED, charGrant, charWithAu, chipBorder, Relation, REL_SEED , findByKey, specGroupsOf, relPath } from '@/lib/charStore';
import { sanitizeHtml } from '@/lib/sanitize';
import { useFonts } from '@/lib/fontStore';
import { useTheme } from '@/lib/ThemeProvider';
import { createPortal } from 'react-dom';
import { BlobImg, useBlobUrl } from '@/lib/blobStore';
import { CroppedBlobImg, CropEditor, type CropValue } from '@/components/ui/CropEditor';

import { EditableDesc, PageTitle } from '@/components/ui/PageText';
import { useSectionTitle } from '@/lib/sectionStore';
import { ConfirmModal } from '@/components/ui/Modal';
import { DocBody, ReadMore } from '@/components/ui/DocReader';

function CharDetailInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const [chars, setChars, loaded] = useLocalList<Character>('ohome.chars.v1', CHAR_SEED);
  const [rels] = useLocalList<Relation>('ohome.rels.v1', REL_SEED);
  const { familyOf } = useFonts();
  // 큰 글씨 — 추가 섹션(창고캐 등)이면 그 이름, 눌렀을 때도 그 목록으로 (v2.0 사용자 제보)
  // 상대 캐릭터(own=false)는 상대 캐릭터 리스트(/pchars)의 타이틀·주소를 따른다 (v2.1 사용자 제보 — 상대 캐 페이지에 관리자 캐 리스트 제목이 떴다)
  const found0 = findByKey(chars, id);
  const tt = useSectionTitle(found0?.own === false ? 'pchars' : 'chars', found0?.secId, found0?.own === false ? 'PARTNER CHARACTERS' : 'CHARACTERS');
  const params = useSearchParams();
  const [tab, setTab] = useState('basic');
  const [artIdx, setArtIdx] = useState(0);
  const [delAsk, setDelAsk] = useState(false);   // 캐릭터 삭제 확인
  const infoRef = useRef<HTMLDivElement>(null);

  // 별명 주소로도 열린다 (v2.0 사용자 요청 — 주소를 나중에 바꿔도 옛 주소가 살아 있게)
  const ch = findByKey(chars, id);

  // 이 캐릭터가 멤버로 들어간 자관들 — 프로필에서 자관으로 바로 가는 링크용
  const myRels = useMemo(() => (ch ? rels.filter(r => r.members.some(m => m.charId === ch.id)) : []), [rels, ch]);
  // AU 프로필 (v1.9) — 이 캐릭터가 속한 자관들의 AU 리스트 (base 제외), 우상단에 썸네일로
  const charAus = useMemo(() => (ch
    ? rels.flatMap(r => r.members.some(m => m.charId === ch.id)
      ? r.aus.filter(a => a.id !== 'base').map(a => ({ key: `${r.id}:${a.id}`, label: a.label, relName: r.name }))
      : [])
    : []), [rels, ch]);
  // AU 편집에서 ?au= 로 돌아오면 그 AU가 선택된 채 시작
  // 아트 전용 프로필 편집에서 ?au=art:<ref> 로 돌아오면 — AU가 아니라 원본에서 그 아트를 띄운다
  const initAu = params.get('au');
  // 돌아올 때 그 아트부터 — ?art=<ref> (자관 AU와 함께 올 수 있다) · 예전 형식 ?au=art:<ref>도 받는다
  const initArt = params.get('art') ?? (initAu?.startsWith('art:') ? initAu.slice(4) : null);
  const [auKey, setAuKey] = useState<string | null>(() => (initAu && !initAu.startsWith('art:') ? initAu : null));
  const [artProfDel, setArtProfDel] = useState<string | null>(null);   // 아트 전용 프로필 지우기 확인
  // 대표 아트 우클릭 → 상세 화면에 보일 위치 조정 (v2.0)
  const [artCtx, setArtCtx] = useState<{ x: number; y: number; ref: string } | null>(null);
  // AU 네모(원본·AU) 썸네일 위치 편집 (v2.1 사용자 제보 — 네모가 1:1이라 3:4 썸네일 크롭으로는 가로·세로가 잘렸다) — 네모 우클릭
  const [chipEdit, setChipEdit] = useState<{ key: string | null; ref: string; crop?: CropValue } | null>(null);
  // 편집 중인 아트 참조 + 그때 실제 표시 영역의 가로/세로 비 (3:4가 아니라 화면 높이에 따라 달라진다)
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
  // AU는 "새로 등록"하는 프로필 (v1.9 사용자 확정) — 등록 전엔 base를 보여주지 않고 등록 안내
  const auRegistered = !auKey || !!ch?.auProfiles?.[auKey];
  // 표시용 캐릭터 — AU에서 지정한 필드만 base를 대체 (이름·키·성별부터 전부 바뀔 수 있음)
  const auEff = ch ? charWithAu(ch, auKey) : undefined;
  // 아트 전용 프로필 (사용자 요청 — 아트가 바뀌면 한마디·프로필도 그 아트의 것으로).
  // 지금 보이는 아트에 `art:<ref>` 프로필이 있으면 글·탭을 그것으로 바꾸고, 그림은 그대로 둔다
  const artList = auEff ? (auEff.arts && auEff.arts.length > 0 ? auEff.arts : (auEff.artId ? [auEff.artId] : [])) : [];
  const curArtRef = artList.length ? artList[Math.min(artIdx, artList.length - 1)] : undefined;
  const artKey = curArtRef && ch?.auProfiles?.[`art:${curArtRef}`] ? `art:${curArtRef}` : null;
  const eff = auEff && artKey
    ? {
      ...charWithAu(auEff, artKey),
      arts: auEff.arts, artId: auEff.artId, artUrl: auEff.artUrl,
      thumbId: auEff.thumbId, thumbCrop: auEff.thumbCrop, artCrop: auEff.artCrop, artCrops: auEff.artCrops,
    }
    : auEff;

  /** 상세 화면 아트 위치 저장 (v2.0) — AU를 보는 중이면 그 AU에만, 아니면 원본에 */
  const saveArtCrop = (c: CropValue | undefined, ref?: string) => {
    if (!ch) return;
    setChars(chars.map(x => {
      // 주소의 값(id)이 아니라 찾은 캐릭터의 진짜 id로 (루넬갠홈에서 이식 — 「우클릭으로 위치를 조절해도 안 바뀐다」).
      // 별명 주소(/chars/별명)로 열면 주소 값이 id와 달라 어느 캐릭터에도 저장되지 않았다
      if (x.id !== ch.id) return x;
      const base = auKey ? x.auProfiles?.[auKey] : x;
      const map = { ...(base?.artCrops ?? {}) };
      if (ref) { if (c) map[ref] = c; else delete map[ref]; }
      const first = (base?.arts ?? (x.artId ? [x.artId] : []))[0];
      const patch = { artCrops: map, ...(ref && ref === first ? { artCrop: c } : {}) };
      if (!auKey) return { ...x, ...patch };
      return { ...x, auProfiles: { ...x.auProfiles, [auKey]: { ...x.auProfiles?.[auKey], ...patch } } };
    }));
  };

  /** AU 네모 썸네일 위치 저장 (v2.1) — 원본 네모는 캐릭터의 chipCrop, AU 네모는 그 AU 프로필의 chipCrop */
  const saveChipCrop = (key: string | null, c: CropValue) => {
    setChars(chars.map(x => {
      if (x.id !== ch?.id) return x;
      if (!key) return { ...x, chipCrop: c };
      return { ...x, auProfiles: { ...x.auProfiles, [key]: { ...x.auProfiles?.[key], chipCrop: c } } };
    }));
  };

  // AU 전환 시 탭 구성·아트가 달라지므로 리셋
  useEffect(() => { setTab('basic'); setArtIdx(0); }, [auKey]);
  // 아트 전용 프로필 편집에서 돌아왔으면 그 아트부터 (한 번만)
  const artJump = useRef(initArt);
  useEffect(() => {
    if (!loaded || !artJump.current) return;
    const i = artList.indexOf(artJump.current);
    artJump.current = null;
    if (i > 0) setArtIdx(i);
  }, [loaded, artList]);   // eslint-disable-line react-hooks/exhaustive-deps
  // 아트가 바뀌어 프로필이 바뀌었는데 보던 탭이 그 프로필에 없으면 기본 정보로
  useEffect(() => {
    if (tab !== 'basic' && eff && !eff.tabs.some(t => t.id === tab)) setTab('basic');
  }, [artKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  // 캐릭터 테마색 → 페이지 임시 테마 (4.18 방식, v1.9) — 「캐릭터 테마색」 선택 시에만, 벗어나면 원복
  const { setPageTheme } = useTheme();
  const pageColor = auRegistered && eff?.themeMode === 'custom' ? eff.color : null;
  useEffect(() => {
    setPageTheme(pageColor);
    return () => setPageTheme(null);
  }, [pageColor, setPageTheme]);

  const curTab = eff?.tabs.find(t => t.id === tab);
  const basicHtml = useMemo(
    () => (loaded && eff ? sanitizeHtml(eff.basicHtml) : ''),
    [loaded, eff],
  );

  if (!loaded) return <section className="page" />;
  if (!ch || !eff) {
    return (
      <section className="page">
        <div className="page-head"><PageTitle href={tt.href}>{tt.title}</PageTitle><p>캐릭터를 찾을 수 없습니다</p></div>
      </section>
    );
  }
  if (ch.visibility === 'private' && !isAdmin) {
    return (
      <section className="page">
        <div className="page-head"><PageTitle href={tt.href}>{tt.title}</PageTitle><p>비공개 캐릭터입니다</p></div>
      </section>
    );
  }
  if (ch.visibility === 'member' && !user) {
    return (
      <section className="page">
        <div className="page-head"><PageTitle href={tt.href}>{tt.title}</PageTitle><p>멤버공개 — 로그인 후 열람할 수 있습니다</p></div>
      </section>
    );
  }

  // 탭 전환 시 정보 상단이 화면 맨 위로 오도록 스크롤 (모바일형, v1.9)
  const pickTab = (t: string) => {
    setTab(t);
    if (window.matchMedia('(max-width:960px)').matches) {
      infoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // 이전글/다음글 — 같은 리스트(내 캐릭터/상대 캐릭터 · 같은 섹션)에서 목록에 저장된 순서대로, 내가 열 수 있는 캐릭터만
  const pnList = chars.filter(x => x.own === ch.own && (x.secId || 'main') === (ch.secId || 'main')
    && !(x.visibility === 'private' && !isAdmin) && !(x.visibility === 'member' && !user));
  const pnb = pickByList(pnList, ch.id);
  const pnOf = (x: Character | null) => (x ? { href: `/chars/${x.id}`, title: x.name } : null);

  const editHref = auKey ? `/chars/${ch.id}/edit?au=${encodeURIComponent(auKey)}` : `/chars/${ch.id}/edit`;

  return (
    <section className="page page-char-detail">
      <div className="page-head">
        {/* 제목 자리는 메뉴 이름 — 클릭 시 목록 복귀. 캐릭터 이름은 우측 프로필 패널에 크게 표시 */}
        <PageTitle href={tt.href}>{tt.title}</PageTitle>
        {/* 캐릭터별로 별도 저장 — 키에 캐릭터 id 포함 */}
        <EditableDesc k={`char-detail-desc:${ch.id}`} def="좌측 아이콘 탭 → 우측 정보 전환" />
        <div className="head-actions">
          {/* 관리자 또는 「편집까지」 권한 회원 (3차 회원-캐릭터 연결, v1.9)
              — AU 선택 상태의 EDIT은 그 AU 전용 프로필 편집으로 진입 */}
          {(isAdmin || charGrant(ch, user?.id) === 'edit') && (
            <NavLink className="btn btn-dark" href={editHref}>EDIT</NavLink>
          )}
          {isAdmin && <button className="btn btn-dark" onClick={() => setDelAsk(true)}>DELETE</button>}
        </div>

        <ConfirmModal open={delAsk} title="캐릭터를 삭제하시겠습니까?"
          body="프로필·탭 정보가 함께 삭제되며 복구할 수 없습니다. 이 캐릭터가 들어간 자관에서는 멤버 표시가 사라집니다."
          onClose={() => setDelAsk(false)}
          buttons={[
            { label: 'DELETE', kind: 'accent', onClick: () => { setChars(chars.filter(c => c.id !== ch.id)); router.push(tt.href); } },
            { label: 'CANCEL', kind: 'ghost', onClick: () => setDelAsk(false) },
          ]} />
      </div>
      {/* AU 프로필 리스트 (v1.9) — 자관에 추가된 AU가 있으면 우상단, 각 AU의 저장 썸네일 기준 */}
      {charAus.length > 0 && (
        <div className="au-list" style={{ justifyContent: 'flex-end', marginBottom: 10 }}>
          <div className={`au-item ${auKey === null ? 'on' : ''} ph ${ch.thumbClass}`} style={{ borderColor: auKey === null ? 'var(--accent)' : 'var(--line)' }}
            data-tip={(isAdmin || charGrant(ch, user?.id) === 'edit') ? '원본 · 우클릭: 썸네일 위치 조정' : '원본'}
            onClick={() => setAuKey(null)}
            onContextMenu={e => {
              const ref = ch.thumbId ?? ch.arts?.[0];
              if (!ref || !(isAdmin || charGrant(ch, user?.id) === 'edit')) return;
              e.preventDefault();
              setChipEdit({ key: null, ref, crop: ch.chipCrop ?? ch.thumbCrop });
            }}>
            {(ch.thumbId || ch.arts?.[0]) && <CroppedBlobImg fileRef={ch.thumbId ?? ch.arts?.[0]} crop={ch.chipCrop ?? ch.thumbCrop} ph={ch.thumbClass} />}
            <small>원본</small>
          </div>
          {charAus.map(a => {
            /* 이 AU **자신의** 썸네일만 (v2.0 사용자 제보 — 「새 세계관을 만들면 리스트가 기존
               이미지로 채워져 있다」). charWithAu는 프로필이 아예 없으면 base를 그대로 돌려줘서,
               미등록 AU가 원본 그림을 빌려 쓰는 것처럼 보였다 — 안 넣었으면 색 플레이스홀더 */
            const p = ch.auProfiles?.[a.key];
            const ref = p?.thumbId ?? p?.arts?.[0];
            return (
              <div key={a.key} className={`au-item ${auKey === a.key ? 'on' : ''} ph ${ch.thumbClass}`}
                style={{ borderColor: auKey === a.key ? 'var(--accent)' : 'var(--line)' }}
                data-tip={`${a.relName} · ${a.label}${ref && (isAdmin || charGrant(ch, user?.id) === 'edit') ? ' · 우클릭: 썸네일 위치 조정' : ''}`}
                onClick={() => setAuKey(a.key)}
                onContextMenu={e => {
                  if (!ref || !(isAdmin || charGrant(ch, user?.id) === 'edit')) return;
                  e.preventDefault();
                  setChipEdit({ key: a.key, ref, crop: p?.chipCrop ?? p?.thumbCrop });
                }}>
                {ref && <CroppedBlobImg fileRef={ref} crop={p?.chipCrop ?? p?.thumbCrop} ph={ch.thumbClass} />}
                <small>{a.label}</small>
              </div>
            );
          })}
        </div>
      )}
      {/* AU 미등록 (v1.9 사용자 확정) — base를 보여주지 않고 그 AU에 맞춰 캐릭터를 새로 등록 */}
      {auKey && !auRegistered ? (
        <div className="panel" style={{ textAlign: 'center', padding: 56 }}>
          <div style={{ fontFamily: 'var(--serif)', fontSize: 24, letterSpacing: '.14em', marginBottom: 8 }}>
            {charAus.find(a => a.key === auKey)?.label ?? 'AU'}
          </div>
          <p style={{ fontSize: 13, color: 'var(--faint)', marginBottom: 16 }}>
            이 AU의 「{ch.name}」이 아직 등록되지 않았습니다 — 등록하면 이 캐릭터의 AU 프로필로 연동됩니다
          </p>
          {(isAdmin || charGrant(ch, user?.id) === 'edit') && (
            <NavLink className="btn btn-dark" href={editHref}>＋ AU 캐릭터 등록</NavLink>
          )}
        </div>
      ) : (
      <div className="profile-wrap">
        {/* 좌측 아이콘 탭 — AU면 그 AU의 탭 구성 */}
        <div className="side-icons">
          <button className={tab === 'basic' ? 'on' : ''} data-tip="기본 정보" onClick={() => pickTab('basic')}>☰</button>
          {eff.tabs.map(t => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} data-tip={t.title} onClick={() => pickTab(t.id)}>{t.icon}</button>
          ))}
          {isAdmin && (
            <button data-tip="탭 추가 (편집모드)" style={{ borderStyle: 'dashed', fontSize: 13 }}
              onClick={() => router.push(editHref)}>＋</button>
          )}
        </div>

        {/* 중앙 — 한마디(위, 가운데 정렬) + 대표 아트. 스티키 · 추가 아트가 있으면 클릭으로 넘겨보기 */}
        <div className="profile-mid">
        {/* 한마디는 오른쪽 정보 칸의 이름·캐치프레이즈 아래로 옮겼다 (사용자 요청) */}
        {(() => {
          const arts = eff.arts && eff.arts.length > 0 ? eff.arts : (eff.artId ? [eff.artId] : []);
          if (arts.length === 0 && !eff.artUrl) {
            return <div className={`profile-center ph ${ch.thumbClass}`}><span>CHARACTER FULL ART</span></div>;
          }
          const cur = Math.min(artIdx, arts.length - 1);
          return (
            <div className="profile-center" ref={artBoxRef}
              style={{ cursor: arts.length > 1 ? 'var(--cur-pointer,pointer)' : undefined }}
              onClick={() => { if (arts.length > 1) setArtIdx(i => (i + 1) % arts.length); }}
              /* 대표 아트 우클릭 → 이 화면에 보일 위치 조정 (관리자, v2.0 사용자 확정) */
              onContextMenu={e => {
                if (!(isAdmin || charGrant(ch, user?.id) === 'edit')) return;
                e.preventDefault();
                setArtCtx({ x: e.clientX, y: e.clientY, ref: arts[cur] });
              }}>
              {/* 지정한 크롭 위치를 여기서도 쓴다 — 예전에는 가운데 기준으로 잘려서
                  리스트에서 맞춰 둔 위치와 다른 곳이 보였다 (대표 아트에만 적용) */}
              {/* 리스트 썸네일 크롭은 3:4 기준이라 여기(화면 높이에 따라 비율이 달라지는 영역)에는
                  맞지 않는다 — 여기서 따로 잡은 값이 있을 때만 쓰고, 없으면 가운데 기준 (v2.0) */}
              <CroppedBlobImg fileRef={arts[cur] ?? eff.artUrl}
                crop={eff.artCrops?.[arts[cur]] ?? (cur === 0 ? eff.artCrop : undefined)}
                ph={ch.thumbClass} label="CHARACTER FULL ART"
                /* 크롭을 안 잡은 아트는 세로가 칸에 딱 맞게 — 세로로 긴 그림도 위아래가 안 잘린다 (사용자 요청) */
                fitDefault />
              {arts.length > 1 && (
                <div style={{ position: 'absolute', left: 0, right: 0, bottom: 12, display: 'flex', justifyContent: 'center', gap: 5, zIndex: 3 }}>
                  {arts.map((_, i) => (
                    <i key={i} style={{
                      width: i === cur ? 16 : 6, height: 6, borderRadius: 4,
                      background: i === cur ? '#fff' : 'rgba(255,255,255,.45)', transition: '.2s',
                    }} />
                  ))}
                </div>
              )}
            </div>
          );
        })()}
        </div>

        {/* 우측 정보 패널 — 최상단 캐릭터 이름 크게 (v1.6) · AU면 그 AU의 이름·폰트 */}
        <div className="panel profile-info" ref={infoRef} style={{ fontFamily: familyOf(eff.bodyFontId) }}>
          {/* 크기는 캐릭터마다 직접 정한다 (등록·수정의 「이름 크기」) — 자동으로 줄이면
              이름 길이에 따라 어중간해져서, 정한 크기를 그대로 쓴다 (v2.0 사용자 확정) */}
          <div style={{
            fontFamily: familyOf(eff.fontId) ?? 'var(--serif)', fontSize: eff.nameSize ?? 38,
            // 굵기는 끌 수 있다 (v2.0 사용자 요청 — 폰트에 따라 볼드가 안 어울린다). 기본은 지금처럼 굵게
            fontWeight: (eff.nameBold ?? true) ? 600 : 400,
            letterSpacing: '.2em', lineHeight: 1.1,
          }}>{eff.name}</div>
          <div className="sub" style={{ marginBottom: 14 }}>{eff.sub}</div>
          {/* 이 캐릭터가 들어간 자관 — 누르면 그 자관 페이지로 바로 (자관 쪽 멤버 카드 → 프로필의 반대 방향).
              AU를 보는 중이면 그 AU 페이지로 */}
          {myRels.length > 0 && (
            <div className="char-rels">
              {myRels.map(r => (
                <NavLink key={r.id} className="cr-chip" href={`${relPath(r)}${auKey && auKey.startsWith(`${r.id}:`) ? `?au=${encodeURIComponent(auKey.slice(r.id.length + 1))}` : ''}`}>{r.name}</NavLink>
              ))}
            </div>
          )}
          {/* 한마디 — 이름 · 캐치프레이즈 · 한마디 · 탭 정보 순서 (사용자 요청) */}
          {eff.quote?.trim() && (
            <div className="profile-quote in-info" style={{
              // 색을 따로 정하지 않으면 캐릭터 대표 테마색을 따라간다 (테마색을 바꾸면 같이 바뀐다)
              color: eff.quoteColor ?? eff.color,
              fontFamily: familyOf(eff.quoteFontId) ?? 'inherit',
              fontWeight: 700,
              fontSize: eff.quoteSize ? `calc(${eff.quoteSize}px * var(--fs, 1))` : undefined,
              ['--q-mark' as string]: eff.quoteMarkColor ?? eff.color,
            } as React.CSSProperties}>
              {/* 문구에 <br>을 쓰면 그 자리에서 줄이 바뀐다 */}
              {eff.quote.split(/<br\s*\/?>/i).map((s: string, i: number) => <React.Fragment key={i}>{i > 0 && <br />}{s}</React.Fragment>)}
            </div>
          )}

          {tab === 'basic' ? (
            <>
              {/* 기본 정보 탭은 제목을 두지 않는다 — 처음 보이는 화면이라 안내가 필요 없다
                  (다른 탭은 무엇을 보는 중인지 알아야 하므로 제목을 그대로 둔다) */}
              {/* 기본 정보 — 그룹 사이에 여백 (추가 탭 항목 그룹과 같은 17px) */}
              {specGroupsOf(eff).filter(g => g.items.length > 0).map(g => (
                <dl key={g.id} className="spec tab-spec">
                  {g.items.map(s => (
                    <React.Fragment key={s.id}><dt>{s.label}</dt><dd>{s.value}</dd></React.Fragment>
                  ))}
                </dl>
              ))}
              <dl className="spec">
                {eff.colors.length > 0 && (
                  <>
                    <dt>테마컬러</dt>
                    <dd>
                      <span style={{ display: 'inline-flex', gap: 7, alignItems: 'center' }}>
                        {/* 색 점 나열 — hex는 호버 툴팁만 (v1.8) */}
                        {eff.colors.map(c => {
                          // 툴팁 표기: hex / 이름+hex / 이름만 (등록 시 선택)
                          const tip = eff.colorTipMode === 'label' ? (c.label || c.hex.toUpperCase())
                            : eff.colorTipMode === 'both' ? (c.label ? `${c.label} · ${c.hex.toUpperCase()}` : c.hex.toUpperCase())
                            : c.hex.toUpperCase();
                          return (
                            <span key={c.hex + c.label} className="sw-static" data-hex={tip}
                              style={{ background: c.hex, boxShadow: chipBorder(eff.colorBd) }} />
                          );
                        })}
                      </span>
                    </dd>
                  </>
                )}
              </dl>
              <div className="prose" dangerouslySetInnerHTML={{ __html: basicHtml }} />
            </>
          ) : (
            <>
              {/* 제목 · 소제목 · 항목 그룹 — 사이 간격은 모두 17px로 같다 */}
              {(() => {
                const groups = (curTab?.groups ?? []).map(g => ({ g, rows: g.items.filter(x => x.label.trim() && x.value.trim()) })).filter(x => x.rows.length > 0);
                const gap = groups.length > 0 ? 17 : undefined;
                return (
                  <>
                    <h3 className="tab-tt" style={curTab?.subtitle ? undefined : { marginBottom: gap ?? 4 }}>{curTab?.title}</h3>
                    {curTab?.subtitle && <div className="sub" style={{ marginBottom: gap }}>{curTab.subtitle}</div>}
                    {groups.map(({ g, rows }) => (
                      <dl key={g.id} className="spec tab-spec">
                        {rows.map(x => (
                          <React.Fragment key={x.id}><dt>{x.label}</dt><dd>{x.value}</dd></React.Fragment>
                        ))}
                      </dl>
                    ))}
                  </>
                );
              })()}
              {curTab?.fullRead ? (
                /* 전체 읽기를 쓰는 탭 — 본문은 읽기 화면에서 (미리보기 없음) */
                curTab.html.trim() && curTab.html.trim() !== '<p></p>' && (
                  /* 아트 전용 프로필의 탭이면 그 아트도 함께 넘긴다 (사용자 제보 — AU 키만 넘겨 「문서가 없다」고 떴다) */
                  <ReadMore href={`/chars/${ch.id}/read?tab=${curTab.id}${auKey ? `&au=${encodeURIComponent(auKey)}` : ''}${artKey ? `&art=${encodeURIComponent(artKey.slice(4))}` : ''}`} onOpen={() => router.push(`/chars/${ch.id}/read?tab=${curTab.id}${auKey ? `&au=${encodeURIComponent(auKey)}` : ''}${artKey ? `&art=${encodeURIComponent(artKey.slice(4))}` : ''}`)} />
                )
              ) : (
                <DocBody flat html={curTab?.html ?? ''} size={curTab?.size} />
              )}
            </>
          )}
        </div>
      </div>
      )}

      {/* 대표 아트 우클릭 메뉴 (v2.0) — 상세 화면에 보일 위치 조정 */}
      {artCtx && createPortal(
        <div className="ctx-menu on" style={{ left: artCtx.x, top: artCtx.y }} onClick={e => e.stopPropagation()}>
          <div className="ctx-ttl">아트 보기 위치</div>
          <button onClick={() => { setArtCropOpen({ ref: artCtx.ref, ratio: artBoxRatio() }); setArtCtx(null); }}>
            이미지 위치 조정
          </button>
          {(eff?.artCrops?.[artCtx.ref] || (eff?.artCrop && artCtx.ref === eff.arts?.[0])) && (
            <button onClick={() => { saveArtCrop(undefined, artCtx.ref); setArtCtx(null); }}>위치 지정 해제</button>
          )}
          {/* 아트 전용 프로필 (사용자 요청) — 대표(첫 장)는 원래 프로필이라 두 번째 아트부터 */}
          {artCtx.ref !== artList[0] && (
            <>
              <div className="ctx-ttl">이 아트 전용 프로필</div>
              <button onClick={() => { setArtCtx(null); router.push(`/chars/${ch.id}/edit?au=${encodeURIComponent(`art:${artCtx.ref}`)}`); }}>
                {ch.auProfiles?.[`art:${artCtx.ref}`] ? '전용 프로필 편집' : '전용 프로필 만들기 (한마디·정보를 다르게)'}
              </button>
              {ch.auProfiles?.[`art:${artCtx.ref}`] && (
                <button className="danger" onClick={() => { setArtProfDel(artCtx.ref); setArtCtx(null); }}>전용 프로필 지우기</button>
              )}
            </>
          )}
        </div>,
        document.body,
      )}
      <ConfirmModal open={!!artProfDel} title="아트 전용 프로필을 지우시겠습니까?"
        body="이 아트가 보일 때도 원래 프로필(한마디·정보)이 나오게 됩니다. 아트 자체는 지워지지 않습니다."
        onClose={() => setArtProfDel(null)}
        buttons={[
          { label: 'DELETE', kind: 'accent', onClick: () => {
            const k = `art:${artProfDel}`;
            setChars(chars.map(x => {
              if (x.id !== ch.id || !x.auProfiles?.[k]) return x;
              const rest = { ...x.auProfiles };
              delete rest[k];
              return { ...x, auProfiles: rest };
            }));
            setArtProfDel(null);
          } },
          { label: 'CANCEL', kind: 'ghost', onClick: () => setArtProfDel(null) },
        ]} />
      {/* AU 네모(원본·AU) 썸네일 위치 (v2.1) — 네모 우클릭 */}
      {chipEdit && (
        <ArtCropModal fileRef={chipEdit.ref} ratio={1} label="AU 네모 (1:1)" crop={chipEdit.crop}
          onClose={() => setChipEdit(null)}
          onApply={c => { saveChipCrop(chipEdit.key, c); setChipEdit(null); }} />
      )}
      {artCropOpen && (
        <ArtCropModal fit fileRef={artCropOpen.ref} ratio={artCropOpen.ratio} crop={eff?.artCrops?.[artCropOpen.ref] ?? (artCropOpen.ref === eff?.arts?.[0] ? eff?.artCrop : undefined)}
          onClose={() => setArtCropOpen(null)}
          onApply={c => { saveArtCrop(c, artCropOpen.ref); setArtCropOpen(null); }} />
      )}
    <PrevNext ltr prev={pnOf(pnb.prev)} next={pnOf(pnb.next)} />
    </section>
  );
}

/** 상세 아트 위치 편집기 (v2.0) — 실제 표시 영역의 비율 그대로 열어야 보이는 대로 맞출 수 있다.
 *  이 영역은 화면 높이에 따라 달라지므로 고정 비율(3:4 등)을 쓰면 편집기와 결과가 어긋난다. */
function ArtCropModal({ fileRef, ratio, crop, label, onClose, onApply, fit }: {
  fileRef: string; ratio: number; crop?: CropValue; label?: string; onClose: () => void; onApply: (c: CropValue) => void;
  fit?: boolean;   // 상세 아트 — 높이 맞춤·축소 (사용자 요청)
}) {
  const url = useBlobUrl(fileRef);
  if (!url) return null;
  return (
    <CropEditor open src={url} aspect={ratio} aspectLabel={label ?? '상세 화면과 같은 비율'}
      initial={crop} onClose={onClose} onApply={onApply} fit={fit} />
  );
}

const CharDetailKeyed = keyedById(CharDetailInner);   // 이전글/다음글로 캐릭터가 바뀌면 화면을 새로 시작
export default function CharDetailPage() {
  // useSearchParams는 Suspense 경계 필요 (Next App Router)
  return <Suspense fallback={<section className="page" />}><CharDetailKeyed /></Suspense>;
}
