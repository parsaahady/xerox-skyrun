import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Merge static geometry by material, preserving local transforms and instancing. */
export function batchStatic(root:THREE.Group) {
  root.updateMatrixWorld(true);const inverse=root.matrixWorld.clone().invert();const batches=new Map<string,{material:THREE.Material;geometries:THREE.BufferGeometry[];meshes:THREE.Mesh[]}>();
  root.traverse(o=>{
    if(!(o instanceof THREE.Mesh)||o instanceof THREE.InstancedMesh||Array.isArray(o.material)||o.material instanceof THREE.ShaderMaterial||o.material.transparent)return;
    let p:THREE.Object3D|null=o;while(p&&p!==root){if(p.userData.dynamic)return;p=p.parent;}
    const m=o.material as THREE.MeshStandardMaterial;const key=`${m.type}:${m.color?.getHexString()}:${m.roughness}:${m.metalness}:${m.side}:${m.flatShading}:${m.vertexColors}:${m.map?.uuid??''}`;
    if(!batches.has(key))batches.set(key,{material:m,geometries:[],meshes:[]});const b=batches.get(key)!;
    let g=o.geometry.clone();if(g.index){const n=g.toNonIndexed();g.dispose();g=n;}if(!g.attributes.uv)g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(g.attributes.position.count*2),2));if(!g.attributes.normal)g.computeVertexNormals();g.applyMatrix4(inverse.clone().multiply(o.matrixWorld));b.geometries.push(g);b.meshes.push(o);
  });
  for(const b of batches.values()) {if(b.geometries.length<2){b.geometries.forEach(g=>g.dispose());continue;}const g=mergeGeometries(b.geometries,false);if(!g){b.geometries.forEach(v=>v.dispose());continue;}g.computeBoundingSphere();const mesh=new THREE.Mesh(g,b.material);mesh.castShadow=b.meshes.some(m=>m.castShadow);mesh.receiveShadow=b.meshes.some(m=>m.receiveShadow);for(const m of b.meshes)m.removeFromParent();b.geometries.forEach(v=>v.dispose());root.add(mesh);}
}
