import { BusGenius } from "./lib/bus_genius";

export async function main() {
    const bar = await BusGenius.routes();
    console.log(bar);
}
main();