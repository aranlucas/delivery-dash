import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { ownPose, drivingTelemetry } from "./driving-state";
import { atmosphere, replay, useLab } from "./drive-lab";
import { useGameStore } from "../store";
import { mulberry32 } from "../../shared/rng";

const fogDay = new THREE.Color("#a7cff4");
const amber = new THREE.Color("#ff9661");
const midnight = new THREE.Color("#27355b");
const storm = new THREE.Color("#64748c");

export function Weather() {
  const rain = useRef<THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>>(null);
  const lamp = useRef<THREE.PointLight>(null);
  const sky = useLab((s) => s.sky);

  const streaks = useMemo(() => {
    const rng = mulberry32(42);
    const data = new Float32Array(1400 * 6);

    for (let i = 0; i < data.length; i += 6) {
      const x = rng() * 64 - 32;
      const y = rng() * 35;
      const z = rng() * 64 - 32;
      data.set([x, y, z, x - 0.1, y + 0.85, z], i);
    }

    return data;
  }, []);

  useFrame(({ clock, scene, camera }, dt) => {
    const time = clock.elapsedTime;

    const phase =
      sky === "Cycle"
        ? (time / 50) % 4
        : sky === "Day"
          ? 0
          : sky === "Sunset"
            ? 1
            : sky === "Night"
              ? 2
              : 3;

    const night = Math.max(0, 1 - Math.abs(phase - 2));
    const sunset = Math.max(0, 1 - Math.abs(phase - 1));
    const wet = Math.max(0, 1 - Math.abs(phase - 3));
    atmosphere.wet = useGameStore.getState().mode === "free" ? wet : 0;
    const flash = wet * (time % 9 < 0.11 || (time % 9 > 0.23 && time % 9 < 0.28) ? 1 : 0);
    const light = 1 - night * 0.82 - wet * 0.65 - sunset * 0.28;
    atmosphere.light = light + flash;
    atmosphere.sunset = sunset;
    scene.backgroundIntensity = light + flash;
    scene.environmentIntensity = 0.51 * light;

    if (scene.fog) {
      scene.fog.color.copy(fogDay).lerp(amber, sunset).lerp(midnight, night).lerp(storm, wet);
    }

    if (rain.current) {
      const drops = rain.current;
      drops.visible = wet > 0.01 && camera.position.y < 90;
      drops.position.set(camera.position.x, camera.position.y - 12, camera.position.z);
      const material = drops.material;
      material.opacity = wet * 0.58;

      if (drops.visible) {
        const attr = drops.geometry.getAttribute("position");

        for (let i = 0; i < attr.count; i += 2) {
          const next = (attr.getY(i) + 35 - 30 * Math.min(dt, 0.1)) % 35;
          attr.setY(i, next);
          attr.setY(i + 1, next + 0.85);
        }

        attr.needsUpdate = true;
      }
    }

    if (lamp.current) {
      const p = replay.active ? replay.view.pose : ownPose;
      lamp.current.position.set(p.x + 5 * Math.sin(p.yaw), p.y + 1, p.z + 5 * Math.cos(p.yaw));
      lamp.current.intensity = (1 - light) * 70;
    }
  }, -2);

  return (
    <>
      <pointLight ref={lamp} color="#ffedc2" distance={15} intensity={0} />
      <lineSegments ref={rain} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[streaks, 3]} />
        </bufferGeometry>
        <lineBasicMaterial color="#c8eafa" transparent depthWrite={false} />
      </lineSegments>
    </>
  );
}

const count = 768;

export function TyreTracks() {
  const marks = useRef<THREE.InstancedMesh>(null);
  const smoke = useRef<THREE.ShaderMaterial>(null);
  const trail = useRef({ index: 0, x: 0, z: 0, y: 0, yaw: 0, active: false });
  const transform = useMemo(() => new THREE.Object3D(), []);
  const points = useMemo(() => new Float32Array(count * 3), []);
  const birth = useMemo(() => new Float32Array(count).fill(-100), []);
  const cloud = useRef<THREE.Points>(null);
  const uniforms = useMemo(() => ({ time: { value: 0 } }), []);
  useFrame(({ clock }) => {
    const batch = marks.current;
    const prev = trail.current;

    if (smoke.current) {
      smoke.current.uniforms.time.value = clock.elapsedTime;
    }

    if (!batch || !cloud.current) {
      return;
    }

    const p = ownPose;
    const dist = Math.hypot(p.x - prev.x, p.z - prev.z);

    const skid =
      !replay.active &&
      !drivingTelemetry.airborne &&
      (drivingTelemetry.drifting || (drivingTelemetry.braking && p.speed > 12));

    if (prev.active && skid && dist < 0.18) {
      return;
    }

    if (prev.active && skid && dist < 5) {
      for (const side of [-1, 1]) {
        const x = p.x + side * Math.cos(p.yaw) - 1.35 * Math.sin(p.yaw);
        const z = p.z - side * Math.sin(p.yaw) - 1.35 * Math.cos(p.yaw);
        const ax = prev.x + side * Math.cos(prev.yaw) - 1.35 * Math.sin(prev.yaw);
        const az = prev.z - side * Math.sin(prev.yaw) - 1.35 * Math.cos(prev.yaw);
        const i = prev.index++ % count;
        transform.position.set((x + ax) / 2, (prev.y + p.y) / 2 - 0.765, (z + az) / 2);
        transform.rotation.set(0, Math.atan2(x - ax, z - az), 0);
        transform.scale.set(0.32, 0.016, Math.hypot(x - ax, z - az) + 0.05);
        transform.updateMatrix();
        batch.setMatrixAt(i, transform.matrix);
        batch.count = Math.min(prev.index, count);
        const geometry = cloud.current.geometry;
        geometry.getAttribute("position").setXYZ(i, x, p.y - 0.35, z);
        geometry.getAttribute("birth").setX(i, clock.elapsedTime);
        geometry.getAttribute("position").needsUpdate = true;
        geometry.getAttribute("birth").needsUpdate = true;
      }

      batch.instanceMatrix.needsUpdate = true;
    }

    prev.x = p.x;
    prev.y = p.y;
    prev.z = p.z;
    prev.yaw = p.yaw;
    prev.active = skid;
  });

  return (
    <>
      <instancedMesh
        ref={marks}
        args={[undefined, undefined, count]}
        count={0}
        frustumCulled={false}
      >
        <boxGeometry />
        <meshBasicMaterial color="#201d25" transparent opacity={0.58} depthWrite={false} />
      </instancedMesh>
      <points ref={cloud} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[points, 3]} />
          <bufferAttribute attach="attributes-birth" args={[birth, 1]} />
        </bufferGeometry>
        <shaderMaterial
          ref={smoke}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          vertexShader={`
 attribute float birth;
 uniform float time;
 varying float life;
 void main(){
 float t=clamp(time-birth,0.,1.);
 life=1.-t;
 vec3 p=position+vec3(sin(41.*birth+position.x),1.7,cos(47.*birth))*t;
 vec4 eye=modelViewMatrix*vec4(p,1.);
 gl_Position=projectionMatrix*eye;
 gl_PointSize=clamp((420.+1200.*t)/max(1.,-eye.z),1.,160.)*step(.001,life);
 }`}
          fragmentShader={`
 varying float life;
 void main(){float d=length(gl_PointCoord-.5);
 gl_FragColor=vec4(.86,.9,.96,(1.-smoothstep(.06,.5,d))*life*.48);}
 `}
        />
      </points>
    </>
  );
}
