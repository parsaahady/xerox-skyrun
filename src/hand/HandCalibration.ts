import type { HandData, Point } from './GestureDetector';
export interface Neutral {left:Point;right:Point;}
export class HandCalibration {
  neutral:Neutral|null=null;
  active=false;progress=0;message='Show both hands';
  private samples:Neutral[]=[];private started=0;
  begin() {this.active=true;this.progress=0;this.samples=[];this.started=0;this.message='Show both hands, palms open';}
  cancel() {this.active=false;this.progress=0;}
  update(hands:HandData[]) {
    if(!this.active)return false;
    const left=hands.find(h=>h.side==='left'),right=hands.find(h=>h.side==='right');
    if(!left||!right) {this.message='Show both hands in the camera';this.started=0;this.samples=[];this.progress=0;return false;}
    if(left.gesture!=='open'||right.gesture!=='open') {this.message='Open both palms to calibrate';this.started=0;this.samples=[];this.progress=0;return false;}
    const l=left.points[9],r=right.points[9];
    if(this.samples.length) {const prev=this.samples[this.samples.length-1];if(Math.hypot(l.x-prev.left.x,l.y-prev.left.y)>.07||Math.hypot(r.x-prev.right.x,r.y-prev.right.y)>.07) {this.started=0;this.samples=[];this.progress=0;this.message='Hold both hands steady';return false;}}
    if(!this.started)this.started=performance.now();this.samples.push({left:{x:l.x,y:l.y},right:{x:r.x,y:r.y}});this.progress=Math.min(1,(performance.now()-this.started)/1800);this.message='Hold your neutral position';
    if(this.progress>=1) {const n=this.samples.length;this.neutral={left:{x:this.samples.reduce((s,p)=>s+p.left.x,0)/n,y:this.samples.reduce((s,p)=>s+p.left.y,0)/n},right:{x:this.samples.reduce((s,p)=>s+p.right.x,0)/n,y:this.samples.reduce((s,p)=>s+p.right.y,0)/n}};this.active=false;this.message='Calibration complete';return true;}
    return false;
  }
}
