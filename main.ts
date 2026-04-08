import cron from "node-cron";
import { BusGenius } from "./lib/bus_genius";
import { DateTime } from "luxon";
import * as fs from "fs";
import * as path from "path";

const DATA_DIR = path.join(__dirname, "data");
const TIMEZONE = "America/Phoenix";

function get_mst_now(): DateTime {
    return DateTime.now().setZone(TIMEZONE);
}

function get_daily_file_path(now: DateTime): string {
    const dateStr = now.toFormat("yyyy-MM-dd");
    return path.join(DATA_DIR, `${dateStr}.json`);
}

interface SnapshotEntry {
    timestamp_iso: string;
    timestamp_unix: number;
    local_time: string;
    fetch_duration_ms: number;
    bus_count: number;
    active_routes: number[];
    data: import("./lib/types/BusGeniusRoutes").BusGeniusRoutes;
}

interface DailyLog {
    date: string;
    timezone: string;
    total_snapshots: number;
    snapshots: SnapshotEntry[];
}

function read_daily_log(filePath: string, now: DateTime): DailyLog {
    if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, "utf-8"));
    }
    return {
        date: now.toFormat("yyyy-MM-dd"),
        timezone: TIMEZONE,
        total_snapshots: 0,
        snapshots: [],
    };
}

function is_off_hours(now: DateTime): boolean {
    const hour = now.hour;
    return hour >= 22 || hour < 6;
}

async function fetch_and_append(): Promise<void> {
    const now = get_mst_now();

    if (is_off_hours(now)) {
        console.log(`[${now.toFormat("hh:mm:ss a")}] Off-hours (10PM–6AM) — skipping`);
        return;
    }

    const filePath = get_daily_file_path(now);

    const startMs = Date.now();
    const result = await BusGenius.get_routes();
    const durationMs = Date.now() - startMs;

    if ("error" in result) {
        console.error(`[${now.toISO()}] Fetch failed:`, result.error);
        return;
    }

    const entry: SnapshotEntry = {
        timestamp_iso: now.toISO()!,
        timestamp_unix: now.toMillis(),
        local_time: now.toFormat("hh:mm:ss a"),
        fetch_duration_ms: durationMs,
        bus_count: result.buses.length,
        active_routes: result.active_sorted_route_ids,
        data: result,
    };

    const log = read_daily_log(filePath, now);
    log.snapshots.push(entry);
    log.total_snapshots = log.snapshots.length;

    fs.writeFileSync(filePath, JSON.stringify(log, null, 2));
    console.log(`[${entry.local_time}] Snapshot #${log.total_snapshots} | ${entry.bus_count} buses | ${durationMs}ms`);
}

if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

console.log(`Lessy started — polling every 30s (${TIMEZONE})`);
fetch_and_append();

cron.schedule("*/30 * * * * *", () => {
    fetch_and_append();
});
