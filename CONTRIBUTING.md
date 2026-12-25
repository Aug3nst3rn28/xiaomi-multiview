# Contributing

Thank you for helping. `main` changes only through pull requests that the owner merges.

1. Fork the repository and make a branch.
2. Change something, and build it with `scripts\build-engine.ps1`, and try `Multiview.exe` with your own camera.
3. Open a pull request. Say what changed and on which camera model you tried it.

| You want to | Look at |
|---|---|
| add a camera model | `web/models.js`, usually one line |
| change the page | `web/`, plain JavaScript. The build puts it into `Multiview.exe` |
| change the engine | `engine/src` after running `scripts\build-engine.ps1`. Commit there, then add `git format-patch -1` to `engine/patches` with the next number |

**Never include** your `data` folder, `config.yaml`, `multiview.log`, device IDs or account IDs.
