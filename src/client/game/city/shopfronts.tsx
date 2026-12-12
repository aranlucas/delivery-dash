import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { queryRange } from "../../../shared/collision";
import type { City as CityData } from "../../../shared/city";
import { FACADE_STYLES, storeys, makeMarquee, makeDisplayWindow, makeAwning } from "../textures";
import { useInstances, type Instance } from "./instances";

const signs = [
  ["SURF NOODLE", "#e12d28"],
  ["BEACH VIBES", "#008587"],
  ["COAST FUEL", "#114ed7"],
  ["SUNSET", "#e26a17"],
  ["ARCADE", "#da295d"],
  ["DRIFT", "#373686"],
] as const;

type Sign = (typeof signs)[number];

interface BuildingsProps {
  city: CityData;
}

interface SignProps {
  sign: Sign;
  items: Instance[];
  awnings: Instance[];
}

function Marquee({ sign, items, awnings }: SignProps) {
  const stripes = useMemo(() => makeAwning(sign[1]), [sign]);
  useEffect(() => () => stripes.dispose(), [stripes]);
  const shade = useRef<THREE.InstancedMesh>(null);
  useInstances(shade, awnings, 205);
  const map = useMemo(() => makeMarquee(sign[0], sign[1]), [sign]);
  useEffect(() => () => map.dispose(), [map]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useInstances(ref, items, 165);

  return (
    <>
      <instancedMesh ref={shade} args={[undefined, undefined, awnings.length]} castShadow>
        <boxGeometry />
        <meshStandardMaterial roughness={0.8} map={stripes} />
      </instancedMesh>
      <instancedMesh ref={ref} args={[undefined, undefined, items.length]}>
        <planeGeometry />
        <meshStandardMaterial
          map={map}
          emissiveMap={map}
          emissive="#ffffff"
          emissiveIntensity={0.35}
        />
      </instancedMesh>
    </>
  );
}

/** A glazed ground floor and projecting awnings face the street on both sides of a corner. */
function storefronts(city: CityData) {
  const nearby: number[] = [];
  const pots: Instance[] = [];
  const leaves: Instance[] = [];
  const frames: Instance[] = [];
  const boards = signs.map((): Instance[] => []);
  const bands: Instance[] = [];
  const glazing: Instance[] = [];
  const canopies = signs.map((): Instance[] => []);

  function addPlanter(pos: Instance["pos"]) {
    pots.push({ pos });

    for (let i = 0; i < 7; i++) {
      leaves.push({
        pos: [pos[0], 0.86, pos[2]],
        rotY: i * 2.4,
        rotX: -0.96 + i * 0.133,
        scale: [0.156, 0.42 + i * 0.034, 0.079],
        color: ["#2b6627", "#80a923", "#588631"][i % 3],
      });
    }
  }

  for (const [index, b] of city.buildings.entries()) {
    const { w, d, h, district } = b;
    const floor = h / storeys(h, FACADE_STYLES[district].rows);
    const shop = Math.min(h - 0.5, floor < 2.6 ? floor * 2 : floor);
    const business = (index + Math.abs(Math.round(b.x + b.z))) % signs.length;

    bands.push(
      {
        pos: [b.x, h - 0.16, b.z],
        scale: [w + 0.38, 0.38, d + 0.38],
        color: district === 0 ? "#456170" : "#efd4ad",
      },
      {
        pos: [b.x, shop, b.z],
        scale: [w + 0.62, 0.25, d + 0.62],
        color: district === 2 ? "#e2ae79" : "#334556",
      },
    );

    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const acrossX = Math.abs(Math.sin(yaw)) < 0.5;
      const length = (acrossX ? w : d) * 0.92;
      const depth = (acrossX ? d : w) / 2;

      const at = (u: number, y: number, forward: number): Instance["pos"] => [
        b.x + Math.cos(yaw) * u + Math.sin(yaw) * (depth + forward),
        y,
        b.z - Math.sin(yaw) * u + Math.cos(yaw) * (depth + forward),
      ];

      const bays = Math.ceil(length / 2.7);

      glazing.push({
        pos: at(0, shop / 2, 0.035),
        rotY: yaw,
        scale: [length, shop, 0.12],
      });

      for (let i = 0; i <= bays; i++) {
        frames.push({
          pos: at((i / bays - 0.5) * length, shop / 2, 0.14),
          rotY: yaw,
          scale: [0.16, shop, 0.2],
          color: district === 0 ? "#23364d" : "#ffe5b3",
        });
      }

      frames.push({
        pos: at(0, shop * 0.72, 0.12),
        rotY: yaw,
        scale: [length, 0.11, 0.1],
        color: "#233348",
      });

      // Buildings can overlap on a generated block. Leave a plain facade where
      // another footprint intersects the space for the awning and its sign.
      const [x1, , z1] = at(-length / 2, 0, 0.01);
      const [x2, , z2] = at(length / 2, 0, 1.7);

      if (
        queryRange(
          city.collisionGrid,
          Math.min(x1, x2),
          Math.min(z1, z2),
          Math.max(x1, x2),
          Math.max(z1, z2),
          nearby,
        )
      ) {
        continue;
      }

      if (district !== 0 && index % 4 !== 0) {
        for (const side of [-1, 1]) {
          const pos = at(side * (length / 2 - 0.45), 0.59, 0.65);
          addPlanter(pos);
        }

        if ((acrossX ? index : index + 1) % 3 !== 0) {
          const width = Math.min(7.6, length * 0.78);
          frames.push({
            pos: at(0, shop + 0.76, 0.33),
            rotY: yaw,
            scale: [width + 0.16, 1.53, 0.4],
            color: "#1c2938",
          });
          boards[business].push({
            pos: at(0, shop + 0.76, 0.55),
            rotY: yaw,
            scale: [width, 1.38, 1],
          });
        }

        canopies[business].push(
          {
            pos: at(0, shop - 0.12, 0.55),
            rotY: yaw,
            rotX: 0.39,
            scale: [length, 0.14, 1.32],
          },
          {
            pos: at(0, shop - 0.51, 1.13),
            rotY: yaw,
            scale: [length, 0.31, 0.13],
          },
        );
      }

      if (district !== 2 || h <= 7 || index % 2 !== 0) {
        continue;
      }

      for (let floorY = shop + floor; floorY < h - 1; floorY += floor * 2) {
        frames.push(
          {
            pos: at(0, floorY, 0.39),
            rotY: yaw,
            scale: [length * 0.84, 0.16, 0.93],
            color: "#ffe9cc",
          },
          {
            pos: at(0, floorY + 0.88, 0.81),
            rotY: yaw,
            scale: [length * 0.84, 0.09, 0.09],
            color: "#273953",
          },
        );

        for (let i = 0; i <= bays * 2; i++) {
          frames.push({
            pos: at((i / (bays * 2) - 0.5) * length * 0.84, floorY + 0.44, 0.81),
            rotY: yaw,
            scale: [0.06, 0.88, 0.07],
            color: "#273953",
          });
        }
      }
    }
  }

  return { frames, glazing, canopies, boards, bands, pots, leaves };
}

