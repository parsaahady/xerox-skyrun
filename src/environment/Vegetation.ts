import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, riverX, riverWidth } from './Terrain';
import { getTextures } from './Textures';
import { clamp, fbm, random } from '../game/math';

interface Tree { x: number; z: number; scale: number; rotation: number; color: THREE.Color; type: number; }
const color = new THREE.Color();
function pineGeometry(seed: number, tiers=4) {
  const rand = random(seed), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tiers; i++) {
    const radius = 1.05 - i * .17, y = 1.15 + i * .48;
    const g = new THREE.ConeGeometry(radius, 1.6 - i * .13, 8, 1); g.translate(0, y, 0);
    const p = g.attributes.position;
    for (let j = 0; j < p.count; j++) { const a = rand() * .16; p.setX(j, p.getX(j) * (1 + a)); p.setZ(j, p.getZ(j) * (1 - a)); }
    g.computeVertexNormals(); parts.push(g);
  }
  const g = mergeGeometries(parts)!; parts.forEach(p => p.dispose()); return g;
}
function broadGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x,y,z,r] of [[0,2.1,0,1.2],[-.65,1.8,.15,.85],[.6,2.25,.1,.85]]) {
    const g = new THREE.IcosahedronGeometry(r, 1); g.deleteAttribute('normal'); g.deleteAttribute('uv'); const smooth=mergeVertices(g); smooth.computeVertexNormals(); smooth.translate(x,y,z); parts.push(smooth); g.dispose();
  }
  const g = mergeGeometries(parts)!; parts.forEach(p => p.dispose()); return g;
}
function grassGeometry() {
  const g = new THREE.BufferGeometry();
  const p = new Float32Array([-.22,0,0, -.08,.65,.03, .08,0,0, 0,0,-.22, .03,.48,.03, 0,0,.22, -.12,0,.12, .2,.35,-.08, .18,0,-.12]);
  g.setAttribute('position', new THREE.BufferAttribute(p,3)); g.computeVertexNormals(); return g;
}

