import cron from 'node-cron';
import { Lessy } from '@lessy/lessy';
import { Schedule } from './schedule';
import type { DrizzleSnapshotStore } from './snapshot_store';
import type { Predictor } from './predictor';

export namespace LiveFeed {
    export const TIMEZONE = 'America/Phoenix';

    let latest: { buses: Lessy.Bus[]; updated_at: Date } | undefined;
    let prepared_semester: string | undefined;

    export function buses() {
        return { active: latest !== undefined, updated_at: latest?.updated_at ?? null, buses: latest?.buses ?? [] };
    }

    // Clears the database the first time we run inside a semester that started after the newest snapshot.
    // Returns true when it cleared anything.
    export function prepare_semester(store: DrizzleSnapshotStore, now: Date) {
        const semester = Schedule.semester_of(now);
        if (semester === undefined || semester.id === prepared_semester) return false;
        prepared_semester = semester.id;
        const latest_timestamp = store.latest_timestamp();
        if (latest_timestamp === undefined || latest_timestamp >= semester.start) return false;
        store.clear();
        console.log(`[live_feed] cleared snapshots for new semester ${semester.id}`);
        return true;
    }

    async function tick(store: DrizzleSnapshotStore, predictor: Predictor) {
        const now = new Date();
        if (!Schedule.is_active(now)) {
            latest = undefined;
            return;
        }
        if (prepare_semester(store, now)) await predictor.rebuild(now);

        const live = await Lessy.live(now);
        latest = { buses: live.buses, updated_at: now };
        const snapshot = { timestamp: now, buses: live.buses };
        const appended = await store.append(snapshot);
        if ('error' in appended) console.error('[live_feed]', appended.error.message);
        predictor.add(snapshot, live);
    }

    export function start(store: DrizzleSnapshotStore, predictor: Predictor) {
        cron.schedule('*/10 * * * * *', async () => {
            try {
                await tick(store, predictor);
            } catch (error) {
                console.error('[live_feed]', error);
            }
        }, { timezone: TIMEZONE, noOverlap: true });
        // Rebuild overnight so the history window slides and the route network refreshes.
        cron.schedule('0 3 * * *', () => predictor.rebuild().catch(error => console.error('[predictor]', error)), { timezone: TIMEZONE, noOverlap: true });
    }
}
