'use strict';

// The page polls /timeline and does everything else locally: bus positions between the 20s frames
// are interpolated, and stop ETAs are shifted by the look-ahead, so dragging the slider never sends
// a request. Polls are revalidated with the ETag, so they cost a 304 until the server has new data.

const POLL_MS = 2_000;
const CORRECTION_MS = 2_000;
const SOURCE_LABEL = { busgenius: 'BusGenius', mountain_line: 'Mountain Line' };
const FALLBACK_COLOR = { busgenius: '#1d6fd8', mountain_line: '#860000' };
// Stops of the other service this close share a curb (e.g. Gabaldon / Knoles SB), so they open as one stop.
const SHARED_STOP_M = 40;
const ARROW_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 17-7-4-7 4z"/></svg>';

const state = {
    routes: new Map(),          // "source:id" -> route
    source_colors: {},
    timeline: null,
    frames: [],                 // Map("source:id" -> frame bus) per frame
    live_buses: new Map(),      // "source:id" -> live bus
    stops: new Map(),           // "source:id" -> predicted stop
    stop_groups: new Map(),     // "source:id" -> [that stop, then other services' stops sharing its curb]
    received_age_s: 0,          // how old the data was (server clock) when it arrived
    received_at: 0,             // performance.now() at arrival
    slider_s: 0,
    selected: null,             // { type: 'stop' | 'bus', key }
    correction: null,           // { offsets: Map(key -> drawn minus target), start }, faded out over CORRECTION_MS
    displayed: new Map(),       // key -> last drawn pos
    error: false,
    sheet_signature: ''
};

const el = {
    status: document.getElementById('status'),
    sheet: document.getElementById('sheet'),
    sheet_body: document.getElementById('sheet-body'),
    sheet_close: document.getElementById('sheet-close'),
    slider: document.getElementById('slider'),
    readout: document.getElementById('readout'),
    now_button: document.getElementById('now-button')
};

// ---------- helpers ----------

const key_of = item => `${item.source}:${item.id}`;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = t => 1 - Math.pow(1 - t, 3);

function lerp_angle(a, b, t) {
    const delta = ((b - a + 540) % 360) - 180;
    return a + delta * t;
}

function escape_html(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function route_of(source, route_id) {
    return route_id !== undefined ? state.routes.get(`${source}:${route_id}`) : undefined;
}

function route_name(source, route_id) {
    const route = route_of(source, route_id);
    if (route?.name) return route.name.trim();
    return route_id !== undefined ? `Route ${route_id}` : SOURCE_LABEL[source];
}

// A route the bus can be placed on by distance along it (Mountain Line reports that distance).
function path_route(key) {
    const live = state.live_buses.get(key);
    const route = live && route_of(live.source, live.route_id);
    return route?.cumulative_m?.length === route?.path.length && route.path.length > 1 ? route : undefined;
}

// Signed metres from a to b along the route, the short way round on a loop.
function path_delta(route, a, b) {
    const delta = b - a;
    if (!route.loop) return delta;
    return ((delta + route.length_m * 1.5) % route.length_m) - route.length_m / 2;
}

function point_on_route(route, distance) {
    const { path, cumulative_m: cumulative, length_m: length } = route;
    const d = route.loop ? ((distance % length) + length) % length : clamp(distance, 0, length);
    let lo = 0, hi = cumulative.length - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cumulative[mid] <= d) lo = mid; else hi = mid;
    }
    const span = cumulative[hi] - cumulative[lo];
    const t = span > 0 ? (d - cumulative[lo]) / span : 0;
    const a = path[lo], b = path[hi];
    const heading = Math.atan2((b.lon - a.lon) * Math.cos(a.lat * Math.PI / 180), b.lat - a.lat) * 180 / Math.PI;
    return { lat: lerp(a.lat, b.lat, t), lon: lerp(a.lon, b.lon, t), heading_deg: (heading + 360) % 360, path_distance_m: d };
}

function color_for(source, route_id) {
    return route_of(source, route_id)?.color || state.source_colors[source] || FALLBACK_COLOR[source];
}