export class Vegetation {
  readonly group = new THREE.Group();
  private chunks: { group: THREE.Group; x: number; z: number }[] = [];
  private grassMaterial: THREE.MeshStandardMaterial;
  private time = 0;
  constructor(quality: 'low' | 'medium' | 'high' = 'medium', lite = false) {
    const rand = random(7421), trees: Tree[] = [];
    const count = lite ? 140 : quality === 'low' ? 320 : quality === 'high' ? 1200 : 650;
    for (let i = 0; i < count; i++) {
      const x = (rand() - .5) * 235, z = (rand() - .5) * 260 - 10;
      if (Math.abs(x - riverX(z)) < riverWidth(z) + 6 || (x > 17 && x < 53 && z > -49 && z < 6) || (x > 15 && x < 32 && z > 18 && z < 36)) continue;
      const density = fbm(x * .025, z * .025);
      if (density < .24 && rand() > .3) continue;
      const type = rand() > .86 ? 2 : rand() > .5 ? 1 : 0;
      const scale = (type === 2 ? 1.8 : 1.2) + rand() * 1.8;
      const palette = type === 2 ? ['#3a7143','#527d43','#668b46'] : ['#244c3b','#2d6245','#3e744c','#477d50','#2c5b42'];
      trees.push({ x,z,scale,rotation:rand()*Math.PI*2,color:color.set(palette[Math.floor(rand()*palette.length)]).clone(),type });
    }
    const geometries = lite ? [pineGeometry(11,2), pineGeometry(29,2), broadGeometry()] : [pineGeometry(11,4), pineGeometry(29,3), broadGeometry()];
    const tex = getTextures();
    const trunkGeometry = new THREE.CylinderGeometry(.11, .18, 1.5, lite ? 3 : 5);
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#8a735b', map: tex.barkAlbedo, roughness: .95 });
    const materials = geometries.map(() => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: false }));
    const dummy = new THREE.Object3D();
    for (let cx = -1; cx <= 1; cx += 2) for (let cz = -1; cz <= 1; cz += 2) {
      const chunk = new THREE.Group(); const list = trees.filter(t => Math.sign(t.x) === cx && Math.sign(t.z + 10) === cz);
      const trunks = new THREE.InstancedMesh(trunkGeometry,trunkMaterial,list.length); trunks.castShadow = !lite;
      list.forEach((t,i) => { dummy.position.set(t.x,heightAt(t.x,t.z)+.7*t.scale,t.z); dummy.scale.setScalar(t.scale); dummy.rotation.set(0,t.rotation,0); dummy.updateMatrix(); trunks.setMatrixAt(i,dummy.matrix); });
      chunk.add(trunks);
      for (let type = 0; type < 3; type++) {
        const subset = list.filter(t => t.type === type);
        if (!subset.length) continue;
        const mesh = new THREE.InstancedMesh(geometries[type],materials[type],subset.length); mesh.castShadow = !lite; mesh.receiveShadow = !lite;
        subset.forEach((t,i) => { dummy.position.set(t.x,heightAt(t.x,t.z),t.z); dummy.scale.set(t.scale,t.scale*(.85+rand()*.3),t.scale); dummy.rotation.set(0,t.rotation,0); dummy.updateMatrix(); mesh.setMatrixAt(i,dummy.matrix); mesh.setColorAt(i,t.color); });
        chunk.add(mesh);
      }
      this.chunks.push({group:chunk,x:cx*60,z:cz*65-10}); this.group.add(chunk);
    }
    const grassCount = lite ? 180 : quality === 'low' ? 900 : quality === 'high' ? 5000 : 2200;
    this.grassMaterial = new THREE.MeshStandardMaterial({ color:'#7b9852', roughness:1, side:THREE.DoubleSide });
    if (!lite) {
      this.grassMaterial.onBeforeCompile = shader => {
        shader.uniforms.uWind = { value: 0 };
        shader.vertexShader = `uniform float uWind;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed.x += sin(uWind * 1.3 + position.z * 4.0 + instanceMatrix[3].x) * position.y * 0.16;`);
        this.grassMaterial.userData.shader = shader;
      };
    }
    const grass = new THREE.InstancedMesh(grassGeometry(),this.grassMaterial,grassCount); grass.receiveShadow = !lite;
    let n = 0;
    while (n < grassCount) {
      const x = (rand()-.5)*170, z = (rand()-.5)*180;
      const d = Math.abs(x-riverX(z));
      if (d < riverWidth(z)+2 || (x>17 && x<53 && z>-49 && z<6)) continue;
      const s = .35 + rand() * .8;
      dummy.position.set(x,heightAt(x,z)-.04,z); dummy.scale.set(s,s,s); dummy.rotation.set(0,rand()*6.28,0); dummy.updateMatrix(); grass.setMatrixAt(n,dummy.matrix);
      grass.setColorAt(n,color.setHSL(.23+rand()*.06,.25+rand()*.2,.28+rand()*.2)); n++;
    }
    this.group.add(grass);
    this.addRocks(rand, lite); this.addBushes(rand, lite);
  }
  private addRocks(rand: () => number, lite: boolean) {
    const tex = getTextures();
    const raw = new THREE.IcosahedronGeometry(1, lite ? 0 : 1); raw.deleteAttribute('normal'); const geo = mergeVertices(raw); geo.computeVertexNormals(); raw.dispose();
    const mat = new THREE.MeshStandardMaterial({ color: '#a5b0aa', map: tex.rockAlbedo, bumpMap: lite ? undefined : tex.rockBump, bumpScale: .14, roughness: .92, flatShading: false });
    const rockCount = lite ? 24 : 90;
    const rocks = new THREE.InstancedMesh(geo,mat,rockCount); rocks.castShadow = false; rocks.receiveShadow = !lite;
    const o = new THREE.Object3D();
    for (let i=0;i<rockCount;i++) {
      const z = (rand()-.5)*240, side = rand()>.5?1:-1, x = riverX(z)+side*(riverWidth(z)+1.5+rand()*5), s = .5+rand()*2.5;
      o.position.set(x,heightAt(x,z)+s*.2,z); o.scale.set(s*1.4,s*.7,s); o.rotation.set(rand(),rand()*6.28,rand()); o.updateMatrix(); rocks.setMatrixAt(i,o.matrix); rocks.setColorAt(i,color.setHSL(.14,.05,.35+rand()*.25));
    }
    this.group.add(rocks);
  }
  private addBushes(rand: () => number, lite: boolean) {
    const geo = new THREE.IcosahedronGeometry(1,lite ? 0 : 1), mat = new THREE.MeshStandardMaterial({color:'#537f42',roughness:1,flatShading:true});
    const bushCount = lite ? 30 : 180;
    const bushes = new THREE.InstancedMesh(geo,mat,bushCount); bushes.receiveShadow=!lite;
    const o = new THREE.Object3D();
    for(let i=0;i<bushCount;i++) { const x=(rand()-.5)*160,z=(rand()-.5)*200; if(Math.abs(x-riverX(z))<riverWidth(z)+3) {i--;continue;} const s=.4+rand()*.8; o.position.set(x,heightAt(x,z)+s*.4,z); o.scale.set(s*1.4,s*.7,s); o.rotation.set(0,rand()*6.28,0); o.updateMatrix(); bushes.setMatrixAt(i,o.matrix); }
    this.group.add(bushes);
  }
  update(dt: number, camera: THREE.Vector3) {
    this.time += dt; if(this.grassMaterial.userData.shader) this.grassMaterial.userData.shader.uniforms.uWind.value = this.time;
    for (const c of this.chunks) {const d=Math.hypot(c.x-camera.x,c.z-camera.z);c.group.visible=d<190;for(const child of c.group.children)if(child instanceof THREE.Mesh)child.castShadow=d<110;}
  }
  dispose() { this.group.traverse(o => { if(o instanceof THREE.Mesh) { if(o instanceof THREE.InstancedMesh)o.dispose();o.geometry.dispose(); const m = o.material; if(Array.isArray(m)) m.forEach(v=>v.dispose()); else m.dispose(); } }); }
}

