import type { HandData, HandLabel, PosePoint } from '../hand/TrackingTypes';

const bodyConnections: readonly [number, number][] = [[11, 12], [11, 23], [12, 24], [23, 24], [12, 14], [14, 16], [11, 13], [13, 15]];
const handConnections: readonly [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];

export interface PreviewGuide {
  calibrating?: boolean;
  countdown?: boolean;
  neutralX?: number | null;
  neutralY?: number | null;
  bodyX?: number | null;
  bodyY?: number | null;
  bodyProgress?: number;
  turbo?: boolean;
  tentativeHand?: HandLabel | null;
  signature?: string;
}

export class CameraPreview {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private visible = true;
  private lastSignature = '';

  constructor(readonly root: HTMLElement) {
    this.canvas = root.querySelector<HTMLCanvasElement>('#landmarks')!;
    this.ctx = this.canvas.getContext('2d')!;
  }

  attach(video: HTMLVideoElement) {
    video.id = 'webcam-video';
    video.className = 'webcam-video';
    const view = this.root.querySelector('#camera-view')!;
    if (!view.querySelector('#webcam-video')) view.prepend(video);
    this.root.querySelector('#camera-placeholder')!.classList.add('hidden');
    this.lastSignature = '';
  }

  /** Fast batched overlay draw (zero shadowBlur!) showing body center, shoulder height line, and fist boost ring. */
  draw(points: PosePoint[], hands: HandData[] = [], selected: HandLabel | null = null, guide?: PreviewGuide) {
    if (!this.visible) return;
    if (guide?.signature && guide.signature === this.lastSignature) return;
    this.lastSignature = guide?.signature ?? '';

    const c = this.ctx, W = 640, H = 480;
    c.clearRect(0, 0, W, H);
    c.lineCap = 'round';
    c.lineJoin = 'round';

    // 1. Calibration box or live body neutral crosshairs (X = steer neutral, Y = shoulder altitude neutral!)
    if (guide?.calibrating) {
      c.save();
      c.strokeStyle = 'rgba(128,248,222,0.35)';
      c.lineWidth = 2;
      c.setLineDash([8, 6]);
      c.beginPath();
      c.moveTo(W * .5, 24);
      c.lineTo(W * .5, H - 24);
      c.stroke();
      c.setLineDash([]);
      c.strokeStyle = guide.bodyX != null ? 'rgba(128,248,222,0.85)' : 'rgba(160,210,215,0.35)';
      c.lineWidth = 2.5;
      c.strokeRect(W * .26, H * .14, W * .48, H * .72);
      c.restore();
    } else {
      c.save();
      c.setLineDash([6, 6]);
      if (guide?.neutralX != null) {
        const nx = guide.neutralX * W;
        c.strokeStyle = 'rgba(128,248,222,0.38)';
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(nx, 16);
        c.lineTo(nx, H - 16);
        c.stroke();
      }
      if (guide?.neutralY != null) {
        const ny = guide.neutralY * H;
        c.strokeStyle = 'rgba(255,224,132,0.45)';
        c.lineWidth = 1.8;
        c.beginPath();
        c.moveTo(20, ny);
        c.lineTo(W - 20, ny);
        c.stroke();
      }
      c.restore();
    }

    // 2. Body skeleton (shoulders emphasized in brighter cyan for lean & height feedback!)
    if (points.length >= 25) {
      c.strokeStyle = '#80f8de';
      c.lineWidth = 3;
      c.beginPath();
      for (const [a, b] of bodyConnections) {
        const p = points[a], q = points[b];
        if (!p || !q || (p.visibility ?? 1) < .25 || (q.visibility ?? 1) < .25) continue;
        c.moveTo(p.x * W, p.y * H);
        c.lineTo(q.x * W, q.y * H);
      }
      c.stroke();

      // Highlight shoulder line prominently so tilt/rise/dip is super clear
      const ls = points[11], rs = points[12];
      if (ls && rs && (ls.visibility ?? 1) >= .25 && (rs.visibility ?? 1) >= .25) {
        c.strokeStyle = '#ffffff';
        c.lineWidth = 4;
        c.beginPath();
        c.moveTo(ls.x * W, ls.y * H);
        c.lineTo(rs.x * W, rs.y * H);
        c.stroke();
      }

      c.fillStyle = '#effff9';
      c.beginPath();
      for (const i of [11, 12, 23, 24]) {
        const p = points[i];
        if (p && (p.visibility ?? 1) >= .25) {
          c.moveTo(p.x * W + 5.5, p.y * H);
          c.arc(p.x * W, p.y * H, i === 11 || i === 12 ? 6 : 4.5, 0, Math.PI * 2);
        }
      }
      c.fill();
    }

    // Body shoulder midpoint + calibration ring
    if (guide?.bodyX != null && guide?.bodyY != null) {
      const bx = guide.bodyX * W, by = guide.bodyY * H;
      c.strokeStyle = '#ffe083';
      c.lineWidth = 2.8;
      c.beginPath();
      c.arc(bx, by, 10, 0, Math.PI * 2);
      c.stroke();
      if (guide.calibrating && (guide.bodyProgress ?? 0) > 0) {
        c.strokeStyle = '#80f8de';
        c.lineWidth = 4.5;
        c.beginPath();
        c.arc(bx, by, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (guide.bodyProgress ?? 0));
        c.stroke();
      }
    }

    // 3. Hands (speed/boost indicator: gold ring whenever Closed_Fist activates boost!)
    for (const hand of hands) {
      const active = (!selected || hand.handedness === selected) && hand.confidence >= .45;
      const isFist = active && (guide?.turbo || (hand.gesture === 'Closed_Fist' && hand.gestureConfidence >= .55));
      c.globalAlpha = active ? 1 : .3;
      c.strokeStyle = isFist ? '#ffe083' : '#80f8de';
      c.lineWidth = isFist ? 2.8 : 2;
      c.beginPath();
      for (const [a, b] of handConnections) {
        const p = hand.landmarks[a], q = hand.landmarks[b];
        if (!p || !q) continue;
        c.moveTo(p.x * W, p.y * H);
        c.lineTo(q.x * W, q.y * H);
      }
      c.stroke();

      c.fillStyle = isFist ? '#fff4c4' : '#effff9';
      c.beginPath();
      for (let i = 0; i < hand.landmarks.length; i++) {
        const p = hand.landmarks[i];
        if (!p) continue;
        const r = i === 0 || i === 9 ? 4 : 2.2;
        c.moveTo(p.x * W + r, p.y * H);
        c.arc(p.x * W, p.y * H, r, 0, Math.PI * 2);
      }
      c.fill();

      if (isFist && hand.landmarks[9]) {
        const px = hand.landmarks[9].x * W, py = hand.landmarks[9].y * H;
        c.strokeStyle = '#ffe083';
        c.lineWidth = 3.5;
        c.beginPath();
        c.arc(px, py, 26, 0, Math.PI * 2);
        c.stroke();
      }
    }
    c.globalAlpha = 1;
  }

  status(text: string, online = false) {
    const el = this.root.querySelector<HTMLElement>('#camera-status')!;
    el.innerHTML = `<i></i> ${text}`;
    el.classList.toggle('online', online);
  }

  setVisible(v: boolean) {
    this.visible = v;
    this.lastSignature = '';
    this.root.querySelector('#camera-card')!.classList.toggle('preview-hidden', !v);
    this.root.querySelector('#camera-view')!.classList.toggle('hidden', !v);
    const b = this.root.querySelector('#preview-toggle')!;
    b.setAttribute('aria-label', v ? 'Hide camera preview' : 'Show camera preview');
    b.classList.toggle('active', v);
  }

  setEnabled(v: boolean) {
    const b = this.root.querySelector('#camera-toggle')!;
    b.textContent = v ? 'ON' : 'OFF';
    b.setAttribute('aria-label', v ? 'Disable camera' : 'Enable camera');
    b.classList.toggle('active', v);
  }

  reset() {
    this.lastSignature = '';
    this.root.querySelector('#webcam-video')?.remove();
    this.root.querySelector('#camera-placeholder')!.classList.remove('hidden');
    this.ctx.clearRect(0, 0, 640, 480);
    this.status('OFFLINE');
    this.setEnabled(false);
  }
}
