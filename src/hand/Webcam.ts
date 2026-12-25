export class Webcam {
  readonly video=document.createElement('video');
  stream:MediaStream|null=null;
  deviceId=''; private generation=0;
  constructor() {this.video.autoplay=true;this.video.playsInline=true;this.video.muted=true;this.video.setAttribute('aria-label','Local webcam preview');}
  async start(deviceId='') {
    if(!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access requires HTTPS or localhost. Keyboard controls are still available.');
    const generation=++this.generation;this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;this.deviceId=deviceId;
    const stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30},...(deviceId?{deviceId:{exact:deviceId}}:{facingMode:'user'})},audio:false});
    if(generation!==this.generation){stream.getTracks().forEach(t=>t.stop());return;}
    this.stream=stream;this.video.srcObject=stream;await this.video.play();
  }
  async devices() {if(!navigator.mediaDevices?.enumerateDevices)return [];return (await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==='videoinput');}
  stop() {this.generation++;this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;this.video.srcObject=null;}
}
