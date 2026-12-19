import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = process.argv[2];
const files = ['package.json','tsconfig.json','lib/store.ts','lib/data.ts','lib/auth.ts','app/actions.ts','app/layout.tsx','app/ui.tsx','app/page.tsx','app/globals.css','app/login/page.tsx','app/setup/page.tsx','app/invite/[token]/page.tsx','app/team/page.tsx','app/api/health/route.ts'];
const out = files.map((file) => { const data = readFileSync(`${root}/${file}`, 'utf8'); return { file, data, encoding: 'utf-8' }; });
writeFileSync(process.argv[3], JSON.stringify(out));
for (const f of out) console.log(createHash('sha1').update(f.data).digest('hex'), Buffer.byteLength(f.data), f.file);
