import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  OPEN_STATUSES, SALARY_OPTIONS, STATUSES, STAGES, blankApplication, blankInterview,
  dateKey, displayDate, localDay, mergeApps, normalize, parseCsv, rejectionDueDate,
  salaryText, toCsv, uid,
} from './applications.js';
import { useTrackerStorage } from './useTrackerStorage.js';
import './styles.css';

const icons = {
  briefcase: 'M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2 M3 13a21 21 0 0 0 18 0 M12 12v3 M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z',
  calendar: 'M8 3v4m8-4v4M3 10h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
  plus: 'M12 5v14M5 12h14',
  search: 'M16 16l4 4M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4',
  chevron: 'm9 18 6-6-6-6',
  down: 'm6 9 6 6 6-6',
  left: 'm15 18-6-6 6-6',
  settings: 'M4 7h5m4 0h7M4 12h11m4 0h1M4 17h2m4 0h10M9 5v4m6 1v4M6 15v4',
  check: 'm5 12 4 4L19 6',
  clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  bolt: 'm13 2-8 12h6l-1 8 9-12h-6l1-8Z',
  close: 'm6 6 12 12M6 18 18 6',
  inbox: 'M4 12h5l2 3h2l2-3h5M3 13l2-7h14l2 7v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Z',
};

function Icon({ name, size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>;
}

const statusClass = status => status.toLowerCase();
const titleFor = { applications: 'Applications', calendar: 'Interview calendar' };

function StatusPill({ status }) {
  return <span className={`status-pill ${statusClass(status)}`}><span/>{status}</span>;
}

function Sidebar({ tab, setTab, user, toggleSignIn, saveState, hue, setHue, mode, setMode }) {
  return <aside className="sidebar">
    <div className="brand"><span className="brand-icon"><Icon name="briefcase" size={21}/></span><span>Job Tracker</span></div>
    <nav aria-label="Workspace">
      <button type="button" className="nav-item" aria-current={tab === 'applications' ? 'page' : undefined} onClick={() => setTab('applications')}><Icon name="briefcase"/>Applications</button>
      <button type="button" className="nav-item" aria-current={tab === 'calendar' ? 'page' : undefined} onClick={() => setTab('calendar')}><Icon name="calendar"/>Calendar</button>
    </nav>
    <div className="sidebar-footer">
      <details className="appearance">
        <summary className="nav-item"><Icon name="settings"/>Appearance</summary>
        <div className="appearance-options">
          <label>Accent colour<input type="range" min="0" max="355" step="5" value={hue} onChange={event => setHue(Number(event.target.value))}/></label>
          <label>Theme style<select value={mode} onChange={event => setMode(event.target.value)}><option value="rich">Rich</option><option value="pastel">Pastel</option></select></label>
        </div>
      </details>
      <div className="account">
        <div className="account-info"><span className="avatar" aria-hidden="true">{user ? (user.displayName || user.email || 'A').slice(0, 1).toUpperCase() : <Icon name="briefcase" size={16}/>}</span><div><strong>{user?.displayName || (user ? 'Google account' : 'Guest workspace')}</strong><span className="sync-label" role="status">{saveState}</span></div></div>
        <button className="account-button" onClick={toggleSignIn}>{user ? 'Sign out' : 'Sign in with Google'}</button>
      </div>
    </div>
  </aside>;
}

function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} onCancel={event => { event.preventDefault(); onClose(); }} aria-labelledby="dialog-title">
    <div className="dialog-heading"><h2 id="dialog-title">{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close"/></button></div>
    {children}
  </dialog>;
}

function SalarySelect({ label, name, value, other, onChange }) {
  const options = SALARY_OPTIONS.filter(amount => !other || (name === 'salaryMin' ? amount <= Number(other) : amount >= Number(other)));
  return <label>{label}<select name={name} value={value} onChange={onChange}>
    <option value="">Not specified</option>
    {value && !options.includes(Number(value)) && <option value={value}>£{Number(value).toLocaleString('en-GB')}</option>}
    {options.map(amount => <option key={amount} value={amount}>£{amount / 1000}k</option>)}
  </select></label>;
}

