'use client';

// Shown when a save or a page fails on the server, in place of a blank error screen.
export default function Failed({ reset }: { error: Error; reset: () => void }) {
  return (
    <section className="glass panel">
      <h2>That did not go through</h2>
      <p className="meta">Something went wrong on the server and nothing was changed. Try again. If it keeps happening, tell an admin.</p>
      <button type="button" className="btn accent" onClick={() => reset()}>Try again</button>
    </section>
  );
}
