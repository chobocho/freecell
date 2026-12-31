/**
 * assets.ts - 그림·소리 파일의 주소.
 *
 * 배포본(release/index.html)은 모든 파일을 `globalThis.FREECELL_ASSETS`(경로 → data URI)에 담는다.
 * 개발할 때는 그 표가 없으므로 경로를 그대로 쓴다. data URI 는 한 번만 Blob URL 로 바꾼다:
 * 같은 그림을 DOM 의 여러 곳에서 쓸 때 수백 KB 짜리 문자열이 되풀이되지 않는다.
 */

const table = (globalThis as { FREECELL_ASSETS?: Record<string, string> }).FREECELL_ASSETS;
const urls = new Map<string, string>();

/** data URI(base64) → 바이트. O(n) */
export function decodeDataUri(uri: string): { mime: string; bytes: Uint8Array<ArrayBuffer> } {
  const comma = uri.indexOf(',');
  const mime = uri.slice(5, uri.indexOf(';'));
  const bin = atob(uri.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { mime, bytes };
}

/** <img>, CSS url(), FontFace 에 쓸 주소. */
export function assetUrl(path: string): string {
  const uri = table?.[path];
  if (!uri) return path;
  let url = urls.get(path);
  if (!url) {
    const { mime, bytes } = decodeDataUri(uri);
    url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    urls.set(path, url);
  }
  return url;
}

/** 소리처럼 바이트가 바로 필요한 것. file:// 에서는 fetch 가 막히므로 표에서 직접 푼다. */
export async function assetBytes(path: string): Promise<ArrayBuffer> {
  const uri = table?.[path];
  if (uri) return decodeDataUri(uri).bytes.buffer;
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.arrayBuffer();
}

const images = new Map<string, Promise<HTMLImageElement | null>>();

/** 그림을 읽는다. 못 읽으면 null 이고, 부르는 쪽은 그림 없이도 그려야 한다. */
export function loadImage(path: string): Promise<HTMLImageElement | null> {
  let p = images.get(path);
  if (!p) {
    p = new Promise(resolve => {
      const img = new Image();
      img.onload  = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = assetUrl(path);
    });
    images.set(path, p);
  }
  return p;
}
