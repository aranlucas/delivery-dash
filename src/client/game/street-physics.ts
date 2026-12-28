import { ColliderDesc, RigidBodyDesc, type World } from "@dimforge/rapier3d-compat";
import { createContext, type RefObject } from "react";

export const PhysicsWorld = createContext<RefObject<World | null> | null>(null);

// Props tumble against the cab, pavement, buildings and other props. Wheel
// rays ignore them so a bin cannot turn into a launch ramp.
const PROP = 0x0008000b;

export function createStreetProp(
  world: World,
  x: number,
  y: number,
  z: number,
  yaw: number,
  halfWidth: number,
  halfHeight: number,
  halfDepth: number,
) {
  const body = world.createRigidBody(
    RigidBodyDesc.dynamic()
      .setTranslation(x, y + halfHeight, z)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
      .setLinearDamping(1.8)
      .setAngularDamping(1.2)
      .setCcdEnabled(true)
      .setSleeping(true),
  );

  world.createCollider(
    ColliderDesc.cuboid(halfWidth, halfHeight, halfDepth)
      .setMass(0.045)
      .setRestitution(0.32)
      .setFriction(0.65)
      .setCollisionGroups(PROP),
    body,
  );

  return body;
}
