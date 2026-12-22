import * as THREE from 'three';

/* 초기 콘솔 질감: 낮은 해상도 → 색 단계 제한과 디더링 → nearest 확대 */
export const LINES = 300;
export const uRes = { value: new THREE.Vector2(533, LINES) };

/** 정점을 화면 격자에 아주 약하게 붙인다(반 픽셀 이하라 멀미가 없다) */
export function jitter<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = s => {
    s.uniforms.uRes = uRes;
    s.vertexShader = 'uniform vec2 uRes;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { vec2 g = uRes * .5; vec2 n = gl_Position.xy / gl_Position.w; vec2 sn = floor(n * g + .5) / g; gl_Position.xy = mix(n, sn, step(.0, gl_Position.w) * .55) * gl_Position.w; }`);
  };
  return m;
}

export class Psx {
  gl: THREE.WebGLRenderer; rt: THREE.WebGLRenderTarget; w = 1; h = 1;
  private quad: THREE.Mesh; private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private sc = new THREE.Scene();
  u = { t: { value: null as THREE.Texture | null }, res: { value: new THREE.Vector2() }, fade: { value: 0 }, warm: { value: 0 }, exposure: { value: 1.22 } };
  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.BasicShadowMap; this.gl.setPixelRatio(1);
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.u, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `varying vec2 vUv; uniform sampler2D t; uniform vec2 res; uniform float fade,warm,exposure;
      float bayer(vec2 p){ ivec2 i=ivec2(mod(p,4.)); int k=i.x+i.y*4; int m[16]=int[16](0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5); return (float(m[k])+.5)/16.-.5; }
      void main(){
        vec2 px=floor(vUv*res); vec3 c=texture2D(t,(px+.5)/res).rgb*exposure;
        c=c/(1.+max(max(c.r,c.g),c.b)*.28);
        c=mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(.0031308,c));
        float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,.84);
        c*=mix(vec3(1.),vec3(1.05,1.0,.95),warm);
        vec2 q=vUv-.5; c*=1.-dot(q,q)*.42; c*=1.-fade;
        c=floor(c*31.+bayer(px)*.85+.5)/31.;
        gl_FragColor=vec4(c,1.); }`,
    }));
    this.sc.add(this.quad); this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() {
    const W = innerWidth || 960, H = innerHeight || 540; this.h = LINES; this.w = Math.round((LINES * W) / H); if (this.w > 720) { this.w = 720; this.h = Math.round((720 * H) / W); }
    this.gl.setSize(W, H, false); this.rt.setSize(this.w, this.h); this.u.res.value.set(this.w, this.h); uRes.value.set(this.w, this.h); this.u.t.value = this.rt.texture;
  }
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    const a = innerWidth / innerHeight; if (Math.abs(cam.aspect - a) > 1e-3) { cam.aspect = a; cam.updateProjectionMatrix(); }
    this.gl.setRenderTarget(this.rt); this.gl.render(scene, cam); this.gl.setRenderTarget(null); this.gl.render(this.sc, this.cam);
  }
}
