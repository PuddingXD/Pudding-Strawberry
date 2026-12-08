'use client';
// 이미지 끌어 넣기 (사용자 요청) — 사이트 어디서든 「이미지 올리기」 자리에 파일을 끌어다 놓으면 올라간다.
// 화면마다 올리는 칸을 따로 고치지 않고, 놓인 자리 가까이에 있는 이미지용 파일 선택(input[type=file])을 찾아
// 거기에 파일을 넣어 준다 (클릭해서 고르는 것과 똑같이 동작). 이미 자체 끌어놓기가 있는 칸은 건드리지 않는다.
import { useEffect } from 'react';

const MAX_UP = 4;  // 놓인 자리에서 위로 이 단계 안에서만 찾는다 (엉뚱한 칸에 올라가지 않게)

function acceptsImage(inp: HTMLInputElement): boolean {
  return !inp.disabled && /image/i.test(inp.accept || '');
}

/** 파일 하나가 이 input의 accept에 맞는지 */
function fits(inp: HTMLInputElement, f: { name: string; type: string }): boolean {
  const toks = (inp.accept || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!toks.length) return false;
  const name = f.name.toLowerCase(), type = (f.type || '').toLowerCase();
  return toks.some(t => t.startsWith('.') ? name.endsWith(t) : t.endsWith('/*') ? type.startsWith(t.slice(0, -1)) : type === t);
}

type Hit = { input: HTMLInputElement; zone: HTMLElement };

function findTarget(start: EventTarget | null): Hit | null {
  let el = start instanceof HTMLElement ? start : (start as Node | null)?.parentElement ?? null;
  if (!el) return null;
  // 파일 선택을 직접 가리키는 라벨 (「이미지 추가」 버튼 등)
  const lb = el.closest('label[for]') as HTMLLabelElement | null;
  if (lb) {
    const t = document.getElementById(lb.htmlFor);
    if (t instanceof HTMLInputElement && t.type === 'file' && acceptsImage(t)) return { input: t, zone: lb };
  }
  // 위로 올라가며 이미지 input을 품은 가장 가까운 묶음 찾기 — 그 묶음에 후보가 하나일 때만
  let child: HTMLElement = el;
  for (let up = 0; up <= MAX_UP && el; up++) {
    const found = Array.from(el.querySelectorAll<HTMLInputElement>('input[type="file"]')).filter(acceptsImage);
    if (found.length === 1) return { input: found[0], zone: child };
    if (found.length > 1) return null;   // 후보가 여럿이면 어디로 올릴지 몰라서 건드리지 않는다
    child = el;
    el = el.parentElement;
    if (!el || el === document.body) break;
  }
  return null;
}

let styleDone = false;
function ensureStyle() {
  if (styleDone) return;
  styleDone = true;
  const s = document.createElement('style');
  s.textContent = '.imgdrop-hot{outline:2px dashed var(--accent,#ff7aa5)!important;outline-offset:3px;border-radius:10px;background-image:linear-gradient(rgba(255,122,165,.10),rgba(255,122,165,.10))}';
  document.head.appendChild(s);
}

export function useImageDrop() {
  useEffect(() => {
    ensureStyle();
    let hot: HTMLElement | null = null;
    const clear = () => { hot?.classList.remove('imgdrop-hot'); hot = null; };
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    // 끌고 있는 파일이 이미지인지 (드래그 중에는 종류만 보인다)
    const looksImage = (e: DragEvent) => {
      const items = Array.from(e.dataTransfer?.items ?? []).filter(i => i.kind === 'file');
      return items.length > 0 && items.some(i => !i.type || /^image\//i.test(i.type) || /^video\//i.test(i.type));
    };

    const onOver = (e: DragEvent) => {
      if (!hasFiles(e) || !looksImage(e)) return;
      const hit = findTarget(e.target);
      if (!hit) { clear(); return; }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (hot !== hit.zone) { clear(); hot = hit.zone; hot.classList.add('imgdrop-hot'); }
    };
    const onLeave = (e: DragEvent) => { if (!e.relatedTarget) clear(); };
    const onDrop = (e: DragEvent) => {
      const had = hot; clear();
      if (e.defaultPrevented || !hasFiles(e)) return;   // 자체 끌어놓기가 처리한 칸은 건드리지 않는다
      const hit = findTarget(e.target);
      if (!hit || !had) return;
      const all = Array.from(e.dataTransfer?.files ?? []);
      let files = all.filter(f => fits(hit.input, f));
      if (!files.length) return;
      if (!hit.input.multiple) files = files.slice(0, 1);
      e.preventDefault();
      const dt = new DataTransfer();
      files.forEach(f => dt.items.add(f));
      hit.input.files = dt.files;
      hit.input.dispatchEvent(new Event('change', { bubbles: true }));
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', clear);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', clear);
      clear();
    };
  }, []);
}
