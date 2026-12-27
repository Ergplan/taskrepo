import Link from 'next/link';
import { Cancel, Submit } from '../../client';
import { driveOn, MAX_FILE } from '../../../lib/drive';
import { filesOf, sizeText } from '../../../lib/site-files';
import { type STable, tablesOf, TEMPLATES } from '../../../lib/site-tables';
import { runs, type SFile, type Stream, works } from '../../../lib/sites';
import { addTable, checkDrive, removeFile, removeRow, removeTable, saveRow, shareFile, shareTable } from '../actions';
import { type Ctx, Empty, Ids, when } from './bits';
import { Download, Uploader } from './upload';

const placesOf = (c: Ctx) => c.site.streams.flatMap((s) => [{ value: `s:${s.id}`, label: `${s.no}. ${s.title}` }, ...c.site.acts.filter((a) => a.streamId === s.id).map((a) => ({ value: `a:${a.id}`, label: `${s.no}. ${a.title.slice(0, 70)}` }))]);

export function UploadBox({ c, where, taskId }: { c: Ctx; where?: string; taskId?: string }) {
  if (!works(c.seat) || !driveOn) return null;
  return <Uploader siteId={c.site.id} places={where || taskId ? undefined : placesOf(c)} where={where} taskId={taskId} max={MAX_FILE} />;
}
export function FileRows({ c, files, none }: { c: Ctx; files: SFile[]; none: string }) {
  const { site, seat, me } = c;
  if (!files.length) return none ? <Empty>{none}</Empty> : null;
  return (
    <ul className="ps-list ps-files">
      {[...files].sort((a, b) => b.at - a.at).map((f) => {
        const mine = runs(seat) || (works(seat) && f.byId === me.id);
        const act = site.acts.find((a) => a.id === f.actId);
        const task = site.tasks.find((t) => t.id === f.taskId);
        return (
          <li key={f.id}>
            <b>{f.name}</b>
            <span className="meta">{sizeText(f.size)}, added by {c.name(f.byId)} on {when(f.at)}{task ? `, on the task ${task.title}` : act ? `, ${act.title}` : ''}</span>
            {seat !== 'client' && <span className={`chip ${f.shared ? 'go' : ''}`}>{f.shared ? 'Shared with client' : 'Team only'}</span>}
            <span className="acts">
              <Download siteId={site.id} id={f.id} name={f.name} size={f.size} />
              {mine && <form action={shareFile}><Ids c={c} id={f.id} /><input type="hidden" name="shared" value={f.shared ? '0' : '1'} /><Submit className="btn sm" busy="Saving…">{f.shared ? 'Stop sharing' : 'Share with client'}</Submit></form>}
              {mine && (
                <details name={`pf-${f.id}`}>
                  <summary className="btn sm ghost">Remove</summary>
                  <form action={removeFile} className="stack"><Ids c={c} id={f.id} />
                    <p className="meta">Remove {f.name}? It goes to the shared drive&rsquo;s bin, where it can be brought back for 30 days.</p>
                    <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove file</Submit><Cancel /></div>
                  </form>
                </details>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

// The Files tab: every file of the project, by work stream.
export function Files({ c }: { c: Ctx }) {
  const { site, seat } = c;
  const all = filesOf(site, seat);
  return (
    <>
      <div className="ps-top"><h2>Files</h2><span className="meta">{all.length} {all.length === 1 ? 'file' : 'files'}, {sizeText(all.reduce((n, f) => n + f.size, 0))}</span></div>
      {!driveOn && <p className="notice bad">File storage is not connected yet. {seat === 'admin' ? 'Add GOOGLE_DRIVE_KEY (the service account’s JSON key) and GOOGLE_DRIVE_ID (the shared drive’s ID) in Vercel, then redeploy.' : 'An admin connects Google Drive first.'}</p>}
      {seat === 'admin' && driveOn && <form action={checkDrive}><Ids c={c} /><Submit className="btn sm" busy="Checking…">Check the Google Drive connection</Submit></form>}
      {works(seat) && driveOn && (
        <section className="glass ps-box">
          <h3>Add files</h3>
          <p className="meta">Files are saved in the project&rsquo;s folder on Google Drive, inside the work stream&rsquo;s folder. Up to {sizeText(MAX_FILE)} each. The client&rsquo;s people see a file only after you share it.</p>
          <UploadBox c={c} />
        </section>
      )}
      {site.streams.map((s) => {
        const mine = all.filter((f) => f.streamId === s.id);
        if (!mine.length) return null;
        return <section key={s.id} className="glass ps-box"><h3>{s.no}. {s.title}</h3><FileRows c={c} files={mine} none="" /></section>;
      })}
      {!all.length && <Empty>{seat === 'client' ? 'No files have been shared with you yet.' : 'No files yet.'}</Empty>}
    </>
  );
}

function RowForm({ c, t, row, back }: { c: Ctx; t: STable; row?: { id: string; cells: string[] }; back?: string }) {
  return (
    <form action={saveRow} className="grid" autoComplete="off">
      <Ids c={c} /><input type="hidden" name="table" value={t.id} /><input type="hidden" name="row" value={row?.id ?? ''} />
      {t.cols.map((col, i) => <label key={i}>{col}<input name={`c${i}`} maxLength={300} defaultValue={row?.cells[i] ?? ''} type={/^(date|applied on|proposal sent on)$/i.test(col) ? 'date' : 'text'} /></label>)}
      <div className="formacts"><Submit>{row ? 'Save row' : 'Add row'}</Submit>{back ? <Link className="btn ghost" href={back}>Cancel</Link> : <Cancel />}</div>
    </form>
  );
}
// A work stream's tables: the lead sets them up, the team fills them in.
export function Tables({ c, s }: { c: Ctx; s: Stream }) {
  const { site, seat } = c;
  const tables = tablesOf(site, seat, s.id);
  const free = TEMPLATES.filter((t) => !tables.some((x) => x.title === t.title));
  const [editTable, editRow] = c.edit.split(':');
  const join = c.here.includes('?') ? '&' : '?';
  return (
    <>
      {tables.map((t) => (
        <section key={t.id} className="glass ps-box" id={`tb-${t.id}`}>
          <div className="ps-top"><h3>{t.title} {seat !== 'client' && <span className={`chip ${t.shared ? 'go' : ''}`}>{t.shared ? 'Shared with client' : 'Team only'}</span>}</h3>
            <span className="acts">
              {works(seat) && <details name="ps-add"><summary className="btn sm">Add row</summary><RowForm c={c} t={t} /></details>}
              {runs(seat) && <form action={shareTable}><Ids c={c} id={t.id} /><input type="hidden" name="shared" value={t.shared ? '0' : '1'} /><Submit className="btn sm ghost" busy="Saving…">{t.shared ? 'Stop sharing' : 'Share with client'}</Submit></form>}
              {runs(seat) && (
                <details name="ps-add">
                  <summary className="btn sm ghost">Remove table</summary>
                  <form action={removeTable} className="stack"><Ids c={c} id={t.id} />
                    <p className="meta">Remove the table {t.title} and its {t.rows.length} {t.rows.length === 1 ? 'row' : 'rows'}? This cannot be undone.</p>
                    <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove table</Submit><Cancel /></div>
                  </form>
                </details>
              )}
            </span>
          </div>
          {works(seat) && editTable === t.id && t.rows.some((r) => r.id === editRow) && (
            <div className="ps-edit">
              <h4>Change this row</h4>
              <RowForm c={c} t={t} row={t.rows.find((r) => r.id === editRow)} back={`${c.here}#tb-${t.id}`} />
              <details name={`tr-${t.id}`}>
                <summary className="btn sm ghost">Remove this row</summary>
                <form action={removeRow} className="stack"><Ids c={c} /><input type="hidden" name="table" value={t.id} /><input type="hidden" name="row" value={editRow} />
                  <p className="meta">Remove this row from {t.title}? This cannot be undone.</p>
                  <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove row</Submit><Cancel /></div>
                </form>
              </details>
            </div>
          )}
          {t.rows.length ? (
            <div className="g-scroll">
              <table className="ps-table ps-grid">
                <thead><tr>{t.cols.map((col) => <th key={col} scope="col">{col}</th>)}{works(seat) && <th scope="col"><span className="sr">Change</span></th>}</tr></thead>
                <tbody>
                  {t.rows.map((r) => (
                    <tr key={r.id}>
                      {t.cols.map((_, i) => <td key={i}>{r.cells[i] ?? ''}</td>)}
                      {works(seat) && (
                        <td className="ps-rowacts"><Link className="btn sm ghost" href={`${c.here}${join}edit=${t.id}:${r.id}#tb-${t.id}`} title={`Last changed by ${c.name(r.byId)} on ${when(r.at)}`}>Change</Link></td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>{works(seat) ? 'No rows yet. Press Add row.' : 'No rows yet.'}</Empty>}
        </section>
      ))}
      {runs(seat) && (
        <section className="glass ps-box">
          <div className="ps-top"><h3>Tables</h3>
            <details name="ps-add">
              <summary className="btn sm">Add table</summary>
              <form action={addTable} className="grid" autoComplete="off"><Ids c={c} /><input type="hidden" name="streamId" value={s.id} />
                <label className="wide">Kind of table
                  <select name="template" defaultValue={free[0]?.key ?? 'custom'}>
                    {free.map((t) => <option key={t.key} value={t.key}>{t.title}: {t.cols.join(', ')}</option>)}
                    <option value="custom">Your own columns</option>
                  </select>
                </label>
                <label>Name, for your own table<input name="title" maxLength={60} /></label>
                <label>Columns, for your own table<input name="cols" maxLength={300} placeholder="Item, Owner, Status" /></label>
                <label className="ps-tick wide"><input type="checkbox" name="shared" /> Show this table to the client&rsquo;s people</label>
                <div className="formacts"><Submit busy="Adding…">Add table</Submit><Cancel /></div>
              </form>
            </details>
          </div>
          <p className="meta">Keep the facts of this work stream in a table: vendors compared, lenders approached, a daily site log, prospects, a shortlist.</p>
        </section>
      )}
    </>
  );
}
