# Workout Logs

A phone-first workout logger that you run yourself. Your log stays in one SQLite file on your own computer: no account, no cloud, no tracking.

## What it does

- **Log sets quickly** with spinning wheels for weight and reps, starting from what you did last time.
- **Keep setups apart.** Weights on different machines, grips and angles aren't comparable, so each combination has its own history.
- **Charts** for estimated one-rep max, heaviest set, volume and reps, split by setup or by set number.
- **Badges** for records, by time frame.
- **Goals** for how often to train each body part, with a reminder of what's due.
- **Cardio** with time, distance, level, incline, calories and heart rate.
- Light and dark mode.

## Run it

It needs Python 3 and nothing else.

```bash
python3 server.py
```

Then open <http://127.0.0.1:8201/>. A new log starts without any moves, so add yours under **Settings → Moves**.

Everything you log is saved in `data/`, which git ignores. Each start also saves a dated backup in `data/backups/` (the newest 30 are kept).

## Use it from your phone

There's no sign-in, so don't put the server on the open internet. Besides the computer it runs on, it only answers devices on a private network that uses 100.64.0.0/10 addresses, such as NordVPN Meshnet. Turn the network on before starting the server, then open `http://<your-computer>:8201/` on the phone. In Safari, **Share → Add to Home Screen** makes it open like an app.

## Try it without touching your log

```bash
WORKOUT_DB=/tmp/workouts-test.sqlite python3 server.py 8202
```
