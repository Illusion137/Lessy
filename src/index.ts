import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import compression from 'compression';
import { migrate_db } from './db/db';
import { DrizzleSnapshotStore } from './snapshot_store';
import { Predictor } from './predictor';
import { LiveFeed } from './live_feed';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';

function parse_timestamp(value: unknown): Date | undefined {
    if (value === undefined) return new Date();
    if (typeof value !== 'string' || value.length === 0) return undefined;
    const date = /^\d+$/.test(value) ? new Date(Number(value)) : new Date(value);
    return Number.isNaN(date.getTime()) ? undefined : date;
}

async function main() {
    migrate_db();
    const store = new DrizzleSnapshotStore();
    const predictor = new Predictor(store);
    LiveFeed.prepare_semester(store, new Date());
    await predictor.rebuild();

    const app = express();
    app.use(compression());
    app.use(express.static(path.join(__dirname, '..', 'public')));

    app.get('/buses', (_req, res) => {
        res.json(LiveFeed.buses());
    });

    app.get('/stops', async (_req, res) => {
        res.json({ stops: (await predictor.network(new Date())).stops });
    });

    app.get('/routes', async (_req, res) => {
        const { routes } = await predictor.network(new Date());
        res.json({ routes: routes.map(({ id, source, name, color, loop, path, cumulative_m, length_m }) => ({ id, source, name, color, loop, path, cumulative_m, length_m })) });
    });

    app.get('/timeline', async (_req, res) => {
        const timeline = await predictor.timeline();
        // Kept out of the body so the ETag only changes with new data and polling clients get 304s.
        res.set('X-Server-Time', new Date().toISOString());
        res.json({ ...timeline, collecting: LiveFeed.buses().active });
    });

    app.get('/prediction', async (req, res) => {
        const timestamp = parse_timestamp(req.query.timestamp);
        if (timestamp === undefined) {
            res.status(400).json({ error: 'timestamp must be an ISO 8601 date or unix milliseconds' });
            return;
        }
        res.json({ timestamp: timestamp.toISOString(), ...await predictor.predict(timestamp) });
    });

    app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
        console.error(error);
        res.status(500).json({ error: error instanceof Error ? error.message : 'Internal server error' });
    });

    app.listen(PORT, HOST, () => {
        console.log(`Lessy API listening on ${HOST}:${PORT}`);
        LiveFeed.start(store, predictor);
    });
}

main().catch(error => {
    console.error(error);
    process.exit(1);
});
