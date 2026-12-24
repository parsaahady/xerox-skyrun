import * as THREE from 'three';

export class Lighting {
  readonly sun = new THREE.DirectionalLight('#fff0ce', 3.1);
  private sky: THREE.Mesh;
  private shadowCenter=new THREE.Vector3(0,0,0);
  constructor(scene: THREE.Scene) {
    scene.fog = new THREE.Fog('#b6d3d1', 75, 260);
    scene.add(new THREE.HemisphereLight('#b8e0ff', '#5f6e3f', 2.1));
    this.sun.position.set(-65,95,35); this.sun.castShadow=true;
    this.sun.shadow.mapSize.set(1024,1024); this.sun.shadow.camera.left=-65; this.sun.shadow.camera.right=65; this.sun.shadow.camera.top=65; this.sun.shadow.camera.bottom=-65; this.sun.shadow.camera.near=1; this.sun.shadow.camera.far=240; this.sun.shadow.normalBias=.08; this.sun.shadow.bias=-.0003;
    scene.add(this.sun); scene.add(this.sun.target);
    const skyMat = new THREE.ShaderMaterial({ side:THREE.BackSide, depthWrite:false, uniforms:{uSun:{value:new THREE.Vector3(-.55,.45,-.75).normalize()}}, vertexShader:`varying vec3 vDir; void main(){vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`, fragmentShader:`
      varying vec3 vDir; uniform vec3 uSun;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){return noise(p)*.55+noise(p*2.02)*.28+noise(p*4.03)*.17;}
      void main(){vec3 d=normalize(vDir); float h=max(d.y,0.0); vec3 c=mix(vec3(.72,.84,.83),vec3(.21,.48,.70),pow(h,.65));
      float sun=max(dot(d,uSun),0.0); c+=vec3(1.0,.72,.35)*pow(sun,16.0)*.3; c+=vec3(1.0,.88,.6)*pow(sun,800.0)*1.6;
      vec2 uv=d.xz/(d.y+.22)*1.6; float n=fbm(uv+vec2(3.1,1.2)); float cloud=smoothstep(.49,.76,n)*smoothstep(.02,.25,d.y); c=mix(c,vec3(.94,.96,.93),cloud*.18); gl_FragColor=vec4(c,1.0);}` });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(420,32,16),skyMat); scene.add(this.sky);
  }
  setQuality(quality: 'low'|'medium'|'high') { this.sun.castShadow=quality!=='low'; const size=quality==='high'?2048:1024; if(this.sun.shadow.mapSize.x!==size) { this.sun.shadow.mapSize.set(size,size); this.sun.shadow.map?.dispose(); this.sun.shadow.map=null; } }
  update(camera: THREE.Vector3) { this.sky.position.copy(camera); if(Math.hypot(camera.x-this.shadowCenter.x,camera.z-this.shadowCenter.z)>25){this.shadowCenter.copy(camera);this.sun.position.set(camera.x-65,95,camera.z+35);this.sun.target.position.set(camera.x,0,camera.z-25);} }
}
