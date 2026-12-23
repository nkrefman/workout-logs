# Workout Logs

A workout log made for your phone. No account, no ads, no tracking. Keep your log on the phone itself, or run the app on your own computer and share one log between your phone and computer.

**[Open the app →](https://nkrefman.github.io/workout-logs/)** On a phone, [add it to your Home Screen](#on-your-phone) before you log anything.

<p>
<img src="docs/screenshots/today.png" width="32%" alt="Logging a workout: each set next to the same set from the last three sessions">
<img src="docs/screenshots/charts.png" width="32%" alt="A year of squats as a chart">
<img src="docs/screenshots/history.png" width="32%" alt="Past workouts with records and body parts">
</p>

## Why this one

- **Fast between sets.** Spin the wheels for weight and reps. Each new set starts from what you did last time.
- **Fair comparisons.** 100 lb on one machine isn't 100 lb on another. Each mix of equipment, grip and angle keeps its own history.
- **Charts** of your estimated one-rep max, heaviest set, volume and reps.
- **Badges** when you beat your best, whether it's your best ever or your best in years.
- **Goals** for how often to train each body part, and a list of what's due.
- **Cardio too:** time, distance, level, incline, calories and heart rate.
- **91 moves to start with.** Add your own, and hide the ones you never do.

## Two ways to use it

| | On your phone | On your computer |
|---|---|---|
| Setup | Open a link | Run a small program on a computer that stays on |
| Where your log is | On that phone | In one file on that computer |
| One log for phone and computer | No | Yes |
| Works without signal | Yes | No, the phone has to reach the computer |
| Backups | You save a file (monthly reminder) | One each time the app starts, plus the monthly reminder |

You can change your mind later: a backup file from one works in the other.

### On your phone

1. On your iPhone, open **<https://nkrefman.github.io/workout-logs/>** in Safari.
2. Tap **Share**, then **Add to Home Screen**.
3. Open it from the new icon and tap **Start workout**.

Do step 2 before you log anything, because Safari and the Home Screen app keep separate logs. On Android, open the link in Chrome and choose **Add to Home screen** from the menu.

> **Save backups.** Your log is only on your phone. Removing the app from your Home Screen deletes it, even if you add the app again, and so does losing the phone. A backup file is the only way to get it back. Go to **Settings → Backup**, and keep the file somewhere else, such as iCloud Drive.
>
> In a test on an iPhone, the Home Screen app's log survived restarting the phone, deleting the site's data in Safari and clearing Safari's history. If you use the app in a browser tab instead, clearing the site's data does delete your log.

### On your computer, shared with your phone

You need Python 3.9 or newer, and nothing else. It's been tested on a Mac. It should work on Linux.

```bash
git clone https://github.com/nkrefman/workout-logs.git
```

```bash
cd workout-logs && python3 server.py
```

Open <http://127.0.0.1:8201/> on that computer. To use it from your phone as well:

1. Install a private network app on both devices, such as [Tailscale](https://tailscale.com) or [NordVPN Meshnet](https://meshnet.nordvpn.com).
2. Turn it on, then start the app again. It prints the address to use.
3. Open that address on your phone and add it to your Home Screen.

There's no password, so **don't put the server on the open internet**. It only answers its own computer and devices on your private network. Anyone you let onto that network can see and change the log.

Your log is `data/workouts.sqlite`. The newest 30 automatic backups are in `data/backups/`.

### On your own web address

The phone version is just a folder of files, so you can host your own copy. Fork this repo, then under **Settings → Pages** choose **GitHub Actions** as the source, and add a repository variable called `PUBLISH_PAGES` with the value `yes`. For any other web host, run `tools/build_site.sh` and upload the `_site` folder. Pick an address you'll keep, because each phone's log is tied to it.

## How to use it

- **Log a set:** tap **+ Add move**, pick a body part and a move, then **+ Add set**. Tap a set to change it.
- **See what you did before:** the last three sessions are beside each set. The calendar button on a move opens its full history.
- **See progress:** the chart button on a move opens its chart. You can also split it by set.
- **Set goals:** go to **Settings → Goals**. Body parts show up on Today when they're due.
- **Make it yours:** add moves, machine brands and equipment in **Settings**, or with **+ Add** while you log.

## Privacy

The phone version has no server to send anything to. The website only delivers the app, and your workouts stay in your phone's storage. The code is all here if you'd like to check.

## Contributing

Bug reports, ideas and missing moves are all welcome, and you don't need to write code. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
