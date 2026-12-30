import { useEffect, useRef, useState } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, runTransaction } from 'firebase/firestore';
import { attachLegacyEvents, mergeApps, rejectOverdueApps, safeJson } from './applications.js';

const firebaseApp = initializeApp({
  apiKey: import.meta.env.VITE_API_KEY || 'VITE_API_KEY',
  authDomain: import.meta.env.VITE_AUTH_DOMAIN || 'VITE_AUTH_DOMAIN',
  projectId: import.meta.env.VITE_PROJECT_ID || 'VITE_PROJECT_ID',
  storageBucket: import.meta.env.VITE_STORAGE_BUCKET || 'VITE_STORAGE_BUCKET',
  messagingSenderId: import.meta.env.VITE_MESSAGING_SENDER_ID || 'VITE_MSG_SENDER_ID',
  appId: import.meta.env.VITE_APP_ID || 'VITE_APP_ID',
});
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

const GUEST_KEY = 'jobApplications';
const accountKey = uid => `jobTracker:${uid}`;
const pendingKey = uid => `jobTrackerPending:${uid}`;
const syncedKey = uid => `jobTrackerSyncedIds:${uid}`;
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const readList = key => {
  const value = safeJson(localStorage.getItem(key));
  return Array.isArray(value) ? value : [];
};
const dataOf = snapshot => snapshot.exists() ? snapshot.data() : {};

function changesBetween(before, after) {
  const previous = new Map(before.map(app => [String(app.id), app]));
  const next = new Map(after.map(app => [String(app.id), app]));
  return [...new Set([...previous.keys(), ...next.keys()])].flatMap(id => {
    const oldApp = previous.get(id);
    const newApp = next.get(id);
    return oldApp === newApp || same(oldApp, newApp) ? [] : [{ id, oldApp, newApp }];
  });
}

function applyChanges(apps, changes) {
  const current = new Map(apps.map(app => [String(app.id), app]));
  for (const { id, oldApp, newApp } of changes) {
    if (!newApp) {
      current.delete(id);
      continue;
    }
    if (!oldApp) {
      if (!current.has(id)) current.set(id, newApp);
      continue;
    }
    const saved = current.get(id);
    if (!saved) continue;
    const updated = { ...saved };
    for (const [field, value] of Object.entries(newApp)) {
      if (same(oldApp[field], value)) continue;
      if (field === 'statusHistory' || field === 'interviews') {
        updated[field] = applyChanges(saved[field], changesBetween(oldApp[field], value));
      } else {
        updated[field] = value;
      }
    }
    current.set(id, updated);
  }
  return [...current.values()];
}

function recoverApps(cloud, backups) {
  const backupById = new Map(backups.map(app => [String(app.id), app]));
  const recovered = cloud.map(app => {
    const backup = backupById.get(String(app.id));
    if (!backup) return app;
    const restored = { ...backup, ...app };
    for (const field of ['interviews', 'statusHistory']) {
      const entries = [...(backup[field] || []), ...(app[field] || [])];
      restored[field] = [...new Map(entries.map(entry => [entry.id ?? JSON.stringify(entry), entry])).values()];
    }
    restored.statusHistory.sort((left, right) => new Date(left.at) - new Date(right.at));
    return restored;
  });
  return mergeApps(backups, recovered);
}

async function readLegacy(uid) {
  try {
    return dataOf(await getDocFromServer(doc(db, 'applications', uid)));
  } catch (error) {
    console.warn('Could not read the older applications collection', error.code);
    return {};
  }
}

