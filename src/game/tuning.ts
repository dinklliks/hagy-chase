// Every tuning number in one place, so balancing the game is edits here.
// All times are in ms, all distances in metres. Later tasks add movement, ball, Hagy and run numbers.

import type { Ms, Vec } from './types.ts'

// ---------- Frame loop and pause ----------

/** Longest time one frame may advance the run, so a stall or background tab never jumps the clock. */
export const MAX_FRAME_STEP: Ms = 50
/** Resume countdown after a pause (3-2-1). */
export const RESUME_COUNTDOWN: Ms = 3000

// ---------- Simulation ----------

/**
 * One fixed physics sub-step (1/120 s). The ball and collisions move only in sub-steps, so a
 * 50 ms frame (MAX_FRAME_STEP) runs at most 6 of them.
 */
export const SUBSTEP: Ms = 1000 / 120

// ---------- Pitch (metres) ----------
// Smaller than a real pitch (105 x 68) so the whole of it fits a phone held sideways.

/** Goal line to goal line, along x. */
export const PITCH_LENGTH = 40
/** Touchline to touchline, across y. */
export const PITCH_WIDTH = 26
/** Inside the posts, along the goal line. */
export const GOAL_WIDTH = 6
/** How far the net reaches behind the goal line. */
export const GOAL_DEPTH = 1.5
export const POST_RADIUS = 0.12
export const CENTRE_CIRCLE_RADIUS = 4

// ---------- Player movement (metres, seconds) ----------

/** Top running speed at full stick, in m/s (the pitch is 40 m long). */
export const PLAYER_MAX_SPEED = 7
/** How fast the player speeds up toward the stick, in m/s². Full speed from standing in 0.25 s. */
export const PLAYER_ACCEL = 28
/** How fast the player slows down, stops or turns, in m/s². Higher than accel, so turns feel sharp. */
export const PLAYER_DECEL = 45
/** The body's radius on the ground. The player is kept this far inside the lines. */
export const PLAYER_RADIUS = 0.3

// ---------- Ball (metres, seconds) ----------
// Two kinds of slowing: a steady rolling friction, plus drag that grows with speed, so a hard shot
// loses its pace quickly and a soft touch still rolls a few metres.

/** The ball's radius on the ground (the drawn ball in `canvas.ts` uses the same size). */
export const BALL_RADIUS = 0.22
/** The hardest the ball can move, in m/s: the fully charged shot. A sub-step moves it 0.25 m. */
export const BALL_MAX_SPEED = 30
/** Rolling friction, in m/s². */
export const BALL_FRICTION = 4
/** Drag, per second: the ball loses this fraction of its speed per second, on top of friction. */
export const BALL_DRAG = 1
/** Speed kept across the line after bouncing off a touchline or goal line (0..1). */
export const BALL_LINE_BOUNCE = 0.6
/** Speed kept along the post's normal after hitting a post (0..1). */
export const BALL_POST_BOUNCE = 0.7
/** Speed kept after hitting the side or back net (0..1); the net swallows the ball. */
export const BALL_NET_BOUNCE = 0.15

// ---------- Dribble (metres, ms) ----------
// The owner pushes the ball ahead with small touches: it rolls, slows, he catches up, touches again.

/** Gap between the body and the ball where the ball sits in front of its owner. */
export const DRIBBLE_GAP = 0.12
/** A touch sends the ball to where the owner will be this long from now. */
export const DRIBBLE_TOUCH_TIME: Ms = 250
/** ...plus this much more of the owner's running, so a running touch goes a little ahead. */
export const DRIBBLE_TOUCH_LEAD: Ms = 50
/** The ball may stray this far from its spot in front of the owner before he touches it again. */
export const DRIBBLE_TOUCH_SLACK = 0.15
/** Shortest time between two touches. */
export const DRIBBLE_TOUCH_INTERVAL: Ms = 120
/** An owned ball further than this from the owner's centre is lost (a free ball again). */
export const DRIBBLE_LOSE_RANGE = 2
/** A free ball is claimed when its edge comes this close to a body. */
export const CLAIM_MARGIN = 0.1
/** After a kick, the kicker can't claim the ball back for this long (so it can leave his foot). */
export const CLAIM_BLOCK: Ms = 300
/** Nobody can steal the ball until its owner has had it this long (no stealing it straight back). */
export const STEAL_GRACE: Ms = 500

