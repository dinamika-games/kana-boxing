# Kana Boxing

Box and learn the letters of the Japanese alphabet.

A kana shows up — hiragana or katakana — with four readings, all of them real readings (Hepburn: shi, chi, tsu, fu): the right one, that of a kana which looks or sounds alike, and two of other kana of the level.
Each reading sits on a punch: **left hook, right hook, left uppercut, right uppercut**.
Throw the right punch in time, and your boxer lands it on the opponent; pick wrong or too late, and you take one on the chin.
Knock out the opponent to win the level and open the next one.

* **Motion controls:** stand 2.5–3 m in front of the webcam, with your whole body in the picture, and really throw the punches.
  The vision is that of [Auslender](../auslender): RTMO finds you, RTMPose-t follows you on every frame, and Auslender's trained move classifier (XGBoost) recognizes the hooks and uppercuts.
  Without a camera, use the keys (Q, E, A, D or 1–4) or tap the readings.
* **The time to answer adapts to you:** it shrinks as you answer quickly and grows when the clock beats you; the camera gets more time than the keys.
* **The kana you miss come back more often**, and each level mixes in the kana of the levels before it.
* **19 levels per script:** the rows あ to わ, all basic kana, dakuten and handakuten, the combinations (yōon: kya, sha, cho, ja, …), the title fight, and then three levels of **whole words** (ねこ, がっこう, コーヒー, …).
  A word is read as its kana are written (がっこう "gakkou", コーヒー "koohii", まっちゃ "matcha"), and its wrong readings differ from the right one in one subtle spot only: a kana which looks alike (ねこ "reko"), another vowel or voicing, a missing or an extra small っ ("kite" for きって), a missing long vowel ("gakko"), or a combination read as two kana ("kiyou" for きょう).
  Every level has its own opponent, and the levels open one after another.
* **Sessions:** your progress is saved in the browser (localStorage), per session, so you continue where you stopped.

**No network access.**
Everything (the models, ONNX Runtime, the sounds) is served with the game, and the webcam images are processed in memory and never leave your computer.

## Running

```
npm install
npm run dev        # http://localhost:5173
```

For the production build, `npm run build` puts the game in `dist/`; serve it with `npm run preview`, or any static server which sends the headers
`Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` (with them, ONNX Runtime runs on several threads; without them, on one, slower).
The webcam needs `localhost` or HTTPS.

## Development

* `npm test` runs the tests, among them the parity tests of the vision ported from Auslender (the XGBoost trees and the move features against the cases of its training, and RTMO and RTMPose on its test picture).
* `npm run typecheck` checks the types.
* `?demo=fight` starts a fight at once; `?demo=pose` lets you step the boxers from the console (`kb.arena.player.play("hook_left"); kb.step(0.05)`).

The code:

* `src/vision/`: the pose estimation and the move classifier, ported from Auslender's `scenes/vision/core/` (C#); they run in a web worker.
* `src/kana/`: the kana, the levels, the questions and the adaptive timing.
* `src/game/`: the arena, the boxers (procedural, posed by inverse kinematics), the sounds (synthesized) and the fight.
* `src/storage.ts`: the sessions.
* `public/models/`: the models, from Auslender, with their licenses (RTMO and RTMPose: Apache-2.0).
