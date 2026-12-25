# RoboBaton NEO Gesture Recognition Christmas Demo

Two hand tracking demos for RoboBaton NEO. Both use the same camera stream and 7,021 particles.

## Classic

Open your palm to form a Christmas tree. Make a fist to turn it into a RoboBaton NEO board.

<p align="center">
  <img src="docs/classic.jpg" width="560" alt="Classic mode showing a particle Christmas tree and a RoboBaton NEO board">
</p>

## AR

Grow a tree above your palm, pinch to place RoboBaton NEO on your fingertip, or make a fist to gather the particles into a golden ball.

<p align="center">
  <img src="docs/ar.jpg" width="760" alt="Open palm, pinch and fist with their corresponding AR effects">
</p>

## Quick Start

Use **Python 3.10+** and **Chrome or Edge**. Run all commands in the same Python environment.

**Camera setup** — Connect NEO via USB. Download the [NEO SDK](https://github.com/myrobotproject/RoboBaton_Neo_SDK) and run `python -m pip install ./SDK/python` from the SDK root. Skip this step for the keyboard demo.

**First run** — Open a terminal in the project folder and prepare both modes once.

```sh
python prepare.py
```

**Launch** — Choose either mode. The browser opens automatically.

| Mode | Command | Default address |
| --- | --- | --- |
| Classic | `python server.py` | `http://127.0.0.1:8766/` |
| AR | `python server.py --ar` | `http://127.0.0.1:8766/ar/` |

The terminal shows both addresses. Open either one while the server is running. Press **Ctrl+C** to stop both modes.

## Controls

| Gesture | Classic | AR |
| --- | --- | --- |
| Open palm | Christmas tree | Tree above your palm |
| Fist | NEO board | Golden energy ball |
| Pinch thumb and index finger | — | NEO board at your fingertip |

**1** and **2** show the tree and NEO. **Space** switches between them. Drag to rotate.

| Key | Action |
| --- | --- |
| **C** | Toggle camera preview |
| **F** | Toggle fullscreen |
| **H** | Hide or show controls |
| **R** / **V** | Rotate the camera / change framing (AR only) |
| **Esc** | Close the preview and restore controls |

<details>
<summary>Optional setup</summary>

- **Offline setup** — Save [Three.js](https://registry.npmjs.org/three/-/three-0.174.0.tgz), [MediaPipe Vision](https://registry.npmjs.org/@mediapipe/tasks-vision/-/tasks-vision-0.10.22-rc.20250304.tgz) and the [hand model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) in one folder. Run `python prepare.py --from-dir path/to/downloads`.
- **Windows x64 without WebGL** — Run `python prepare.py --cpu` for local tracking. For offline use, add the [CPU package](https://files.pythonhosted.org/packages/b3/e6/6dfe1e42762837831be891206f7a860acb5f6df56c0b911c03d58b6adcbf/mediapipe-1.5.0-py3-none-win_amd64.whl) to the same folder and pass `--cpu` with `--from-dir`.
- **H.264 or H.265** — Install PyAV with `python -m pip install av`.
- **Camera** — The server requests 30 FPS from `192.168.11.1`. Use `--fps 0` to keep the current rate. Close other NEO viewers before starting.
- **Keyboard demo** — Add `?demo=1` to either address to skip camera access.
- **CPU tracking** — After preparing the CPU package, add `?cpu=1` to either address.

</details>
