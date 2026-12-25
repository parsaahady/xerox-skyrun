import * as THREE from 'three';
import { World } from './World';
import { Lighting } from '../environment/Lighting';
import type { LightingTheme } from '../environment/Lighting';

export class GameScene {
  readonly scene = new THREE.Scene();
  readonly world: World;
  readonly lighting: Lighting;

  constructor(lite = false) {
    this.scene.background = new THREE.Color('#b6d3d1');
    this.lighting = new Lighting(this.scene, lite);
    this.world = new World(this.scene, lite ? 'low' : 'medium', lite);
  }

  setTheme(theme: LightingTheme) {
    this.lighting.setTheme(theme);
    if (this.scene.fog instanceof THREE.Fog) {
      this.world.water.setFogColor(this.scene.fog.color);
    }
  }

  update(dt: number, camera: THREE.Vector3) {
    this.world.update(dt, camera);
    this.lighting.update(camera, dt);
  }
}
