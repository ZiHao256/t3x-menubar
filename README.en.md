[简体中文](README.md) | **English**

# Menu bar threads

A threads panel in the menu bar (the taskbar's notification area on Windows), laid out after [t3code-bar](https://github.com/eliophan/t3code-bar). The dot on the icon shows the highest-priority status, and a status capsule appears next to it when threads need you. Click it to open a dark panel that lists your threads. Hover over a thread to see its last reply, and click to open it. The panel also shows cost, tokens and limits.

![An "Approval" capsule next to the menu bar icon; the panel lists threads by status, and the hovered row shows its last reply (sample data)](docs/menubar-threads.png)

An extension for [T3 Code Extensions](https://github.com/ZiHao256/t3code-extensions), an unofficial extension host for [T3 Code](https://github.com/pingdotgg/t3code). It needs host 0.17.0 or later. Install it in Settings → Extensions → Browse, or paste `https://github.com/ZiHao256/t3x-menubar` into the URL field there. "Check for updates" offers this repository's latest release, installed after you confirm.

## Features

- **Menu bar**: the T3 Code Extensions logo (in a dark and a light version) with a corner dot that shows the highest-priority status (yellow: approval or limited; violet: input; red: failed; blue: working; green: done). The priority follows t3code-bar: approval > input > working > failed or limited > done. When threads wait for your approval or answer, hit a limit, or fail, a capsule in the same color appears next to it, such as "Approval 2" (failed and limited count together). When threads are only running, or the capsule is off, the count is written next to the icon if there is more than one; done only lights the dot. On Windows the icon sits in the taskbar's notification area with just the logo and the dot; the capsule text and the count go in the first line of the tooltip, and the panel opens on the taskbar's side.
- **Thread list**: click the icon to open the panel. By default threads are sorted by status: approval, input, limited, failed, working, waiting, just finished, then idle threads, the most recent first within each kind. Settings can switch to most recently active first, or to T3's order as in t3code-bar (pinned first, then T3's activity order). Up to 30. Threads you settled or snoozed in T3 and child threads (subagents, delegated threads) aren't listed; when a child thread needs you, it counts on its parent. A side chat gets its own row, marked "Side chat" after the project name, while it needs your approval or answer, is working, waiting or limited, after it fails, and when it has just finished and you haven't opened it; click to open it next to its main thread. Its alerts show on its own row, not on the main thread (both show them while another child thread of the main thread also needs you). Each row shows the project icon (the one you set in T3 or the repository's favicon, or a monogram when there is neither), project name and status (how long it has run, when the limit resets; idle threads show how long ago), then the title, the branch if any, and the provider (the same logo as in T3; hover for the model). Working, approval, input and idle threads have dimmed titles.
- **Environments**: threads, usage and limits cover every environment by default. Threads in other environments get a server icon at the start of the row that shows the environment name as soon as you point at it (as in t3code-bar, threads in the local primary environment aren't marked). Settings can turn off environments you don't want to see.
- **Last reply**: rest the pointer on a thread for half a second to expand its last finished reply in place, with "Last reply · 5m ago". Replies for the local environment come from T3's database; for other environments they are read only when the row expands. A failed thread without a reply shows the error. Once you open it, it is no longer marked as failed, as in T3’s sidebar.
- **Keyboard**: ↑↓ select a thread (the selection expands its reply right away), Return opens it, Esc closes the panel.
- **Usage**: the chart button in the corner opens the usage page, starting on Limits. Cost and token numbers and prices match T3's own usage page, including the model filter set in T3's settings.
  - Limits: the same data as the Limits tab of T3's usage page: how much of the 5-hour, weekly and other windows is left (or used, if you chose that in T3), the pace, and when they reset. The tick on a bar shows how much of the window's time is left. Several accounts of one provider are pooled into one line, with each account listed below it. Limits that couldn't be read are noted at the end.
  - Cost: the total and session count; each provider's cost, sessions and share; a smooth line per provider by day (by hour for 24h, hover for details); totals; and a per-model breakdown.
  - Tokens: processed tokens, a bar by type (uncached input, cache reads and writes, output), each provider's share, the chart and the per-model breakdown.
- **Settings**: the gear in the corner. Turn the status capsule, hover previews and "Mark finished threads you haven't opened" on or off, pick the thread order (By status, Recent, T3 order; in the first two, running threads are ordered by when their run started, so they don't move as output arrives), the dark or light menu bar icon (Auto follows how dark the menu bar or taskbar is), and which environments to show (when there are two or more). They are also in Settings → Extensions, which uses T3's native switches and menus.
- Clicking a thread brings the T3 window to the front and opens it. Right-click the icon for "Open T3 Code".

![The cost tab of the usage page: total, each provider's share and the daily cost chart, with totals and a per-model breakdown further down (sample data)](docs/menubar-usage.png)

## Install with an agent

Paste this to Claude Code, Codex or another coding agent:

```text
Install the T3 Code extension "Menu bar threads" (https://github.com/ZiHao256/t3x-menubar) on this computer (macOS or Windows x64).
1. Check that T3 Code Extensions v0.17.0 or later is installed (`git describe --tags` in its checkout; if it was updated inside the app, go by the host version shown in Settings → Extensions). If it is missing or older, install or update it first by following the "Install with an agent" section of https://github.com/ZiHao256/t3code-extensions/blob/main/README.en.md, and ask me before quitting T3 Code.
2. Open T3 Code Extensions (~/Applications/T3 Code Extensions.app on macOS, the Start menu on Windows), go to Settings → Extensions → Browse, and install "t3x-menubar" from the community list, or paste https://github.com/ZiHao256/t3x-menubar into the link field and click Add. In the confirmation dialog, check that the source is ZiHao256/t3x-menubar before confirming. The dialog lists that it can read threads, send messages with your agents and put an icon in the menu bar; that is expected: threads, replies and usage are read through the host's agent API. It only reads and never sends messages.
3. In the Installed tab, make sure it is enabled and tell me its version, and check that its icon appears in the menu bar (on Windows, the notification area at the bottom right of the taskbar, possibly in the ^ overflow).
If you can't operate the app's UI, do step 1, then tell me exactly what to click for steps 2 and 3.
```

## Limitations

- Threads, usage and limits come from T3's chat view, so they only update while a thread is open. When you leave the thread view (for example on the settings page), clicking the icon shows a menu with just "Open T3 Code".
- Cost is T3's estimate from its price table. When some records have no price, the panel says the cost is understated.
- The menu bar icon is maintained by the host in the T3 window: it goes away when you close the T3 window and comes back when the window reopens. On Windows and Linux with T3's "Keep running in tray" on (T3 0.1.18 and later, in Labs), closing only hides the window, so the icon stays, next to T3's own tray icon.

## Credits

The interface follows [eliophan/t3code-bar](https://github.com/eliophan/t3code-bar) (MIT): the panel's colors, sizes and layout, the menu bar icon layout, the project badge rules, and the chart scale and smooth curve are adapted from it. The data side is a fresh implementation on the T3 Code Extensions API. None of its images and no T3 logos are used; the menu bar icon is the T3 Code Extensions logo. The host takes the provider logos, names and colors from T3 Code; the marks belong to their owners and only identify the provider. Status icons come from [Lucide](https://lucide.dev) (ISC). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the full licenses.

## Requirements

It needs host 0.17.0 (`apiVersion` 11): `host.tray` for the popover, `host.agent` for threads, replies, usage, limits and environments, and `host.ui` for project and provider icons. From 1.2.0 on it uses only the APIs documented by the host and none of T3's internal files or data, so when T3 updates you only update the host, not this extension. Older hosts refuse to install 1.2.0; you can keep using 1.1.8 there.

## Development

- `npm test` runs the tests (Node 22+, no npm packages).
- To try changes: Settings → Extensions → "Add local extension", pick this repository's folder, and click Refresh on the card after editing.

## Release

1. Change the code, bump `version` in `plugin.json`, run `npm test`, and commit.
2. Tag that commit `v<version>`, push it with the tag, and publish a GitHub release ("Check for updates" reads the latest release).

## Community

This project takes part in and recognizes the [LINUX DO community](https://linux.do).

## License

[MIT](LICENSE)