function load_level(ratio) {
    if (ratio < 0.4) return { color: 'var(--load-low)', label: 'Plenty of room' };
    if (ratio < 0.75) return { color: 'var(--load-mid)', label: 'Filling up' };
    return { color: 'var(--load-high)', label: 'Crowded' };
}

function format_offset(seconds) {
    const s = Math.round(seconds);
    return `+${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function format_clock(date) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function format_eta(minutes) {
    if (minutes < 0.75) return { text: 'Due', due: true };
    return { text: `${Math.round(minutes)} min`, due: false };
}

// Seconds after the timeline's base (its live fetch) that the view represents.
function data_age_s() {
    return state.received_age_s + (performance.now() - state.received_at) / 1000;
}
function view_offset_s() {
    if (state.timeline === null) return 0;
    return clamp(state.slider_s + data_age_s(), 0, state.timeline.horizon_s);
}

// ---------- map ----------

const map = L.map('map', { zoomControl: false, attributionControl: false }).setView([35.185, -111.655], 15);
L.control.zoom({ position: 'bottomright' }).addTo(map);
L.control.attribution({ position: 'topright', prefix: false }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    className: 'base-tiles',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);

const route_layer = L.layerGroup().addTo(map);
const stop_layer = L.layerGroup().addTo(map);
const stop_markers = new Map();
const bus_markers = new Map();

map.on('click', () => select(null));

function draw_routes(routes) {
    route_layer.clearLayers();
    const bounds = L.latLngBounds([]);
    for (const route of routes) {
        state.routes.set(key_of(route), route);
        const color = route.color || FALLBACK_COLOR[route.source];
        state.source_colors[route.source] ??= color;
        const latlngs = route.path.map(p => [p.lat, p.lon]);
        L.polyline(latlngs, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }).addTo(route_layer);
        L.polyline(latlngs, { color, weight: 4, opacity: 0.85, interactive: false }).addTo(route_layer);
        latlngs.forEach(ll => bounds.extend(ll));
    }
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24] });
}

function group_stops() {
    state.stop_groups = new Map();
    for (const [key, stop] of state.stops) {
        const here = L.latLng(stop.lat, stop.lon);
        const shared = [...state.stops.values()].filter(other => other.source !== stop.source && here.distanceTo([other.lat, other.lon]) <= SHARED_STOP_M);
        state.stop_groups.set(key, [stop, ...shared]);
    }
}

function stop_group(key) {
    return state.stop_groups.get(key) ?? [state.stops.get(key)].filter(Boolean);
}

function draw_stops() {
    for (const [key, stop] of state.stops) {
        let marker = stop_markers.get(key);
        if (marker === undefined) {
            marker = L.circleMarker([stop.lat, stop.lon], { radius: 5, weight: 2.5, fillColor: '#fff', fillOpacity: 1, bubblingMouseEvents: false })
                .on('click', () => select({ type: 'stop', key }))
                .bindTooltip('', { direction: 'top', offset: [0, -6] })
                .addTo(stop_layer);
            stop_markers.set(key, marker);
        }
        marker.setTooltipContent(stop_group(key).map(member => escape_html(member.name)).join('<br>'));
        style_stop(key);
    }
    for (const [key, marker] of stop_markers) {
        if (!state.stops.has(key)) { marker.remove(); stop_markers.delete(key); }
    }
}

function style_stop(key) {
    const stop = state.stops.get(key);
    const marker = stop_markers.get(key);
    if (!stop || !marker) return;
    const selected = state.selected?.type === 'stop' && stop_group(state.selected.key).some(member => key_of(member) === key);
    const color = color_for(stop.source, stop.route_id);
    marker.setStyle({ color, radius: selected ? 8 : 5, fillColor: selected ? color : '#fff' });
    if (selected) marker.bringToFront();
}

function bus_marker(key, bus) {
    let marker = bus_markers.get(key);
    if (marker !== undefined) return marker;
    const live = state.live_buses.get(key);
    const icon = L.divIcon({
        className: 'bus-icon',
        iconSize: [26, 26],
        iconAnchor: [13, 13],
        html: `<div class="bus" style="--c:${color_for(bus.source, live?.route_id)}"><div class="bus-arrow">${ARROW_SVG}</div><span class="bus-label">${escape_html(bus.id)}</span></div>`
    });
    marker = L.marker([bus.lat, bus.lon], { icon, keyboard: true, title: `Bus ${bus.id}`, zIndexOffset: 1000 })
        .on('click', e => { L.DomEvent.stopPropagation(e); select({ type: 'bus', key }); })
        .addTo(map);
    bus_markers.set(key, marker);
    return marker;
}

// Interpolated position of every bus at the given offset.
function positions_at(offset_s) {
    const positions = new Map();
    const { frames } = state;
    if (frames.length === 0) return positions;
    const step = state.timeline.step_s;
    const i = clamp(Math.floor(offset_s / step), 0, frames.length - 1);
    const j = Math.min(i + 1, frames.length - 1);
    const t = j === i ? 0 : (offset_s - i * step) / step;
    for (const key of new Set([...frames[i].keys(), ...frames[j].keys()])) {
        const a = frames[i].get(key);
        const b = frames[j].get(key);
        const route = path_route(key);
        if (a && b && route && a.path_distance_m != null && b.path_distance_m != null) {
            // Between frames, slide along the route rather than cutting across corners.
            const along = point_on_route(route, a.path_distance_m + path_delta(route, a.path_distance_m, b.path_distance_m) * t);
            positions.set(key, { ...a, ...along, passenger_count: lerp(a.passenger_count, b.passenger_count, t) });
        } else if (a && b) {
            positions.set(key, {
                ...a,
                lat: lerp(a.lat, b.lat, t),
                lon: lerp(a.lon, b.lon, t),
                heading_deg: lerp_angle(a.heading_deg, b.heading_deg, t),
                passenger_count: lerp(a.passenger_count, b.passenger_count, t)
            });
        } else if (a && t < 0.5) positions.set(key, a);   // bus ends its trip before the next frame
        else if (b && t >= 0.5) positions.set(key, b);    // bus starts between frames
    }
    return positions;
}

function draw_buses() {
    const targets = positions_at(view_offset_s());
    const correction = state.correction;
    const remaining = correction ? 1 - ease(clamp((performance.now() - correction.start) / CORRECTION_MS, 0, 1)) : 0;
    if (correction && remaining <= 0) state.correction = null;

    const drawn = new Map();
    for (const [key, target] of targets) {
        // Fade the old drawn-vs-new gap out while the bus keeps following its new path.
        const offset = remaining > 0 ? correction.offsets.get(key) : undefined;
        const route = path_route(key);
        let pos = target;
        if (offset?.path !== undefined && route) pos = { ...target, ...point_on_route(route, target.path_distance_m + offset.path * remaining) };
        else if (offset) pos = { ...target, lat: target.lat + offset.lat * remaining, lon: target.lon + offset.lon * remaining, heading_deg: target.heading_deg + offset.heading * remaining };
        const marker = bus_marker(key, pos);
        marker.setLatLng([pos.lat, pos.lon]);
        const element = marker.getElement();
        if (element) {
            const body = element.firstElementChild;
            body.classList.toggle('selected', state.selected?.type === 'bus' && state.selected.key === key);
            body.firstElementChild.style.transform = `rotate(${pos.heading_deg}deg)`;
        }
        drawn.set(key, pos);
    }
    for (const [key, marker] of bus_markers) {
        if (!drawn.has(key)) { marker.remove(); bus_markers.delete(key); }
    }
    state.displayed = drawn;
}

// ---------- sheet ----------

function select(selection) {
    state.selected = selection;
    stop_markers.forEach((_, key) => style_stop(key));
    state.sheet_signature = '';
    render_sheet();
}

function arrivals_at(stop, offset_s) {
    return stop.upcoming
        .map(arrival => ({ ...arrival, eta: arrival.minutes - offset_s / 60 }))
        .filter(arrival => arrival.eta >= -0.1);
}

function dot(color) {
    return `<span class="dot" style="--c:${color}"></span>`;
}

function aboard_html(passengers, capacity) {
    const level = load_level(capacity > 0 ? passengers / capacity : 0);
    const crowded = capacity > 0 && passengers / capacity >= 0.75;
    return `${Math.round(passengers)}/${capacity} aboard${crowded ? ` · <span class="crowded">${escape_html(level.label)}</span>` : ''}`;
}

// One panel for a stop and any other service's stops at the same curb: every bus coming, soonest first.
function stop_view(group, offset_s) {
    const [stop] = group;
    const arrivals = group.flatMap(member => arrivals_at(member, offset_s)).sort((a, b) => a.eta - b.eta);
    const nexts = group.map(member => {
        const shifted = member.minutes_until_bus !== null ? member.minutes_until_bus - offset_s / 60 : null;
        return shifted !== null && shifted >= 0 ? shifted : arrivals_at(member, offset_s)[0]?.eta ?? null;
    }).filter(next => next !== null);
    const next = nexts.length > 0 ? Math.min(...nexts) : null;
    const waiting = Math.round(group.reduce((sum, member) => sum + (member.predicted_waiting ?? 0), 0));
    const at = new Date(Date.now() + state.slider_s * 1000);
    const services = group.map(member => {
        const detail = member === stop ? (member.route_id ? route_name(member.source, member.route_id) : '') : member.name !== stop.name ? member.name : '';
        return `<span class="service">${dot(color_for(member.source, member.route_id))}<span>${escape_html(SOURCE_LABEL[member.source])}${detail ? ` <span class="muted">· ${escape_html(detail)}</span>` : ''}</span></span>`;
    }).join('');

    const rows = arrivals.slice(0, 8).map(arrival => {
        const eta = format_eta(arrival.eta);
        const arrive_clock = format_clock(new Date(at.getTime() + Math.max(0, arrival.eta) * 60_000));
        return `<li><button class="row" data-bus="${escape_html(`${arrival.source}:${arrival.bus_id}`)}">
            ${dot(color_for(arrival.source, arrival.route_id))}
            <span class="row-main">
                <span class="row-title">${escape_html(route_name(arrival.source, arrival.route_id))}</span>
                <span class="row-sub">Bus ${escape_html(arrival.bus_id)} · ${aboard_html(arrival.passenger_count, arrival.capacity)}</span>
            </span>
            <span class="row-eta"><strong class="${eta.due ? 'due' : ''}">${eta.text}</strong><span>${arrive_clock}</span></span>
        </button></li>`;
    }).join('');

    return `
        <h2 class="title">${escape_html(stop.name)}</h2>
        <p class="subtitle">${services}</p>
        <div class="summary">
            <span class="summary-value">${next === null ? '—' : format_eta(next).text}</span>
            <span class="summary-label">${next === null ? 'No bus expected soon' : format_eta(next).due ? 'next bus is arriving' : 'until the next bus'}${waiting >= 1 ? ` · about ${waiting} ${waiting === 1 ? 'person' : 'people'} usually waiting` : ''}</span>
        </div>
        <h3 class="section-title">Arriving</h3>
        ${rows ? `<ul class="list">${rows}</ul>` : '<p class="empty">No buses expected in the next 20 minutes.</p>'}
        ${state.slider_s > 0 ? `<p class="note">Predicted for ${format_clock(at)}, ${format_offset(state.slider_s)} from now.</p>` : ''}`;
}

function bus_view(key, offset_s) {
    const pos = state.displayed.get(key);
    const live = state.live_buses.get(key);
    if (!pos && !live) return '<p class="empty">This bus is no longer on the map.</p>';
    const bus = { ...live, ...pos };
    const capacity = live?.capacity ?? 0;
    const passengers = bus.passenger_count ?? 0;
    const ratio = capacity > 0 ? clamp(passengers / capacity, 0, 1) : 0;
    const level = load_level(ratio);

    const next_stops = [];
    for (const stop of state.stops.values()) {
        for (const arrival of arrivals_at(stop, offset_s)) {
            if (`${arrival.source}:${arrival.bus_id}` === key) next_stops.push({ stop, eta: arrival.eta });
        }
    }
    next_stops.sort((a, b) => a.eta - b.eta);
    const rows = next_stops.slice(0, 6).map(({ stop, eta }) => {
        const formatted = format_eta(eta);
        return `<li><button class="row row-plain" data-stop="${escape_html(key_of(stop))}">
            <span class="row-main"><span class="row-title">${escape_html(stop.name)}</span></span>
            <span class="row-eta"><strong class="${formatted.due ? 'due' : ''}">${formatted.text}</strong></span>
        </button></li>`;
    }).join('');

    const updated = live?.last_updated ? Math.max(0, Math.round((Date.now() - new Date(live.last_updated).getTime()) / 1000)) : null;
    const when = !pos ? 'Not expected on the road at this time.' : state.slider_s > 0 ? `Predicted position, ${format_offset(state.slider_s)} from now.` : updated !== null ? `Live position, reported ${updated}s ago.` : 'Live position.';

    return `
        <h2 class="title">Bus ${escape_html(bus.id)}</h2>
        <p class="subtitle"><span class="service">${dot(color_for(bus.source, live?.route_id))}<span>${escape_html(SOURCE_LABEL[bus.source])} <span class="muted">· ${escape_html(route_name(bus.source, live?.route_id))}</span></span></span></p>
        <dl class="facts">
            <div><dt>Passengers</dt><dd>${Math.round(passengers)}<small> / ${capacity}</small></dd></div>
            <div><dt>Speed</dt><dd>${live?.speed_mph !== undefined ? `${Math.round(live.speed_mph)}<small> mph</small>` : '—'}</dd></div>
            <div><dt>Load</dt><dd class="load-text" style="--load:${level.color}">${escape_html(level.label)}</dd></div>
        </dl>
        <div class="meter" role="img" aria-label="${Math.round(ratio * 100)}% full"><i style="width:${Math.round(ratio * 100)}%;--load:${level.color}"></i></div>
        <h3 class="section-title">Next stops</h3>
        ${rows ? `<ul class="list">${rows}</ul>` : '<p class="empty">No upcoming stops predicted.</p>'}
        <p class="note">${escape_html(when)}</p>`;
}

function render_sheet() {
    const selection = state.selected;
    if (selection === null || state.timeline === null) {
        el.sheet.hidden = true;
        state.sheet_signature = '';
        return;
    }
    const offset_s = view_offset_s();
    let html;
    if (selection.type === 'stop') {
        const stop = state.stops.get(selection.key);
        if (!stop) return select(null);
        html = stop_view(stop_group(selection.key), offset_s);
    } else {
        html = bus_view(selection.key, offset_s);
    }
    el.sheet.hidden = false;
    // Only touch the DOM when the visible text changes, so taps and scrolling aren't interrupted.
    if (html !== state.sheet_signature) {
        el.sheet_body.innerHTML = html;
        state.sheet_signature = html;
    }
}

el.sheet_body.addEventListener('click', event => {
    const row = event.target.closest('[data-bus], [data-stop]');
    if (!row) return;
    const selection = row.dataset.bus ? { type: 'bus', key: row.dataset.bus } : { type: 'stop', key: row.dataset.stop };
    select(selection);
    const target = selection.type === 'bus' ? state.displayed.get(selection.key) : state.stops.get(selection.key);
    if (target) map.panTo([target.lat, target.lon], { animate: true });
});
el.sheet_close.addEventListener('click', () => select(null));
document.addEventListener('keydown', event => { if (event.key === 'Escape') select(null); });

// ---------- time control ----------

// Call after the data or slider changed: whatever gap opens between what's drawn and the new
// targets is faded out instead of snapping.
function start_correction() {
    const targets = positions_at(view_offset_s());
    const offsets = new Map();
    for (const [key, shown] of state.displayed) {
        const target = targets.get(key);
        if (!target) continue;
        const route = path_route(key);
        // Route-bound buses close the gap along the route, so they never leave it.
        if (route && shown.path_distance_m != null && target.path_distance_m != null) offsets.set(key, { path: path_delta(route, target.path_distance_m, shown.path_distance_m) });
        else offsets.set(key, { lat: shown.lat - target.lat, lon: shown.lon - target.lon, heading: ((shown.heading_deg - target.heading_deg + 540) % 360) - 180 });
    }
    state.correction = { offsets, start: performance.now() };
}

function set_slider(seconds, { smooth = false } = {}) {
    state.slider_s = seconds;
    el.slider.value = String(seconds);
    el.slider.style.setProperty('--fill', `${(seconds / Number(el.slider.max)) * 100}%`);
    el.now_button.setAttribute('aria-pressed', String(seconds === 0));
    if (smooth) start_correction();
}

el.slider.addEventListener('input', () => set_slider(Number(el.slider.value)));
el.now_button.addEventListener('click', () => set_slider(0, { smooth: true }));

function render_readout() {
    if (state.slider_s === 0) {
        el.readout.innerHTML = '<strong>Live</strong>';
    } else {
        el.readout.innerHTML = `<strong>${format_offset(state.slider_s)}</strong> · ${format_clock(new Date(Date.now() + state.slider_s * 1000))}`;
    }
}

function render_status() {
    let mode;
    let text;
    if (state.error) {
        mode = 'error';
        text = 'Connection lost · retrying';
    } else if (state.timeline === null) {
        mode = 'offline';
        text = 'Loading…';
    } else if (state.live_buses.size === 0) {
        mode = 'offline';
        text = state.timeline.collecting ? 'No buses on the road right now' : 'Not running · tracked 6:25 AM–10:05 PM in session';
    } else if (state.slider_s > 0) {
        mode = 'predicted';
        text = `Predicted · ${format_offset(state.slider_s)}`;
    } else {
        mode = 'live';
        text = `Live · ${state.live_buses.size} buses · updated ${Math.round(data_age_s())}s ago`;
    }
    el.status.dataset.mode = mode;
    el.status.lastElementChild.textContent = text;
}

// ---------- data ----------

function apply_timeline(timeline, server_time) {
    const fresh = state.timeline === null;
    state.timeline = timeline;
    state.received_age_s = Math.max(0, (server_time - new Date(timeline.generated_at)) / 1000);
    state.received_at = performance.now();
    state.frames = timeline.frames.map(frame => new Map(frame.buses.map(bus => [key_of(bus), bus])));
    state.live_buses = new Map(timeline.buses.map(bus => [key_of(bus), bus]));
    state.stops = new Map(timeline.stops.map(stop => [key_of(stop), stop]));
    group_stops();
    el.slider.max = String(timeline.horizon_s);
    draw_stops();
    if (!fresh) start_correction();
    state.sheet_signature = '';
}

// 'no-cache' revalidates with If-None-Match, so unchanged data comes back as an empty 304.
async function fetch_json(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`${url} → ${response.status}`);
    return { body: await response.json(), headers: response.headers };
}

async function poll() {
    if (document.hidden) return;
    try {
        const { body: timeline, headers } = await fetch_json('timeline');
        if (state.timeline === null || timeline.generated_at !== state.timeline.generated_at) {
            apply_timeline(timeline, new Date(headers.get('X-Server-Time') ?? Date.now()));
        }
        state.error = false;
    } catch (error) {
        console.error(error);
        state.error = true;
    }
}

async function load_routes() {
    try {
        const { routes } = (await fetch_json('routes')).body;
        draw_routes(routes);
    } catch (error) {
        console.error(error);
    }
}

// ---------- loop ----------

let last_text_update = 0;
function frame(now) {
    if (state.timeline !== null) draw_buses();
    // Text changes at most once a second; markers move every frame.
    if (now - last_text_update > 250) {
        last_text_update = now;
        render_status();
        render_readout();
        render_sheet();
    }
    requestAnimationFrame(frame);
}

async function start() {
    set_slider(0);
    await load_routes();
    await poll();
    setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    requestAnimationFrame(frame);
}

start();
