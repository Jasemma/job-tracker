export const STATUSES = ['Applied', 'Interviewing', 'Offer', 'Rejected', 'Withdrawn'];
export const OPEN_STATUSES = ['Applied', 'Interviewing'];
export const STAGES = ['Recruiter screen', 'Hiring manager', 'Technical interview', 'Assessment', 'Second interview', 'Final interview', 'Other'];
export const SALARY_OPTIONS = Array.from({ length: 9 }, (_, index) => 60000 + index * 5000);
export const blankApplication = {
  company: '', position: '', date: '', location: 'remote', agent: 'Company',
  status: 'Applied', salaryMin: '', salaryMax: '', requirements: '',
  optionalRequirements: '', benefits: '', fullDescription: '', notes: '',
  id: null, interviews: [], statusHistory: [],
};
export const blankInterview = { appId: '', stage: 'Recruiter screen', start: '', end: '', location: '', notes: '' };

const CSV_HEADERS = ['company', 'position', 'date', 'location', 'agent', 'status', 'salaryMin', 'salaryMax', 'requirements', 'optionalRequirements', 'benefits', 'fullDescription', 'notes'];

export const uid = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function safeJson(value, fallback = []) {
  try {
    return JSON.parse(value) ?? fallback;
  } catch {
    return fallback;
  }
}

export function normalize(app) {
  return {
    ...blankApplication,
    ...app,
    status: app.status === 'Interested' ? 'Applied' : (app.status || 'Applied'),
    salaryMin: String(app.salaryMin || app.salary || ''),
    salaryMax: String(app.salaryMax || ''),
    id: app.id || uid(),
    interviews: Array.isArray(app.interviews) ? app.interviews : [],
    statusHistory: Array.isArray(app.statusHistory) ? app.statusHistory : [],
  };
}

export function mergeApps(...groups) {
  const apps = new Map();
  groups.flat().filter(Boolean).forEach(raw => {
    const id = raw.id || uid();
    const key = String(id);
    apps.set(key, { ...apps.get(key), ...raw, id });
  });
  return [...apps.values()].map(normalize);
}

export function attachLegacyEvents(apps, events = []) {
  return apps.map(app => {
    const known = new Set([
      ...app.interviews.map(event => String(event.id)),
      ...(app.removedInterviewIds || []),
    ]);
    const migrated = [];
    events.forEach(event => {
      if (String(event.appId) !== String(app.id) || !event.start) return;
      const id = event.id || `legacy-${app.id}-${event.start}-${event.title || ''}`;
      if (known.has(String(id))) return;
      const start = typeof event.start === 'string' ? event.start : dateTimeInput(event.start);
      if (!start) return;
      known.add(String(id));
      migrated.push({
        id,
        stage: (event.title || '').replace(/^.*?\s[–-]\s/, '') || 'Interview',
        start,
        end: typeof event.end === 'string' ? event.end : dateTimeInput(event.end),
        location: event.location || '',
        notes: event.notes || '',
      });
    });
    return migrated.length ? { ...app, interviews: [...app.interviews, ...migrated] } : app;
  });
}

const pounds = value => `£${Number(value).toLocaleString('en-GB')}`;

export function salaryText(app) {
  const minimum = app.salaryMin;
  const maximum = app.salaryMax;
  if (minimum && maximum) return `${pounds(minimum)}–${pounds(maximum)}`;
  if (minimum) return `From ${pounds(minimum)}`;
  if (maximum) return `Up to ${pounds(maximum)}`;
  return '—';
}

export function dateKey(value) {
  return typeof value === 'string' ? value.slice(0, 10) : '';
}

export function localDay(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dateTimeInput(value) {
  if (!value) return '';
  const date = value.toDate?.() || new Date(value);
  return Number.isFinite(date.valueOf()) ? date.toISOString().slice(0, 16) : '';
}

export function displayDate(value, withTime = false) {
  if (!value) return '—';
  const date = new Date(!withTime && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
  if (!Number.isFinite(date.valueOf())) return '—';
  return date.toLocaleString('en-GB', withTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}

function validDay(value) {
  const day = dateKey(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === day ? day : '';
}

function historyDay(value) {
  if (typeof value === 'string' && value.length === 10) return validDay(value);
  const date = new Date(value);
  return validDay(value) && Number.isFinite(date.valueOf()) ? localDay(date) : '';
}

export function rejectionDueDate(app) {
  if (!OPEN_STATUSES.includes(app.status)) return '';
  let since = validDay(app.date);
  let previousStatus;
  for (const entry of app.statusHistory) {
    const status = entry.status === 'Interested' ? 'Applied' : entry.status;
    const day = historyDay(entry.at);
    if (OPEN_STATUSES.includes(status) && day) {
      if (!since || (STATUSES.includes(previousStatus) && !OPEN_STATUSES.includes(previousStatus) && day > since)) {
        since = day;
      }
    }
    previousStatus = status;
  }
  if (!since) return '';
  const [year, month, day] = since.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export function rejectOverdueApps(apps, now = new Date()) {
  const today = localDay(now);
  let changed = false;
  const updated = apps.map(app => {
    const due = rejectionDueDate(app);
    if (!due || due > today) return app;
    changed = true;
    return {
      ...app,
      status: 'Rejected',
      statusHistory: [...app.statusHistory, {
        id: `auto-rejected-${due}`,
        status: 'Rejected',
        at: now.toISOString(),
        source: 'auto-rejection',
      }],
    };
  });
  return changed ? updated : apps;
}

const escapeCsv = value => String(value ?? '').replace(/"/g, '""').replace(/\r?\n/g, '\\n');

export function toCsv(rows) {
  return CSV_HEADERS.join(',') + '\n' + rows.map(row =>
    CSV_HEADERS.map(column => `"${escapeCsv(row[column])}"`).join(',')
  ).join('\n');
}

export function parseCsv(text) {
  const [header = '', ...lines] = text.trim().replace(/^\uFEFF/, '').split(/\r?\n/);
  const headers = header.split(',').map(key => key.trim().replace(/^"|"$/g, ''));
  if (!headers.includes('company') || !headers.includes('position')) return [];
  return lines.filter(Boolean).map(line => {
    const cells = Array.from(line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g), match =>
      (match[1] ?? match[2]).replace(/""/g, '"').replace(/\\n/g, '\n')
    );
    const item = Object.fromEntries(
      headers.flatMap((key, index) => CSV_HEADERS.includes(key) ? [[key, cells[index] || '']] : [])
    );
    const app = normalize(item);
    return { ...app, statusHistory: [{ id: uid(), status: app.status, at: new Date().toISOString() }] };
  }).filter(app => app.company.trim() && app.position.trim());
}
