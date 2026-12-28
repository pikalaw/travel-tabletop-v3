# Analysis

Questions about playing the game, answered with measurements: which decks do what, how matchups
go, what a game file shows. The app's own design and its measurements live in [docs/](../docs/README.md).

| Analysis | Question | Answer in one line | Date |
|---|---|---|---|
| [Army growth](./army-growth.md) | Which decks put the most creatures on the battlefield, fastest? | Aang + Warriors + Insurgent (1): about 5.7 creatures by turn 8 and 7.4 by turn 10, unopposed | 2026-12-28 |
| [Deck log](./deck-log.md) | Which decks are worth playing, going by real games? | Warriors + Alliance (1) + Insurgent (2): won on turn 17, one game | 2026-12-28 |

## How an analysis is laid out

- **One file per question**, named for its topic (`army-growth.md`), not for when it was asked. A
  later run of the same question updates that file and adds a line to its history.
- **Each file opens with the question, the answer and how sure it is**, then the method, the results
  and what they don't show.
- **Numbers come from a script**, `scripts/<topic>.ts`, whose header gives the command that
  reproduces them. Its raw output is kept in `data/<topic>/`.
- **No AI model plays unless the file says so**, with the model and what the run cost.
