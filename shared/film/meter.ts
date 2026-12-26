/** A small readout for finding out how this machine is doing: press F, or open the page with #speed on the end. */
const NAME = 'EXT_disjoint_timer_query_webgl2';

export class Meter {
  on = location.hash === '#speed';
  private readonly gl: WebGL2RenderingContext; private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null; private readonly box = document.createElement('pre'); private readonly card: string;
  private readonly asked: WebGLQuery[] = []; private open = false; private gpu: number[] = []; private gaps: number[] = []; private script: number[] = []; private worst = 0; private wrote = 0;

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl; this.ext = gl.getExtension(NAME) as typeof this.ext; const info = gl.getExtension('WEBGL_debug_renderer_info'); const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).replace(/\((R|TM)\)/g, ''); this.card = /SwiftShader|llvmpipe|Basic Render/i.test(name) ? 'no graphics card in use: turn on hardware acceleration' : name.match(/^ANGLE \([^,]*, (?:ANGLE Metal Renderer: )?([^,(]+)/)?.[1].trim() ?? name;
    this.box.id = 'speed'; this.box.hidden = !this.on; document.body.append(this.box);
    addEventListener('keydown', e => { if (e.code === 'KeyF' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) { this.on = !this.on; this.box.hidden = !this.on; this.gpu = []; this.gaps = []; this.script = []; this.worst = 0; } });
  }

  /** Draws, and asks the graphics card how long it took if it's willing to say. */
  time(draw: () => void) {
    const { gl, ext } = this, from = performance.now(); if (this.on && ext && this.asked.length < 8) { const q = gl.createQuery()!; gl.beginQuery(ext.TIME_ELAPSED_EXT, q); this.asked.push(q); this.open = true; }
    draw(); if (this.open) { gl.endQuery(ext!.TIME_ELAPSED_EXT); this.open = false; } this.script.push(performance.now() - from); if (this.script.length > 60) this.script.shift();
    while (this.asked.length && gl.getQueryParameter(this.asked[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.asked.shift()!, ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number; if (!gl.getParameter(ext!.GPU_DISJOINT_EXT)) { this.gpu.push(ns / 1e6); if (this.gpu.length > 60) this.gpu.shift(); } gl.deleteQuery(q); }
  }

  frame(dt: number, now: number, size: string) {
    if (!this.on) return; if (dt < 250) { this.gaps.push(dt); this.worst = Math.max(this.worst * 0.995, dt); if (this.gaps.length > 60) this.gaps.shift(); }
    if (now - this.wrote < 400) return; this.wrote = now; const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    this.box.textContent = [`${Math.round(1000 / mean(this.gaps))} frames a second, slowest ${this.worst.toFixed(0)} ms`, this.gpu.length ? `graphics ${mean(this.gpu).toFixed(1)} ms, script ${mean(this.script).toFixed(1)} ms` : `script ${mean(this.script).toFixed(1)} ms`, size, this.card].join('\n');
  }
}
