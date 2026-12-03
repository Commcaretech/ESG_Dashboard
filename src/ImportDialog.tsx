import {useState} from 'react';
import {displayLabel, displayUnit} from './displayLabel';
import {importTemplate, maxFileBytes, previewImport, type Entry} from './importCsv';
import {display, key, months, type Metric, type MetricValue} from './report';

export function downloadCsv(contents:string, filename:string) {
  const url = URL.createObjectURL(new Blob([contents],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

export function ImportDialog({metrics, templateMetrics, year, period, scope, saved, close, save}: {
  metrics:Metric[]; templateMetrics:Metric[]; year:number; period:number; scope:string; saved:Map<string,MetricValue>;
  close:() => void; save:(entries:Entry[]) => Promise<void>;
}) {
  const [preview,setPreview] = useState<ReturnType<typeof previewImport>>();
  const [selected,setSelected] = useState<Set<string>>(new Set());
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const entries = preview?.rows.filter(row => !row.unchanged &&
    (!row.previous || selected.has(key(row.entry.metric_id,row.entry.period)))).map(row => row.entry) ?? [];

  async function read(file?:File) {
    setPreview(undefined);
    setSelected(new Set());
    setError('');
    if (!file) return;
    if (!/\.csv$/i.test(file.name) || file.size > maxFileBytes) {setError('Choose a CSV file up to 2 MB.'); return;}
    setBusy(true);
    try {
      const result = previewImport(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()),metrics,year,scope,saved);
      setPreview(result);
    } catch (e) {
      setError(e instanceof TypeError ? 'Save the spreadsheet as CSV UTF-8 and try again.' :
        e instanceof Error ? e.message : 'The file could not be read.');
    } finally {setBusy(false);}
  }

  async function submit() {
    if (!entries.length || preview?.errors.length || busy) return;
    setBusy(true);
    setError('');
    try {await save(entries);}
    catch (e) {setError(e instanceof Error ? e.message : 'The import failed.');}
    finally {setBusy(false);}
  }

  return <dialog className="import-dialog" aria-labelledby="import-title"
    ref={node => {if (node && !node.open) node.showModal();}}
    onCancel={event => {event.preventDefault(); if (!busy) close();}}>
    <h2 id="import-title">Import data for FY{year}</h2>
    <p className="muted">Add verified aggregate figures. Blank values are skipped. Enter 0 for a confirmed zero.</p>
    <div className="import-controls">
      <button onClick={() => downloadCsv(importTemplate(templateMetrics,year,period,scope),'ESGHub-Import-FY'+year+'.csv')}>Download CSV template</button>
      <label>Upload CSV UTF-8<input type="file" accept=".csv,text/csv" disabled={busy}
        onChange={event => {void read(event.currentTarget.files?.[0]);}}/></label>
    </div>
    {error && <p className="notice" role="alert">{error}</p>}
    {preview && <>
      <p role="status">{preview.rows.length} valid · {preview.blank} blank · {preview.errors.length} invalid · {entries.length} selected to save</p>
      {preview.errors.length > 0 && <div className="notice" role="alert">
        <p>Correct the file and upload it again before saving.</p>
        <ul>{preview.errors.slice(0,20).map(problem => <li key={problem}>{problem}</li>)}</ul>
        {preview.errors.length > 20 && <p>Showing the first 20 errors.</p>}
      </div>}
      {preview.rows.length > 0 && <div className="table-wrap import-preview" tabIndex={0} aria-label="Import preview">
        <table><thead><tr><th>Field and period</th><th>Saved</th><th>Incoming</th><th>Action</th></tr></thead>
          <tbody>{preview.rows.map(({entry,metric,previous,unchanged}) => {
            const id = key(entry.metric_id,entry.period);
            return <tr key={id}>
              <th scope="row">{displayLabel(metric.label, metric.id)}<small>{metric.section} · {entry.period ? months[entry.period-1] : 'Annual'} · {displayUnit(metric.unit, metric.id)}</small></th>
              <td>{display(metric,previous?.value ?? null)}<small>{previous?.source}</small><small>{previous?.remarks}</small></td>
              <td>{display(metric,entry.value)}<small>{entry.source}</small><small>{entry.remarks}</small></td>
              <td>{unchanged ? 'Unchanged' : !previous ? 'Add' :
                <label className="import-replace"><input type="checkbox" disabled={busy} checked={selected.has(id)}
                  onChange={event => {
                    const next = new Set(selected);
                    if (event.target.checked) next.add(id);
                    else next.delete(id);
                    setSelected(next);
                  }}/>Replace saved entry</label>}</td>
            </tr>;
          })}</tbody>
        </table>
      </div>}
    </>}
    <div className="dialog-actions">
      <button disabled={busy} onClick={close}>Close</button>
      <button className="primary" disabled={busy || !entries.length || !!preview?.errors.length} onClick={() => {void submit();}}>
        {busy ? 'Please wait…' : 'Save import'}
      </button>
    </div>
  </dialog>;
}
