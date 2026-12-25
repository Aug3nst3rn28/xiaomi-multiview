<div align="center">

# Multiview

**See every Xiaomi camera in one Windows window, with both lenses of dual cameras.**

[![Download](https://img.shields.io/github/v/release/Aug3nst3rn28/xiaomi-multiview?label=Download&color=f2b33d)](https://github.com/Aug3nst3rn28/xiaomi-multiview/releases/latest)
[![Stars](https://img.shields.io/github/stars/Aug3nst3rn28/xiaomi-multiview?style=flat&color=f2b33d)](https://github.com/Aug3nst3rn28/xiaomi-multiview/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-lightgrey)](LICENSE)

**[Download Multiview.exe](https://github.com/Aug3nst3rn28/xiaomi-multiview/releases/latest/download/Multiview.exe)** · one file, nothing to install

![Live view with both lenses of a dual camera side by side](docs/live.png)

</div>

Xiaomi's own Windows viewer is from 2022 and shows only one lens of a dual camera. Multiview shows all of them.

| | Xiaomi Camera Viewer 1.5 | Multiview |
|---|---|---|
| Both lenses of a dual camera | no | **yes, side by side** |
| Cameras at another place, no port forwarding | yes | yes |
| Shared cameras and homes | yes | yes |
| Pan and tilt, sound, photo, recording | yes | yes |
| SD-card playback at ×1, ×4, ×16 | yes | yes (new, please report how it goes) |
| Fits wide and tall windows | no | yes |
| Cloud events | yes | not yet |
| Open source | no | yes, MIT |

![Recordings with a timeline for each lens](docs/recordings.png)

*The cameras in these pictures are drawings.*

## Get started

1. Download **[Multiview.exe](https://github.com/Aug3nst3rn28/xiaomi-multiview/releases/latest/download/Multiview.exe)** and double-click it.
2. Windows may say "Windows protected your PC", because the program is not signed. Choose **More info**, then **Run anyway**. You can compare its SHA-256 with the one on the release page, or build it yourself.
3. Sign in on Xiaomi's own page, by link or QR code, with your Mi Home account.

Needs Windows 10 or 11 (64-bit) and Google Chrome, which plays the cameras' H.265 video.

**Does it help you? [Give it a star](https://github.com/Aug3nst3rn28/xiaomi-multiview), so that other camera owners find it.**

## Window, background and theme

- **No extra window.** While Multiview runs, it has an icon beside the clock. Click it to open the window, right-click it to quit. Windows may hide it behind the **^** arrow.
- **Closing the window** asks what to do: **keep running in the background**, so that it opens faster next time, or **quit** completely. Tick **Do not ask again** to keep your answer.
- **Dark or light:** choose Dark, Light or Same as Windows. The camera pictures stay dark in each, so that they are easy to see.

Change the theme and what closing does in **Settings**, under **Window**.

## Update

Right-click the icon beside the clock, choose **Quit Multiview**, then start the new `Multiview.exe`. You stay signed in, and your settings stay too. Version 0.2.0 has no icon: close its black window instead.

## Cameras

| Tested on real cameras | Lenses | |
|---|---|---|
| Xiaomi Smart Camera C400 | 1 | live, pan and tilt |
| Xiaomi Smart Camera C300 Dual | 2 | live, pan and tilt |

[`web/models.js`](web/models.js) has settings for more models, such as CW500 Dual and Outdoor 4 Dual, taken from other projects.
Yours is missing or behaves strangely? [Open an issue](https://github.com/Aug3nst3rn28/xiaomi-multiview/issues/new/choose) with the text from **Test report**.

## Your login and privacy

- There is no server of ours. The program talks to Xiaomi and to your cameras.
- It listens on your PC only (`127.0.0.1`).
- Your Xiaomi login token is kept in `%LOCALAPPDATA%\Multiview\config.yaml`, as **plain text**. Never share that file. **Sign out** in Settings removes the token.
- The test report leaves out names, IDs, addresses and your account.

## Controls

| Live view | Mouse | Key |
|---|---|---|
| Pan and tilt | hold an arrow | arrow keys |
| Enlarge, go back | double-click | F, Esc |
| Sound, photo, record | buttons | M, S, R |
| Recordings on the SD card | clock button | P |

| Recordings | Mouse | Key |
|---|---|---|
| Go to a time | click the timeline | ← → 10 seconds |
| Zoom | wheel or pinch | + - |
| Pause | button | Space |
| Pick a day | date button, a dot marks movement | |

## If something does not work

| | |
|---|---|
| The camera ended the connection | Too many viewers. Close Mi Home or the old viewer |
| Cannot reach Xiaomi | Some campus and office networks block this traffic. Try a phone hotspot |
| Slow over the internet | Switch that view to SD |
| 404 or another version is running | Right-click the Multiview icon beside the clock, choose **Quit Multiview**, and start again. See [Update](#update) |
| A camera at home is slow or does not connect | Windows asks once whether Multiview may use the network: choose **Allow**. To change it later, search Windows for "Allow an app through Windows Firewall" and tick Multiview |
| Something else | `%LOCALAPPDATA%\Multiview\multiview.log` holds the messages of the last run |

## Build it

```
git clone https://github.com/Aug3nst3rn28/xiaomi-multiview
```

- **Build:** `powershell -ExecutionPolicy Bypass -File scripts\build-engine.ps1` (needs Git and Go). The result, `Multiview.exe`, is the whole app.

Pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). How the cameras talk: [docs/PROTOCOL.md](docs/PROTOCOL.md).

## Credits

- [go2rtc](https://github.com/AlexxIT/go2rtc) 1.11.0 by Alexey Khit (MIT) is the engine, with the patches in `engine/patches`. Pan and tilt come from [pull request 2531](https://github.com/AlexxIT/go2rtc/pull/2531) by Bruno Camarneiro and others.
- [xiaomi-camera-viewer](https://github.com/lubos-hnanicek/xiaomi-camera-viewer) by Luboš Hnaníček (MIT): shared homes, one connection for both lenses, SD-card file channel.
- [Xiaomi-cloud-tokens-extractor](https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor) by Piotr Machowski (MIT): sign-in on Xiaomi's page.

An independent project, not affiliated with or endorsed by Xiaomi. Use it only with cameras you are allowed to view.
