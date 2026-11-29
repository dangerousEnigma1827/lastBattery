# Last Battery — Art Direction Brief (visual target v1)

Status: **draft for approval** (Phase 5 visual prototype, revision 2). Built with the `create-game-assets` brief.

## Game frame

- **Player fantasy:** the last suit with power, walking a lived-in working ship and deciding who gets out.
- **Core verbs:** walk, enter rooms (costs battery), rescue (costs battery), launch.
- **Renderer:** Canvas 2D, hand-coded illustration. No engine, no sprite sheets needed for the prototype.
- **Camera / view:** 3/4 top-down. The floor is seen from above without foreshortening, heights are drawn straight up, and the camera looks north. One projection everywhere: `screen = (x, y − height)`.
- **Scale:** 1 cell = 1 m. Astronaut 1.55 m (0.55 m shoulders, 0.62 m helmet); walls 2.4 m; cut-away front walls 0.45 m; doors and corridors 2 m. Full reference: `docs/world-scale.md`. The camera shows about 21 × 12.5 cells and frames 2 m north of the player's feet.

## Visual system

| Axis | Rule |
|---|---|
| Shape | Rounded and friendly for crew and suits; chamfered, bolted and practical for the ship. No sharp sci-fi spikes. |
| Silhouette | Astronaut = large round helmet + visor + backpack + stubby limbs. Facing must read from the visor and backpack alone. |
| Value | Three bands: dark (wall tops, shadows), mid (floors, machinery), light (wall panels, suits). Characters are the lightest or most saturated thing in their area. |
| Colour | Warm ivory hull panels; each room has its own floor material and one accent colour. Accents are used sparingly: hazard amber, medical red, signal teal. |
| Edge | Clean vector shapes, soft 1-px darker outlines on characters only; bevel highlights on top edges instead of outlines on the environment. |
| Material | Painted composite panels (matte), brushed steel (fine streaks), rubber and vinyl floors (flat with subtle wear), glass (cool reflection band), cloth (soft gradient). |
| Light | One key light from the north-west, warm (#fff1d6). Shadows fall to the south-east, soft. Room light pools are baked into floors; glow only on screens, status LEDs and the pod. |
| Detail | Highest near the player's path: back walls (screens, signs, pipes), props and characters. Floors are quiet. |
| Motion | Calm and weighty: breathing, slow fans, scrolling monitors, a gentle walk bob. One satisfying beam on rescue. |

### Palette roles

| Role | Swatch |
|---|---|
| Hull panel / shade / baseboard | `#ebe4d6` / `#cfc6b4` / `#8b8274` |
| Wall top (steel) / bevel / edge | `#5f656e` / `#8d949d` / `#33373d` |
| Space | `#160f2a` → `#07080f` with sparse stars |
| Hazard amber | `#e3a72f` |
| Medical red / teal | `#d64545` / `#2a9d8f` |
| Player suit / accent / visor | `#f5f2ea` / `#e2701d` / amber `#ffc766 → #9c4f0f` |

### Room identities (floor · accent)

Medbay mint tile · teal + red cross · Engine diamond plate · hazard amber · Reactor copper grating · orange under-glow · Control walnut panels · brass · Comms terracotta rubber · signal teal · Lab sage vinyl · violet · Storage ochre-painted steel · stencil black · Cargo worn yellow steel · amber · Crew quarters warm wood · rug red · Cryo frost tile · ice blue · Escape pod white with orange chevrons.

### Explicit exclusions

No black-and-neon-blue default look, glowing outlines around everything, flat untextured rectangles, generic HUD-style dashboards painted on walls, or Among Us shapes, colours and characters (our visor is amber and wide, the helmet is separate from the body, and there's a visible battery backpack).

## Technical contract

- Static pieces (floors, wall runs, props) are pre-rendered once per map and scale into cached canvases. Only characters, doors, screens and particles draw every frame.
- Draw order: floors → (walls, doors, props, characters) sorted by base y → occluded-character silhouettes → particles → vignette.
- Collision is unchanged: only the feet box collides; everything drawn above the feet is visual.

## Composition rules (revision 2)

- **Rooms are zoned:** each room has a purpose zone along its back wall (the bed bay in the Medbay, seats around the hatch in the pod), a landmark (diagnostic pod, airlock hatch), supporting furniture along the side walls, and an open working area in the middle with a floor feature.
- **Walls respond to furniture:** fixtures are placed above what stands in front of them (bed → vitals unit, diagnostic pod → equipment panel, desk → display, seats → safety placards). Pilasters every 3 m give the rest of the wall its rhythm.
- **Leading lines and light:** floor paths run from the doors to the room's centre, and warm light spills through open doorways.
- **Every surface is layered:** cornice, cove light, panels, mid-rail, wainscot and baseboard on walls; a perimeter band, zones and an inlay on floors.

## Interface (Phase 7)

The UI is made of the ship's own materials, never of web-app parts.

| Element | Rule |
|---|---|
| Menus and overlays | Ivory hull plates (`#ebe4d6`) in a steel frame, chamfered top-left and bottom-right corners. No pill shapes, no glass blur, no blue. |
| HUD | Dark steel instrument modules (`#2b2830`). Battery top-left as a battery pack (one cell per charge). Crew top-right as helmets in each astronaut's suit colour. Room sign at the top centre in the room's accent colour. |
| Type | Lilita One for titles, numbers, buttons and in-world signs (`DISPLAY_FONT`); Nunito 650–900 for reading text. Both self-hosted (OFL). Sentence case everywhere except floor stencils. |
| Buttons | Console keys: a chamfered face with a lip that presses down. The main action is suit orange, a destructive one is alarm red, the rest are ivory. Focus and hover show an amber chevron cursor; Up and Down move it. |
| Keys | Keycaps share one style in the DOM and in the world (the E above a target). |
| Colour meaning | Charge green = battery and "free"; amber = cost or warning; red = alarm (pod lost, empty battery). Never colour alone: every signal also has an icon or words. |
| Motion | One orchestrated moment per screen: the airlock opening on a run, plates settling in, the Optimal stamp. Feedback motion answers the player: battery jolt and drain, helmet pop on rescue. Reduced motion turns all of it off. |
