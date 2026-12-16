# Third-party notices

DeskAuto for Chrome includes code adapted from these projects.

## browser-use

`src/ax.ts` (reading the page as Chrome's accessibility tree, actions by id, the event-based wait, and the page scripts
in it) is ported from `browser_use/ax.py`, and the working rules in DeskAuto's `chrome-use` skill are adapted from
`browser_use/agent/prompt.py`, of https://github.com/browser-use/browser-use.

MIT License

Copyright (c) 2024 Gregor Zunic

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

## Playwright MCP

The approach of `router.js` (one shared tab shown to Playwright as a whole browser) follows Microsoft's Playwright MCP
extension (https://github.com/microsoft/playwright-mcp, Apache License 2.0); the code was written fresh for DeskAuto.

## Fonts

`fonts/inter.woff2` (Inter, Copyright 2020 The Inter Project Authors), `fonts/bricolage.woff2` (Bricolage Grotesque,
Copyright 2022 The Bricolage Grotesque Project Authors) and `fonts/inconsolata.woff2` (Inconsolata, Copyright 2006
The Inconsolata Project Authors), Latin subsets as served by Google Fonts, are licensed under the SIL Open Font
License, Version 1.1: https://openfontlicense.org
