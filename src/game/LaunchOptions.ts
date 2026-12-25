export type DelegatePreference = 'auto' | 'GPU' | 'CPU';
export interface Resolution { width: number; height: number; }

/** Full-rate defaults for normal/exhibition play (keeps recognition range at ~2 m); lite defaults trade detail for speed. */
export const CAPTURE_NORMAL: Resolution = { width: 1280, height: 720 };
export const CAPTURE_LITE: Resolution = { width: 640, height: 480 };
export const INFER_NORMAL: Resolution = { width: 640, height: 480 };
export const INFER_LITE: Resolution = { width: 320, height: 240 };

export interface LaunchOptions {
  lite: boolean;
  delegate: DelegatePreference;
  capture: Resolution;
  infer: Resolution;
}

const parseResolution = (value: string | null, minWidth: number, minHeight: number, maxWidth: number, maxHeight: number): Resolution | null => {
  const match = /^(\d{2,4})[x×](\d{2,4})$/i.exec((value ?? '').trim());
  if (!match) return null;
  const width = Number(match[1]), height = Number(match[2]);
  if (width < minWidth || width > maxWidth || height < minHeight || height > maxHeight) return null;
  return { width, height };
};

/**
 * URL switches used for on-site testing:
 * ?lite=1 enables the low-performance renderer mode and smaller default capture/inference sizes.
 * ?capture=1280x720 and ?infer=640x480 override either default (capture 320..1920 × 240..1080, infer 160..960 × 120..720).
 * ?delegate=cpu forces CPU inference; ?delegate=gpu forces a GPU attempt; default auto probes first.
 */
export function parseLaunchOptions(search: string): LaunchOptions {
  const params = new URLSearchParams(search);
  const liteValue = params.get('lite');
  const lite = liteValue === '1' || liteValue === 'true';
  const delegateParam = (params.get('delegate') ?? '').toLowerCase();
  const delegate: DelegatePreference = delegateParam === 'cpu' ? 'CPU' : delegateParam === 'gpu' ? 'GPU' : 'auto';
  const capture = parseResolution(params.get('capture'), 320, 240, 1920, 1080) ?? (lite ? CAPTURE_LITE : CAPTURE_NORMAL);
  const infer = parseResolution(params.get('infer'), 160, 120, 960, 720) ?? (lite ? INFER_LITE : INFER_NORMAL);
  return { lite, delegate, capture, infer };
}
