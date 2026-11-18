import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { Lessy } from '@lessy/lessy';

// bus_positions.source stores the index into this list; only ever append to it.
export const SOURCES = ['busgenius', 'mountain_line'] as const satisfies readonly Lessy.Source[];

export const snapshots = sqliteTable('snapshots', {
    id: integer().primaryKey({ autoIncrement: true }),
    timestamp: integer({ mode: 'timestamp_ms' }).notNull()
}, table => [
    index('snapshots_timestamp_idx').on(table.timestamp)
]);

// The migration creates this table WITHOUT ROWID (drizzle can't express it), so the primary key is the storage order.
export const bus_positions = sqliteTable('bus_positions', {
    snapshot_id: integer().notNull().references(() => snapshots.id, { onDelete: 'cascade' }),
    source: integer().notNull(),
    bus_id: text().notNull(),
    lat: real().notNull(),
    lon: real().notNull(),
    passenger_count: real().notNull(),
    capacity: integer().notNull(),
    last_updated: integer({ mode: 'timestamp_ms' }).notNull(),
    heading_deg: real().notNull(),
    speed_mph: real(),
    route_id: text(),
    path_distance_m: real()
}, table => [
    primaryKey({ columns: [table.snapshot_id, table.source, table.bus_id] })
]);
