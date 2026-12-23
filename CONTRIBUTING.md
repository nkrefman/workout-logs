# Contributing

Thanks for taking a look! This is a hobby project, so replies may take a few days.

## Without writing code

[Open an issue](https://github.com/nkrefman/workout-logs/issues/new/choose) to report a bug, suggest an idea or ask for a missing move. Please don't attach your backup file, because issues are public and it holds your whole log.

## With code

It's plain JavaScript and Python with no dependencies and no build step.

| File | What it does |
|---|---|
| `static/app.js` | Every screen, for both versions |
| `static/local-core.js`, `static/local.js` | The phone version's logic and storage |
| `server.py`, `workout_logs/` | The computer version's logic and storage |
| `static/starter.json` | The moves, equipment and options a new log starts with |

The phone and computer versions must give the same answers. If you change how one of them works, change the other too, then run the test (it needs Node):

```bash
python3 tests/parity.py
```

Small pull requests are easiest to review. For anything big, please open an issue first.

### Run a test copy with made-up workouts

This keeps your real workouts separate while you experiment. Make some workouts:

```bash
python3 tools/demo_log.py demo.json
```

Start a second copy of the app with its own empty log:

```bash
WORKOUT_DB=/tmp/workouts-test/log.sqlite python3 server.py 8202
```

Open <http://127.0.0.1:8202/> and restore `demo.json` under **Settings → Backup**.
