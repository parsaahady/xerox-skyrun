import * as THREE from 'three';
import { riverX, riverWidth, waterY } from './Terrain';

export class Water {
  readonly group = new THREE.Group();
  private material: THREE.ShaderMaterial;
  private falls: THREE.Mesh[] = [];
  private mist: THREE.Points | null = null;
  private mistSeeds: Float32Array | null = null;
  private time = 0;

  constructor(lite = false) {
    const vertices: number[] = [], indices: number[] = [], uv: number[] = [];
    const segments = lite ? 48 : 260;
    for (let i = 0; i <= segments; i++) {
      const z = -140 + i * (260 / segments), w = riverWidth(z), x = riverX(z), y = waterY(z);
      vertices.push(x - w, y, z, x + w, y, z);
      uv.push(0, i / segments, 1, i / segments);
      if (i < segments) { const a = i * 2; indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const vertexShader = `varying vec3 vWorld; varying vec2 vUv; uniform float uTime; void main(){vUv=uv; vec3 p=position; p.y+=sin(p.z*.8+uTime*1.4)*.035+sin(p.x*1.6+uTime)*.025; vWorld=(modelMatrix*vec4(p,1.0)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}`;
    const fragmentShader = lite ? `
      varying vec3 vWorld; varying vec2 vUv; uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uFog;
      void main(){float edge=abs(vUv.x-.5)*2.0; float ripple=sin(vWorld.z*1.7+vWorld.x*.8+uTime*1.6)*.5+.5; vec3 c=mix(uDeep,uShallow,edge*.35+ripple*.12); c+=vec3(.06,.10,.10)*ripple; float spec=pow(max(0.0,sin(vWorld.z*1.4+vWorld.x*.5+uTime*.7)),16.0); c+=vec3(.6,.8,.78)*spec*.08; c=mix(c,uFog,smoothstep(75.0,260.0,length(vWorld-cameraPosition))*.8); gl_FragColor=vec4(c,1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>}` : `
      varying vec3 vWorld; varying vec2 vUv; uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uFog;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main(){float edge=abs(vUv.x-.5)*2.0; float n=noise(vWorld.xz*.65+vec2(uTime*.13,-uTime*.25)); float ripple=sin(vWorld.z*3.0+vWorld.x*2.0+uTime*1.6+n*3.0)*.5+.5;
      vec3 view=normalize(cameraPosition-vWorld); float fres=pow(1.0-max(view.y,0.0),3.0); vec3 c=mix(uDeep,uShallow,edge*.25+n*.1); c=mix(c,vec3(.35,.62,.66),fres*.22);
      float spec=pow(max(0.0,sin(vWorld.z*1.8+vWorld.x*.6+uTime*.7+n*4.0)),24.0); c+=vec3(.7,.9,.85)*spec*.12; c+=vec3(.08,.14,.13)*ripple*.12;
      float foam=smoothstep(.92,.99,edge)*smoothstep(.6,.8,n); c=mix(c,vec3(.82,.95,.88),foam*.22); c=mix(c,uFog,smoothstep(75.0,260.0,length(vWorld-cameraPosition))*.8); gl_FragColor=vec4(c,1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>}`;

    this.material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color('#176d7b') },
        uShallow: { value: new THREE.Color('#60b8b3') },
        uFog: { value: new THREE.Color('#b6d3d1') },
      },
      vertexShader,
      fragmentShader,
    });
    const river = new THREE.Mesh(geometry, this.material);
    river.receiveShadow = !lite;
    river.name = 'Glacial river';
    this.group.add(river);
    if (!lite) this.addWaterfall();
  }

  private addWaterfall() {
    const geo = new THREE.PlaneGeometry(8, 10, 8, 20), pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setZ(i, Math.sin(y * .3) * .3); }
    const mat = new THREE.ShaderMaterial({
      transparent: true, side: THREE.DoubleSide, depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; uniform float uTime; void main(){vUv=uv; vec3 p=position; p.z+=sin(p.y*2.0+uTime*3.0)*.08; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}`,
      fragmentShader: `varying vec2 vUv; uniform float uTime; void main(){float streak=sin(vUv.x*95.0+sin(vUv.y*8.0-uTime*4.0)*2.0)*.5+.5; float a=.4+streak*.35; gl_FragColor=vec4(.7,.93,.94,a);}`,
    });
    const fall = new THREE.Mesh(geo, mat);
    fall.position.set(riverX(-94), 5.8, -94);
    fall.rotation.x = -.45;
    this.falls.push(fall);
    this.group.add(fall);

    const foamMat = new THREE.MeshBasicMaterial({ color: '#d4f5ed', transparent: true, opacity: .5, depthWrite: false });
    for (let i = 0; i < 8; i++) {
      const foam = new THREE.Mesh(new THREE.PlaneGeometry(2 + i * .3, .7), foamMat);
      foam.rotation.x = -Math.PI / 2;
      foam.position.set(riverX(-88) + (i % 3 - 1) * 2, 1.5, -87 - i * .6);
      this.group.add(foam);
    }

    // Animated waterfall spray mist rising from the plunge pool!
    const count = 42;
    const mPos = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 3);
    const baseX = riverX(-90);
    for (let i = 0; i < count; i++) {
      seeds[i * 3] = baseX + (Math.random() - .5) * 9;
      seeds[i * 3 + 1] = Math.random(); // phase 0..1
      seeds[i * 3 + 2] = -90 + (Math.random() - .5) * 6;
      mPos[i * 3] = seeds[i * 3];
      mPos[i * 3 + 1] = 1.6;
      mPos[i * 3 + 2] = seeds[i * 3 + 2];
    }
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3));
    const mistMat = new THREE.PointsMaterial({ color: '#e6fffb', size: 1.4, transparent: true, opacity: .34, depthWrite: false });
    this.mist = new THREE.Points(mistGeo, mistMat);
    this.mistSeeds = seeds;
    this.group.add(this.mist);
  }

  setFogColor(color: THREE.Color) {
    this.material.uniforms.uFog.value.copy(color);
  }

  update(dt: number) {
    this.time += dt;
    this.material.uniforms.uTime.value += dt;
    for (const f of this.falls) (f.material as THREE.ShaderMaterial).uniforms.uTime.value += dt;
    if (this.mist && this.mistSeeds) {
      const attr = this.mist.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const life = (this.mistSeeds[i + 1] + this.time * .42) % 1;
        arr[i] = this.mistSeeds[i] + Math.sin(this.time * 1.4 + i) * (.8 + life * 1.5);
        arr[i + 1] = 1.6 + life * 5.2;
        arr[i + 2] = this.mistSeeds[i + 2] + life * 2.4;
      }
      attr.needsUpdate = true;
    }
  }
}
