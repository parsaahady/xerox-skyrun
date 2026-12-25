import { CAPTURE_NORMAL } from '../game/LaunchOptions';
import type { Resolution } from '../game/LaunchOptions';

export const CAMERA_FPS = 30;

export class Webcam {
  readonly video = document.createElement('video');
  stream: MediaStream | null = null;
  deviceId = '';
  cameraFps = 0;
  frameCount = 0;
  lastFrameAt = 0;
  private generation = 0;
  private frameTimes: number[] = [];

  constructor() {
    this.video.autoplay = true;
    this.video.playsInline = true;
    this.video.muted = true;
    this.video.setAttribute('aria-label', 'Local webcam preview');
  }

  async start(deviceId = '', capture: Resolution = CAPTURE_NORMAL) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Camera access requires HTTPS or localhost. Keyboard controls are still available.');
    }
    const generation = ++this.generation;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.deviceId = deviceId;
    this.cameraFps = 0;
    this.frameCount = 0;
    this.lastFrameAt = 0;
    this.frameTimes = [];

    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: capture.width },
        height: { ideal: capture.height },
        frameRate: { ideal: CAMERA_FPS, max: CAMERA_FPS },
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
      },
      audio: false,
    });
    if (generation !== this.generation) {
      stream.getTracks().forEach(t => t.stop());
      return;
    }
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play();
    this.watchFrames(generation);
  }

  private watchFrames(generation: number) {
    const video = this.video as HTMLVideoElement & {
      requestVideoFrameCallback?: (callback: (now: number) => void) => number;
    };
    const request = video.requestVideoFrameCallback;
    if (!request) return;
    const step = () => {
      if (generation !== this.generation || !this.stream) return;
      const now = performance.now();
      this.frameCount++;
      this.lastFrameAt = now;
      this.frameTimes.push(now);
      while (this.frameTimes.length > 1 && now - this.frameTimes[0] > 1000) this.frameTimes.shift();
      const n = this.frameTimes.length;
      this.cameraFps = n > 1 ? (n - 1) * 1000 / (now - this.frameTimes[0]) : 0;
      request.call(video, step);
    };
    request.call(video, step);
  }

  async devices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  }

  stop() {
    this.generation++;
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.cameraFps = 0;
    this.frameCount = 0;
    this.lastFrameAt = 0;
    this.frameTimes = [];
  }
}
