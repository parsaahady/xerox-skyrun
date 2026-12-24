import * as THREE from 'three';
import { random } from '../game/math';

export class Birds {
  readonly group = new THREE.Group();
  private birds: {group:THREE.Group; left:THREE.Mesh; right:THREE.Mesh; phase:number; radius:number; speed:number; center:THREE.Vector3}[]=[];
  private time=0;
  constructor() {
    const rand=random(91),mat=new THREE.MeshStandardMaterial({color:'#283e3c',side:THREE.DoubleSide,roughness:1});
    for(let i=0;i<6;i++) {
      const g=new THREE.Group(),shape=new THREE.Shape();shape.moveTo(0,0);shape.lineTo(.65,.08);shape.lineTo(.95,-.18);shape.lineTo(.38,-.08);shape.closePath();
      const geo=new THREE.ShapeGeometry(shape),left=new THREE.Mesh(geo,mat),right=new THREE.Mesh(geo,mat);right.rotation.y=Math.PI;g.add(left,right);g.scale.setScalar(.7+rand()*.5);
      const center=new THREE.Vector3((rand()-.5)*80,20+rand()*22,-20-rand()*70);g.position.copy(center);this.group.add(g);this.birds.push({group:g,left,right,phase:rand()*6.28,radius:8+rand()*12,speed:.15+rand()*.15,center});
    }
  }
  update(dt:number) {this.time+=dt;for(const b of this.birds) {const a=this.time*b.speed+b.phase;b.group.position.set(b.center.x+Math.cos(a)*b.radius,b.center.y+Math.sin(a*2)*1.2,b.center.z+Math.sin(a)*b.radius);b.group.rotation.y=-a;b.left.rotation.z=Math.sin(this.time*5+b.phase)*.35;b.right.rotation.z=-Math.sin(this.time*5+b.phase)*.35;}}
}