export function mountainGeometry(radius: number, height: number, seed: number) {
  const rand = random(seed), segments = 28, rings = 10, vertices: number[] = [], indices: number[] = [], colors: number[] = [];
  const rock = new THREE.Color('#687d83'), snow = new THREE.Color('#edf4ef'), green = new THREE.Color('#36544d');
  const edge = Array.from({length:segments},()=>.8+rand()*.4);
  for(let j=0;j<=rings;j++) {
    const r=j/rings;
    for(let i=0;i<=segments;i++) {
      const a=i/segments*Math.PI*2, ridge = 1+Math.sin(a*7+seed)*.13+Math.sin(a*13)*.07;
      const x=Math.cos(a)*radius*r*edge[i%segments]*ridge, z=Math.sin(a)*radius*r*edge[i%segments]*ridge;
      const ridgeHeight=.82+.18*Math.abs(Math.sin(a*3+seed));const y = height*Math.pow(1-r,1.18)*(r===0?1:ridgeHeight) + (r>0 && r<1 ? (rand()-.5)*height*.055*(1-r) : 0);
      vertices.push(x,y,z);
      const c = green.clone().lerp(rock,clamp(r===0?1:1-r*.8,0,1)); c.lerp(snow,clamp((y/height-.52)*3,0,1));
      colors.push(c.r,c.g,c.b);
      if(j<rings&&i<segments) { const a=j*(segments+1)+i,b=a+segments+1; indices.push(a,a+1,b,b,a+1,b+1); }
    }
  }
  const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3)); g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3)); g.setIndex(indices); g.computeVertexNormals(); return g;
}
