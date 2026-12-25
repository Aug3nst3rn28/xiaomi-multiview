# How the cameras talk

Notes for people who want to add a feature or a model. "The old app" is Xiaomi Camera Viewer 1.5.3.2 for Windows.

## Camera commands

Sent inside the encrypted session. From the old app, unless marked.

| Code | Purpose | Body |
|---|---|---|
| `0x102` | start video, also ends a playback | old app: empty. Second lens (go2rtc): `{"videoquality":-1,"videoquality2":3,"enableaudio":1}`. Both: `{"videoquality":3,"videoquality2":3,"enableaudio":1}` |
| `0x103` | stop video | empty |
| `0x104` / `0x105` | sound on / off | empty |
| `0x109` | change quality | `{"videoquality":N}`: 0 auto, 1 SD, 2 or 3 HD by model |
| `0x10D` | SD playback | `{"sessionid","starttime","endtime","autoswitchtolive","offset","speed"}`: both first fields are the start of the clip, `endtime` 0, `offset` in seconds, `speed` 1, 4 or 16 |
| `0x10E` | answer to it | `{"id","status":"filefound" or "filenotfound"}` |
| `0x10F` | playback speed | `{"sessionid","speed"}` |
| `0x112` | motor | `{"operation":N}`: 1 left, 2 right, 3 up, 4 down; repeat every 300 ms |

**SD card, file channel (RDT, transport channel 1).** All numbers are little-endian, 32-bit.

| Request | Bytes | Answer |
|---|---|---|
| List of clips | `6`. For another lens: `6`, `24`, then 24 bytes with the channel at 8 | `6`, size, 4 bytes, then 8 bytes per clip: start time, and length in seconds (low byte) plus `0x100` for movement |
| One clip | `1`, `12`, start time, `0`, channel | `1`, size, then an MP4 |

The old app asks for the list 500 ms after video starts, and again every 91 seconds.

**Media header** (32 bytes): size, codec, number, flags, time in ms (64-bit), clock time in seconds, reserved. Flag bit 11 marks a picture from the SD card.

HD number: C400 `2`, C300 Dual `3`.

## Connecting over the internet

The cloud call `/v2/device/miss_get_vendor` returns the camera's P2P ID, the server list (`init_string`) and keys. UDP port 32100. Every message is `F1`, code, 2-byte length, body.

| Step | Direct | Relay |
|---|---|---|
| 1 | `00` hello, `20` find camera → servers | `67` list relays → servers |
| 2 | `21` found, `40` address ← servers | `70` hello, `72` port → relay |
| 3 | `41` punch ↔ camera | `80` request → servers |
| 4 | `42` ready ← camera | `82` go there ← servers, `83` mark → relay |
| 5 | | `84` ready ← relay |

The relay search starts 250 ms after the camera is found. Code: `pkg/xiaomi/miss/cs2/remote.go` in patch 4.

## Cloud calls

| Need | Call |
|---|---|
| Cameras | `/v2/home/device_list_page`, `/v2/user/get_device_cnt`, `/v2/home/home_device_list` |
| Rooms | `/v2/homeroom/gethome` |
| Read or change a setting | `/miotspec/prop/get`, `/miotspec/prop/set` |
| Events | `/common/app/get/eventlist` |
| Event thumbnail | `/common/app/v1/img` |
| Event video | `/common/app/m3u8` |
| Cloud plan | `/common/app/vip/status` |

Event calls go to `https://[region.]business.smartcamera.api.io.mi.com`, the rest to `https://[region.]api.io.mi.com/app`.

## Camera settings (service.property)

| Setting | C400 | C300 Dual |
|---|---|---|
| Camera on (false = asleep) | 2.1 | 2.1 |
| PTZ lens on / fixed lens on | | 23.2 / 23.1 |
| Night vision | 2.3 | 2.3 |
| Flip picture | 2.2 | 2.4 |
| Follow motion / follow people | 2.8 | 2.9 |
| SD-card status | 4.1 | 3.1 |
| Status light | 3.1 | 4.1 |
| Motion detection | 5.1 | 5.1 |
| Speaker volume | | 6.1 |
| Favourite position | | 18.2 |
