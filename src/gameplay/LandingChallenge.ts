import * as THREE from 'three';
import type { FlightController } from '../drone/FlightController';
import type { Structures } from '../environment/Structures';

export class LandingChallenge {
  selected=0;score=0;elapsed=0;completed=false;private cooldown=0;private landedPads=new Set<number>();
  constructor(readonly structures:Structures) {}
  reset() {this.selected=0;this.score=0;this.elapsed=0;this.completed=false;this.cooldown=0;this.landedPads.clear();}
  next() {this.selected=(this.selected+1)%this.structures.pads.length;}
  update(dt:number,flight:FlightController,active:boolean) {
    this.structures.pads.forEach((p,i)=>{const ring=p.mesh.children[1] as THREE.Mesh;const m=ring?.material as THREE.MeshBasicMaterial;if(m?.color)m.color.set(!active||i===this.selected?'#80f8de':'#477d76');});if(!active||this.completed)return false;this.elapsed+=dt;this.cooldown-=dt;
    const pad=this.structures.pads[this.selected],d=Math.hypot(flight.position.x-pad.position.x,flight.position.z-pad.position.z);
    if(d<3.3&&flight.groundContact&&flight.position.y<pad.position.y+1.1&&flight.speed<4&&Math.abs(flight.velocity.y)<1.5&&this.cooldown<=0) {this.score+=250;this.landedPads.add(this.selected);this.cooldown=2;if(this.landedPads.size===3)this.completed=true;else this.next();return true;}
    return false;
  }
  get pad() {return this.structures.pads[this.selected];}
  distance(position:THREE.Vector3) {return position.distanceTo(this.pad.position);}
}
