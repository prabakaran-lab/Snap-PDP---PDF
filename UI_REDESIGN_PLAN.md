# SnapPDF redesign: final plan

Status: built on 15 December 2026. All five phases and features 1 to 11 are in the app. The old version is in `_old_version`.

What differs from the plan below:

- The *Mobile* preset is called *Phone* and captures at 390px, a real phone width. 768px is available under More options.
- The *Brand* screen is called *Settings*, because it also lists the parts you always hide on a site.
- The PDF check also warns when a product link opens a different page.

## 1. The goal

Someone pastes a product page link, sees the page being captured, and gets a PDF they can send to a client **without checking it twice**.

Three promises guide every decision:

1. **Fast:** paste, Enter, Download.
2. **Visible:** the user sees their real page being captured, not a spinner.
3. **Trustworthy:** the app checks the PDF and points out problems before the client does.

### Decisions

| Topic | Decision | Why |
|---|---|---|
| Colour | Proof Green, light by default, dark available | Calm and professional for client work; unlike the usual purple AI look |
| Logo | Snap corner: page fold + camera bracket | Says "capture" and "document", and is readable at 16px |
| Name | SnapPDF | Already in use. Check that it is free to use before selling |
| Technology | Keep plain HTML, CSS, JavaScript and the current server | Enough for this design; no rewrite risk |
| Scope | All five phases | Each one leaves a working app |

## 2. What is wrong today

| Today | Why it hurts | Change |
|---|---|---|
| The converter starts halfway down the screen, below a large headline | Repeat users scroll past the same headline every time | Put the URL box at the top of a working app screen |
| Dark navy, purple gradient, glowing blobs | Looks like many other AI tools, and isn't memorable | One clear brand colour on a calm background |
| 30+ different font sizes, many under 12px | Small grey text is hard to read | 7 sizes, nothing under 13px |
| Progress steps move on a 2.5 second timer | The steps don't match what the server is doing | Show real progress from the server |
| "Enhance image quality" step appears for webpages too | That step never runs for a URL | Show only the steps that apply |
| Margins and Vector Text can be selected in Single mode | The server ignores both there, so the choice does nothing | Show only options that work in the chosen mode |
| Delete and Clear All act immediately | One wrong click loses client PDFs | Deleted files go to a Trash for 7 days, with Undo |
| History is a list of names with the same icon | Hard to find the right PDF | Page thumbnails, search and filters |
| Result says "Single-Page PDF" even in Multi mode | Wrong information | Show the real page count and size |
| A long page is saved as one picture | Text can't be searched | Add a hidden text layer |
| Closed tabs and "Read more" sections stay closed | Specs and descriptions can be missing from a product PDF | Open them before capturing |

## 3. Visual direction: Proof Green

Feels like a print studio approving a final proof.

| Role | Light | Dark |
|---|---|---|
| Background | `#F3F6F4` | `#0E1714` |
| Surface | `#FFFFFF` | `#16221E` |
| Text | `#12211C` | `#E9F1ED` |
| Muted text | `#55655F` | `#9DB0A8` |
| Main button | `#0A6B4E`, white text | `#3FCF9B`, dark text |
| Highlight (capture line, "needs a look") | `#FFB627`, dark text | `#FFB627`, dark text |
| Error | `#B3261E` | `#FF9B8F` |

Green means ready, marigold means working or needs a look, red means failed. Each one also has an icon and a word, so colour is never the only signal.

## 4. Type and spacing

- **Headings:** Bricolage Grotesque. It has character at large sizes.
- **Interface text:** Geist. It stays clear at small sizes, and its figures suit file sizes and dimensions.
- Both are stored inside the app, so it doesn't depend on Google Fonts.

| Use | Size / line height | Weight |
|---|---|---|
| Welcome headline (first visit) | 48 / 52 | 700 |
| Page title | 32 / 38 | 700 |
| Section title | 22 / 28 | 600 |
| URL input | 18 / 26 | 450 |
| Body and buttons | 16 / 24 | 400 / 600 |
| Labels and table text | 14 / 20 | 500 |
| Small details | 13 / 18 | 400 |

On phones the headline drops to 34px. Spacing uses steps of 4, 8, 12, 16, 24, 32, 48 and 72. Corners are 8px for controls and 14px for panels.

## 5. Logo

A page whose folded top corner is also a camera frame bracket. Drawn as an SVG, with a one-colour version and a browser tab icon (the app has none today). The "PRO" label goes, because there is no free plan to compare it with.

**Logo animation:** the corner folds once when the app opens, and again when a PDF is ready.

## 6. Screens

### New PDF

