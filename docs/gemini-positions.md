# Gemini on the test positions

One row per run of `measure-claude.ts --positions --provider gemini` (step 3 of the Gemini provider): right answers, the median time per call and its slowest, median thinking tokens, and the cost. Compare with docs/claude-positions.md.

| Run | Model | Thinking | Persona | Right | Median s/call | Slowest s | Median thinking tokens | Cost | Missed |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-17T14-19-04-gemini-v1-3.8-flash-default-positions | gemini-3.8-flash | default | expert | 47/48 | 11.5 | 105.8 | 211 | $0.204 | menace 2/3 |
| 2026-12-17T14-31-38-gemini-v1-3.8-flash-low-positions | gemini-3.8-flash | low | expert | 47/48 | 4.9 | 59.0 | 92 | $0.144 | no pointless chump 2/3 |
| 2026-12-17T14-37-51-gemini-v1-3.8-flash-high-positions | gemini-3.8-flash | high | expert | 45/48 | 7.4 | 123.0 | 515 | $0.471 | menace 0/3 |

## What the first three runs show (17 December 2026)

Gemini 3.8 Flash takes `thinkingLevel` low, medium or high (minimal is refused); the default's level isn't stated. The three runs went one after another, the same morning: Claude's comparable run is v13 with the Expert, 44/45 on the 15 positions of then, at a median 2.2 s per call (90th percentile 3.1 s).

| Thinking | Right | 25th / median / 75th / 90th percentile s per call | Calls over 20 s | Median thinking tokens |
|---|---|---|---|---|
| default | 47/48 | 6.0 / 11.5 / 17.8 / 23.7 | 9 of 48 | 211 |
| low | 47/48 | 2.8 / 4.4 / 8.5 / 16.4 | 3 of 48 | 92 |
| high | 45/48 | 4.9 / 7.0 / 12.5 / 40.0 | 9 of 48 | 515 |

The time isn't the thinking: the default thought less than high and was slower, and one-line calls ("reply ok", 75 thinking tokens) took 2 s, 22 s and 55 s. Most of Gemini's wait is on Google's side and varies widely from call to call. Low thinking was the fastest and as right as the default, on one run each: a sample this small can't separate the levels' quality, only their spread of times.

## Claude's effort, the same day

The same 16 positions, Expert, 3 tries each, prompt v13 on claude-sonnet-5-5 (rows in docs/claude-positions.md):

| Effort | Right | 25th / median / 90th percentile s per call | Median output tokens |
|---|---|---|---|
| low | 48/48 | 1.1 / 1.4 / 2.3 | 132 |
| medium | 48/48 | 1.4 / 1.8 / 2.5 | 156 |
| high (Sonnet 5.5's default) | 46/48 | 1.7 / 2.2 / 3.0 | 203 |

So the app's defaults (Settings, "Thinking"): Claude at medium, as right as high here and a little faster, short of low for the long boards the positions don't test; Gemini at low. Even at low, Gemini's median wait is about three times Claude's, and its slow calls far slower.