function ApplicationForm({ original, onSave, onClose }) {
  const [form, setForm] = useState(original);
  const change = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  return <Dialog title={original.id ? 'Edit application' : 'New application'} onClose={onClose}>
    <form className="editor" onSubmit={event => { event.preventDefault(); onSave(original, form); }}>
      <div className="form-grid">
        <label>Position<input autoFocus required name="position" value={form.position} onChange={change}/></label>
        <label>Company<input required name="company" value={form.company} onChange={change}/></label>
        <label>Date applied<input type="date" name="date" value={form.date} onChange={change}/></label>
        <label>Status<select name="status" value={form.status} onChange={change}>{!STATUSES.includes(form.status) && <option>{form.status}</option>}{STATUSES.map(status => <option key={status}>{status}</option>)}</select></label>
        <label>Work location<select name="location" value={form.location} onChange={change}>{!['remote', 'hybrid', 'office'].includes(form.location) && <option>{form.location}</option>}<option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="office">Office</option></select></label>
        <label>Application source<select name="agent" value={form.agent} onChange={change}>{!['Company', 'Agent'].includes(form.agent) && <option>{form.agent}</option>}<option value="Company">Direct</option><option value="Agent">Agent</option></select></label>
        <SalarySelect label="Minimum salary" name="salaryMin" value={form.salaryMin} other={form.salaryMax} onChange={change}/>
        <SalarySelect label="Maximum salary" name="salaryMax" value={form.salaryMax} other={form.salaryMin} onChange={change}/>
      </div>
      <details className="form-details" open={Boolean(form.requirements || form.optionalRequirements || form.benefits || form.fullDescription || form.notes) || undefined}>
        <summary>Job description and notes</summary>
        <div className="form-grid">
          <label>Requirements<textarea name="requirements" rows="2" value={form.requirements} onChange={change}/></label>
          <label>Optional requirements<textarea name="optionalRequirements" rows="2" value={form.optionalRequirements} onChange={change}/></label>
          <label className="wide">Benefits<textarea name="benefits" rows="2" value={form.benefits} onChange={change}/></label>
          <label className="wide">Full description<textarea name="fullDescription" rows="3" value={form.fullDescription} onChange={change}/></label>
          <label className="wide">Notes<textarea name="notes" rows="2" value={form.notes} onChange={change}/></label>
        </div>
      </details>
      <div className="form-actions"><button type="button" className="button" onClick={onClose}>Cancel</button><button className="button primary">Save application</button></div>
    </form>
  </Dialog>;
}

