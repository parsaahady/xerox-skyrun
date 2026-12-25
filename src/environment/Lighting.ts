import * as THREE from 'three';

export type LightingTheme = 'alpine' | 'sunset' | 'twilight';

interface ThemePalette {
  fog: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  sunDir: [number, number, number];
  skyHorizon: [number, number, number];
  skyZenith: [number, number, number];
  sunGlow: [number, number, number];
  cloudTint: [number, number, number];
  moteColor: string;
}

const THEMES: Record<LightingTheme, ThemePalette> = {
  alpine: {
    fog: '#b6d3d1',
    hemiSky: '#b8e0ff',
    hemiGround: '#5f6e3f',
    hemiIntensity: 2.1,
    sunColor: '#fff0ce',
    sunIntensity: 3.1,
    sunDir: [-.55, .45, -.75],
    skyHorizon: [.72, .84, .83],
    skyZenith: [.21, .48, .70],
    sunGlow: [1.0, .72, .35],
    cloudTint: [.95, .97, .95],
    moteColor: '#d9fff4',
  },
  sunset: {
    fog: '#d8a586',
    hemiSky: '#ffbe8a',
    hemiGround: '#4a3d38',
    hemiIntensity: 1.85,
    sunColor: '#ff9d52',
    sunIntensity: 3.4,
    sunDir: [-.42, .22, -.88],
    skyHorizon: [.94, .63, .45],
    skyZenith: [.23, .22, .44],
    sunGlow: [1.0, .55, .20],
    cloudTint: [1.0, .80, .62],
    moteColor: '#ffe0a6',
  },
  twilight: {
    fog: '#294058',
    hemiSky: '#7ab0e0',
    hemiGround: '#24353d',
    hemiIntensity: 1.55,
    sunColor: '#9cd8ff',
    sunIntensity: 2.1,
    sunDir: [.35, .42, -.84],
    skyHorizon: [.21, .35, .48],
    skyZenith: [.05, .10, .20],
    sunGlow: [.45, .86, 1.0],
    cloudTint: [.42, .58, .72],
    moteColor: '#80f8de',
  },
};

export class Lighting {
  readonly sun = new THREE.DirectionalLight('#fff0ce', 3.1);
  readonly hemi = new THREE.HemisphereLight('#b8e0ff', '#5f6e3f', 2.1);
  theme: LightingTheme = 'alpine';
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private motes: THREE.Points | null = null;
  private moteOffsets: Float32Array | null = null;
  private shadowCenter = new THREE.Vector3(0, 0, 0);
  private time = 0;

  constructor(private readonly scene: THREE.Scene, lite = false) {
    scene.fog = new THREE.Fog('#b6d3d1', 75, 260);
    scene.add(this.hemi);
    this.sun.position.set(-65, 95, 35);
    this.sun.castShadow = !lite;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.left = -65;
    this.sun.shadow.camera.right = 65;
    this.sun.shadow.camera.top = 65;
    this.sun.shadow.camera.bottom = -65;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 240;
    this.sun.shadow.normalBias = .08;
    this.sun.shadow.bias = -.0003;
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSun: { value: new THREE.Vector3(-.55, .45, -.75).normalize() },
        uHorizon: { value: new THREE.Vector3(.72, .84, .83) },
        uZenith: { value: new THREE.Vector3(.21, .48, .70) },
        uSunGlow: { value: new THREE.Vector3(1.0, .72, .35) },
        uCloud: { value: new THREE.Vector3(.95, .97, .95) },
      },
      vertexShader: `varying vec3 vDir; void main(){vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
      fragmentShader: `
        varying vec3 vDir;
        uniform float uTime;
        uniform vec3 uSun;
        uniform vec3 uHorizon;
        uniform vec3 uZenith;
        uniform vec3 uSunGlow;
        uniform vec3 uCloud;
        float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
        float fbm(vec2 p){return noise(p)*.55+noise(p*2.02)*.28+noise(p*4.03)*.17;}
        void main(){
          vec3 d=normalize(vDir);
          float h=max(d.y,0.0);
          vec3 c=mix(uHorizon,uZenith,pow(h,.62));
          float sun=max(dot(d,uSun),0.0);
          c+=uSunGlow*pow(sun,12.0)*.38;
          c+=vec3(1.0,.92,.72)*pow(sun,650.0)*1.6;
          vec2 uv=d.xz/(d.y+.24)*1.5+vec2(uTime*.006,uTime*.003);
          float n=fbm(uv+vec2(3.1,1.2));
          float cloud=smoothstep(.47,.75,n)*smoothstep(.02,.25,d.y);
          c=mix(c,uCloud,cloud*.26);
          gl_FragColor=vec4(c,1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), this.skyMat);
    scene.add(this.sky);

    if (!lite) this.createMotes();
    this.setTheme('alpine');
  }

  private createMotes() {
    const count = 90;
    const pos = new Float32Array(count * 3);
    const offsets = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      offsets[i * 3] = (Math.random() - .5) * 48;
      offsets[i * 3 + 1] = (Math.random() - .4) * 18;
      offsets[i * 3 + 2] = (Math.random() - .65) * 60;
      pos[i * 3] = offsets[i * 3];
      pos[i * 3 + 1] = offsets[i * 3 + 1];
      pos[i * 3 + 2] = offsets[i * 3 + 2];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: '#d9fff4', size: .24, transparent: true, opacity: .42, depthWrite: false });
    this.motes = new THREE.Points(geo, mat);
    this.motes.frustumCulled = false;
    this.moteOffsets = offsets;
    this.scene.add(this.motes);
  }

  setTheme(theme: LightingTheme) {
    this.theme = theme;
    const p = THEMES[theme] ?? THEMES.alpine;
    const fogColor = new THREE.Color(p.fog);
    this.scene.background = fogColor;
    if (this.scene.fog instanceof THREE.Fog) this.scene.fog.color.copy(fogColor);
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    this.sun.color.set(p.sunColor);
    this.sun.intensity = p.sunIntensity;
    this.skyMat.uniforms.uSun.value.set(...p.sunDir).normalize();
    this.skyMat.uniforms.uHorizon.value.set(...p.skyHorizon);
    this.skyMat.uniforms.uZenith.value.set(...p.skyZenith);
    this.skyMat.uniforms.uSunGlow.value.set(...p.sunGlow);
    this.skyMat.uniforms.uCloud.value.set(...p.cloudTint);
    if (this.motes) (this.motes.material as THREE.PointsMaterial).color.set(p.moteColor);
  }

  setQuality(quality: 'low' | 'medium' | 'high') {
    this.sun.castShadow = quality !== 'low';
    const size = quality === 'high' ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  update(camera: THREE.Vector3, dt = 1 / 60) {
    this.time += dt;
    this.skyMat.uniforms.uTime.value = this.time;
    this.sky.position.copy(camera);

    if (this.motes && this.moteOffsets) {
      const attr = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        const ox = this.moteOffsets[i], oy = this.moteOffsets[i + 1], oz = this.moteOffsets[i + 2];
        arr[i] = camera.x + ox + Math.sin(this.time * .7 + i) * .8;
        arr[i + 1] = Math.max(2, camera.y + oy + Math.cos(this.time * .5 + i * .3) * .5);
        arr[i + 2] = camera.z + oz;
      }
      attr.needsUpdate = true;
    }

    if (Math.hypot(camera.x - this.shadowCenter.x, camera.z - this.shadowCenter.z) > 25) {
      this.shadowCenter.copy(camera);
      this.sun.position.set(camera.x - 65, 95, camera.z + 35);
      this.sun.target.position.set(camera.x, 0, camera.z - 25);
    }
  }
}
