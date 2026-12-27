import { z } from "zod";

export const modeSchema = z.enum(["delivery", "rush", "checkpoint", "free"]);

const phaseSchema = z.enum(["lobby", "countdown", "racing", "finished"]);

const legSchema = z.enum(["pickup", "dropoff"]);

const playerSchema = z.object({
  id: z.string(),
  name: z.string(),
  ready: z.boolean(),
  color: z.string(),
  deliveries: z.number(),
  orderIndex: z.number(),
  leg: legSchema,
  checkpointIndex: z.number(),
  spawnIndex: z.number(),
});

const standingSchema = playerSchema.pick({
  id: true,
  name: true,
  deliveries: true,
  checkpointIndex: true,
});

const deadlines = {
  /** Server Date.now() when the message was sent; lets clients correct their own clock. */
  serverTime: z.number().optional(),
  countdownEndsAt: z.number().optional(),
  raceStartedAt: z.number().optional(),
  raceEndsAt: z.number().optional(),
};

export const attachmentSchema = z.object({
  playerId: z.string(),
  motion: z
    .object({
      race: z.number(),
      at: z.number(),
      x: z.number(),
      z: z.number(),
      credit: z.number(),
      scored: z.number(),
    })
    .optional(),
});

export const clientEnvelopeSchema = z.looseObject({ t: z.string() });

export const joinSchema = z.object({
  t: z.literal("join"),
  name: z.string(),
  mode: modeSchema.optional(),
  invite: z.boolean().optional(),
});

export const readySchema = z.object({ t: z.literal("ready"), ready: z.boolean() });

export const positionSchema = z.object({
  t: z.literal("pos"),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  yaw: z.number(),
  speed: z.number(),
});

export const serverMessageSchema = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("welcome"),
    id: z.string(),
    seed: z.number(),
    mode: modeSchema,
    phase: phaseSchema,
    players: z.array(playerSchema),
    ...deadlines,
  }),
  z.object({ t: z.literal("roster"), players: z.array(playerSchema) }),
  z.object({
    t: z.literal("phase"),
    mode: modeSchema,
    phase: phaseSchema,
    ...deadlines,
    standings: z.array(standingSchema).optional(),
  }),
  positionSchema.extend({ id: z.string() }),
  z.object({
    t: z.literal("progress"),
    id: z.string(),
    orderIndex: z.number(),
    leg: legSchema,
    deliveries: z.number(),
    checkpointIndex: z.number(),
    /** Race time at which the car reached the target. */
    elapsedMs: z.number().optional(),
  }),
  z.object({ t: z.literal("win"), standings: z.array(standingSchema) }),
  z.object({ t: z.literal("error"), message: z.string() }),
]);

export function decodeServerMessage(raw: string): ServerMessage {
  return serverMessageSchema.parse(JSON.parse(raw));
}

export type GameMode = z.infer<typeof modeSchema>;

export type Phase = z.infer<typeof phaseSchema>;

export type PlayerPub = z.infer<typeof playerSchema>;

export type Standing = z.infer<typeof standingSchema>;

export type Attachment = z.infer<typeof attachmentSchema>;

export type PositionMessage = z.infer<typeof positionSchema>;

export type ClientMessage =
  | z.infer<typeof joinSchema>
  | z.infer<typeof readySchema>
  | PositionMessage;

export type ServerMessage = z.infer<typeof serverMessageSchema>;
