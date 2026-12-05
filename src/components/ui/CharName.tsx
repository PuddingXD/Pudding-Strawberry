'use client';
// 캐릭터 카드(목록)의 이름 — 캐릭터마다 정한 이름 폰트·굵기로 쓰되, 폰트마다 글자가 크게/작게 보이는 차이를
// 맞춘다. 같은 문장을 사이트 본문 폰트와 이 폰트로 그려 가로 길이를 재고, 그 비율만큼 글자 크기를 보정한다
// (예: 본문 폰트보다 25% 좁은 폰트면 글자를 키운다). 지나치게 달라지지 않게 0.8~1.25배 안에서만.
import React, { useEffect, useState } from 'react';
import { useFonts } from '@/lib/fontStore';

const SAMPLE = '가나다라마바사아자차카타파하 ABCDEFGabcdefg 0123';

function widthOf(family: string, weight: number): number {
  const s = document.createElement('span');
  s.style.cssText = `position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;font-size:40px;letter-spacing:0;font-weight:${weight};font-family:${family}`;
  s.textContent = SAMPLE;
  document.body.appendChild(s);
  const w = s.getBoundingClientRect().width;
  s.remove();
  return w;
}

/** 이 폰트의 글자 크기 보정 배율 — 본문 폰트와 비슷한 크기로 보이게 */
export function fontScaleFor(family: string, weight: number): number {
  try {
    const ref = widthOf(getComputedStyle(document.body).fontFamily, weight);
    const me = widthOf(family, weight);
    if (!ref || !me) return 1;
    return Math.round(Math.min(1.25, Math.max(0.8, ref / me)) * 100) / 100;
  } catch { return 1; }
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function CharName({ name, fontId }: { name: string; fontId?: string; bold?: boolean }) {
  const { familyOf } = useFonts();
  const family = familyOf(fontId);
  const weight = 400;   // 목록 이름은 굵게 하지 않는다 (사용자 확정)
  const [k, setK] = useState(1);
  useEffect(() => {
    if (!family) { setK(1); return; }
    let dead = false;
    const run = () => { if (!dead) setK(fontScaleFor(family, weight)); };
    run();
    // 폰트 파일은 늦게 도착하므로, 도착할 때마다·몇 번 더 다시 잰다
    const timers = [300, 1000, 2500, 5000].map(ms => setTimeout(run, ms));
    document.fonts?.ready.then(run);
    document.fonts?.addEventListener?.('loadingdone', run);
    return () => { dead = true; timers.forEach(clearTimeout); document.fonts?.removeEventListener?.('loadingdone', run); };
  }, [family, weight]);
  return (
    <b style={{ minWidth: 0, flex: 1, fontFamily: family, fontWeight: weight, ['--nk' as string]: k } as React.CSSProperties}>{name}</b>
  );
}
