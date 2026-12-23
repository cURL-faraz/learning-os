# Third-party notices

## Excalifont

`src/boards/font/excalifont-latin.woff2`, unmodified, from the npm package `@excalidraw/excalidraw` 0.18.1. SIL Open Font License 1.1, in [src/boards/font/OFL.txt](src/boards/font/OFL.txt).

## Excalidraw

`src/boards/rough.ts` follows how Excalidraw 0.18.1 draws its shapes with roughjs (corner radius, roughness by size, elbow corners, arrow heads), and `src/boards/excalidraw.ts` writes its file format. https://github.com/excalidraw/excalidraw

```
MIT License

Copyright (c) 2020 Excalidraw

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## waku-agent

The style rules for boards, including the pastel fills in `src/boards/palette.ts`, follow the board guide by Sean Chen: `.claude/skills/excalidraw/SKILL.md` and `scripts/whiteboard/style.py` at commit 0cc6303311491a36f84a662304b30acfcf658c51. https://github.com/ShenSeanChen/waku-agent

```
MIT License

Copyright (c) 2026 Shen (Sean) Chen (ShenSeanChen)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Pyodide

Pyodide 314.0.8, unmodified, from the npm package `pyodide`. The build copies four of its files to `public/runner`. Mozilla Public License 2.0; source at https://github.com/pyodide/pyodide/tree/314.0.8. It contains Python and its standard library, under the PSF License: https://docs.python.org/3/license.html
