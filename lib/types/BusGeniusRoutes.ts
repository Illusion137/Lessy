export interface BusGeniusRoutes {
    active_sorted_route_ids: number[]
    sorted_route_ids: number[]
    buses: Bus[]
    arrival_forecasts: ArrivalForecasts
    announcements: any
    local_time: string
}

export interface Bus {
    id: number
    name: string
    abbrev: string
    lat: number
    lng: number
    route_id: number
    smoothed_heading: number
    passenger_count: number
    capacity: number
    at_stop: boolean
}

export interface ArrivalForecasts {
    "39": N39[]
    "40": N40[]
    "41": N41[]
    "42": N42[]
    "43": N43[]
    "49": N49[]
    "50": N50[]
    "53": N53[]
    "54": N54[]
    "55": N55[]
    "164": N164[]
    "165": N165[]
    "166": N166[]
    "167": N167[]
    "168": N168[]
    "169": N169[]
    "170": N170[]
    "171": N171[]
    "172": N172[]
    "173": N173[]
    "174": N174[]
    "175": N175[]
    "176": N176[]
    "177": N177[]
    "178": N178[]
    "179": N179[]
    "180": N180[]
    "181": N181[]
    "182": N182[]
    "183": N183[]
    "184": N184[]
    "185": N185[]
    "186": N186[]
    "187": N187[]
    "188": N188[]
    "189": N189[]
    "190": N190[]
    "191": N191[]
    "192": N192[]
    "193": N193[]
    "194": N194[]
    "415": N415[]
    "416": N416[]
    "471": N471[]
    "613": N613[]
    "614": N614[]
    "817": N817[]
    "818": N818[]
}

export interface N39 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N40 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N41 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N42 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N43 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N49 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N50 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N53 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N54 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N55 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N164 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N165 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N166 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N167 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N168 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N169 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N170 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N171 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N172 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N173 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N174 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N175 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N176 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N177 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N178 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N179 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N180 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N181 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N182 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N183 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N184 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N185 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N186 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N187 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N188 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N189 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N190 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N191 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N192 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N193 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N194 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N415 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N416 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N471 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N613 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N614 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N817 {
    forecast: string
    forecast_clock_time: string
    bus: string
}

export interface N818 {
    forecast: string
    forecast_clock_time: string
    bus: string
}