// ---------- Kick (m/s, ms) ----------

/** A kick released sooner than this is a tap: a short kick ahead to chase. */
export const KICK_TAP_TIME: Ms = 200
/** Holding longer than this charges no further. */
export const KICK_MAX_CHARGE: Ms = 1000
/** The tap's ball speed; it rolls about 4 m. */
export const KICK_TAP_SPEED = 9
/** A shot released just after the tap time; it rolls about 8 m. */
export const KICK_MIN_SPEED = 14
/** The fully charged shot; it rolls about 21 m. */
export const KICK_MAX_SPEED = BALL_MAX_SPEED

// ---------- Hagy (metres, seconds, ms) ----------
// Slower than the player at full speed, so a clean run gets away; the stall clock and the ramp
// (task 18) and "חאגאי" (task 19) speed him up from here.

/** His chasing speed, in m/s. */
export const HAGY_SPEED = 5.6
/** His walk back to the centre circle after a goal, in m/s: the breather. */
export const HAGY_WALK_SPEED = 3
/** How fast he speeds up toward where he wants to go, in m/s². */
export const HAGY_ACCEL = 20
/** How fast he slows down or turns, in m/s². Below the player's, so a sharp cut shakes him off. */
export const HAGY_DECEL = 30
/** His body's radius on the ground. Touching the player's body is a catch. */
export const HAGY_RADIUS = 0.35
/** He aims where the player will be after the time he needs to get there, but never further ahead than this. */
export const HAGY_LEAD_MAX: Ms = 500
/** After a catch he stands this long pulling the card. */
export const HAGY_CARD_PAUSE: Ms = 1200
/** Walking back, he counts as arrived on the centre circle this close to his spot on it. */
export const HAGY_ARRIVE = 0.3

// ---------- Stalling and the speed ramp ----------
// Hagy gets faster in two ways, both as shares of his base speed, added up: the stall clock
// (no goal for a while, reset by a goal) and a gentle ramp over the whole run. Aimed at a 2–4 min run.

/** Every this long without a goal, Hagy gets `STALL_BOOST` faster (stacking). A goal resets the clock. */
export const STALL_LIMIT: Ms = 30_000
/** Each full `STALL_LIMIT` without a goal adds this share of his base speed (+15%). */
export const STALL_BOOST = 0.15
/** Losing the ball to an opponent field player puts this much on the stall clock. */
export const STALL_LOST_BALL: Ms = 5000
/** The HUD warns this long before the stall clock's first speed-up. */
export const STALL_WARN: Ms = 10_000
/** The ramp: this share of his base speed per minute of run time... */
export const RAMP_PER_MINUTE = 0.06
/** ...up to this much (reached at 5 min). With it alone he is a little faster than the player. */
export const RAMP_MAX = 0.3

// ---------- The "חאגאי" power ----------
// A meter (0 to 1) filled by dribbling, near-misses and goals. Full, the "חאגאי" button lights
// up; using it empties the meter, freezes Hagy, and once he thaws he is a little faster for the
// rest of the run (stacking, capped). The boost is a share of his base speed, added like the
// stall and ramp shares.

