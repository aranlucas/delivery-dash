import { WORLD_HALF, type City } from "../../shared/city";

type TrafficCar = { x: number; z: number; yaw: number };

/** Keep the route clock running underneath a temporary collision displacement. */
interface TrafficMotion {
  vx: number;
  vz: number;
  x: number;
  z: number;
  spin: number;
  angle: number;
}

export const trafficMotion: TrafficMotion[] = [];

let routes: City["trafficRoutes"] | undefined;
let lastTime = 0;
export const trafficCars: TrafficCar[] = [];

const SPAN = WORLD_HALF * 2;

export function updateTraffic(city: Pick<City, "trafficRoutes">, time: number) {
  if (routes !== city.trafficRoutes || time < lastTime) {
    trafficMotion.length = 0;
    routes = city.trafficRoutes;
  }

  const dt = Math.max(0, time - lastTime);
  lastTime = time;
  const decay = Math.exp(-3.6 * dt);
  trafficMotion.length = city.trafficRoutes.length;
  trafficCars.length = city.trafficRoutes.length;

  for (let index = 0; index < city.trafficRoutes.length; index++) {
    const route = city.trafficRoutes[index];
    const travelled = route.offset + route.direction * route.speed * time;
    const along = ((((travelled + WORLD_HALF) % SPAN) + SPAN) % SPAN) - WORLD_HALF;

    const yaw =
      route.axis === "x"
        ? route.direction > 0
          ? Math.PI / 2
          : -Math.PI / 2
        : route.direction > 0
          ? 0
          : Math.PI;

    const car = (trafficCars[index] ??= { x: 0, z: 0, yaw: 0 });
    car.x = route.axis === "x" ? along : route.cross;
    car.z = route.axis === "x" ? route.cross : along;
    const vx = route.axis === "x" ? route.direction * route.speed : 0;
    const vz = route.axis === "z" ? route.direction * route.speed : 0;
    const motion = (trafficMotion[index] ??= { vx, vz, x: 0, z: 0, angle: 0, spin: 0 });
    // Exact critically damped return keeps the same path at different frame rates.
    const ax = motion.vx - vx + 3.6 * motion.x;
    const az = motion.vz - vz + 3.6 * motion.z;
    const turn = motion.spin + 3.6 * motion.angle;
    motion.x = (motion.x + ax * dt) * decay;
    motion.z = (motion.z + az * dt) * decay;
    motion.angle = (motion.angle + turn * dt) * decay;
    motion.vx = vx + ax * decay - 3.6 * motion.x;
    motion.vz = vz + az * decay - 3.6 * motion.z;
    motion.spin = turn * decay - 3.6 * motion.angle;
    car.x += motion.x;
    car.z += motion.z;
    car.yaw = yaw + motion.angle;
  }
}
