import * as THREE from 'three';
import { World } from './World';
import { Lighting } from '../environment/Lighting';

export class GameScene {
  readonly scene=new THREE.Scene();
  readonly world:World;
  readonly lighting:Lighting;
  constructor(lite=false) {this.scene.background=new THREE.Color('#b6d3d1');this.lighting=new Lighting(this.scene);this.world=new World(this.scene, lite ? 'low' : 'medium', lite);}
  update(dt:number,camera:THREE.Vector3) {this.world.update(dt,camera);this.lighting.update(camera);}
}
