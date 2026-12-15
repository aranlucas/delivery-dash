import createGraph from "ngraph.graph";
import { aStar } from "ngraph.path";
import { GRID_SIZE, PITCH, roadCenter, safeTravel, type City, type Pos2 } from "../../shared/city";

const streets = [
  "Pacific",
  "Pier",
  "Bay",
  "Market",
  "Coral",
  "Mission",
  "Crown",
  "Sunset",
  "Laguna",
  "Union",
  "Palm",
  "Grand",
  "Ocean",
  "Marina",
  "Vista",
  "Orchid",
  "Jetty",
  "Summit",
  "Golden",
  "Coast",
];

export const streetName = (index: number) => streets[index] + " St";

export const avenueName = (index: number) =>
  String(index + 1) + (["th", "st", "nd", "rd"][index + 1] ?? "th") + " Ave";

const interval = PITCH / 4;
const side = GRID_SIZE * 4;
const origin = roadCenter(0);
const roadNetworks = new WeakMap<City, ReturnType<typeof buildNetwork>>();

const distance = (a: Pos2, b: Pos2) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

function buildNetwork(city: City) {
  const graph = createGraph<Pos2, undefined>();

  // Quarter-block waypoints include streets that end beyond the final intersection.
  for (let i = 0; i < side; i++) {
    for (let j = 0; j < side; j++) {
      if (i % 4 && j % 4) {
        continue;
      }

      const id = i * side + j;
      const x = origin + i * interval;
      const z = origin + j * interval;
      graph.addNode(id, [x, z]);

      if (i > 0 && j % 4 === 0 && safeTravel(city, x, z, -interval, 0, 0, false) === 1) {
        graph.addLink(id - side, id);
      }

      if (j > 0 && i % 4 === 0 && safeTravel(city, x, z, 0, -interval, 0, false) === 1) {
        graph.addLink(id - 1, id);
      }
    }
  }

  const finder = aStar(graph, {
    distance: (a, b) => distance(a.data, b.data),
    heuristic: (a, b) => distance(a.data, b.data),
  });

  function nearest(x: number, z: number) {
    const i = Math.round((x - origin) / interval);
    const j = Math.round((z - origin) / interval);
    let best = -1;
    let gap = Infinity;

    for (let u = Math.max(0, i - 3); u <= Math.min(side - 1, i + 3); u++) {
      for (let v = Math.max(0, j - 3); v <= Math.min(side - 1, j + 3); v++) {
        const id = u * side + v;
        const node = graph.getNode(id);

        if (!node?.links?.size) {
          continue;
        }

        const delta = (node.data[0] - x) ** 2 + (node.data[1] - z) ** 2;

        if (delta < gap) {
          gap = delta;
          best = id;
        }
      }
    }

    return best;
  }

  return { finder, nearest };
}

/** Recompute only when entering a new street segment or changing destination. */
export function streetRoute(city: City, stop: Pos2) {
  const network = roadNetworks.get(city) ?? buildNetwork(city);
  roadNetworks.set(city, network);
  const destination = network.nearest(...stop);
  let previous = -1;
  let route: Pos2[] = [];

  return (x: number, z: number) => {
    const start = network.nearest(x, z);

    if (start !== previous) {
      previous = start;
      route =
        start < 0 || destination < 0
          ? []
          : network.finder
              .find(start, destination)
              .map((node) => node.data)
              .toReversed();
    }

    return route;
  };
}
