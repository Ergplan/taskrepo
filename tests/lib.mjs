// Local end-to-end check against http://localhost. Test values are generated here and never leave this machine.

const base = process.env.BASE;
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/<!-- -->/g, '');
let failed = 0;
export const check = (label, pass, extra = '') => { if (!pass) failed++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}${pass ? '' : '  ' + extra}`); };

export class Browser {
  jar = new Map([['jw_layout', process.env.LAYOUT ?? 'list']]); // the board is the default; these checks read the detailed list
  async request(path, init = {}) {
    let url = new URL(path, base);
    for (let hop = 0; hop < 6; hop++) {
      const res = await fetch(url, { ...init, redirect: 'manual', headers: { ...(init.headers ?? {}), cookie: [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ') } });
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        const value = pair.slice(i + 1);
        if (value === '' || /max-age=0|expires=thu, 01 jan 1970/i.test(c)) this.jar.delete(pair.slice(0, i)); else this.jar.set(pair.slice(0, i), value);
      }
      if (res.status >= 300 && res.status < 400) { url = new URL(res.headers.get('location'), url); init = {}; continue; }
      return { url, status: res.status, html: decode(await res.text()) };
    }
    throw new Error('too many redirects');
  }
  get(path) { return this.request(path); }
  // Submit the form on `path` whose markup contains `marker`, like a browser without JavaScript would.
  async submit(path, marker, fields) {
    const page = await this.get(path);
    const form = [...page.html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).find((f) => [].concat(marker).every((m) => f.includes(m))); // a marker may be a list: every piece must be in the form
    if (!form) throw new Error(`no form with "${marker}" on ${path}`);
    const body = new FormData();
    for (const m of form.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)) body.append(m[1], m[2] ?? '');
    for (const [k, v] of Object.entries(fields)) {
      body.delete(k);
      for (const one of Array.isArray(v) ? v : [v]) body.append(k, one);
    }
    return this.request(page.url.pathname + page.url.search, { method: 'POST', body });
  }
}


export function done() {
  console.log(failed ? `\n${failed} FAILED` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
}
