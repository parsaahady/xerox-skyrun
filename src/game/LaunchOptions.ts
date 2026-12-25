export type DelegatePreference = 'auto' | 'GPU' | 'CPU';
export interface Resolution { width: number; height: number; }

/**
 * Native 4:3 capture (640×480) eliminates 16:9 letterboxing black bars (giving 33% more vertical image area
 * to MediaPipe) and cuts webcam decode/copy cost by 3×. 320×240 inference exceeds Pose Lite (256×256) and
 * HandLandmarker (224×224) internal tensor sizes while running >2× faster than 480×360.
 * Use ?capture=1280x720&infer=480x360&poses=2 for high-spec discrete-GPU exhibition overrides.
 */
export const CAPTURE_NORMAL: Resolution = { width: 640, height: 480 };
export const CAPTURE_LITE: Resolution = { width: 640, height: 480 };
export const INFER_NORMAL: Resolution = { width: 320, height: 240 };
export const INFER_LITE: Resolution = { width: 320, height: 240 };

export interface LaunchOptions {
  lite: boolean;
  delegate: DelegatePreference;
  capture: Resolution;
  infer: Resolution;
  maxPoses: number;
}

const parseResolution = (value: string | null, minWidth: number, minHeight: number, maxWidth: number, maxHeight: number): Resolution | null => {
  const match = /^(\d{2,4})[x×](\d{2,4})$/i.exec((value ?? '').trim());
  if (!match) return null;
  const width = Number(match[1]), height = Number(match[2]);
  if (width < minWidth || width > maxWidth || height < minHeight || height > maxHeight) return null;
  return { width, height };
};

/**
 * URL switches used for on-site tuning:
 * ?lite=1 enables low-performance rendering mode (shadows off, low quality, 30 fps render cap).
 * ?capture=WxH and ?infer=WxH override defaults (capture 320..1920 × 240..1080, infer 160..960 × 120..720).
 * ?delegate=cpu forces CPU inference; ?delegate=gpu forces GPU; default auto picks GPU on discrete GPUs and XNNPACK CPU on software/Intel UHD iGPUs.
 * ?poses=1..3 overrides numPoses (default 1 enables MediaPipe's fast ROI tracker for ~2× lower latency).
 */
export function parseLaunchOptions(search: string): LaunchOptions {
  const params = new URLSearchParams(search);
  const liteValue = params.get('lite');
  const lite = liteValue === '1' || liteValue === 'true';
  const delegateParam = (params.get('delegate') ?? '').toLowerCase();
  const delegate: DelegatePreference = delegateParam === 'cpu' ? 'CPU' : delegateParam === 'gpu' ? 'GPU' : 'auto';
  const capture = parseResolution(params.get('capture'), 320, 240, 1920, 1080) ?? (lite ? CAPTURE_LITE : CAPTURE_NORMAL);
  const infer = parseResolution(params.get('infer'), 160, 120, 960, 720) ?? (lite ? INFER_LITE : INFER_NORMAL);
  const posesRaw = Number(params.get('poses'));
  const maxPoses = Number.isInteger(posesRaw) && posesRaw >= 1 && posesRaw <= 3 ? posesRaw : 1;
  return { lite, delegate, capture, infer, maxPoses };
}
