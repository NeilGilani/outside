# OUTSIDE.

**The world is still yours.**

Cancer treatment can keep someone indoors all winter. Often the hard part of going out is not knowing: is there anywhere to sit, are there stairs, how far is it really?

With OUTSIDE, a family member walks the route first with their phone camera. The app finds the places to rest, the shelter, the stairs, and the things in the way. It turns them into a short outing that fits one person: how far they like to go before sitting down, how they get around, how they feel about the cold, and how they are today.

![An example plan, made from sample data](docs/plan.jpg)

*An example plan, made from sample data.*

## Try it

**[Open OUTSIDE](https://neilgilani.github.io/outside/)** on a phone or a laptop with a camera.

Or run it yourself:

```bash
npm install
npm run build
npm start
```

Then open http://localhost:4800. The first visit downloads about 53 MB of models, and on a computer another 57 MB in the background for exact outlines. After that it opens and sees with no signal.

- A phone only allows the camera on an `https` page.
- No camera, or can't walk right now? Choose **Use a video of the walk instead**.
- During the walk, tap the words at the top centre to see what the models see, and how long each look takes.

## How it sees

Everything runs in the browser, on the device's own graphics chip. No picture is uploaded.

| Model | What it is for |
| --- | --- |
| D-FINE S (Objects365) | Finds benches, chairs, awnings, cones, people |
| EfficientViT-Seg B2 (ADE20K) | Labels every part of the picture. This is how stairs, rails, doors, sky, and ceilings are found |
| SlimSAM | Traces the exact edge of one object, when the camera is steady. Computers and Android phones only. It loads in the background and is ready from the second scan |

The first two models run on a small WebGPU engine written for this project ([src/engine.ts](src/engine.ts)). The usual runtime needs more than 2 GB of memory in Safari's engine, which every iPhone browser uses, and iPhones close a page long before that. [tools/pack.py](tools/pack.py) turns each model into a list of steps and its weights, and the engine runs each step as a short graphics program. On test pictures its finds match the original models to within 0.02 in score. Both models together take about 140 MB.

On a MacBook with an M5 Pro, one look with each model takes about 35 ms in total, in Chrome and in Safari's engine. Without a usable graphics chip the app falls back to the processor, which takes one to two seconds on the first visit and is only good for a slow, careful scan.

If the phone closes the page in the middle of a walk, the walk is still there when it opens again.

Between looks, the app measures how the camera moved and moves the outlines with it.

**It doesn't pretend to be sure.** One look is never enough. A thing has to be seen several times, or by two models that agree, before the app names it. Otherwise it asks. Doors are always a question. Every place in a plan says whether it was *Checked by you*, *Seen by the camera*, or *Not sure yet*.

## How it plans

- **The map** is drawn from the walk itself: footsteps from the motion sensor, direction from the compass, corrected by GPS when GPS is good. If the phone can't measure it, you say how far it was, and the map says so.
- **The rests** are placed so no stretch is longer than the person likes, whenever the seats allow it. If they don't, the plan says so.
- **Stairs** end the route early for someone who can't use them, unless there is a ramp or an elevator close by.
- **"How is Grandma today?"** changes the whole plan. A tired day turns back sooner.
- **The hour** comes from the live forecast: the warmest, driest, lightest one ahead.
- **Family** open the plan from a link, add notes, say they're coming, and send it back. There is no account and no server. The plan travels inside the link itself.

Clew, the companion, reacts to what the app is really doing. It watches the thing the camera has found. It smiles at a bench, lowers its ears at stairs, asks when the app isn't sure, and walks the route on the map.

## What it does not do

- It is not medical advice. It can't tell whether going out is right for someone. That is a question for their care team.
- The camera can miss things: ice, a small step, a rail in shadow. Walk the route yourself first.
- Distances are estimates.

## What leaves the device

Only the approximate location of the walk, to get the forecast from Open-Meteo, and a place name if you search for one. Photos, plans, and names stay on the phone unless you share a link. Photos are not included in the link.

## Tests

`npm test` runs 27 checks on the planner, the weather choices, the share links, the object tracker, and the step counter.

## Made with

- [D-FINE](https://github.com/Peterande/D-FINE), from the [Objects365 small model](https://huggingface.co/onnx-community/dfine_s_obj365-ONNX). Apache-2.0
- [EfficientViT](https://github.com/mit-han-lab/efficientvit), from [han-cai/efficientvit-seg](https://huggingface.co/han-cai/efficientvit-seg). Apache-2.0. Changed here: its 150 classes are grouped into the 14 this app needs
- [SlimSAM](https://github.com/czg1225/SlimSAM), from the [77 uniform model](https://huggingface.co/Xenova/slimsam-77-uniform). Apache-2.0
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime). MIT
- [Hedvig Letters Serif](https://fontsource.org/fonts/hedvig-letters-serif) and [Atkinson Hyperlegible Next](https://www.brailleinstitute.org/freefont/), a typeface made for people with low vision. SIL Open Font License
- Weather and place search by [Open-Meteo](https://open-meteo.com). CC BY 4.0

The Apache licence is in [public/licenses](public/licenses/Apache-2.0.txt). Clew, the snow, and every object on the map were modelled and rendered for this project in Blender.

Built with the help of Claude Code.
