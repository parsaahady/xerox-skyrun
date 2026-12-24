import * as THREE from 'three';
import { Terrain, heightAt } from '../environment/Terrain';
import { Vegetation, mountainGeometry } from '../environment/Vegetation';
import { Water } from '../environment/Water';
import { Structures } from '../environment/Structures';
import { Birds } from '../environment/Birds';
import { batchStatic } from './Batch';

export type Quality = 'low'|'medium'|'high';
export class World {
  readonly group = new THREE.Group();
  readonly terrain: Terrain;
  readonly structures: Structures;
  readonly water: Water;
  readonly birds: Birds;
  vegetation: Vegetation;
  constructor(scene:THREE.Scene, quality:Quality='medium') {
    this.terrain=new Terrain(); this.group.add(this.terrain.mesh);
    this.vegetation=new Vegetation(quality); this.group.add(this.vegetation.group);
    this.water=new Water(); this.group.add(this.water.group);
    this.structures=new Structures(); this.group.add(this.structures.group);
    this.birds=new Birds(); this.group.add(this.birds.group);
    const mountains=[[-115,-145,50,64,4],[-68,-170,48,78,6],[-20,-187,52,82,8],[35,-180,55,91,9],[90,-160,58,76,11],[137,-140,50,66,14],[-140,-85,46,51,18],[140,-78,47,49,19],[-115,-210,55,90,20],[20,-225,65,105,23],[115,-210,65,91,25]];
    const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:1,flatShading:false});const mountainGroup=new THREE.Group();
    for(const [x,z,r,h,seed] of mountains) {const mesh=new THREE.Mesh(mountainGeometry(r,h,seed),material); mesh.position.set(x,heightAt(x,z)-3,z);mesh.receiveShadow=true;mountainGroup.add(mesh);}
    batchStatic(mountainGroup);this.group.add(mountainGroup);scene.add(this.group);
  }
  update(dt:number,camera:THREE.Vector3) {this.water.update(dt);this.birds.update(dt);this.vegetation.update(dt,camera);}
  setQuality(q:Quality) {this.group.remove(this.vegetation.group);this.vegetation.dispose();this.vegetation=new Vegetation(q);this.group.add(this.vegetation.group);}
}
