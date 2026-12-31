# Screensaver

For when nobody's using your [Family Frame](https://github.com/atamsingh/family-frame): three night scenes that tell the
time, and that children can play with. Nothing to win, no sound, and nothing scary.

![The three scenes, just after a touch](docs/scenes.jpg)

| Scene | The time | Touch it |
|---|---|---|
| **Night aquarium** | In two big bubbles. Every minute one pops, and a new one is blown up | The clownfish and the pufferfish come to your finger, the others dart away. Touch the pufferfish itself |
| **Sleepy sky** | Made of stars, which walk to their new places every minute | Shooting stars fly from your finger, and you can draw with stardust. The animals and the moon are asleep, until you touch them |
| **Numbers on the bed** | The numbers themselves, jumping on a flying bed | A number does a somersault. Anywhere else, a ball falls out of your finger. Left alone for two minutes, they fall asleep |

You can touch with several fingers at once.

## Add it

In your frame, open Settings, press **Modules**, then **Add a module**, and paste:

```
atamsingh/family-frame-module-screensaver
```

## Choose it

In Settings, press **Screensaver** and pick this one. There you also choose when it starts by itself. It always starts with its
button on the bar.

| Setting | |
|---|---|
| Scene | One of the three, or all of them: a new one every 15 minutes, but never while somebody's playing |
| Show the time | Off, there's no clock. On the bed, four friends jump instead of the numbers |
| Hours | 12 or 24 hour, or the same as the screen |

## Close it

Touch the screen, and an X appears at the top. **Hold it for three seconds.** That's long enough that small children don't
close it by accident.

## Good to know

- **It looks after your screen.** Everything bright keeps moving, and the time wanders over the whole screen, so no picture
  can stay behind in it.
- **It's dark, and darker still at night**: from about nine thirty in the evening until six.
- On a screen that's set to show less movement, everything is slow and calm.

## For developers

`views.js` is the whole module: one canvas, no server half, no pictures and nothing to load. There's nothing to build.

- A scene is a class with `step` (moves things, no browser needed), `draw`, `poke`, `drag` and `tell` (the time changed). To
  add one, write the class, put it in `SCENES` and `NAMES`, and add its option in `module.json`.
- The short side of the screen is always 1000 long, whatever its pixels.
- What moves is painted once on a small canvas and then copied. What comes and goes lives in lists of a fixed length.
- At most 30 frames a second and 1.25 million pixels, or 15 and 120,000 for the small copies in Settings. A screen that
  can't keep up gets fewer pixels. Nothing runs while the page is hidden.
- The colours are its own, not the theme's: they have to be dark in every theme.

`node --test` runs the scenes without a screen, for 12 pretend hours each. To redo the picture below, run this in a copy of
the Family Frame repo. It shows only the first scene:

```bash
npm run pictures -- ../family-frame-module-screensaver
```

![On a tall and a wide screen](docs/screensaver.png)

To see how evenly it wears a screen, pictures were taken every 5 seconds over 4 to 6 pretend hours, by day, without
anyone touching it. White all the time would be 100%. These are pixel values; as light, the brightest spot is 7 to 15%:

| | Average of the whole screen | Average of its brightest spot, tall | Wide |
|---|---|---|---|
| Night aquarium | 18% | 28% | 31% |
| Sleepy sky | 13% | 25% | 22% |
| Numbers on the bed | 15% | 24% | 35% |

To release a version, change `version` in `module.json`, commit, and tag the commit with the same number, like `v1.0.0`.

## Licence

[MIT](LICENSE).
