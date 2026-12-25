# Contributing

Thank you for helping. `main` changes only through pull requests that the owner merges.

1. Fork the repository and make a branch.
2. Change something, and try it with `demo.cmd` or your own camera.
3. Open a pull request. Say what changed and on which camera model you tried it.

| You want to | Look at |
|---|---|
| add a camera model | `web/models.js`, usually one line |
| change the page | `web/`, plain JavaScript, no build step: edit and reload |
| change the engine | `engine/src` after running `scripts\build-engine.ps1`. Commit there, then add `git format-patch -1` to `engine/patches` with the next number |

**Never include** your `data` folder, `config.yaml`, engine logs with `xiaomi: debug`, device IDs or account IDs.
