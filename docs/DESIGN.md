# Design notes

## The idea

Bomb games teach one reflex: drop it and run. This one is built on the opposite reflex. You are the thing that goes off, it doesn't hurt, and the best place to be is inside your own last explosion.

Three rules carry everything:

1. **Eight seconds, then again.** Your last take plays beside you.
2. **A blast sets off whoever it touches**, a beat later and one stronger.
3. **Strength is reach.** A blast of strength *n* fills every cell within *n* + 1 steps, walked, not measured in a straight line.

Rule 2 makes *when* matter, rule 3 makes *where* matter, and rule 1 means the only person you can coordinate with is yourself.

## The numbers

| | |
| --- | --- |
| Loop | 480 ticks, 8 s, four bars at 120 BPM |
| Walking | 10 ticks a cell |
| Wave | 2 ticks a cell; a cell stays hot for 10 more |
| Link | 5 ticks between being caught and going off |
| Pacing imps | 24 ticks a cell |

Two selves caught by the same blast are the *same* link. That one decision is why chains are puzzles: ×4 needs a line where each self reaches the next and nobody reaches two ahead. The tightest spacing is 0, 1, 3, 5, 8.

If a wave is already on its way when you press the button, or when your eight seconds run out, it does the job instead. You never lose a link to a button pressed a hair early.

Past selves are recordings of *positions*. They walk through crates and gates that aren't open this time round, and imps can't touch them. A chain can set one off early, which cuts its take short for this loop only.

## Showing the rule

Before each take the game runs the past selves on their own (`forecast` in `rooms/src/sim.ts`) and draws what they will really do: when, where, and at what strength. The live outline uses the same forecast, so stepping into a past self's blast visibly grows your reach. The puzzle is meant to be *what should I do*, never *what will happen*.

## The night shift

The rooms ask *what should I do*. The night shift asks *can I do it with a welder behind me*. Same kettle, same rule that blasts set you off, but the clock never stops and nothing rewinds.

- A take is only as long as you made it: blow after two seconds and that self loops every two. Every loop is rounded up to a whole beat of the band, so selves drift in and out of step in time with the music.
- You choose where your past goes off by where you walk now. The floor fills up with your own habits.
- Rivals keep their bombs and their brains from the original game. Your steam is safe to you, so the thing to fear is always somebody else's.
- It has lives, but running out only costs the floor.

The floors keep the original tile sets, blocks, rivals and King. The rooms use the same painters (`shared/art/`), so the two modes look like one place.

## The King

He keeps his mouth shut until he has stomped, then gapes for exactly one bar (`GAPE`). Stomps are marked on the tape. So a boss room asks for three things at once: somewhere safe to be at the stomp, a chain long enough for his number, and the last link landing while he's winded.

## Being kind

- The clock is stopped until you move, so planning is free.
- Being snuffed costs the take, never a past self.
- Keys held through a rewind are ignored until pressed again, so one mistake can't repeat itself.
- Running out of selves keeps the others: redo the last take or peel one back.
- Hints mark where the authored solution blows each self, not when.

## Adding a room

Rooms are text in `rooms/src/levels.ts`; the legend is at the top of that file. Each needs a `solution`: one script per self, oldest first.

```
R3   walk right three cells      w2   wait two steps
x    blow now                    ~    stand until time runs out
```

`npm test` plays it and insists it is cleared by the last self and not before. `node rooms/tests/solve.ts <index> <selves>` looks for shortcuts; run it with one self fewer than the room allows and hope for *impossible*. A room with a ×*n* hat always needs *n* links, counting kegs.

## What playtesting changed

A blind first run (an AI player working from screenshots alone, so good at arithmetic and no judge of feel) cleared everything without hints and complained about the right things. Since then: the chained outline and forecasts, the King's gape (he used to be beatable before his first stomp), the stale-key rule, encores after every room so the skip button always means the same thing, pacing imps' beats drawn on the floor, gentler timing in Rush Hour, a new order, and two more rooms (Draught, Party Line). Still open: difficulty and pacing for human hands, and how the band sounds.

## Art direction

- One warm hero (copper), one cool memory (mint), one warning (hazard yellow). Enemies are the loud ones: pink valve-imps, green piston-imps.
- Heat has a colour. Links burn orange, gold, rose, violet, blue, so you can read a chain without the numbers.
- Three acts: scullery plum, boilerworks blue, furnace charcoal. Each has its own thing on the walls.
- Thick ink outline, flat fills, one highlight. If a detail doesn't read at half size, it goes.
- As little writing as possible, and all of it lower case in spirit.
