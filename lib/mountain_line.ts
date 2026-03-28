export namespace MountainLine {
    export async function get_vehicles(){
        const response = await fetch(`https://mountainline.syncromatics.com/Route/6269/Vehicles`);
    }
}