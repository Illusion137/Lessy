// Replays stored snapshots through the analyzer exactly as the live feed would, predicting every bus a few
// minutes ahead and scoring against where it actually was then. Error is measured along the route when possible.
// Usage: yarn backtest [days=7] [every_n_snapshots=6]
import { Analyzer } from '@lessy/analyzer';
import { Lessy } from '@lessy/lessy';
import { RoutePath } from '@lessy/route_path';
import { distance_m } from '@common/utils/geo_util';
import { DrizzleSnapshotStore } from './snapshot_store';

const HORIZONS_MIN = [0.5, 1, 2, 3, 5, 8, 12];
const MATCH_TOLERANCE_MS = 6_000;
const DAY_MS = 86_400_000;

interface Pending {
    target: number;
    horizon: number;
    predicted: Lessy.Bus;
};

function along_route_error(network: Lessy.Network, predicted: Lessy.Bus, actual: Lessy.Bus) {
    const route = RoutePath.find_route(network.routes, actual);
    const predicted_m = route && RoutePath.position(predicted, route);
    const actual_m = route && RoutePath.position(actual, route);
    if (route === undefined || predicted_m === undefined || actual_m === undefined) return { error: distance_m(predicted, actual), signed: undefined };
    let signed = predicted_m - actual_m;
    if (route.loop) signed = ((signed + route.length_m * 1.5) % route.length_m) - route.length_m / 2;
    return { error: Math.abs(signed), signed };
}

function quantile(values: number[], q: number) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(q * (sorted.length - 1))];
}

async function main() {
    const days = Number(process.argv[2] ?? 7);
    const every = Number(process.argv[3] ?? 6);
    const store = new DrizzleSnapshotStore();
    const latest = store.latest_timestamp();
    if (latest === undefined) throw new Error('No snapshots stored');

    let weekday = latest;
    while (!Lessy.source_active('busgenius', weekday)) weekday = new Date(weekday.getTime() + DAY_MS);
    const network = await Lessy.network(weekday);
    const builder = new Analyzer.ModelBuilder(network);

    const pending = new Map<string, Pending[]>();
    const errors = new Map<string, number[]>();
    const signed = new Map<string, number[]>();
    const load_errors = new Map<string, number[]>();
    let count = 0;
    let previous_time = 0;
    for (const snapshot of store.each([{ from: new Date(latest.getTime() - days * DAY_MS), to: new Date(latest.getTime() + 1) }])) {
        const time = snapshot.timestamp.getTime();
        if (time <= previous_time) continue;
        previous_time = time;
        builder.add(snapshot);

        for (const bus of snapshot.buses) {
            const bus_key = Lessy.key(bus);
            const waiting = pending.get(bus_key);
            if (waiting === undefined) continue;
            const remaining: Pending[] = [];
            for (const prediction of waiting) {
                if (prediction.target > time + MATCH_TOLERANCE_MS) remaining.push(prediction);
                else if (prediction.target >= time - MATCH_TOLERANCE_MS) {
                    const result = along_route_error(network, prediction.predicted, bus);
                    const key = `${bus.source.padEnd(13)} ${prediction.horizon.toFixed(1).padStart(4)}m`;
                    errors.set(key, [...errors.get(key) ?? [], result.error]);
                    if (result.signed !== undefined) signed.set(key, [...signed.get(key) ?? [], result.signed]);
                    load_errors.set(key, [...load_errors.get(key) ?? [], Math.abs(prediction.predicted.passenger_count - bus.passenger_count)]);
                }
            }
            pending.set(bus_key, remaining);
        }

        if (count++ % every !== 0) continue;
        const live = snapshot.buses.filter(bus => time - bus.last_updated.getTime() <= Analyzer.STALE_REPORT_MINUTES * 60_000);
        const context: Analyzer.Context = { model: builder.model(), network, live: { buses: live, forecast_minutes: {} }, now: snapshot.timestamp };
        for (const horizon of HORIZONS_MIN) {
            const target = time + horizon * 60_000;
            for (const predicted of Analyzer.predict_buses_with(context, new Date(target))) {
                const bus_key = Lessy.key(predicted);
                pending.set(bus_key, [...pending.get(bus_key) ?? [], { target, horizon, predicted }]);
            }
        }
    }

    console.log(`${count} snapshots over ${days} days. Error in metres (bias: + means predicted ahead of the bus); load error in riders`);
    for (const key of [...errors.keys()].sort()) {
        const values = errors.get(key)!;
        const biases = signed.get(key) ?? [];
        const bias = biases.reduce((sum, value) => sum + value, 0) / Math.max(1, biases.length);
        const loads = load_errors.get(key)!;
        console.log(`${key}  n ${String(values.length).padStart(6)}  median ${quantile(values, 0.5).toFixed(0).padStart(5)}  p80 ${quantile(values, 0.8).toFixed(0).padStart(5)}  bias ${bias.toFixed(0).padStart(5)}  |  load mean ${(loads.reduce((sum, value) => sum + value, 0) / loads.length).toFixed(1).padStart(5)}  p80 ${quantile(loads, 0.8).toFixed(1).padStart(5)}`);
    }
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
