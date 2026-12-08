'use client';
// 그림백업 작성/수정 공용 폼 (4.11) — 제목/유형/이미지 다중 업로드(원본·최적화·크롭·⠿순서)/설명/설정/접기
// 수정 모드: 기존 이미지(ref)는 그대로 유지·재정렬·삭제 가능, 새 파일 추가 가능
import React, { useEffect, useState } from 'react';
import { nowIso } from '@/lib/order';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { useLocalList, newId, FoldType } from '@/lib/postStore';
import { useSectionParam, secStamp, MAIN_SEC, useSectionTitle } from '@/lib/sectionStore';
import { useMenuSettings, canGalleryWrite, canWriteAt, writeKeyOf } from '@/lib/menuStore';
import { BackupPost, BACKUP_SEED, FEED_KEY, FEED_SEED } from '@/lib/galleryStore';
import { useBoardSettings, DEFAULT_GALLERY_CATS, DEFAULT_FEED_CATS, galleryCatsOf, feedCatsOf } from '@/lib/boardStore';
import { useConfirmDelete } from '@/components/ui/Modal';
import { Visibility } from '@/lib/charStore';
import { KInput, KSelect, KRadio, KCheck, KDate } from '@/components/ui/Kit';
import { RichEditor } from '@/components/ui/RichEditor';
import { DragList } from '@/components/ui/DragList';
import { CropEditor, CropValue } from '@/components/ui/CropEditor';
import { putBlob, getBlob, useBlobUrl, isVideoRef, MAX_UPLOAD, oversizeMessage } from '@/lib/blobStore';
import { isServerMode } from '@/lib/backend';
import { useToast } from '@/components/ui/Toast';
import { EditableDesc, PageTitle } from '@/components/ui/PageText';

interface UpFile {
  id: string; name: string; size?: number;
  url?: string; file?: File;   // 새로 추가한 파일
  ref?: string;                // 저장돼 있던 이미지 (수정 모드)
  original: boolean; crop?: CropValue;
}

const fmtSize = (b?: number) => b == null ? '' : b >= 1048576 ? `${(b / 1048576).toFixed(1)}MB` : `${Math.round(b / 1024)}KB`;

function FilePreview({ f }: { f: UpFile }) {
  const loaded = useBlobUrl(f.ref);
  const src = f.url ?? loaded;
  if (!src) return null;
  if (f.file?.type.startsWith('video/') || isVideoRef(f.ref)) return <video src={`${src}#t=0.1`} muted playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={f.name} />;
}

/** 크롭 편집기 소스 — 새 파일이면 objectURL, 저장본이면 blob 로드 */
function CropModal({ f, onClose, onApply }: { f: UpFile; onClose: () => void; onApply: (c: CropValue) => void }) {
  const loaded = useBlobUrl(f.ref);
  const src = f.url ?? loaded;
  if (!src) return null;
  return <CropEditor open src={src} aspect="4:3" initial={f.crop} onClose={onClose} onApply={onApply} />;
}

