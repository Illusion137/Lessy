import { and, asc, desc, gt, gte, lt, lte, or } from 'drizzle-orm';
import type { Analyzer } from '@lessy/analyzer';
import type { Lessy } from '@lessy/lessy';
import type { PromiseResult, ResponseSuccess } from '@common/types';
import { generror_catch } from '@common/utils/error_util';
import { db } from './db/db';
import { bus_positions, snapshots, SOURCES } from './db/schema';
import type { Schedule } from './schedule';

const BATCH_SIZE = 5_000;

function bus_to_row(snapshot_id: number, bus: Lessy.Bus): typeof bus_positions.$inferInsert {
    return {
        snapshot_id,
        source: SOURCES.indexOf(bus.source),
        bus_id: bus.id,
        lat: bus.lat,
        lon: bus.lon,
        passenger_count: bus.passenger_count,
        capacity: bus.capacity,
        last_updated: bus.last_updated,
        heading_deg: bus.heading_deg,
        speed_mph: bus.speed_mph,
        route_id: bus.route_id,
        path_distance_m: bus.path_distance_m
    };
}

// Optional fields come back as null; the analyzer checks them against undefined.
function row_to_bus(row: typeof bus_positions.$inferSelect): Lessy.Bus {
    const bus: Lessy.Bus = {
        id: row.bus_id,
        source: SOURCES[row.source],
        lat: row.lat,
        lon: row.lon,
        passenger_count: row.passenger_count,
        capacity: row.capacity,
        last_updated: row.last_updated,
        heading_deg: row.heading_deg
    };
    if (row.speed_mph !== null) bus.speed_mph = row.speed_mph;
    if (row.route_id !== null) bus.route_id = row.route_id;
    if (row.path_distance_m !== null) bus.path_distance_m = row.path_distance_m;
    return bus;
}

export class DrizzleSnapshotStore implements Analyzer.SnapshotStore {
    async append(snapshot: Analyzer.Snapshot): PromiseResult<ResponseSuccess> {
        try {
            db.transaction(tx => {
                const { id } = tx.insert(snapshots).values({ timestamp: snapshot.timestamp }).returning({ id: snapshots.id }).get();
                if (snapshot.buses.length > 0) tx.insert(bus_positions).values(snapshot.buses.map(bus => bus_to_row(id, bus))).run();
            });
            return { success: true };
        } catch (error) {
            return generror_catch(error, 'Failed to append snapshot', 'MEDIUM');
        }
    }

    async range(from: Date, to: Date): PromiseResult<Analyzer.Snapshot[]> {
        try {
            return [...this.each([{ from, to: new Date(to.getTime() + 1) }])];
        } catch (error) {
            return generror_catch(error, 'Failed to load snapshots', 'MEDIUM');
        }
    }

    // Streams snapshots inside the given ranges in insertion (chronological) order without loading them all at once.
    *each(ranges: Schedule.Range[]): Generator<Analyzer.Snapshot> {
        if (ranges.length === 0) return;
        const in_ranges = or(...ranges.map(({ from, to }) => and(gte(snapshots.timestamp, from), lt(snapshots.timestamp, to))));
        let last_id = 0;
        while (true) {
            const batch = db.select().from(snapshots)
                .where(and(gt(snapshots.id, last_id), in_ranges))
                .orderBy(asc(snapshots.id))
                .limit(BATCH_SIZE)
                .all();
            if (batch.length === 0) return;
            const first_id = batch[0].id;
            last_id = batch[batch.length - 1].id;

            const buses = new Map<number, Lessy.Bus[]>(batch.map(snapshot => [snapshot.id, []]));
            const rows = db.select().from(bus_positions)
                .where(and(gte(bus_positions.snapshot_id, first_id), lte(bus_positions.snapshot_id, last_id)))
                .all();
            // The id span can include snapshots outside the ranges; those have no entry in the map.
            for (const row of rows) buses.get(row.snapshot_id)?.push(row_to_bus(row));

            for (const snapshot of batch) yield { timestamp: snapshot.timestamp, buses: buses.get(snapshot.id)! };
            if (batch.length < BATCH_SIZE) return;
        }
    }

    latest_timestamp(): Date | undefined {
        return db.select({ timestamp: snapshots.timestamp }).from(snapshots).orderBy(desc(snapshots.id)).limit(1).get()?.timestamp;
    }

    clear() {
        db.transaction(tx => {
            tx.delete(bus_positions).run();
            tx.delete(snapshots).run();
        });
    }
};
