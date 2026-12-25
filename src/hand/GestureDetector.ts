export type Point = { x: number; y: number; z?: number };
export type Gesture = 'open' | 'fist' | 'unknown';
export type GestureLabel = 'Closed_Fist' | 'Open_Palm' | 'None';

export interface GestureClassification {
  gesture: GestureLabel;
  confidence: number;
  curl: number;
}

const FINGERS: readonly [number, number, number][] = [
  [5, 6, 8],   // index
  [9, 10, 12], // middle
  [13, 14, 16], // ring
  [17, 18, 20], // pinky
];

function dist(a: Point, b: Point, use3d: boolean) {
  const dx = a.x - b.x, dy = a.y - b.y;
  if (!use3d) return Math.hypot(dx, dy);
  const dz = (a.z ?? 0) - (b.z ?? 0);
  return Math.hypot(dx, dy, dz);
}

function clamp01(v: number) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/**
 * Classifies Closed_Fist vs Open_Palm directly from HandLandmarker 21-point landmarks.
 * Prefers metric 3D worldLandmarks when available (immune to hand tilt/perspective),
 * falling back to 2D normalized landmarks cleanly.
 */
export function classifyHandGesture(landmarks: Point[], worldLandmarks?: Point[]): GestureClassification {
  const use3d = !!worldLandmarks && worldLandmarks.length >= 21 && Number.isFinite(worldLandmarks[0]?.z);
  const pts = use3d ? worldLandmarks! : landmarks;
  if (!pts || pts.length < 21) return { gesture: 'None', confidence: 0, curl: 0 };

  const wrist = pts[0], middleMcp = pts[9];
  const palmScale = dist(wrist, middleMcp, use3d);
  if (palmScale < 1e-4) return { gesture: 'None', confidence: 0, curl: 0 };

  const palm: Point = {
    x: (wrist.x + pts[5].x + pts[9].x + pts[13].x + pts[17].x) / 5,
    y: (wrist.y + pts[5].y + pts[9].y + pts[13].y + pts[17].y) / 5,
    z: use3d ? ((wrist.z ?? 0) + (pts[5].z ?? 0) + (pts[9].z ?? 0) + (pts[13].z ?? 0) + (pts[17].z ?? 0)) / 5 : 0,
  };

  let curledCount = 0;
  let extendedCount = 0;
  let curlSum = 0;

  for (const [mcpIdx, pipIdx, tipIdx] of FINGERS) {
    const mcp = pts[mcpIdx], pip = pts[pipIdx], tip = pts[tipIdx];
    const tipWrist = dist(tip, wrist, use3d);
    const pipWrist = Math.max(1e-4, dist(pip, wrist, use3d));
    const tipPalm = dist(tip, palm, use3d) / palmScale;
    const wristRatio = tipWrist / pipWrist;

    // Bend dot product between (mcp->pip) and (pip->tip): +1 straight, <=0 curled back.
    const v1x = pip.x - mcp.x, v1y = pip.y - mcp.y, v1z = use3d ? (pip.z ?? 0) - (mcp.z ?? 0) : 0;
    const v2x = tip.x - pip.x, v2y = tip.y - pip.y, v2z = use3d ? (tip.z ?? 0) - (pip.z ?? 0) : 0;
    const l1 = Math.hypot(v1x, v1y, v1z), l2 = Math.hypot(v2x, v2y, v2z);
    const dot = l1 > 1e-4 && l2 > 1e-4 ? (v1x * v2x + v1y * v2y + v1z * v2z) / (l1 * l2) : 0;

    // Combine distance-to-wrist ratio, proximity to palm center, and joint bend angle.
    const ratioCurl = clamp01((1.22 - wristRatio) / .42);
    const palmCurl = clamp01((1.25 - tipPalm) / .55);
    const angleCurl = clamp01((.55 - dot) / 1.1);
    const fingerCurl = ratioCurl * .45 + palmCurl * .35 + angleCurl * .2;
    curlSum += fingerCurl;

    if (fingerCurl >= .58 || (wristRatio < 1.06 && tipPalm < 1.05)) curledCount++;
    else if (fingerCurl <= .32 && wristRatio > 1.15) extendedCount++;
  }

  // Thumb tuck check (distance from thumb tip 4 to pinky MCP 17 & index MCP 5).
  const thumbToPinky = dist(pts[4], pts[17], use3d) / palmScale;
  const thumbToIndex = dist(pts[4], pts[5], use3d) / palmScale;
  const thumbTucked = thumbToPinky < 1.05 || thumbToIndex < .55;

  const avgCurl = curlSum / 4;
  if (curledCount >= 3 && (avgCurl >= .56 || (curledCount === 4 && avgCurl >= .48))) {
    const bonus = (curledCount === 4 ? .12 : 0) + (thumbTucked ? .06 : 0);
    return { gesture: 'Closed_Fist', confidence: clamp01(.55 + (avgCurl - .45) * .95 + bonus), curl: avgCurl };
  }
  if (extendedCount >= 3 && avgCurl <= .35) {
    return { gesture: 'Open_Palm', confidence: clamp01(.65 + (.35 - avgCurl) * 1.1), curl: avgCurl };
  }
  return { gesture: 'None', confidence: clamp01(1 - Math.abs(avgCurl - .5) * 2), curl: avgCurl };
}

export function gesture(points: Point[], worldPoints?: Point[]): Gesture {
  const result = classifyHandGesture(points, worldPoints);
  return result.gesture === 'Closed_Fist' ? 'fist' : result.gesture === 'Open_Palm' ? 'open' : 'unknown';
}
