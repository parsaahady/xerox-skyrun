import { axisDeadzone, clamp, lerp } from '../game/math';
import type { Axes, FlightSettings } from '../drone/FlightController';
import type { HandData } from './GestureDetector';
import type { Neutral } from './HandCalibration';

export class InputSmoothing {
  readonly axes:Axes={throttle:0,yaw:0,pitch:0,roll:0};
  update(hands:HandData[],neutral:Neutral,settings:FlightSettings,dt:number) {
    const left=hands.find(h=>h.side==='left'),right=hands.find(h=>h.side==='right');
    const target:Axes={throttle:0,yaw:0,pitch:0,roll:0};
    const bothFists=left?.gesture==='fist'&&right?.gesture==='fist';
    if(left?.gesture!=='fist'&&right?.gesture!=='fist') {
      if(left&&left.gesture==='open') {const p=left.points[9];target.throttle=axisDeadzone(clamp((neutral.left.y-p.y)*4,-1,1),settings.deadzone)*(settings.invertThrottle?-1:1);target.yaw=axisDeadzone(clamp((p.x-neutral.left.x)*4,-1,1),settings.deadzone)*(settings.invertYaw?-1:1);}
      if(right&&right.gesture==='open') {const p=right.points[9];target.pitch=axisDeadzone(clamp((neutral.right.y-p.y)*4,-1,1),settings.deadzone)*(settings.invertPitch?-1:1);target.roll=axisDeadzone(clamp((p.x-neutral.right.x)*4,-1,1),settings.deadzone)*(settings.invertRoll?-1:1);}
    }
    const alpha=1-Math.exp(-dt/(.025+settings.smoothing*.2));for(const k of ['throttle','yaw','pitch','roll'] as const)this.axes[k]=lerp(this.axes[k],target[k],alpha);
    return {axes:this.axes,bothFists,fist:!!(left?.gesture==='fist'||right?.gesture==='fist'),trackingLost:!left&&!right};
  }
  reset() {this.axes.throttle=this.axes.yaw=this.axes.pitch=this.axes.roll=0;}
}
