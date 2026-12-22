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

## Being kind

- The clock is stopped until you move, so planning is free.
- Being snuffed costs the take, never a past self.
- Running out of selves keeps the others: redo the last take or peel one back.
- Hints mark where the authored solution blows each self, not when.

## Adding a room

Rooms are text in `src/levels.ts`; the legend is at the top of that file. Each needs a `solution`: one script per self, oldest first.

```
R3   walk right three cells      w2   wait two steps
x    blow now                    ~    stand until time runs out
```

`npm test` plays it and insists it is cleared by the last self and not before. `node tests/solve.ts <index> <selves>` looks for shortcuts; run it with one self fewer than the room allows and hope for *impossible*. A room with a ×*n* hat always needs *n* links, counting kegs.

## Art direction

- One warm hero (copper), one cool memory (mint), one enemy (rose), one warning (hazard yellow). Nothing else gets those colours.
- Heat has a colour. Links burn orange, gold, rose, violet, blue, so you can read a chain without the numbers.
- Three acts: scullery plum, boilerworks blue, furnace charcoal. Each has its own thing on the walls.
- Thick ink outline, flat fills, one highlight. If a detail doesn't read at half size, it goes.
- As little writing as possible, and all of it lower case in spirit.
