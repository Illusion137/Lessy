import { Lessy } from '@lessy/lessy';

export namespace Schedule {
    export const HISTORY_WEEKS = 16;
    export const DAY_START_MINUTES = 6 * 60 + 25;
    export const DAY_END_MINUTES = 22 * 60 + 5;

    const DAY_MS = 86_400_000;
    const ARIZONA_OFFSET_MS = 7 * 60 * 60 * 1000;
    // [month (0-indexed), day], both days inclusive
    const SEMESTERS = [
        { name: 'spring', start: [0, 11], end: [4, 7] },
        { name: 'fall', start: [7, 25], end: [11, 10] }
    ] as const;

    export interface Semester {
        id: string;
        start: Date;
        end: Date; // exclusive: midnight after the last day
    };

    export interface Range {
        from: Date;
        to: Date;
    };

    function arizona_midnight(year: number, month: number, day: number) {
        return new Date(Date.UTC(year, month, day) + ARIZONA_OFFSET_MS);
    }

    function arizona_year(date: Date) {
        return new Date(date.getTime() - ARIZONA_OFFSET_MS).getUTCFullYear();
    }

    function semesters_of_year(year: number): Semester[] {
        return SEMESTERS.map(({ name, start, end }) => ({
            id: `${year}-${name}`,
            start: arizona_midnight(year, start[0], start[1]),
            end: arizona_midnight(year, end[0], end[1] + 1)
        }));
    }

    export function semester_of(date: Date): Semester | undefined {
        return semesters_of_year(arizona_year(date)).find(semester => date >= semester.start && date < semester.end);
    }

    export function in_hours(date: Date) {
        const { minutes } = Lessy.arizona_time(date);
        return minutes >= DAY_START_MINUTES && minutes <= DAY_END_MINUTES;
    }

    export function is_active(date: Date) {
        return in_hours(date) && semester_of(date) !== undefined;
    }

    // Walks back through semesters (skipping breaks) until HISTORY_WEEKS of in-session time is covered.
    export function history_ranges(now: Date): Range[] {
        let remaining_ms = HISTORY_WEEKS * 7 * DAY_MS;
        const ranges: Range[] = [];
        const year = arizona_year(now);
        for (let y = year; y >= year - 1 && remaining_ms > 0; y--) {
            for (const semester of semesters_of_year(y).reverse()) {
                if (semester.start >= now || remaining_ms <= 0) continue;
                const to = new Date(Math.min(semester.end.getTime(), now.getTime()));
                const from = new Date(Math.max(semester.start.getTime(), to.getTime() - remaining_ms));
                ranges.push({ from, to });
                remaining_ms -= to.getTime() - from.getTime();
            }
        }
        return ranges.reverse();
    }
}