/** kind (v2.1) — 'gallery'(그림백업) / 'feed'(큰 그림 게시판). 글 모양은 같고 저장 자리·말머리·권한·돌아갈 곳만 다르다 */
export function BackupForm({ initial, kind = 'gallery' }: { initial: BackupPost | null; kind?: 'gallery' | 'feed' }) {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const feed = kind === 'feed';
  // 갤러리 글쓰기 권한 (v2.0 사용자 요청) — 아래 새 글 가드에서 확인
  const [menuSet, , menuLoaded] = useMenuSettings();
  const toast = useToast();
  /** 썸네일 전용 이미지 내려받기 (사용자 요청) — 크롭 전 원본 그대로 */
  const downloadOwnThumb = async () => {
    if (!ownThumb) return;
    const blob: Blob | null = ownThumb.file ?? (ownThumb.ref ? await getBlob(ownThumb.ref) : null);
    if (!blob) { toast('썸네일 파일을 찾지 못했습니다'); return; }
    const ext = ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' } as Record<string, string>)[blob.type] ?? 'png';
    const base = (ownThumb.file?.name ?? '').replace(/\.[^.]+$/, '') || `${title.replace(/[\\/:*?"<>|]+/g, '').trim() || 'thumbnail'}_thumbnail`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${base}.${ext}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const [posts, setPosts] = useLocalList<BackupPost>(feed ? FEED_KEY : 'ohome.backup.v1', feed ? FEED_SEED : BACKUP_SEED);
  // 어느 갤러리에서 눌러 왔는지 (v2.0) — 새 글을 그 목록에 넣고, 끝나면 그 목록으로 돌아간다
  const sec = useSectionParam(kind);
  const isNew = !initial;
  // 큰 글씨 — 추가 갤러리면 그 이름(메뉴 타이틀·이름이 우선), 누르면 그 목록으로 (v2.0 사용자 제보).
  // 수정 주소에는 ?s=가 없으므로 고치는 글 자신의 소속(secId)에서 읽는다
  const tt = useSectionTitle(kind, initial ? (initial.secId ?? MAIN_SEC) : sec.id, isNew ? 'WRITE' : 'EDIT');
  const [title, setTitle] = useState(initial?.title ?? '');
  // 큰 그림 게시판은 유형을 고르지 않는다 — 늘 세로 나열(이미지 사이 갭, 클릭 확대)
  const [type, setType] = useState<'log' | 'single' | 'vlist' | 'pair'>(initial?.type ?? (feed ? 'vlist' : 'single'));
  const [files, setFiles] = useState<UpFile[]>(() =>
    (initial?.images ?? []).map((ref, i) => ({
      id: newId(), name: `이미지 ${i + 1}`, ref, original: true,
      crop: i === 0 ? initial?.thumbCrop : undefined,
    })));
  const [desc, setDesc] = useState(initial?.desc ?? '');
  const [descPos, setDescPos] = useState<'top' | 'bottom'>(initial?.descPos === 'bottom' ? 'bottom' : 'top');
  // 썸네일 (v2.1 사용자 요청) — 본문 첫 이미지에서 잘라 쓰거나, 본문에 안 나오는 썸네일 전용 이미지를 따로 올린다 (택1)
  const [thumbMode, setThumbMode] = useState<'body' | 'own'>(initial?.thumbId ? 'own' : 'body');
  const [ownThumb, setOwnThumb] = useState<UpFile | null>(() => (initial?.thumbId
    ? { id: 'own-thumb', name: '썸네일 전용 이미지', ref: initial.thumbId, original: true, crop: initial.thumbCrop }
    : null));
  const del = useConfirmDelete();   // 이미지 제거도 되돌릴 수 없어 경고를 거친다
  // 갤러리 말머리 — 환경설정 > 게시판 관리에서 관리 (v2.0)
  const { st: boardSet } = useBoardSettings();
  /* **수정 중이면 그 글이 속한 곳이 기준이다** (v2.0 사용자 발견 — 포크 사용자 제보).
     수정 주소에는 `?s=`가 없어서 주소만 보면 늘 기본 섹션으로 읽힌다. 그러면 분류 목록이
     기본 섹션 것으로 바뀌어, 원래 고른 분류가 목록에 없으니 첫 항목으로 풀려 버린다. */
  const secId = initial ? (initial.secId ?? MAIN_SEC) : sec.id;
  // 갤러리마다 말머리가 다르다 (v2.0 사용자 요청) — 보고 있는 갤러리 것을 쓴다 (큰 그림 게시판은 자기 말머리, v2.1)
  const secCats = feed ? feedCatsOf(boardSet, secId) : galleryCatsOf(boardSet, secId);
  const galleryCats = secCats.length ? secCats : (feed ? DEFAULT_FEED_CATS : DEFAULT_GALLERY_CATS);
  const [category, setCategory] = useState(initial?.category ?? '');
  // 태그 (v2.0 사용자 요청) — 쉼표로 구분해 입력, 저장할 때 배열로
  const [tagsText, setTagsText] = useState((initial?.tags ?? []).join(', '));
  const parseTags = (v: string) =>
    [...new Set(v.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean))];
  // 목록이 로드되면 첫 말머리를 기본값으로 (등록 화면)
  /* homemade(집밥) 갤러리는 쓴 사람에 따라 말머리를 미리 골라 둔다 — 관리자 = Pudding · 회원 = Gomju (v2.1 사용자 요청).
     갤러리 이름·별명이 homemade·홈메이드·집밥인 곳만, 새 글일 때만. 사용자가 직접 고르면 그 뒤로는 건드리지 않는다.
     **설정·갤러리 목록·로그인 정보가 나중에 도착해도 따라가야 한다** — 처음 한 번만 정하면 그때는 아직 기본 말머리
     목록이라 첫 항목이 먼저 잡히고, 진짜 목록이 온 뒤에는 이미 값이 있어 바뀌지 않았다 (사용자 제보) */
  const [catTouched, setCatTouched] = useState(false);
  const secItem = sec.items.find(x => x.id === secId);
  const isHomemade = /homemade|홈메이드|집밥/i.test(`${secItem?.name ?? ''} ${secItem?.slug ?? ''}`);
  const autoCat = isNew && isHomemade
    ? galleryCats.find(c => {
        const l = c.label.toLowerCase();
        return isAdmin ? (l.includes('pudding') || l.includes('푸딩')) : (l.includes('gomju') || l.includes('곰주'));
      })?.label
    : undefined;
  const catKey = galleryCats.map(c => c.label).join('|');
  useEffect(() => {
    if (!isNew || catTouched) return;
    const want = autoCat ?? galleryCats[0]?.label;
    if (want && category !== want) setCategory(want);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catKey, autoCat, catTouched]);
  const [madeDate, setMadeDate] = useState(initial?.madeDate ?? '');
  const [visibility, setVisibility] = useState<Visibility>(initial?.visibility ?? 'public');
  const [foldType, setFoldType] = useState<FoldType | 'none'>(initial?.fold?.type ?? 'none');
  const [foldLabel, setFoldLabel] = useState(initial?.fold?.label ?? '');
  const [cropFor, setCropFor] = useState<UpFile | null>(null);

  if (!user) {
    return (
      <section className="page">
        <div className="page-head"><PageTitle href={tt.href}>{tt.title}</PageTitle><p>글쓰기는 로그인 후 이용할 수 있습니다</p></div>
      </section>
    );
  }

  /* 갤러리 글쓰기 권한 (v2.0 사용자 요청) — WRITE 버튼과 같은 판정으로 주소 직접 진입도 막는다.
     새 글만이다 — 이미 쓴 자기 글의 수정·삭제는 지금까지처럼 본인(과 관리자) 몫.
     설정을 읽기 전에는 폼을 그리지 않는다 — 먼저 그리면 막힐 사람에게 폼이 한 번 비친다 */
  if (isNew && !menuLoaded) return <section className="page" />;
  const viewer = { loggedIn: true, isAdmin, id: user.id };
  // 큰 그림 게시판은 다른 게시판처럼 환경설정 「권한」의 writePerm을 본다 (v2.1)
  const allowed = feed ? canWriteAt(menuSet, writeKeyOf('/feed', sec.id), viewer) : canGalleryWrite(menuSet, sec.id, viewer);
  if (isNew && !allowed) {
    return (
      <section className="page">
        <div className="page-head"><PageTitle href={tt.href}>{tt.title}</PageTitle><p>허용된 회원만 글을 쓸 수 있는 {feed ? '게시판' : '갤러리'}입니다</p></div>
      </section>
    );
  }

  const addFiles = (fl: FileList | null) => {
    if (!fl || fl.length === 0) return;
    // input.files는 라이브 FileList — 핸들러가 끝나며 value가 초기화되면 비워지므로
    // 상태 업데이터(나중에 실행) 안이 아니라 지금 즉시 복사해야 함 (업로드가 번갈아 씹히던 버그)
    let list = Array.from(fl);
    // 서버 저장소는 20MB 초과를 받지 않는다 — 고르는 자리에서 걸러 알린다
    if (isServerMode()) {
      const over = list.filter(x => x.size >= MAX_UPLOAD);
      if (over.length) {
        toast(oversizeMessage(over[0].size, over[0].name) + (over.length > 1 ? ` 외 ${over.length - 1}개` : ''));
        list = list.filter(x => x.size < MAX_UPLOAD);
        if (list.length === 0) return;
      }
    }
    const big = list.find(x => x.type.startsWith('video/') && x.size > 50 * 1048576);
    if (big) toast('영상이 50MB를 넘으면 서버 저장소 한도에 걸려 업로드가 실패할 수 있습니다');
    const items: UpFile[] = list.filter(x => x.type.startsWith('image/') || x.type.startsWith('video/')).map(x => ({
      id: newId(), name: x.name, size: x.size, url: URL.createObjectURL(x), file: x, original: true,
    }));
    setFiles(f => [...f, ...items]);
  };

  const post = async () => {
    if (!title.trim()) { toast('제목을 입력해 주세요'); return; }
    // 이미지 실저장 (IndexedDB) — 기존 ref는 유지, 새 파일만 저장
    const imageIds = await Promise.all(files.map(f => (f.file ? putBlob(f.file) : Promise.resolve(f.ref!))));
    // 썸네일 전용 이미지 (v2.1) — 고른 경우에만 저장, 크롭도 그 이미지 기준
    const ownId = thumbMode === 'own' && ownThumb ? (ownThumb.file ? await putBlob(ownThumb.file) : ownThumb.ref) : undefined;
    const thumbCrop = ownId ? ownThumb?.crop : files[0]?.crop;
    if (isNew) {
      const p: BackupPost = {
        id: newId(), title: title.trim(), type,
        images: imageIds, phList: files.length ? [] : ['cool'],
        thumbCrop, // 대표 이미지(또는 썸네일 전용 이미지) 크롭 (6.1 · v2.1)
        thumbId: ownId,
        desc, descPos: descPos === 'bottom' ? 'bottom' as const : undefined, category, tags: parseTags(tagsText), madeDate: madeDate || undefined,
        date: nowIso(), author: user.nickname, authorId: user.id,
        visibility,
        fold: foldType === 'none' ? null : { type: foldType, label: foldType === 'custom' ? foldLabel : undefined },
      };
      setPosts([{ ...p, ...secStamp(sec.id) }, ...posts]);
      toast('등록되었습니다 — 이미지는 이 브라우저에 실제 저장됩니다');
      router.push(`/${kind}/${p.id}`);
    } else {
      setPosts(posts.map(x => x.id === initial.id ? {
        ...x, title: title.trim(), type,
        images: imageIds, phList: files.length ? [] : x.phList,
        thumbCrop,
        thumbId: ownId,
        desc, descPos: descPos === 'bottom' ? 'bottom' as const : undefined, category, tags: parseTags(tagsText), madeDate: madeDate || undefined, visibility,
        fold: foldType === 'none' ? null : { type: foldType, label: foldType === 'custom' ? foldLabel : undefined },
      } : x));
      toast('저장되었습니다');
      router.push(`/${kind}/${initial.id}`);
    }
  };

  return (
    <section className="page">
      <div className="page-head">
        <PageTitle href={tt.href}>{tt.title}</PageTitle>
        {feed
          ? <EditableDesc k={isNew ? 'feed-write-desc' : 'feed-edit-desc'} def={isNew ? '큰 그림 글 작성 — 첫 이미지가 목록에 크게 나옵니다' : '큰 그림 글 수정'} />
          : <EditableDesc k={isNew ? 'backup-write-desc' : 'backup-edit-desc'} def={isNew ? '그림백업 글 작성' : '그림백업 글 수정'} />}
      </div>
      <div className="write-grid">
        {/* 좌: 본문 */}
        <div className="panel" style={{ padding: 24 }}>
          <div className="form-row">
            <label className="k-label" style={{ width: 60 }}>제목</label>
            <KInput value={title} onChange={e => setTitle(e.target.value)} style={{ flex: 1 }} />
          </div>
          {/* 유형 — 큰 그림 게시판에는 없다 (늘 세로 나열, v2.1) */}
          {!feed && <div className="form-row">
            <label className="k-label" style={{ width: 60 }}>유형</label>
            <div style={{ display: 'flex', gap: '8px 18px', alignItems: 'center', flexWrap: 'wrap' }}>
              <KRadio name="wtype" value="single" current={type} onChange={v => setType(v as 'single')}
                label="화살표" />
              <KRadio name="wtype" value="pair" current={type} onChange={v => setType(v as 'pair')}
                label="나란히" />
              <KRadio name="wtype" value="vlist" current={type} onChange={v => setType(v as 'vlist')}
                label="세로" />
              <KRadio name="wtype" value="log" current={type} onChange={v => setType(v as 'log')}
                label="로그" />
            </div>
          </div>}
          <label className="k-label">이미지</label>
          <div className="upzone" onClick={() => document.getElementById('bkFiles')?.click()}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
            <b style={{ display: 'block', marginBottom: 3 }}>
              {files.length === 0 ? '이미지·영상을 끌어다 놓거나 클릭해서 선택' : '＋ ADD IMAGE / VIDEO'}
            </b>
            여러 장 선택 가능 · 이미지·GIF·영상(mp4, webm) · ⠿ 드래그로 순서 조정
          </div>
          <input id="bkFiles" type="file" accept="image/*,video/mp4,video/webm,video/quicktime,video/*" multiple style={{ display: 'none' }}
            onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
          {files.length > 0 && (
            <div className="upfile-count">✓ {files.length}장 — 아래 순서대로 게시됩니다</div>
          )}
          <DragList
            items={files}
            keyOf={f => f.id}
            onReorder={setFiles}
            render={(f, i) => (
              <div className="upfile-row" style={{ width: '100%' }}>
                <span className="drag-h">⠿</span>
                <span className="mw-no">{i + 1}</span>
                <div className="pv"><FilePreview f={f} /></div>
                <div className="nm">
                  <b>{f.name}</b>
                  <small>{f.ref && !f.file ? '저장된 이미지' : fmtSize(f.size)}{f.crop ? ' · 썸네일 지정됨' : ''}</small>
                </div>
                {/* 원본/최적화 — 원본은 항상 서버 보존, 열람 제공본 선택 (6.1) — 영상은 해당 없음 */}
                {!(f.file?.type.startsWith('video/') || isVideoRef(f.ref)) && <div className="mini-seg">
                  <button className={f.original ? 'on' : ''}
                    onClick={() => setFiles(l => l.map(x => x.id === f.id ? { ...x, original: true } : x))}>원본</button>
                  <button className={!f.original ? 'on' : ''}
                    onClick={() => setFiles(l => l.map(x => x.id === f.id ? { ...x, original: false } : x))}>최적화</button>
                </div>}
                {!(f.file?.type.startsWith('video/') || isVideoRef(f.ref)) && <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 10, whiteSpace: 'nowrap' }}
                  onClick={() => setCropFor(f)}>✂ 썸네일</button>}
                <span className="fx" data-tip="제거"
                  onClick={() => del.ask('이 이미지를 목록에서 빼시겠습니까?',
                    () => setFiles(l => l.filter(x => x.id !== f.id)), f.name)}>✕</span>
              </div>
            )}
          />
          {/* 썸네일 (v2.1 사용자 요청) — 본문 이미지 조절 / 썸네일 전용 이미지 택1 */}
          <div style={{ marginTop: 14 }}>
            <label className="k-label">썸네일</label>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div className="mini-seg">
                <button className={thumbMode === 'body' ? 'on' : ''} onClick={() => setThumbMode('body')}>본문 첫 이미지</button>
                <button className={thumbMode === 'own' ? 'on' : ''} onClick={() => setThumbMode('own')}>썸네일 전용 이미지</button>
              </div>
              {thumbMode === 'body' && <small className="hint" style={{ margin: 0 }}>첫 이미지에서 잘라 씁니다 — 위 목록의 ✂ 썸네일로 영역 조절</small>}
              {thumbMode === 'own' && (
                <>
                  <input id="bkThumb" type="file" accept="image/*" style={{ display: 'none' }}
                    onChange={e => {
                      const x = e.target.files?.[0]; e.target.value = '';
                      if (x) setOwnThumb({ id: 'own-thumb', name: x.name, size: x.size, url: URL.createObjectURL(x), file: x, original: true });
                    }} />
                  <button className="btn btn-ghost" style={{ padding: '5px 12px', fontSize: 11 }}
                    onClick={() => document.getElementById('bkThumb')?.click()}>{ownThumb ? '이미지 바꾸기' : '＋ 썸네일 이미지'}</button>
                  {ownThumb && (
                    <>
                      <div className="pv" style={{ width: 64, aspectRatio: '4/3', borderRadius: 7, overflow: 'hidden', position: 'relative' }}><FilePreview f={ownThumb} /></div>
                      <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 10, whiteSpace: 'nowrap' }}
                        onClick={() => setCropFor(ownThumb)}>✂ 썸네일{ownThumb.crop ? ' ·지정됨' : ''}</button>
                      <button className="btn btn-ghost" style={{ padding: '5px 10px', fontSize: 10, whiteSpace: 'nowrap' }}
                        onClick={() => void downloadOwnThumb()}>↓ 다운로드</button>
                      <span className="fx" data-tip="썸네일 이미지 제거" onClick={() => setOwnThumb(null)}>✕</span>
                    </>
                  )}
                  <small className="hint" style={{ margin: 0 }}>본문에는 나오지 않고 목록 썸네일로만 쓰입니다</small>
                </>
              )}
            </div>
          </div>
          <div style={{ marginTop: 14 }}>
            <div className="k-label" style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <span>설명</span>
              <span style={{ display: 'inline-flex', gap: 12, fontWeight: 400, fontSize: 12 }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'var(--cur-pointer,pointer)' }}>
                  <input type="radio" name="descPos" checked={descPos === 'top'} onChange={() => setDescPos('top')} />그림 위
                </label>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'var(--cur-pointer,pointer)' }}>
                  <input type="radio" name="descPos" checked={descPos === 'bottom'} onChange={() => setDescPos('bottom')} />그림 아래
                </label>
              </span>
            </div>
            <RichEditor value={desc} onChange={setDesc} placeholder='작품 설명을 작성하세요 (선택)' />
          </div>
        </div>

        {/* 우: 설정 */}
        <div>
          <div className="panel widget" style={{ marginBottom: 14 }}>
            <h4>설정</h4>
            <div className="form-row">
              <label className="k-label" style={{ width: 70 }}>말머리</label>
              {/* 말머리 목록은 환경설정 > 게시판 관리에서 관리 (v2.0 — 예전에는 코드에 박혀 있었다) */}
              <KSelect minWidth={120} value={category} onChange={v => { setCatTouched(true); setCategory(v); }}
                options={galleryCats.map(c => ({ value: c.label, label: c.label }))} />
            </div>
            {/* 태그 (v2.0 사용자 요청) — 목록·카드에 나열되고 검색에 걸린다 */}
            <div className="form-row">
              <label className="k-label" style={{ width: 70 }}>태그</label>
              <KInput value={tagsText} onChange={e => setTagsText(e.target.value)} placeholder="쉼표로 구분" style={{ flex: 1 }} />
            </div>
            <div className="form-row">
              <label className="k-label" style={{ width: 70 }}>제작일 (선택)</label>
              <KDate value={madeDate} onChange={setMadeDate} style={{ fontSize: 12, flex: 1 }} />
            </div>
            <div className="form-row">
              <label className="k-label" style={{ width: 70 }}>공개범위</label>
              <KSelect minWidth={120} value={visibility} onChange={v => setVisibility(v as Visibility)}
                options={[
                  { value: 'public', label: '전체공개' },
                  { value: 'member', label: '멤버공개' },
                  { value: 'private', label: '나만보기' },
                ]} />
            </div>
          </div>
          <div className="panel widget" style={{ marginBottom: 14 }}>
            <h4>접기</h4>
            <div style={{ display: 'grid', gap: 9 }}>
              <KCheck label="스포일러 접기" checked={foldType === 'spoiler'} onChange={v => setFoldType(v ? 'spoiler' : 'none')} />
              <KCheck label="수위 주의 접기" checked={foldType === 'adult'} onChange={v => setFoldType(v ? 'adult' : 'none')} />
              <KCheck label="직접 입력 문구" checked={foldType === 'custom'} onChange={v => setFoldType(v ? 'custom' : 'none')} />
              {foldType === 'custom' && <KInput placeholder="접기 문구" value={foldLabel} onChange={e => setFoldLabel(e.target.value)} />}
            </div>
          </div>
          <div className="form-actions">
            <button className="btn btn-onbk"
              onClick={() => router.push(isNew ? tt.href : `/${kind}/${initial.id}`)}>CANCEL</button>
            <button className="btn btn-accent" onClick={post}>
              {isNew ? 'POST' : 'SAVE'}
            </button>
          </div>
        </div>
      </div>

      {del.element}
      {cropFor && (
        <CropModal f={cropFor}
          onClose={() => setCropFor(null)}
          onApply={c => {
            if (cropFor.id === 'own-thumb') setOwnThumb(t => (t ? { ...t, crop: c } : t));   // 썸네일 전용 이미지 (v2.1)
            else setFiles(l => l.map(x => x.id === cropFor.id ? { ...x, crop: c } : x));
            setCropFor(null);
            toast('썸네일 영역이 저장되었습니다 (원본 유지)');
          }} />
      )}
    </section>
  );
}
