import type { PosePoint } from '../hand/Steering';

const connections = [[11,12],[11,23],[12,24],[23,24],[12,14],[14,16],[11,13],[13,15]];
export class CameraPreview {
  readonly canvas: HTMLCanvasElement; private ctx: CanvasRenderingContext2D;
  constructor(readonly root: HTMLElement) { this.canvas = root.querySelector<HTMLCanvasElement>('#landmarks')!; this.ctx = this.canvas.getContext('2d')!; }
  attach(video: HTMLVideoElement) { video.id = 'webcam-video'; video.className = 'webcam-video'; const view = this.root.querySelector('#camera-view')!; if (!view.querySelector('#webcam-video')) view.prepend(video); this.root.querySelector('#camera-placeholder')!.classList.add('hidden'); }
  draw(points: PosePoint[]) { const c = this.ctx; c.clearRect(0, 0, 640, 480); if (points.length < 25) return; c.strokeStyle = '#80f8de'; c.lineWidth = 4; c.shadowColor = '#65f3dc'; c.shadowBlur = 7; for (const [a,b] of connections) { const p = points[a], q = points[b]; if (!p || !q || (p.visibility ?? 1) < .25 || (q.visibility ?? 1) < .25) continue; c.beginPath(); c.moveTo(p.x * 640, p.y * 480); c.lineTo(q.x * 640, q.y * 480); c.stroke(); } for (const i of [11,12,16,23,24]) { const p = points[i]; if (p && (p.visibility ?? 1) >= .25) { c.fillStyle = i === 16 ? '#ffe084' : '#effff9'; c.beginPath(); c.arc(p.x * 640, p.y * 480, i === 16 ? 7 : 5, 0, Math.PI * 2); c.fill(); } } }
  status(text: string, online = false) { const el = this.root.querySelector<HTMLElement>('#camera-status')!; el.innerHTML = `<i></i> ${text}`; el.classList.toggle('online', online); }
  setVisible(v: boolean) { this.root.querySelector('#camera-card')!.classList.toggle('preview-hidden', !v); this.root.querySelector('#camera-view')!.classList.toggle('hidden', !v); const b = this.root.querySelector('#preview-toggle')!; b.setAttribute('aria-label', v ? 'Hide camera preview' : 'Show camera preview'); b.classList.toggle('active', v); }
  setEnabled(v: boolean) { const b = this.root.querySelector('#camera-toggle')!; b.textContent = v ? 'ON' : 'OFF'; b.setAttribute('aria-label', v ? 'Disable camera' : 'Enable camera'); b.classList.toggle('active', v); }
  reset() { this.root.querySelector('#webcam-video')?.remove(); this.root.querySelector('#camera-placeholder')!.classList.remove('hidden'); this.ctx.clearRect(0, 0, 640, 480); this.status('OFFLINE'); this.setEnabled(false); }
}
