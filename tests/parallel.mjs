// Fires task assignments from two signed-in people at the same moment (localhost only).
// Usage: node parallel.mjs <base> <cookieHeaderA> <cookieHeaderB> <assigneeId> <count>
const [base, cookieA, cookieB, assigneeId, count] = process.argv.slice(2);

async function assignForm(cookie) {
  const html = await (await fetch(base + '/', { headers: { cookie } })).text();
  const form = [...html.matchAll(/<form[^>]*>.*?<\/form>/gs)].map((m) => m[0]).find((f) => f.includes('Assign task'));
  return [...form.matchAll(/<input type="hidden" name="([^"]*)"(?: value="([^"]*)")?/g)].map((m) => [m[1], m[2] ?? '']);
}

async function assign(cookie, hidden, title) {
  const body = new FormData();
  for (const [k, v] of hidden) body.append(k, v);
  for (const [k, v] of Object.entries({ title, details: '', assigneeId, priority: 'normal', due: '', project: 'parallel' })) body.set(k, v);
  const res = await fetch(base + '/', { method: 'POST', body, headers: { cookie }, redirect: 'manual' });
  return res.status;
}

const [formA, formB] = await Promise.all([assignForm(cookieA), assignForm(cookieB)]);
const jobs = [];
for (let i = 0; i < Number(count); i++) {
  jobs.push(assign(cookieA, formA, `Parallel A${i}`));
  jobs.push(assign(cookieB, formB, `Parallel B${i}`));
}
const statuses = await Promise.all(jobs);
console.log(JSON.stringify({ sent: statuses.length, statuses: [...new Set(statuses)] }));
