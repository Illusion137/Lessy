import { encode_params } from "@sumi137/native/common/utils/fetch_util";
import rozfetch from "@sumi137/native/common/rozfetch";
import type { BusGeniusRoutes } from "./types/BusGeniusRoutes";
export namespace BusGenius {
    export async function get_routes() {
        const params = {
            routes: ["12", "13", "18", "145", "248"],
            updateAnnouncements: false
        }
        const routes_response = await rozfetch<BusGeniusRoutes>(`https://www.busgenius.com/api/v1/get_updated_data/2?${encode_params(params)}`);
        if ("error" in routes_response) return routes_response;
        const routes = await routes_response.json();
        if ("error" in routes) return routes;
        return routes;
    }
}