```text
+-----------+------------------------------------------------+
| SnapPDF   |  New PDF                                       |
|           |  [ Paste a page link, or drop an image ] [Create]
| New PDF   |  Compare two pages                             |
| Library   |                                                |
| Brand     |  (Client share)  (Print)  (Mobile)  More options
|           |                                                |
|           |  Recent                                        |
| Theme     |  [thumb]  [thumb]  [thumb]  [thumb]            |
+-----------+------------------------------------------------+
```

- **One input for everything:** a link, several links, a dropped image, or a screenshot pasted with Ctrl+V. The app works out which it is.
- **Three presets:** *Client share* (one long page), *Print* (A4 with margins), *Phone* (390px wide). The last one used is selected.
- **More options** holds width, scale, file size and cover page. Only options that work with the chosen preset appear.
- A first-time user sees one headline and a sample PDF. Recent files replace it after the first PDF.

### Capturing

- The input grows into a page frame. The site's real screenshot appears as soon as the server has one, and the capture line moves down it.
- Steps come from the server: Opening page, Loading images, Opening hidden sections, Cleaning popups, Making PDF, Checking.
- Shows elapsed time, not a made-up percentage. Cancel is always visible.
- The user can leave this screen or start another PDF. A small progress card stays in the corner.

### Result

```text
+--------------------------------+---------------------------+
|                                |  Needs a look             |
|                                |  1 page, 2.4 MB           |
|         PDF preview            |  [ Download PDF ]         |
|                                |  Hide something           |
|                                |  Change settings          |
|                                |                           |
|                                |  Checked                  |
|                                |  ok  All images loaded    |
|                                |  ok  Popups removed       |
|                                |  !   2 sections closed    |
|                                |      [Open and redo]      |
+--------------------------------+---------------------------+
```

The download works straight away, even if the check found something. The user decides.

### Library

- Thumbnail grid or list, with search by product or site and filters for type and date.
- Select several to download as a ZIP or delete.
- Deleted PDFs go to a **Trash for 7 days**. A short "Deleted. Undo" message appears too.
- "Capture again" makes a fresh PDF of the same page and keeps the old one as an earlier version.

### Brand

Logo, company name and colour for the cover page. Set once, used on every client PDF.

### Image enhancement

Large before/after slider that also works from the keyboard. The preview updates when a level is chosen. "AI Enhancement" becomes **"Sharpen and upscale"**, because the app uses image filters, not AI.

### Phone

The side menu becomes a bottom bar, options open as a sheet from the bottom, and the main button stays within thumb reach.

## 7. Animation

One big moment, with small, quick feedback everywhere else. That feels richer than everything moving at once, and it keeps the app fast.

| Where | What happens | Time |
|---|---|---|
| App opens | Logo corner folds, input slides into place | 500ms |
| Link pasted | Site icon pops in, input border draws around | 250ms |
| Image dragged over window | Whole window becomes a drop area, corner brackets close in | 200ms |
| Go pressed | Input expands into the page frame | 450ms |
| **Capturing (main moment)** | Capture line travels down the real page, and the sheet grows below it | Length of the job |
| Step finished | Tick draws itself | 250ms |
| **PDF ready** | Long sheet folds into a PDF card, corner folds | 700ms |
| Added to Library | Card moves to its place in the grid | 400ms |
| Single / Multi switch | Small page drawing splits into sheets, or joins | 350ms |
| Buttons | Press down slightly; Download arrow drops | 120ms |
| Library hover | Thumbnail scrolls slowly through the long page | While hovering |
| Check finished | Each checked item ticks in turn; problems slide forward | 300ms |
| Batch running | Finished pages stack up like a pile of prints | 300ms each |
| Before / After | Two pages slide in from each side and line up | 500ms |
| Delete | Card shrinks, others close the gap | 250ms |
| Theme change | New theme spreads out from the button | 400ms |

Rules:

- Animation never makes the user wait. If the PDF is ready, they can download it immediately.
- Mostly movement and fading, so it stays smooth on ordinary laptops.
- If the computer is set to reduce motion, movement becomes a simple fade.

## 8. User experience

| Step | User does | App does | If something goes wrong |
|---|---|---|---|
| 1. Open | Opens the app | Cursor is already in the input | Server not running: says so, with Retry |
| 2. Add | Pastes a link or drops an image | Shows the site icon or image | Invalid link: message under the input, before anything runs |
| 3. Adjust (optional) | Picks a preset | Page drawing shows the layout | Options that don't apply are hidden |
| 4. Create | Presses Enter | Shows the real page and current step | Slow page: "Still loading images", with "Use what's loaded" and Cancel |
| 5. Check | Glances at the result | Lists what it checked | One button fixes each problem it can |
| 6. Deliver | Presses Download | Saves it with a readable name | File missing: offers to create it again |
| 7. Return | Searches the Library | Finds it by product, site or date | No match: Clear search button |

