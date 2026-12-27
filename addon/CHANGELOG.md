<!--
Home Assistant zeigt diese Datei im Update-Dialog des Add-ons — und zwar nur
den Teil von der angebotenen bis zur installierten Version. Es schneidet an
Überschriften, die GENAU "## <version>" lauten: kein "v" davor, kein Datum
dahinter. Sonst bekommt der Nutzer die ganze Datei.

Eine Zeile pro Punkt, nicht umbrechen: der Dialog kann Zeilenumbrüche als
Umbrüche anzeigen, und auf dem Handy reißt das Sätze mitten durch.

scripts/check-wiki.mjs prüft, dass die Version aus package.json hier steht.
-->

# Changelog

What each version changes, in short. The full notes are on the [releases page](https://github.com/jeremiaa/magic-frame/releases).

## 1.5.18

- Dynamic DNS updates by itself. Until now only the "Update now" button did. If you once ticked "DDNS active" and something else keeps that record up to date, your router for example, untick it before you update.
- Hetzner works again as a DNS provider, but needs a new token, because Hetzner closed its old DNS Console. Built from Hetzner's documentation, not tried on a real account yet.
- Photos that do not fill the screen get their soft edges on older browsers and photo frames too. Before, the edges were sharp or black there. By @Thaeroon.
- A display that is switched to another view shows the pictures of that view. Before, it kept showing those of its own.
- The Image tile waits for the next picture before it fades. With a slow source it used to jump back to an older one first.
- `/api/health` tells a monitor whether the server and its database are up, without a sign-in.

[Full notes for 1.5.18](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.18)

## 1.5.17

- **New: a Web page tile** that shows any page on a view, a Google Calendar embed for example. By @sth2258.
- New iCloud links (`photos.icloud.com/shared/album/…`) work as a wallpaper source. By @jayhickey.
- Calendars can carry an icon and a legend, and the list shows up to 100 events or all of them.
- Tapping a select in Home Assistant opens its options, and times from Home Assistant are readable: "tomorrow 06:30" instead of a UTC timestamp.
- When Home Assistant stops answering, Magic Frame notices, reconnects by itself, and says so on the display after a minute and a half.
- A notification whose time is up stays away. Before, it came back after five seconds.
- The Status card follows the font size and takes more than four details.
- Several picture addresses play as a slideshow, and the source called "Unsplash" now says what it is. Its pictures no longer stay black.
- Photos edited in Immich show the way they were edited.
- Opening and saving a view in the editor no longer wipes tiles that a script or an agent created without a font size.
- The last row meets the bottom edge on edge-to-edge displays. By @sth2258.

[Full notes for 1.5.17](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.17)

## 1.5.16

- **New: Christmas and New Year**, off until you switch it on in a view's settings. Snow, a festive border and fireworks on New Year's Eve, with a countdown to midnight if you like. The tiles stay in front and taps go through. By default it only runs from the first Sunday of Advent to 6 January.
- MDI and Lucide icons show on displays without internet. Before, a display fetched every icon from the internet while showing it. Reported by @sorynl.
- A recurring event that is already running shows in the calendar. By @jayhemnani9910.
- Weather Underground works with the free key for weather station owners. By @chhumphrey.

[Full notes for 1.5.16](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.16)

## 1.5.15

- Custom modules work on a display again. Since 1.5.14 a module tile stayed empty on a wall panel when its calendar or entity sat in a settings line like `calendar.formula_1|#e10600` or in the module's code. Everything a module on a view names now counts as on that view. Reported by @Cptkex82.

[Full notes for 1.5.15](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.15)

## 1.5.14

- **Security: please update**, above all if Magic Frame can be reached from the internet. Without a login, a display now gets only what is on your views. Before, anybody who could reach Magic Frame could read every state in Home Assistant, watch any camera, have the server fetch any address, and close or delete any Todoist task.
- A deleted account is signed out at once, not after up to 30 days.
- Recurring calendar events that started long ago show again. By @jayhemnani9910.
- The newest strings in Norwegian. By @ghveem.

[Full notes for 1.5.14](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.14)

## 1.5.13

- **New: remote access with one click** — off until you switch it on under *Settings → Hosting & network*. A Cloudflare tunnel makes the editor reachable from outside without touching your router: try it with a random address and no account, or keep a fixed address from your own Cloudflare account. Through the tunnel, only someone who is signed in sees anything; your views stay on your home network. Not in this add-on: here, Home Assistant's own remote access is the way in.
- School rotation: a reminder can be tied to a day of the rotation (*Day 1*, *Day 2* …) as well as to a weekday. By @sth2258.
- After signing in, Magic Frame only goes on to an address of this installation.

[Full notes for 1.5.13](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.13)

## 1.5.12

- **Security fix — please update, above all if Magic Frame can be reached from the internet.** Two forms of the editor sent the saved Immich key to any address named in the request, without a sign-in, and the NAS wallpaper proxy served any file its login could read. Both are closed.
- A view that names its own Immich address now needs its own key too; the saved key only goes to the saved address. Leave the address empty to use the saved connection.
- Buttons react on touch screens when the finger lands on the icon. Reported and diagnosed by @lucatk.

[Full notes for 1.5.12](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.12)

## 1.5.11

- School rotation: an activity written as *Art / Violin* gets the icon of the part the widget knows, and one it doesn't know gets a plain dot that every screen can draw. By @sth2258.
- Norwegian for the School rotation and Digests, digest text included, by @ghveem.
- The Digests pages call their second field *Address* instead of *Slug*, and their heading follows the language.

[Full notes for 1.5.11](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.11)

## 1.5.10

- **New: Digests.** Widgets you pick — school rotation, calendar, to-dos, shopping list, weather, sensors — as plain text at an address Home Assistant can read, to send on as a phone notification or an SMS. In the editor under *Digests*, which also shows the Home Assistant configuration to copy. Built by @sth2258.
- The text says what the tile on the wall says: same sources, same lists, same school holidays — in your installation's language.

[Full notes for 1.5.10](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.10)

## 1.5.9

- **New widget: School rotation.** For schools that plan by a cycle of days rather than by weekday: it counts through the school year, shows each child's day and the next school days, and pauses on days without school — taken from a Home Assistant calendar or a list of dates. Weekly reminders on top, like *Friday: bring the gym bag*. Started by @sth2258.
- Norwegian for the texts that came with 1.5.7 and 1.5.8, by @ghveem.

[Full notes for 1.5.9](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.9)

## 1.5.8

**A security release — please update.**

- A display's view carried stored passwords and keys: a NAS folder's login, a view's own Immich key, and on some installs a Home Assistant token. Only an admin signed in to the editor gets them now. If people you don't trust could reach your Magic Frame, change those passwords and keys after updating.
- The settings, the layout export and the calendar sign-in were closed the same way.
- Agenda: *Max events per day* limits each day again, not the whole agenda.

[Full notes for 1.5.8](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.8)

## 1.5.7

- **The MCP server is visible:** Settings → Devices & apps shows its address and a ready-made command for Claude Code.
- Agents can keep the household too: notes on the wall, the shopping list, to-dos and timers.

[Full notes for 1.5.7](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.7)

## 1.5.6

- **New option *Public address*:** where the sidebar page links to, for when Magic Frame is reachable over https under its own name — behind your own reverse proxy, for example. Left empty, nothing changes.
- Brazilian Portuguese by @leodabague, Norwegian dates by @ghveem, Todoist sections by @NiviJah, and an iCloud Shared Album as wallpaper by @justinreeves00.

[Full notes for 1.5.6](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.6)

## 1.5.5

- *Add to Home Screen* on a phone or tablet opens the view you were on, not the editor. By @sth2258.
- Wallpapers can change as slowly as once a day, and an automation can move a display on to the next picture. By @sth2258.
- The weather's *Feels like* line can be switched off.

[Full notes for 1.5.5](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.5)

## 1.5.4

- Two new weather providers by @sth2258: Weather Underground and Pirate Weather. Their keys are read from `.env` only for now, so the add-on can't use them yet.
- Norwegian (Bokmål and Nynorsk) by @ghveem, a blur slider for the calendar, and two example modules.

[Full notes for 1.5.4](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.4)

## 1.5.3

- The add-on's status tile says **connected** — it looked for a token, and the add-on needs none.
- A Buttons widget can work as a pop-up over the view, by @deespater. Custom modules can use hooks again.

[Full notes for 1.5.3](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.3)

## 1.5.2

**Update if you are on 1.5.1** — it shipped the add-on broken.

- 1.5.1 tried to run Magic Frame inside the Home Assistant frame and broke it, there and on its own port. 1.5.2 goes back to the image Docker installs use. The sidebar shows a page with a button that opens the editor in a new tab.
- The one-click sign-in no longer sends the browser to `localhost:3000`.
- If you reach Home Assistant over https, that button can't open an http address — browsers block it. Open the address in a new tab yourself.

[Full notes for 1.5.2](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.2)

## 1.5.1

- The sidebar button opens Magic Frame; it used to land on a "disconnected" page.
- Integrations shows Home Assistant as connected instead of two empty fields — the add-on connects through the Supervisor, no token needed.
- Every view card in the editor shows the address a wall tablet needs.
- If a power cut leaves the database unfinished, the add-on moves it aside under a dated name and starts a fresh one instead of failing to start. Nothing is deleted.
- A camera can go fullscreen on a trigger entity of its own and stay there for a hold time, built on @chimmidev's pull request.

[Full notes for 1.5.1](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.1)

## 1.5.0

- **Magic Frame sits in the sidebar**, with its own icon. Clicking it signs a Home Assistant admin straight into the editor; *One-click sign-in from the sidebar* turns that off.
- CalDAV calendars (Nextcloud, iCloud, Synology and others), built by @chimmidev.
- A doorbell camera can go fullscreen on a Home Assistant trigger, notification tiles can follow the entity's state, and a Text widget labels the widgets around it.
- An MCP server for AI agents.

[Full notes for 1.5.0](https://github.com/jeremiaa/magic-frame/releases/tag/v1.5.0)

## 1.4.0

- **A display can only use what is on your views.** Without a login it may only switch entities that appear on a saved view. *Allow displays to control any entity* lifts the limit, for setups where something outside the views needs to reach Home Assistant.
- Shopping and to-do lists can be ticked off from a display.
- Admin settings need an admin account. The documentation is at [magicframe.dev/docs](https://magicframe.dev/docs/).

[Full notes for 1.4.0](https://github.com/jeremiaa/magic-frame/releases/tag/v1.4.0)

## 1.3.4

- **The first version as a Home Assistant add-on.** Postgres comes with it, Home Assistant connects without an access token, and backups are taken with the add-on stopped, so the database is always consistent. Wall tablets open their views on port 8098 without a login.
- The Image widget can fit a photo with a blurred fill, and Immich people can be a wallpaper source.

[Full notes for 1.3.4](https://github.com/jeremiaa/magic-frame/releases/tag/v1.3.4)