function ApplicationDetails({ app, edit, remove, addInterview }) {
  const history = [
    ...app.statusHistory.map(item => ({ ...item, label: item.source === 'auto-rejection' ? 'Automatically rejected' : item.status, kind: 'status' })),
    ...app.interviews.map(item => ({ ...item, at: item.start, label: item.stage, kind: 'interview' })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  const due = rejectionDueDate(app);
  return <div className="application-details">
    <div className="details-copy">
      <dl><div><dt>Date applied</dt><dd>{displayDate(app.date)}</dd></div><div><dt>Work location</dt><dd className="capitalize">{app.location}</dd></div><div><dt>Source</dt><dd>{app.agent === 'Company' ? 'Direct' : app.agent}</dd></div><div><dt>Salary range</dt><dd>{salaryText(app)}</dd></div></dl>
      {[
        ['Requirements', app.requirements], ['Optional requirements', app.optionalRequirements],
        ['Benefits', app.benefits], ['Full description', app.fullDescription], ['Notes', app.notes],
      ].filter(([, value]) => value).map(([label, value]) => <details key={label} open={label === 'Requirements' || undefined}><summary>{label}</summary><p>{value}</p></details>)}
      <div className="inline-actions">
        <button className="button" onClick={() => edit(app)}>Edit application</button>
        <button className="button" onClick={() => addInterview(app)}><Icon name="plus" size={15}/>Add interview</button>
        <button className="button danger" onClick={() => remove(app)}>Delete</button>
      </div>
    </div>
    <div className="timeline"><h3>Application timeline</h3>
      {history.length ? <ol>{history.map((item, index) => <li key={`${item.kind}-${item.id ?? index}`}><strong>{item.label}</strong><span>{displayDate(item.at, true)}</span></li>)}</ol> : <p>No timeline entries yet.</p>}
      {due && <p className="due-note"><Icon name="clock" size={14}/> Auto-rejects {displayDate(due)}</p>}
    </div>
  </div>;
}

function ApplicationsView({ apps, ready, edit, remove, addInterview }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [expanded, setExpanded] = useState(null);
  const counts = Object.fromEntries(STATUSES.map(status => [status, apps.filter(app => app.status === status).length]));
  const filtered = apps.filter(app => {
    const matches = `${app.position} ${app.company}`.toLowerCase().includes(search.trim().toLowerCase());
    return matches && (filter === 'All' || app.status === filter || (filter === 'Open' && OPEN_STATUSES.includes(app.status)));
  }).sort((left, right) => dateKey(right.date).localeCompare(dateKey(left.date)));
  return <>
    <div className="stats" aria-label="Application overview">
      {[
        ['All applications', apps.length, 'briefcase', 'All'],
        ['Awaiting response', counts.Applied, 'clock', 'Applied'],
        ['Interviewing', counts.Interviewing, 'calendar', 'Interviewing'],
        ['Offers', counts.Offer, 'check', 'Offer'],
      ].map(([label, value, icon, target]) => <button type="button" key={label} className={`stat-card ${statusClass(target)}`} onClick={() => setFilter(target)} aria-pressed={filter === target}>
        <span className="stat-label"><span>{label}</span><span className="stat-icon"><Icon name={icon}/></span></span>
        <strong>{ready ? value : '—'}</strong>
      </button>)}
    </div>

    <section className="workspace" aria-labelledby="tracker-title">
      <div className="workspace-heading">
        <div><h2 id="tracker-title">Application tracker</h2><p>{ready ? `${filtered.length} ${filtered.length === 1 ? 'application' : 'applications'}` : 'Loading applications…'}</p></div>
        <label className="search"><Icon name="search"/><input type="search" placeholder="Search company or role" aria-label="Search company or role" value={search} onChange={event => setSearch(event.target.value)}/></label>
      </div>
      <div className="filters" aria-label="Filter by status">
        {['All', 'Open', ...STATUSES].map(status => <button key={status} type="button" onClick={() => setFilter(status)} aria-pressed={filter === status}>{status}</button>)}
      </div>
      {ready && filtered.length > 0 ? <div className="application-list">
        <div className="application-columns" aria-hidden="true"><span>Position / Company</span><span>Status</span><span>Date applied</span><span>Salary range</span><span/></div>
        {filtered.map(app => {
          const isOpen = expanded === app.id;
          const automatic = app.status === 'Rejected' && app.statusHistory.at(-1)?.source === 'auto-rejection';
          return <div className="application-item" key={app.id}>
            <button type="button" className="application-row application-columns" onClick={() => setExpanded(isOpen ? null : app.id)} aria-expanded={isOpen}>
              <span className="role"><span className="company-mark" aria-hidden="true">{app.company.trim().slice(0, 2).toUpperCase() || '—'}</span><span className="role-text"><strong>{app.position}</strong><span>{app.company}</span></span></span>
              <span className="row-status"><StatusPill status={app.status}/>{automatic && <span className="auto-label" title="Automatically rejected" aria-label="Automatically rejected"><Icon name="bolt" size={13}/></span>}</span>
              <span className="row-date">{displayDate(app.date)}</span><span className="row-salary">{salaryText(app)}</span><Icon name={isOpen ? 'down' : 'chevron'} size={16}/>
            </button>
            {isOpen && <ApplicationDetails app={app} edit={edit} remove={remove} addInterview={addInterview}/>}
          </div>;
        })}
      </div> : <div className="empty-state"><span><Icon name="inbox" size={25}/></span><h3>{!ready ? 'Loading applications' : apps.length ? 'No matching applications' : 'No applications yet'}</h3>{ready && <p>{apps.length ? 'Try a different search or status filter.' : 'Add an application to start tracking it.'}</p>}</div>}
    </section>
    <div className="automation-note"><Icon name="bolt" size={16}/><p><strong>Automatic rejection.</strong> Applied and Interviewing applications move to Rejected after one calendar month. The tracker checks when you open it and while it’s in use.</p></div>
  </>;
}

function InterviewForm({ apps, initial, onClose, onSave }) {
  const [form, setForm] = useState(initial);
  const change = event => setForm(current => ({ ...current, [event.target.name]: event.target.value }));
  return <Dialog title={initial.id ? 'Edit interview' : 'Schedule interview'} onClose={onClose}>
    <form className="editor" onSubmit={event => { event.preventDefault(); onSave(initial, form); }}>
      <div className="form-grid">
        <label className="wide">Application<select required name="appId" value={form.appId} onChange={change}><option value="">Choose application</option>{apps.map(app => <option key={app.id} value={app.id}>{app.position} — {app.company}</option>)}</select></label>
        <label className="wide">Stage<select name="stage" value={form.stage} onChange={change}>{!STAGES.includes(form.stage) && <option>{form.stage}</option>}{STAGES.map(stage => <option key={stage}>{stage}</option>)}</select></label>
        <label>Start<input required name="start" type="datetime-local" value={form.start} onChange={change}/></label>
        <label>End (optional)<input name="end" type="datetime-local" min={form.start} value={form.end || ''} onChange={change}/></label>
        <label className="wide">Location or video link<input name="location" value={form.location || ''} onChange={change}/></label>
        <label className="wide">Preparation notes<textarea name="notes" rows="3" value={form.notes || ''} onChange={change}/></label>
      </div>
      <div className="form-actions"><button type="button" className="button" onClick={onClose}>Cancel</button><button className="button primary">Save interview</button></div>
    </form>
  </Dialog>;
}

function CalendarView({ events, month, setMonth, onEdit, onDelete }) {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const firstDay = (new Date(year, monthIndex, 1).getDay() + 6) % 7;
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((firstDay + days) / 7) * 7 }, (_, index) => index - firstDay + 1);
  const upcoming = events.filter(event => new Date(event.start) >= new Date()).slice(0, 8);

  return <div className="calendar-layout">
    <section className="workspace calendar-workspace">
      <div className="workspace-heading"><h2>{month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h2><div className="calendar-controls">
        <button className="icon-button" aria-label="Previous month" onClick={() => setMonth(new Date(year, monthIndex - 1, 1))}><Icon name="left"/></button>
        <button className="button" onClick={() => setMonth(new Date())}>Today</button>
        <button className="icon-button" aria-label="Next month" onClick={() => setMonth(new Date(year, monthIndex + 1, 1))}><Icon name="chevron"/></button>
      </div></div>
      <div className="calendar-scroll"><div className="calendar-grid">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => <div className="weekday" key={day}>{day}</div>)}
        {cells.map(day => {
          if (day < 1 || day > days) return <div className="calendar-day adjacent" key={day}/>;
          const key = localDay(new Date(year, monthIndex, day));
          const today = key === localDay();
          return <div key={day} className={`calendar-day${today ? ' today' : ''}`}><span className="day-number" aria-current={today ? 'date' : undefined}>{day}</span>
            {events.filter(event => dateKey(event.start) === key).map(event => <button className="calendar-event" key={`${event.appId}-${event.id}`} onClick={() => onEdit(event)}><strong>{event.start.slice(11, 16)} {event.company}</strong><span>{event.stage}</span></button>)}
          </div>;
        })}
      </div></div>
    </section>
    <section className="workspace upcoming"><div className="workspace-heading"><h2>Upcoming interviews</h2></div>
      {upcoming.length ? upcoming.map(event => <article className="upcoming-event" key={`${event.appId}-${event.id}`}><div><h3>{event.stage} · {event.company}</h3><p>{event.position} · {displayDate(event.start, true)}{event.location && ` · ${event.location}`}</p>{event.notes && <p>{event.notes}</p>}</div><div className="inline-actions"><button className="button" onClick={() => onEdit(event)}>Edit</button><button className="button danger" onClick={() => onDelete(event)}>Delete</button></div></article>) : <p className="upcoming-empty">No upcoming interviews.</p>}
    </section>
  </div>;
}

