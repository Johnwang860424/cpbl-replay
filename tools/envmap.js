// Run in the page on the dev server (evaluate as a function) to capture what a helmet at the plate reflects, already
// blurred for each roughness: the shaders that do the blurring are slow to compile on a visitor's machine.
// Returns, in `bin`, base64 to decode into web/public/glow.bin, which web/src/glow.ts reads. Redo it when the dome changes.
async () => {
  while (!document.getElementById('load').classList.contains('off')) await new Promise((r) => setTimeout(r, 100));
  const T = await import('/node_modules/.vite/deps/three.js'), { scene, renderer } = window.__dbg;
  const cast = scene.children.filter((o) => o.isGroup && o.children.some((c) => c.isGroup && c.children.some((x) => x.isSprite))); cast.forEach((o) => { o.visible = false; });
  const tm = renderer.toneMapping; renderer.toneMapping = T.NoToneMapping;
  const pm = new T.PMREMGenerator(renderer).fromScene(scene, 0, 0.5, 400, { position: new T.Vector3(0, 1.4, -2) });
  const quad = new T.ShaderMaterial({ depthTest: false, uniforms: { c: { value: pm.texture }, lod: { value: 0 }, n: { value: 1 }, face: { value: 0 } }, vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `uniform samplerCube c; uniform float lod, n; uniform int face; void main(){ vec2 q = gl_FragCoord.xy / n * 2. - 1.; float u = q.x, v = q.y;
      vec3 d = face == 0 ? vec3(1., -v, -u) : face == 1 ? vec3(-1., -v, u) : face == 2 ? vec3(u, 1., v) : face == 3 ? vec3(u, -1., -v) : face == 4 ? vec3(u, -v, 1.) : vec3(-u, -v, -1.); gl_FragColor = textureLod(c, d, lod); }` });
  const s = new T.Scene(); s.add(new T.Mesh(new T.PlaneGeometry(2, 2), quad)); const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), parts = []; let max = 0;
  for (let lod = 2; lod <= 5; lod++) { // glossier levels than a helmet are never looked at
    const n = pm.width >> lod, rt = new T.WebGLRenderTarget(n, n, { type: T.FloatType }), px = new Float32Array(n * n * 4); quad.uniforms.lod.value = lod; quad.uniforms.n.value = n;
    for (let f = 0; f < 6; f++) {
      quad.uniforms.face.value = f; renderer.setRenderTarget(rt); renderer.render(s, cam); renderer.readRenderTargetPixels(rt, 0, 0, n, n, px); const b = new Uint8Array(n * n * 4);
      for (let i = 0; i < n * n; i++) { const m = Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]); max = Math.max(max, m); if (m < 1e-9) continue; const e = Math.ceil(Math.log2(m) + 1e-9), k = 256 / 2 ** e; for (let j = 0; j < 3; j++) b[i * 4 + j] = Math.min(255, Math.floor(px[i * 4 + j] * k)); b[i * 4 + 3] = e + 128; }
      parts.push(b);
    }
    rt.dispose();
  }
  renderer.setRenderTarget(null); renderer.toneMapping = tm; cast.forEach((o) => { o.visible = true; });
  let t = ''; for (const b of parts) for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return { size: pm.width, mips: pm.texture.mipmaps.length, max, bin: btoa(t) };
}
