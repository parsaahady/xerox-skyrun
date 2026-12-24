import type { HandLandmarker } from '@mediapipe/tasks-vision';
import { handData } from './GestureDetector';
import type { HandData } from './GestureDetector';

export class HandTracker {
  hands:HandData[]=[];latency=0;lastSeen=0;ready=false;workerMode=false;error='';
  private worker:Worker|null=null;private detector:HandLandmarker|null=null;private canvas:HTMLCanvasElement;private ctx:CanvasRenderingContext2D;private busy=false;private lastFrame=0;private frameTime=0;private disposed=false;private workerFailed=false;
  constructor() {this.canvas=document.createElement('canvas');this.canvas.width=640;this.canvas.height=480;this.ctx=this.canvas.getContext('2d',{willReadFrequently:true})!;}
  async init() {
    this.disposed=false;const wasmPath=new URL('wasm',document.baseURI).href,modelPath=new URL('models/hand_landmarker.task',document.baseURI).href;
    if(!this.workerFailed&&typeof Worker!=='undefined'&&typeof OffscreenCanvas!=='undefined'&&typeof createImageBitmap!=='undefined') {
      try {await this.initWorker(wasmPath,modelPath);this.workerMode=true;this.ready=true;return;} catch(e) {console.warn('Hand worker unavailable, using throttled main-thread inference.',e);this.workerFailed=true;this.worker?.terminate();this.worker=null;}
    }
    const {FilesetResolver,HandLandmarker}=await import('@mediapipe/tasks-vision');
    const files=await FilesetResolver.forVisionTasks(wasmPath);
    this.detector=await HandLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:modelPath,delegate:'CPU'},runningMode:'VIDEO',numHands:2,minHandDetectionConfidence:.55,minHandPresenceConfidence:.55,minTrackingConfidence:.5});this.ready=true;this.workerMode=false;
  }
  private initWorker(wasmPath:string,modelPath:string):Promise<void> {
    return new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('hand-worker.js',document.baseURI));this.worker=worker;
      const timer=setTimeout(()=>reject(new Error('Hand worker initialization timed out')),30000);
      worker.onmessage=e=>{if(e.data.type==='ready'){clearTimeout(timer);resolve();}else if(e.data.type==='error'){clearTimeout(timer);this.error=e.data.message;this.busy=false;if(this.ready){this.workerFailed=true;this.worker?.terminate();this.worker=null;this.ready=false;void this.init();}else reject(new Error(e.data.message));}else if(e.data.type==='result'){this.accept(e.data);}};
      worker.onerror=e=>{clearTimeout(timer);reject(new Error(e.message));};worker.postMessage({type:'init',wasmPath,modelPath,bundlePath:new URL('wasm/vision_bundle.js',document.baseURI).href});
    });
  }
  private accept(data:{landmarks:Parameters<typeof handData>[0];handedness:Parameters<typeof handData>[1];latency:number;time?:number}) {this.hands=handData(data.landmarks,data.handedness);this.latency=data.time?Math.max(data.latency,performance.now()-data.time):data.latency;this.lastSeen=performance.now();this.busy=false;}
  async update(video:HTMLVideoElement) {
    const now=performance.now();if(!this.ready||this.busy||now-this.lastFrame<55||video.readyState<2||this.disposed)return;this.lastFrame=now;
    this.ctx.save();this.ctx.translate(640,0);this.ctx.scale(-1,1);this.ctx.drawImage(video,0,0,640,480);this.ctx.restore();
    this.frameTime=Math.max(this.frameTime+1,now);this.busy=true;
    try {
      if(this.worker) {const bitmap=await createImageBitmap(this.canvas);this.worker.postMessage({type:'frame',bitmap,timestamp:this.frameTime},[bitmap]);}
      else if(this.detector) {const t=performance.now();const result=this.detector.detectForVideo(this.canvas,this.frameTime);this.accept({landmarks:result.landmarks,handedness:result.handedness,latency:performance.now()-t});}
    } catch(e) {this.busy=false;this.error=e instanceof Error?e.message:String(e);}
  }
  get lost() {return performance.now()-this.lastSeen>400;}
  close() {this.disposed=true;this.ready=false;this.workerFailed=false;this.worker?.terminate();this.worker=null;this.detector?.close();this.detector=null;this.hands=[];this.busy=false;}
}