/** Share of the meter filled per second the player has the ball (full after 40 s of dribbling alone). */
export const POWER_DRIBBLE = 0.025
/** Share of the meter for a near-miss: Hagy got close and the player got away uncarded. */
export const POWER_NEAR_MISS = 0.15
/** A chasing Hagy this close to the player, body edge to body edge, is a near-miss in the making. */
export const POWER_NEAR_MISS_RANGE = 1
/** Share of the meter for a goal. */
export const POWER_GOAL = 0.35
/** How long a use freezes Hagy. */
export const POWER_FREEZE: Ms = 3000
/** After each use, this share of his base speed is added for the rest of the run (+10%)... */
export const POWER_BOOST = 0.1
/** ...up to this much in all (three uses). */
export const POWER_BOOST_MAX = 0.3

// ---------- Opponents (metres, seconds, ms) ----------
// A few field players defending the goal. They press the ball, steal it by touching it, then
// dribble away from the player and pass among themselves. They never shoot.

/**
 * Their spots at kick-off, one opponent each, as fractions of the half-pitch from the centre spot
 * (x toward the goal, y toward the near touchline). Three field players; the keeper is apart (`KEEPER_*`).
 */
export const OPPONENT_SPOTS: readonly Vec[] = [
  { x: 0.3, y: -0.45 },
  { x: 0.3, y: 0.45 },
  { x: 0.6, y: 0 },
]
/** Each spot moves by up to this much each way along x and y, seeded per run. */
export const OPPONENT_SPOT_JITTER = 1.5
/** Running speed, in m/s: below Hagy's, so the player can beat them too. */
export const OPPONENT_SPEED = 5.2
/** Speed while dribbling, in m/s: slower than running, so the player can catch a carrier. */
export const OPPONENT_DRIBBLE_SPEED = 4.2
export const OPPONENT_ACCEL = 20
export const OPPONENT_DECEL = 30
export const OPPONENT_RADIUS = PLAYER_RADIUS
/** How many of them (the nearest to the ball) press the player when he has it. The rest hold their spots. */
export const OPPONENT_PRESSERS = 2
/** A presser aims where the ball will be after the time he needs to get there, never further ahead than this. */
export const OPPONENT_LEAD_MAX: Ms = 400
/** Going back to his spot, he slows down within this distance of it. */
export const OPPONENT_ARRIVE = 2
/** A carrier makes his first choice (pass or dribble) this long after getting the ball. */
export const OPPONENT_SETTLE: Ms = 300
/** Then he chooses again every so often, between these two (seeded). */
export const OPPONENT_THINK_MIN: Ms = 400
export const OPPONENT_THINK_MAX: Ms = 900
/** Dribbling, he turns away from straight-away-from-the-player by up to this much (radians, seeded). */
export const OPPONENT_WOBBLE = 0.6
/** The player this close to a carrier is pressing him. */
export const OPPONENT_PRESSURE = 4
/** A pressed carrier with an open teammate passes with this chance at each choice... */
export const OPPONENT_PASS_CHANCE = 0.7
/** ...and an unpressed one with this chance. */
export const OPPONENT_FREE_PASS_CHANCE = 0.15
/** A teammate between these distances can be passed to. */
export const OPPONENT_PASS_MIN = 3
export const OPPONENT_PASS_MAX = 14
/** A pass lane is open when the player is further than this from it. */
export const OPPONENT_LANE = 1.5
/** A pass reaches the teammate's spot this long after it leaves the foot. */
export const OPPONENT_PASS_TIME: Ms = 700
/** A carrier this close to a line steers away from it, so he doesn't dribble into a corner or the goal. */
export const OPPONENT_LINE_MARGIN = 3

// ---------- Keeper (metres, seconds, ms) ----------
// He moves only along his line in front of the goal, following the ball's side late. A shot at the
// mouth gets one seeded roll: saved, he dives at it after his reaction time and catches it within
// reach; beaten, he dives the wrong way and can't touch it. Then he holds it and throws it out.