export function Shopfronts({ city }: BuildingsProps) {
  const { frames, glazing, canopies, boards, bands, pots, leaves } = useMemo(
    () => storefronts(city),
    [city],
  );

  const display = useMemo(() => makeDisplayWindow(), []);

  useEffect(
    () => () => {
      display.dispose();
    },
    [display],
  );
  const blade = useMemo(() => new THREE.OctahedronGeometry(1).translate(0, 1, 0), []);
  useEffect(() => () => blade.dispose(), [blade]);
  const planter = useRef<THREE.InstancedMesh>(null);
  const plant = useRef<THREE.InstancedMesh>(null);
  useInstances(planter, pots, 115);
  useInstances(plant, leaves, 115);
  const ledge = useRef<THREE.InstancedMesh>(null);
  useInstances(ledge, bands);
  const frame = useRef<THREE.InstancedMesh>(null);
  const glass = useRef<THREE.InstancedMesh>(null);
  useInstances(frame, frames, 144);
  useInstances(glass, glazing, 240);

  return (
    <>
      <instancedMesh ref={planter} args={[undefined, undefined, pots.length]} castShadow>
        <cylinderGeometry args={[0.436, 0.304, 0.65, 9]} />
        <meshStandardMaterial color="#c35d28" />
      </instancedMesh>
      <instancedMesh ref={plant} args={[blade, undefined, leaves.length]}>
        <meshStandardMaterial roughness={0.88} />
      </instancedMesh>
      {signs.map((sign, index) => (
        <Marquee key={sign[0]} sign={sign} items={boards[index]} awnings={canopies[index]} />
      ))}
      <instancedMesh
        ref={ledge}
        args={[undefined, undefined, bands.length]}
        receiveShadow
        castShadow
      >
        <boxGeometry />
        <meshStandardMaterial roughness={0.72} />
      </instancedMesh>
      <instancedMesh ref={frame} args={[undefined, undefined, frames.length]} receiveShadow>
        <boxGeometry />
        <meshStandardMaterial roughness={0.69} />
      </instancedMesh>
      <instancedMesh ref={glass} args={[undefined, undefined, glazing.length]} receiveShadow>
        <boxGeometry />
        <meshStandardMaterial
          map={display}
          emissiveMap={display}
          emissive="#ffcf9a"
          emissiveIntensity={0.26}
          metalness={0.2}
          roughness={0.24}
        />
      </instancedMesh>
    </>
  );
}