### What the user should feel

| Moment | Feeling | What creates it |
|---|---|---|
| First 5 seconds | "I know what to do" | One input, one button |
| While waiting | "It's working on my page" | Real page and real steps |
| PDF ready | "That looks good" | The fold animation, then a clear "Ready to send" |
| Before sending | "I can trust this" | The check list |
| Next visit | "It remembers me" | Saved settings, brand and recent files |

### Error messages

Each one says what happened and what to do next, and keeps the link and settings.

- "This page took too long to open. Try again, or check the link in your browser."
- "This store needs a password. Enter it to continue."
- "This site blocked the capture. Take a screenshot and drop it here instead."
- "We couldn't find that page. Check the link for typing mistakes."

### Rules for every screen

1. One main button per screen, always in the same place.
2. Respond to every click immediately, even when the work takes longer.
3. Links, settings and running jobs survive a page refresh.
4. Undo instead of warnings. Only emptying the Trash asks first.
5. Plain words: "Long page", not "render engine".
6. Every empty screen has a button for the next step.
7. Full keyboard use, visible focus, readable contrast and 44px touch targets.

Shortcuts: `Ctrl+V` anywhere to start, `Enter` to create, `/` to search, `Esc` to close.

## 9. Features

### Must have: these make the PDF right

| Feature | What the user gets |
|---|---|
| **1. PDF check** | Looks for missing images, large blank areas, leftover popups and cut-off pages. Offers a fix where it can. |
| **2. Open hidden sections** | Opens tabs, accordions and "Read more" first, so specs and descriptions are in the PDF. Can be turned off. |
| **3. Searchable text, no links** | Looks exactly like the page, and text can be selected. Nothing in the PDF is clickable. |
| **4. Click to hide** | Click any banner, chat bubble or section in the preview to remove it. The choice can be remembered for that site. |
| **5. Very long pages** | Continues on a second sheet when a page is too tall for one, instead of cutting it off. |
| **6. Smart file names** | `shopinstruments_motor-circuit-breaker_2026-12-15.pdf`. Files with the same name no longer replace each other. |

### Client work: these save time

| Feature | What the user gets |
|---|---|
| **7. Before / After PDF** | Old and new product pages side by side in one PDF, with a short list of what was added: images, specs, description. |
| **8. Many links at once** | Paste a list. Each link shows its own status, one failure doesn't stop the rest, and everything downloads as a ZIP. |
| **9. Cover page** | Your logo, client name, product title and date as page one. |
| **10. Email size** | A smaller file for sending. One existing capture is 9 MB. |
| **11. Desktop + mobile** | Both versions of a page in one PDF. |

### Later

Join PDFs, notes and arrows on a PDF, client folders, scheduled captures, and share links. Share links need online hosting and access control first.

### Safety

- The store password is removed from the code. The app asks for it, and uses it only for that store.
- The app accepts connections only from this computer unless the user turns on network access.

### Keeping it simple

The main screen stays one input. Pasting several links turns on batch mode. "Compare two pages" is one link below the input. Everything else is under More options or appears on the result when it is useful.

## 10. Build order

| Phase | What gets built | Done when |
|---|---|---|
| **1. New look** | Colours, fonts, logo, layout, both themes, buttons, phone layout, safety fixes | Every current function works in the new design |
| **2. Main flow** | Single input, presets, result screen, errors, features 6, 9 and 10 | Paste, Enter, Download works for links and images |
| **3. Live capture** | Real steps, page preview, cancel, main animation, features 2, 5 and 8 | Steps match the server, and a batch survives one bad link |
| **4. Trust and Library** | Features 1, 3 and 4, thumbnails, search, Trash, versions | A deliberately broken page is flagged by the check |
| **5. Client tools and finish** | Features 7 and 11, remaining animation, accessibility checks | The whole flow works by keyboard and with reduced motion |

Existing PDFs in `exports` are kept throughout. Each phase is tested on real product pages, long pages, image uploads and phone width.

**Hardest parts:** the hidden text layer (3), opening sections on every kind of site (2) and comparing two different pages (7). Sites vary, so these will work on most pages rather than all. When one can't, the app says so and still makes the normal PDF.

### How we know it worked

- A new user makes their first PDF in under a minute, not counting the site's own loading time.
- A repeat user needs two actions after pasting: Enter and Download.
- No PDF is marked "Ready to send" while the check has an unresolved problem; it says "Needs a look" instead.

**Not included:** login, payments, pricing page and team accounts. They are needed to sell this as a SaaS, but they are a separate project.
