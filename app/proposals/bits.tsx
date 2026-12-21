'use client';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

// Client and status filters on the proposals list; they apply as soon as they change.
export function Filter({ clients, client, status, statuses }: { clients: string[]; client: string; status: string; statuses: string[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (c: string, s: string) => {
    const qs = new URLSearchParams(Object.entries({ client: c, status: s }).filter(([, v]) => v)).toString();
    start(() => router.push(qs ? `/proposals?${qs}` : '/proposals'));
  };
  return (
    <div className="pr-filter" aria-busy={pending}>
      <label>Client
        <select value={client} onChange={(e) => go(e.target.value, status)}>
          <option value="">All clients</option>
          {clients.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label>Status
        <select value={status} onChange={(e) => go(client, e.target.value)}>
          <option value="">Any status</option>
          {statuses.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
        </select>
      </label>
    </div>
  );
}