/** He stands this far in front of the goal line. */
export const KEEPER_LINE_GAP = 0.8
/** His line reaches this far past each post. */
export const KEEPER_SIDE = 0.5
/** Moving along his line, in m/s. */
export const KEEPER_SPEED = 4.5
export const KEEPER_ACCEL = 25
export const KEEPER_DECEL = 35
export const KEEPER_RADIUS = 0.35
/** He stands this share of the ball's distance from the goal's middle across, toward its side. */
export const KEEPER_TRACK = 0.3
/** He slows down within this distance of where he wants to stand. */
export const KEEPER_ARRIVE = 0.5
/** How late he follows the ball, and how long after a shot he starts his dive. */
export const KEEPER_REACTION: Ms = 150
/** Diving, in m/s and m/s². */
export const KEEPER_DIVE_SPEED = 8
export const KEEPER_DIVE_ACCEL = 60
/** Diving for a save, his hands reach this much further than his body. */
export const KEEPER_DIVE_REACH = 0.8
/** A ball whose edge comes this close to his body is caught (if he isn't beaten). */
export const KEEPER_CATCH_MARGIN = 0.1
/** The save chance of a shot at `KEEPER_EASY_SPEED` straight at him. */
export const KEEPER_SAVE_MAX = 1
/** A shot at `KEEPER_HARD_SPEED` keeps this share less of the save chance... */
export const KEEPER_POWER_LOSS = 0.5
/** ...and one half the goal's width away from him (a corner) this share less. Both multiply. */
export const KEEPER_CORNER_LOSS = 0.6
/** Shot speeds (m/s) between which the power counts, from none to all of it. */
export const KEEPER_EASY_SPEED = KICK_MIN_SPEED
export const KEEPER_HARD_SPEED = KICK_MAX_SPEED
/** He holds a caught ball this long before throwing it out. */
export const KEEPER_HOLD: Ms = 1000
/** A throw reaches its target this long after it leaves his hands. */
export const KEEPER_THROW_TIME: Ms = 800
/** With nobody to throw to, he throws this far out in front of him. */
export const KEEPER_THROW_DISTANCE = 10

// ---------- Tackle and Hagy's vision cone ----------
// A kick without the ball, near an opponent who has it, is a tackle: it wins the ball. Inside
// Hagy's cone it's a yellow; outside it, you got away with it.

/** A tackle takes an opponent's ball whose edge is this close to the player's body. */
export const TACKLE_REACH = 0.8
/** How wide Hagy's vision cone is, edge to edge, in radians (70°). */
export const CONE_WIDTH = (70 * Math.PI) / 180
/** How far ahead of his feet his cone reaches. */
export const CONE_DEPTH = 12

// ---------- Cards ----------

/** Yellows that make a red (and end the run). Upgrades add one (task 30). */
export const YELLOWS_FOR_RED = 2
/** After a yellow, the player can't be caught for this long (he blinks). */
export const CARD_PROTECTION: Ms = 2000
/** One blink while protected: shown for half of it, hidden for the other half. */
export const PROTECTION_BLINK: Ms = 200

// ---------- Run ----------

/** Points for a goal. */
export const GOAL_POINTS = 100

// ---------- Touch controls (CSS px) ----------

/** A stick thumb this close to where it landed counts as standing still. */
export const STICK_DEAD_ZONE = 8
/** A stick thumb this far from where it landed (or further) is full speed. The drawn ring's radius. */
export const STICK_MAX_RADIUS = 56
/** A finger landing this far outside a drawn button's circle still presses it. */
export const BUTTON_SLOP = 12

// ---------- Render quality (ms, frames) ----------
// A frame-time monitor drops the particle level one step at a time when frames run slow, and
// never raises it again in that page load (so a slow phone doesn't flicker between levels).

/** Frames averaged for each judgement. */
export const QUALITY_WINDOW = 60
/** A window whose frames average longer than this (below about 45 FPS) drops one level. */
export const QUALITY_SLOW_FRAME: Ms = 22
/** Frames ignored first after the page loads (start-up and decoding hitches). */
export const QUALITY_WARMUP = 30
