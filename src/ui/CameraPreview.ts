import type { HandData, HandLabel, PosePoint } from '../hand/TrackingTypes';

const bodyConnections = [[11,12],[11,23],[12,24],[23,24],[12,14],[14,16],[11,13],[13,15]];
const handConnections = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
export class CameraPreview {
  readonly canvas: HTMLCanvasElement; private ctx: CanvasRenderingContext2D;
  constructor(readonly root: HTMLElement) { this.canvas = root.querySelector<HTMLCanvasElement>('#landmarks')!; this.ctx = this.canvas.getContext('2d')!; }
  attach(video: HTMLVideoElement) { video.id = 'webcam-video'; video.className = 'webcam-video'; const view = this.root.querySelector('#camera-view')!; if (!view.querySelector('#webcam-video')) view.prepend(video); this.root.querySelector('#camera-placeholder')!.classList.add('hidden'); }
  draw(points: PosePoint[], hands: HandData[] = [], selected: HandLabel | null = null) {
    const c = this.ctx; c.clearRect(0, 0, 640, 480); c.lineCap = 'round'; c.lineJoin = 'round'; c.shadowColor = '#65f3dc'; c.shadowBlur = 6;
    if (points.length >= 25) { c.strokeStyle = '#80f8de'; c.lineWidth = 3; for (const [a,b] of bodyConnections) { const p = points[a], q = points[b]; if (!p || !q || (p.visibility ?? 1) < .25 || (q.visibility ?? 1) < .25) continue; c.beginPath(); c.moveTo(p.x * 640, p.y * 480); c.lineTo(q.x * 640, q.y * 480); c.stroke(); } for (const i of [11,12,23,24]) { const p = points[i]; if (p && (p.visibility ?? 1) >= .25) { c.fillStyle = '#effff9'; c.beginPath(); c.arc(p.x * 640, p.y * 480, 5, 0, Math.PI * 2); c.fill(); } } }
    for (const hand of hands) { const active = (!selected || hand.handedness === selected) && hand.confidence >= .5; c.globalAlpha = active ? 1 : .35; c.strokeStyle = '#80f8de'; c.lineWidth = active ? 2.5 : 1.5; for (const [a,b] of handConnections) { const p = hand.landmarks[a], q = hand.landmarks[b]; if (!p || !q) continue; c.beginPath(); c.moveTo(p.x * 640, p.y * 480); c.lineTo(q.x * 640, q.y * 480); c.stroke(); } for (let i = 0; i < hand.landmarks.length; i++) { const p = hand.landmarks[i]; if (!p) continue; c.fillStyle = i === 0 || i === 9 ? '#effff9' : '#80f8de'; c.beginPath(); c.arc(p.x * 640, p.y * 480, i === 0 || i === 9 ? 4 : 2.5, 0, Math.PI * 2); c.fill(); } }
    c.globalAlpha = 1; c.shadowBlur = 0;
  }
  status(text: string, online = false) { const el = this.root.querySelector<HTMLElement>('#camera-status')!; el.innerHTML = `<i></i> ${text}`; el.classList.toggle('online', online); }
  setVisible(v: boolean) { this.root.querySelector('#camera-card')!.classList.toggle('preview-hidden', !v); this.root.querySelector('#camera-view')!.classList.toggle('hidden', !v); const b = this.root.querySelector('#preview-toggle')!; b.setAttribute('aria-label', v ? 'Hide camera preview' : 'Show camera preview'); b.classList.toggle('active', v); }
  setEnabled(v: boolean) { const b = this.root.querySelector('#camera-toggle')!; b.textContent = v ? 'ON' : 'OFF'; b.setAttribute('aria-label', v ? 'Disable camera' : 'Enable camera'); b.classList.toggle('active', v); }
  reset() { this.root.querySelector('#webcam-video')?.remove(); this.root.querySelector('#camera-placeholder')!.classList.remove('hidden'); this.ctx.clearRect(0, 0, 640, 480); this.status('OFFLINE'); this.setEnabled(false); }
}
