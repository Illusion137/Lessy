import { Lessy } from '@lessy/lessy';
import { Analyzer } from '@lessy/analyzer';
import { Schedule } from './schedule';
import type { DrizzleSnapshotStore } from './snapshot_store';

const NETWORK_TTL_MS = 60 * 60 * 1000;
const LIVE_FRESH_MS = 30_000;
const DAY_MS = 86_400_000;

export const TIMELINE_STEP_S = 20;
export const TIMELINE_HORIZON_S = Analyzer.NEAR_TERM_MINUTES * 60;

export interface TimelineFrame {
    offset_s: number;
    buses: Pick<Lessy.Bus, 'id' | 'source' | 'lat' | 'lon' | 'heading_deg' | 'passenger_count' | 'path_distance_m'>[];
};

export interface Timeline {
    generated_at: Date;
    step_s: number;
    horizon_s: number;
    buses: Lessy.Bus[];
    frames: TimelineFrame[];
    stops: Analyzer.PredictedStop[];
};

// Keeps the analyzer model in memory: built once from history, then fed every new snapshot.
export class Predictor {
    private builder: Analyzer.ModelBuilder | undefined;
    private readonly networks = new Map<boolean, { network: Lessy.Network; fetched_at: number }>();
    private latest: { live: Lessy.Live; timestamp: Date } | undefined;
    private timeline_cache: { key: number; timeline: Promise<Timeline> } | undefined;

    constructor(private readonly store: DrizzleSnapshotStore) {}

    // Lessy.network only depends on the timestamp through whether BusGenius runs (weekdays), so cache one per case.
    async network(timestamp: Date): Promise<Lessy.Network> {
        const busgenius_active = Lessy.source_active('busgenius', timestamp);
        const cached = this.networks.get(busgenius_active);
        if (cached !== undefined && Date.now() - cached.fetched_at < NETWORK_TTL_MS) return cached.network;
        const network = await Lessy.network(timestamp);
        this.networks.set(busgenius_active, { network, fetched_at: Date.now() });
        return network;
    }

    // The model is built against every source's stops and routes, so use a weekday network.
    private async full_network(now: Date) {
        let weekday = now;
        while (!Lessy.source_active('busgenius', weekday)) weekday = new Date(weekday.getTime() + DAY_MS);
        return await this.network(weekday);
    }

    async rebuild(now = new Date()) {
        const started = Date.now();
        const builder = new Analyzer.ModelBuilder(await this.full_network(now));
        let count = 0;
        for (const snapshot of this.store.each(Schedule.history_ranges(now))) {
            builder.add(snapshot);
            count++;
        }
        this.builder = builder;
        console.log(`[predictor] model built from ${count} snapshots in ${Date.now() - started}ms`);
    }

    add(snapshot: Analyzer.Snapshot, live: Lessy.Live) {
        this.builder?.add(snapshot);
        this.latest = { live, timestamp: snapshot.timestamp };
    }

    // The live feed's latest fetch when fresh, otherwise a direct fetch (e.g. outside collection hours).
    private async live(now: Date) {
        if (this.latest !== undefined && now.getTime() - this.latest.timestamp.getTime() <= LIVE_FRESH_MS) return this.latest;
        this.latest = { live: await Lessy.live(now), timestamp: now };
        return this.latest;
    }

    private async context(timestamp: Date, now: Date, live: Lessy.Live): Promise<Analyzer.Context> {
        if (this.builder === undefined) await this.rebuild();
        return { model: this.builder!.model(), network: await this.network(timestamp), live, now };
    }

    async predict(timestamp: Date) {
        const now = new Date();
        const context = await this.context(timestamp, now, (await this.live(now)).live);
        return {
            buses: Analyzer.predict_buses_with(context, timestamp),
            stops: Analyzer.predict_stops_with(context, timestamp)
        };
    }

    // Bus positions every TIMELINE_STEP_S over the near-term window, measured from the latest live fetch.
    // Shared by every client until the next live fetch.
    async timeline(): Promise<Timeline> {
        const { live, timestamp } = await this.live(new Date());
        if (this.timeline_cache?.key === timestamp.getTime()) return await this.timeline_cache.timeline;
        const timeline = this.build_timeline(live, timestamp);
        this.timeline_cache = { key: timestamp.getTime(), timeline };
        timeline.catch(() => this.timeline_cache = undefined);
        return await timeline;
    }

    private async build_timeline(live: Lessy.Live, base: Date): Promise<Timeline> {
        const context = await this.context(base, base, live);
        const frames: TimelineFrame[] = [];
        for (let offset_s = 0; offset_s <= TIMELINE_HORIZON_S; offset_s += TIMELINE_STEP_S) {
            const buses = Analyzer.predict_buses_with(context, new Date(base.getTime() + offset_s * 1000));
            frames.push({
                offset_s,
                buses: buses.map(({ id, source, lat, lon, heading_deg, passenger_count, path_distance_m }) => ({ id, source, lat, lon, heading_deg, passenger_count, path_distance_m }))
            });
        }
        return {
            generated_at: base,
            step_s: TIMELINE_STEP_S,
            horizon_s: TIMELINE_HORIZON_S,
            buses: live.buses,
            frames,
            stops: Analyzer.predict_stops_with(context, base)
        };
    }
}