export function useTrackerStorage() {
  const [view, setView] = useState({ apps: [], user: null, ready: false, saveState: 'Loading applications…' });
  const active = useRef(null);
  const updateView = (session, saveState) => {
    if (active.current !== session) return;
    setView({ apps: session.apps, user: session.user, ready: session.ready, saveState });
  };

  function saveOnDevice(session, saveState) {
    try {
      if (session.user) {
        localStorage.setItem(pendingKey(session.user.uid), JSON.stringify(session.pending));
      }
      const key = session.user ? accountKey(session.user.uid) : GUEST_KEY;
      localStorage.setItem(key, JSON.stringify(session.apps));
      return saveState;
    } catch (error) {
      console.error('Device save failed', error);
      return 'Device save failed';
    }
  }

  async function flush(session) {
    if (active.current !== session || !session.ready || session.saving) return;
    const now = new Date();
    const checked = rejectOverdueApps(session.apps, now);
    if (!session.user) {
      if (checked !== session.apps) {
        session.apps = checked;
        updateView(session, saveOnDevice(session, 'Saved on this device'));
      }
      return;
    }
    if (!session.pending.length && !session.recovery.length && checked === session.apps) return;

    session.saving = true;
    const pending = session.pending;
    const reference = doc(db, 'data', session.user.uid);
    let saved = false;
    updateView(session, 'Syncing…');
    try {
      const result = await runTransaction(db, async transaction => {
        const server = dataOf(await transaction.get(reference));
        const cloud = server.apps || server.items || [];
        const cloudApps = mergeApps(cloud);
        const recovered = recoverApps(cloud, session.recovery);
        const withEvents = attachLegacyEvents(recovered, session.events);
        const updated = applyChanges(withEvents, pending);
        const apps = rejectOverdueApps(updated, now);
        if (!same(apps, cloudApps)) {
          transaction.set(reference, { apps, updatedAt: now.toISOString(), schemaVersion: 3 }, { merge: true });
        }
        return apps;
      });
      if (active.current !== session) return;
      saved = true;
      session.pending = session.pending.slice(pending.length);
      const syncedIds = [
        ...readList(syncedKey(session.user.uid)),
        ...session.recovery.map(app => String(app.id)),
        ...pending.map(change => change.id),
        ...result.map(app => String(app.id)),
      ];
      session.recovery = [];
      session.apps = applyChanges(result, session.pending);
      localStorage.setItem(syncedKey(session.user.uid), JSON.stringify([...new Set(syncedIds)]));
      updateView(session, saveOnDevice(session, 'Synced to cloud'));
    } catch (error) {
      if (active.current !== session) return;
      console.warn('Tracker sync failed', error);
      updateView(session, saveOnDevice(session, 'Offline · saved on this device'));
    } finally {
      session.saving = false;
    }
    if (saved && session.pending.length) void flush(session);
  }

  useEffect(() => {
    let mounted = true;
    const unsubscribe = onAuthStateChanged(auth, async user => {
      const session = { user, ready: false, apps: [], pending: [], recovery: [], events: [], saving: false };
      active.current = session;
      updateView(session, 'Loading applications…');
      const guest = readList(GUEST_KEY);
      const guestEvents = readList('jobEvents');
      if (!user) {
        session.apps = attachLegacyEvents(mergeApps(guest), guestEvents);
        session.ready = true;
        updateView(session, saveOnDevice(session, 'Saved on this device'));
        void flush(session);
        return;
      }

      const cached = readList(accountKey(user.uid));
      const known = new Set(readList(syncedKey(user.uid)));
      session.pending = readList(pendingKey(user.uid));
      const candidates = mergeApps(guest, cached).filter(app => !known.has(String(app.id)));
      let saveState = 'Synced to cloud';
      try {
        const [server, legacy] = await Promise.all([
          getDocFromServer(doc(db, 'data', user.uid)).then(dataOf),
          readLegacy(user.uid),
        ]);
        if (!mounted || active.current !== session) return;
        const cloud = server.apps || server.items || [];
        const ids = new Set(cloud.map(app => String(app.id)));
        const backups = mergeApps(candidates, legacy.items || legacy.apps || [])
          .filter(app => !known.has(String(app.id)));
        const recovered = recoverApps(cloud, backups);
        session.recovery = same(recovered, mergeApps(cloud)) ? [] : backups;
        session.events = [...guestEvents, ...(legacy.events || []), ...(server.events || [])];
        session.apps = applyChanges(attachLegacyEvents(recovered, session.events), session.pending);
        if (!session.recovery.length) {
          localStorage.setItem(syncedKey(user.uid), JSON.stringify([...new Set([...known, ...ids])]));
        }
      } catch (error) {
        if (!mounted || active.current !== session) return;
        console.warn('Could not load cloud applications', error);
        session.recovery = candidates;
        session.events = guestEvents;
        session.apps = applyChanges(attachLegacyEvents(mergeApps(guest, cached), guestEvents), session.pending);
        saveState = 'Offline · saved on this device';
      }
      session.ready = true;
      updateView(session, saveOnDevice(session, saveState));
      void flush(session);
    });

    const check = () => {
      if (active.current && document.visibilityState === 'visible') void flush(active.current);
    };
    const interval = window.setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    return () => {
      mounted = false;
      active.current = null;
      unsubscribe();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
    };
  }, []);

  function updateApps(update) {
    const session = active.current;
    if (!session?.ready || session.user?.uid !== view.user?.uid) return;
    const apps = update(session.apps);
    const changes = changesBetween(session.apps, apps);
    if (!changes.length) return;
    if (session.user) session.pending = [...session.pending, ...changes];
    session.apps = session.user ? apps : rejectOverdueApps(apps);
    const message = session.user ? 'Syncing…' : 'Saved on this device';
    updateView(session, saveOnDevice(session, message));
    void flush(session);
  }

  async function toggleSignIn() {
    try {
      if (auth.currentUser) await signOut(auth);
      else await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (error) {
      console.warn('Sign-in change failed', error.code);
      setView(current => ({ ...current, saveState: 'Could not change sign-in' }));
    }
  }

  return { ...view, updateApps, toggleSignIn };
}