function statusHistory(app, status) {
  if (status === app.status) return app.statusHistory;
  const at = new Date().toISOString();
  const entries = [...app.statusHistory];
  if (entries.at(-1)?.status !== app.status) entries.push({ id: uid(), status: app.status, at });
  return [...entries, { id: uid(), status, at }];
}

export default function App() {
  const { apps, user, ready, saveState, updateApps, toggleSignIn } = useTrackerStorage();
  const [tab, setTab] = useState('applications');
  const [month, setMonth] = useState(() => new Date());
  const [editor, setEditor] = useState(null);
  const [message, setMessage] = useState('');
  const [hue, setHue] = useState(() => Number(localStorage.getItem('jobTrackerThemeHue') ?? 325));
  const [mode, setMode] = useState(() => localStorage.getItem('jobTrackerThemeMode') || 'rich');
  const fileInput = useRef(null);
  const events = useMemo(() => apps.flatMap(app => app.interviews.map(interview => ({
    ...interview, appId: String(app.id), company: app.company, position: app.position,
  }))).sort((a, b) => new Date(a.start) - new Date(b.start)), [apps]);

  useEffect(() => localStorage.setItem('jobTrackerThemeHue', String(hue)), [hue]);
  useEffect(() => localStorage.setItem('jobTrackerThemeMode', mode), [mode]);
  useEffect(() => { setEditor(null); setMessage(''); }, [user]);
  useEffect(() => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}service-worker.js`).catch(console.warn);
  }, []);

  const closeEditor = () => setEditor(null);
  const openApplication = app => setEditor({ type: 'application', initial: app || { ...blankApplication, date: localDay() } });
  const openInterview = (app, event) => setEditor({
    type: 'interview',
    initial: event ? { ...event, start: event.start.slice(0, 16), end: event.end?.slice(0, 16) || '' } : { ...blankInterview, appId: app ? String(app.id) : '' },
  });

  function saveApplication(original, form) {
    if (!form.company.trim() || !form.position.trim()) return;
    if (original.id) {
      const fields = Object.fromEntries(Object.entries(form).filter(([key, value]) => value !== original[key]));
      updateApps(current => current.map(app => app.id === original.id
        ? { ...app, ...fields, statusHistory: statusHistory(app, fields.status ?? app.status) }
        : app));
    } else {
      updateApps(current => [...current, normalize({
        ...form, id: uid(), statusHistory: [{ id: uid(), status: form.status, at: new Date().toISOString() }],
      })]);
    }
    closeEditor();
  }

  function saveInterview(original, form) {
    const { company, position, ...fields } = form;
    const event = { ...fields, id: original.id || uid() };
    updateApps(current => current.map(app => {
      const target = String(app.id) === String(event.appId);
      const source = Boolean(original.id) && String(app.id) === String(original.appId);
      if (!target && !source) return app;
      const interviews = source ? app.interviews.filter(item => item.id !== original.id) : app.interviews;
      if (!target) return { ...app, interviews, removedInterviewIds: [...(app.removedInterviewIds || []), String(original.id)] };
      const status = original.id && source ? app.status : 'Interviewing';
      return { ...app, interviews: [...interviews, event], status, statusHistory: statusHistory(app, status) };
    }));
    closeEditor();
  }

  function removeApplication(app) {
    if (window.confirm(`Delete the application for ${app.position} at ${app.company} and its interviews?`)) {
      updateApps(current => current.filter(item => item.id !== app.id));
    }
  }

  function removeInterview(event) {
    if (window.confirm('Delete this interview event?')) {
      updateApps(current => current.map(app => String(app.id) === String(event.appId)
        ? { ...app, interviews: app.interviews.filter(item => item.id !== event.id), removedInterviewIds: [...(app.removedInterviewIds || []), String(event.id)] }
        : app));
    }
  }

  function exportCsv() {
    const url = URL.createObjectURL(new Blob([toCsv(apps)], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'applications.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importCsv(event) {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const rows = parseCsv(await file.text());
      if (rows.length) updateApps(current => mergeApps(current, rows));
      setMessage(rows.length ? `Imported ${rows.length} ${rows.length === 1 ? 'application' : 'applications'}.` : 'No applications found in this CSV.');
    } catch {
      setMessage('Could not import this CSV.');
    }
  }

  return <div className="app-shell" data-mode={mode} style={{ '--hue': hue }}>
    <Sidebar tab={tab} setTab={value => { setTab(value); window.scrollTo(0, 0); }} user={user} toggleSignIn={toggleSignIn} saveState={saveState} hue={hue} setHue={setHue} mode={mode} setMode={setMode}/>
    <main className="main-content">
      <header className="page-heading">
        <h1>{titleFor[tab]}</h1>
        <div className="header-actions">
          {tab === 'applications' && <>
            <button className="button" disabled={!ready} onClick={() => fileInput.current.click()}><Icon name="upload" size={16}/>Import CSV</button>
            <button className="button" disabled={!ready || !apps.length} onClick={exportCsv}><Icon name="download" size={16}/>Export CSV</button>
            <input type="file" accept=".csv,text/csv" ref={fileInput} onChange={importCsv} hidden/>
          </>}
          <button className="button primary" disabled={!ready || (tab === 'calendar' && !apps.length)} onClick={() => tab === 'applications' ? openApplication() : openInterview()}><Icon name="plus"/>{tab === 'applications' ? 'New application' : 'Schedule interview'}</button>
        </div>
      </header>
      {message && tab === 'applications' && <p className="import-message" role="status">{message}</p>}
      {tab === 'applications'
        ? <ApplicationsView apps={apps} ready={ready} edit={openApplication} remove={removeApplication} addInterview={app => openInterview(app)}/>
        : <CalendarView events={events} month={month} setMonth={setMonth} onEdit={event => openInterview(null, event)} onDelete={removeInterview}/>}
    </main>
    {editor?.type === 'application' && <ApplicationForm original={editor.initial} onSave={saveApplication} onClose={closeEditor}/>}
    {editor?.type === 'interview' && <InterviewForm apps={apps} initial={editor.initial} onSave={saveInterview} onClose={closeEditor}/>}
  </div>;
}
