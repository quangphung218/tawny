# Changelog

All notable changes to Tawny are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.1] - 2027-01-02

Tawny 0.5.1 for macOS, Windows and Linux: recordings keep all the sound when the computer is busy, and no file replaces a recording without a question.

### Changed

- Possible decisions from the quick summary do not count as decisions on Home and the person page (#431).
- Tawny now uses Electron 45 (#420).

### Fixed

- The sound of the other people stays complete when Tawny stops for up to 5 seconds on a busy Mac (#430).
- **Pause** and **Stop** keep the last seconds of the other side's sound when that sound arrives late (#435).
- While Tawny saves a recording, the note says so and accepts no other file. The quit question gives the correct reason (#436).
- A file that finishes importing after a recording goes to a separate note and does not replace the recording (#436).
- **Recover** does not replace a file that is already in the note (#437).
- **Review recording** waits until you stop typing (#437).
- Tawny quits when the graphics process does not answer. macOS and Linux (#433).

## [0.5.0] - 2027-01-01

Tawny 0.5.0 for macOS, Windows and Linux: the original sentence below each decision, better search, and correct text after meetings with more than one language.

### Added

- Each decision shows the sentence it comes from, with a play button. A number that is not in that sentence is marked (#412).
- Without an AI model, the finished note shows sentences that are possibly decisions (#412).
- A switch adds the original sentences to the minutes you send. It is off by default (#412).
- When your next meeting starts during a recording, Tawny asks, and marks the time in the note (#410, #411).

### Changed

- The finished note has three tabs: Minutes, Transcript and My notes. Tasks are in one column per person (#412).
- Search puts the best match first and opens the note at the found word (#408).

### Fixed

- The text after **Stop** keeps the order, language and time of each sentence, also when people change language (#407).
- Tawny warns before the disk is full and keeps the recording (#406).
- Search finds both ways to write Vietnamese tone marks, and **Hide names** covers names in links and mail addresses (#408).
- A damaged audio file does not leave an empty note, and the other files continue to import (#409).
- Tawny stops transcription servers that stayed after a crash (#409).
- Messages do not cover the buttons of a dialog (#409).
- "The other side" does not count as an attendee (#409).
- The floating window does not show a sentence from the previous meeting, and **Open the minutes** opens the minutes (#410).

## [0.4.1] - 2026-12-29

Tawny 0.4.1 for macOS, Windows and Linux: translation during and after a meeting, a new Home and finished note, names suggested by voice, and minutes sent to Slack and Notion.

### Added

- Live translation: read what the other people say in Vietnamese during the meeting. It runs on your computer and is off by default (#381, #382).
- Translate the transcript after the meeting: English and Japanese to Vietnamese, Vietnamese to English. View the original, the translation or both (#385).
- Transcription in Japanese, and a list of names and terms for each note that the translation keeps (#385).
- Tawny can suggest the names of people you named in earlier meetings. It is off by default, and voice data stays on your computer (#383, #384).
- Send minutes to Slack channels and Notion pages from the desktop app. Sending again updates the same Notion page (#380).
- **Send minutes** in one place: PDF, web page, or text to paste (#374).

### Changed

- A finished note opens with a strip of the meeting: who spoke, decisions, stars and screenshots. The recording moves into it when you stop (#377, #382).
- Home shows your next meeting first, the day as a dotted line, and the latest results (#378).
- Each live sentence shows the colour and name of the person who said it (#379).
- Live text appears about 1.4 seconds after a short pause in speech. It was 3.7 seconds (#387).
- Shared pages and PDFs start with decisions and tasks by owner. They contain only the summary by default (#354, #373).
- Tawny detects the language of the other people by default, and you can return to detection after a manual choice (#368, #371).

### Fixed

- The recording continues with the other people when your microphone disconnects (#367).
- Transcription continues after a restart, also for recovered recordings (#372).
- Tasks go to the right person, and **Hide names** covers more names in shared files (#353, #354, #370).
- A calendar note follows its event when the event moves, also after you typed in it (#369).
- When Tawny stops a recording by itself, the floating window says why (#375).
- Removing a decision has **Undo**, and long note titles and owner names show in full (#386).
- Speaker names stay with the right person after you record over a note or transcribe it again (#384).

## [0.4.0] - 2026-12-24

Tawny 0.4.0 for macOS, Windows and Linux: a new recording screen, a floating window during calls, other people's voices by default, a page per person, and a trash.

### Added

- New recording screen: the last sentence in large text, a wave for who speaks, and your notes. Scroll up to read back (#346, #347).
- A floating window follows the call on the desktop app: it asks to record, shows the live transcript, then the result (#327, #344).
- A page for each person: their open action items, decisions and shared meetings. Open it from a speaker name or Quick find (#342).
- Deleted notes stay in a trash for 30 days, with **Undo** and **Restore**. Older versions of Tawny can remove images of trashed notes (#339).
- The note that waits for its transcript shows the speech model download, also in narrow windows (#337, #338).
- A Vietnamese install page with a direct download link and the exact macOS steps (#335).

### Changed

- On macOS and Windows, Tawny now records you and the other people by default. You can choose microphone only again (#319, #325).
- Two level meters show **You** and **Others**, and Tawny reminds you when the other side is silent (#319).
- Live sentences show within seconds, also when people speak without a pause. The grey preview line is gone (#340, #344).
- Each side of a call keeps its own language, so you can speak Vietnamese while the others speak English (#343).
- Tawny starts faster with many notes, writes the Markdown folder faster, and reads text in screenshots faster (#312, #314).
- A new install opens in the language of your system (#323).

### Fixed

- After a force quit or power loss, Tawny offers all the audio on disk and keeps who spoke (#326, #331).
- The bundled speech server runs on macOS 13 and 14 (#336).
- Calendar sync keeps your titles, deleted notes and open notes. A meeting that ends at midnight no longer stops its recording early (#332, #334).
- After **Keep recording**, Tawny asks again when a different meeting starts (#334).
- Tawny no longer overwrites your own file in the Markdown folder when it has the old name of a moved note (#320, #324).
- Ask finds Vietnamese text when you type without accents (#320).
- Menus show long labels in full, and a false sentence on a quiet microphone is removed (#315).

## [0.3.4] - 2026-12-16

Tawny 0.3.4 for macOS, Windows and Linux: shorter, calmer text across Settings, summaries and transcripts.

### Changed

- Shorter text across Settings, summaries and transcripts: Tawny no longer shows timers, server names, file paths or "on this device" notes you do not need (#281).

## [0.3.3] - 2026-12-16

Tawny 0.3.3 for macOS, Windows and Linux: open action items from the last meeting on Home, no Local only switch, and a fix to the Export menu.

### Added

- Before a repeat meeting, Home shows the open action items from the last one. Tick them there, and a new recording adds them to the note under "From last time" (#276).

### Changed

- The **Local only** switch is gone. The model you choose decides where your notes go, and cloud models are always available (#275).

### Fixed

- The Export menu shows the full name of every format. When an item is off, its reason goes on a second line (#274).

## [0.3.2] - 2026-12-16

Tawny 0.3.2 for macOS, Windows and Linux: automatic slide capture, text in screenshots, an import folder, Apple Reminders and one-page sharing.

### Added

- On Mac, send your action items to Apple Reminders with their due dates. Ticking a task in Tawny or on your iPhone completes it in both. Tawny changes only the reminders it created (off by default) (#156).
- Capture slides automatically: choose the meeting window during a recording, and Tawny keeps one image per slide. It ignores speaker video, never captures another window or the whole screen, and stops with the recording (desktop app, off by default). You can now delete screenshots one by one (#266).
- On Mac, Tawny reads the text in screenshots on the device and uses it in summaries, Ask and search. Images are never sent to an AI provider (#265).
- Import folder: recordings you save to a folder, for example from your phone through iCloud Drive, become notes with their original date. The transcript and summary run in the background (desktop app, off by default) (#157).
- Share a meeting as one `.html` page that opens in any browser without Tawny or the internet: summary, tasks, searchable transcript and, if you choose, the recording with click-to-play times. The desktop app also exports the same view as PDF. Your own notes, images and the recording are left out unless you turn them on, and **Hide names** replaces names with Person 1, Person 2 (#158).
- Signed-in Codex CLI can summarize and answer questions on the desktop app, with no tools, like Claude Code (#213).
- The speaker name fields suggest names: the people in the calendar event first, then names you used in other notes (#154).

### Changed

- Importing a long recording or meeting video no longer freezes the app or uses gigabytes of memory. On Mac, `tawny-helper` decodes the file on disk, and a video is decoded once. The desktop app accepts audio up to 2 GB and video up to 4 GB (#224).
- The transcript progress dialog shows the part and the time left, for example "Part 37 of 141 · about 4 min left". **Run in background**, Esc and × hide the dialog and the transcript continues; **Cancel** stops it. The Transcript panel shows "Creating transcript… 37/141" (#223).
- Notes search and the command palette find notes that contain every word, in any order. Put a phrase in quotes to match it exactly (#240).

### Fixed

- Recordings and images are deleted only after the note change that replaces them is saved. If storage is full or a write fails, they stay until a later save succeeds.
- Summary tasks go to the right person when one name is part of another, for example "James" and "Me".
- **Hide names** on a shared page no longer changes ordinary words that match a one-word name, for example "sáng mai" and "Mai". The date on the page includes the year.
- Text you typed but did not save yet (Settings, AI models, Ask) stays when the screen updates in the background, for example when a transcript or an import finishes (#157).
- Closing a menu, dialog, quick search or dropdown with Esc no longer leaves a focus ring on the button that opened it, unless you opened it with the keyboard. Menus opened with the mouse no longer highlight the first item. Delete confirmations put focus on Cancel, so Enter does not delete right away (#225).
- Cancelling **Check before recording** after **Record now** no longer leaves an empty "Recording" note (#240).
- The quick summary keeps sentences that whisper cut in two, and no longer lists "See you next week." as a task (#240).
- Images, screen clips and diagrams in a note stay visible after you add a tag, change the folder or click the open My notes tab (#239).
- ⌘Z after typing in an empty or new note removes the whole word, not all but the first letter (#239).
- The Notes search field shows a focus ring, in light and dark mode (#239).
- A menu opened with the keyboard keeps focus on its first item, even when the mouse pointer rests where the menu opens (#239).
- While recording, ⌘Z in My notes removes the whole phrase you typed, not only the part after the last clock tick (#233).
- Note screen polish: the Analysis tab and version names are no longer cut, long titles wrap, and "No speech found" offers Transcribe again (#236).

## [0.3.1] - 2026-12-10

Tawny 0.3.1 for macOS, Windows and Linux: choose your note paper, use Claude Code for summaries, and fixes after the 0.3.0 redesign.

### Added

- Use a signed-in Claude Code on your computer for summaries and Q&A, with no API key. It runs with no tools in an empty temporary folder (#213).
- Settings › General › Note paper: choose Dotted rules (default), Ruled notebook, Dot grid or Plain for My notes and the summary (#211).

### Fixed

- Turning on the Markdown folder, picking a new folder or restoring a backup no longer freezes the app while many notes are written (#216).
- The My notes box fits its pane again: short notes do not scroll, and the bottom border shows (#215).
- Home has the same top spacing as the other screens, so the date and greeting no longer touch the window top (#214).
- A note that is recording shows Recording, also when it has no calendar event (#215).
- The welcome screen says "whisper.cpp on this computer" once, not twice (#215).
- Linux and Windows no longer show Connect calendar on Home; the calendar is macOS only (#215).

## [0.3.0] - 2026-12-10

A calmer Tawny on macOS, Windows and Linux: fewer screens and buttons, transcript editing and import, and signed updates on macOS.

### Added

- macOS updates download in the background, are checked against a signed list, then offer Restart to update; a failed install rolls back (#198).
- Transcript editing: fix lines, change the speaker of one line, find and replace, and learn vocabulary from your corrections (#153).
- Import Zoom, Teams and Meet recordings (.mp4, .mov) and transcripts (.vtt, .srt, .txt) (#164).
- Keep a Markdown copy of every note in a folder you choose, such as an Obsidian vault or iCloud Drive (#165).
- Pick the note template automatically from calendar title rules and recurring meetings (#159).

### Changed

- Calmer design: one strong button per screen, three button levels, five type sizes, no uppercase labels (#185).
- Home shows today and the next meeting first, with one Record now button; ask about your meetings from ⌘K (#188).
- First launch is one welcome screen instead of four steps and a checklist (#190).
- The sidebar has Home, Notes, Tasks and Settings; AI models and templates are now in Settings (#189).
- Recording has one bar with Stop as the only strong button (#187). Notes have one quiet header with the summary first (#186).
- Plain-language AI and transcription errors, with technical details on request; no per-row Sample badge, plain note paper, one folder list (#191).
- On desktop, notes are saved as files instead of one browser storage value, so large libraries no longer fail to save (#160).
- Faster search and summaries on large libraries (#152, #162).

### Fixed

- A recording that starts with about 30 seconds of silence no longer stops transcription (#192).
- Markdown file names no longer get a stray " (2)" (#193). The Note storage meter shows the real size of note files (#194).
- Desktop: notifications and Dock badge for jobs started by hand, Open System Settings when the mic is blocked, pause and resume from the menu bar, dark mode at launch (#171, #173, #174, #176).
- The transcription progress window no longer shows the whisper server's secret request path (#178).
- Home, focus and layout fixes for meetings in progress, sticky bars and narrow windows (#168, #169, #170, #172, #175, #177).

## [0.2.2] - 2026-12-06

### Changed

- Live transcription in Tawny on macOS, Windows and Linux no longer slows down while another note is being transcribed again: long files are transcribed in 30-second parts and the meeting you are recording always goes first (#61).

### Fixed

- Local agents: the built-in Codex CLI and Gemini CLI commands now run in a plain folder you pick (not a git repository, not yet trusted), with their approval and sandbox settings unchanged.

## [0.2.1] - 2026-12-05

### Changed

- Faster with many tasks: Home shows the first 5 open action items with a link to the rest, and Action items shows 100 at a time with "Show more" (#138).
- Recording with the window hidden: the level meter stops redrawing, halving CPU use (#140).
- Smaller downloads: the app no longer ships a second, unused copy of the diagram library and fonts (they were already built into the app), so Tawny installers for macOS, Windows and Linux are about 30 MB smaller and the installed app about 130 MB smaller.

### Fixed

- Quitting (⌘Q, Quit in the menu bar) always finishes within 10 seconds; before, Tawny could keep running when the window did not respond (#137).
- Narrow windows (360–520 px): a long speech model folder path no longer pushes the AI models page sideways, the Home summarize button is no longer cut off, bottom nav labels stay on one line, and the top bar Tawny link's accessible name now starts with "Tawny".
- The silent-microphone warning no longer shows a second late on busy computers: it now appears within 3 seconds of the microphone sending pure silence.
- Restoring a backup refuses a file whose note, folder or template ids, folder colours or transcript rows are not in the format Tawny writes ("isn't a Tawny backup"), so a backup from someone else cannot add markup to the app. Every value placed in an HTML attribute is now escaped.
- Desktop: after deleting a note, clearing a transcript, replacing a recording, resetting the sample data or restoring a backup, the old text is removed from the Local Storage files on disk instead of staying readable there until a later compaction.

## [0.2.0] - 2026-12-05

### Added

- Write document: turn a meeting into meeting minutes, a short spec/PRD, a decision record, a weekly report or interview notes from a template. Each section is written separately, sections the meeting did not cover are marked instead of invented, one section can be rewritten on its own, and the document exports to Markdown with front-matter or prints to PDF. Note templates take per-section AI instructions and a writing style.
- Images in notes: paste or drag PNG/JPEG images into a note, take screenshots linked to the recording time, and draw Mermaid diagrams. Images are kept until no note uses them, are listed in Settings › Data, and export with the note as a .zip.
- Notes media, second step: **Draw diagram** asks the selected AI model for a Mermaid diagram of the meeting and adds it to your notes only if it parses; **Record screen** saves a WebM clip of up to 60 seconds during a recording, linked to the recording time; on desktop, ⌘⌥⇧S (Ctrl+Alt+Shift+S) takes a screenshot of the main screen while recording. Printed/PDF documents include their images and screenshots, and backups include the images and clips the notes use.
- Desktop: **Screenshot** and **Record screen** open a picker with thumbnails of your screens and windows; ⌘⌥⇧S (Ctrl+Alt+Shift+S) then captures the same screen or window until the recording ends. Cancelling the picker saves nothing.
- Local agents (desktop, macOS and Linux): AI models lists Claude Code, Codex CLI, Gemini CLI and Aider found on the computer with their version, and takes custom agent commands. From a note, **Send to agent…** runs one in a folder you choose with the note as input (draft a document, create tasks from action items, or your own request); the output streams live, Stop interrupts it, the changed files are listed and the answer can be saved into the note. A warning is shown before the first run, agents are off while Local only is on, and Tawny never adds flags that skip an agent's permission checks.
- README and user guides show screenshots of the main screens and a demo GIF; `npm run docs:shots` regenerates them.
- README and user guides show screenshots of Ask across meetings, images and diagrams in notes, the silent-mic warning, whisper model downloads, local agents and the floating meeting popup; the menu bar menu and macOS permission dialogs are described in text. Each release attaches a demo video (`Tawny-demo.mp4`) built from the same screenshots.
- Onboarding has two new steps: test the microphone (with how to allow access if it is blocked) and pick an AI model running on this computer (Ollama, LM Studio) in one click. Skipped steps stay on the Home "Get started" card.
- Quick on-device summary: without a summary model, a recording is summarized on the computer from its own sentences (key points, decisions, tasks, questions), labelled "no AI used", with "Summarize again with AI".
- Ask across meetings from Home, or from Notes filtered by a folder or tag: answers cite the source meetings as links and say how many meetings were searched when not all fit in the model's context.
- Desktop: AI models › Speech to text lists whisper.cpp models to download (pause, resume, SHA-256 check) and switch between; the next transcript uses the chosen model.
- While recording, a warning appears within 3 seconds when the microphone sends pure silence (access given to the wrong app, a muted interface, a USB mic that dropped out), with buttons for microphone access and sound settings (macOS, Windows) and Change mic; a softer note after a minute of near silence. It goes away when sound returns.
- The transcript shows the language whisper.cpp used, with "Transcribe again in English / Vietnamese".
- `npm run test:wer`: a word-error-rate benchmark on generated Vietnamese clips (clean and with simulated USB-mic noise) across whisper models and language modes, with a stored baseline; results in `docs/reports/wer-2026-12-04.md`.
- Desktop, computers without internet: **Import model file…** in AI models › Speech to text and **Import files…** under Separate speakers copy a model file you already have into the models folder. Each file is checked against the model list (SHA-256) before it is kept; a damaged file or a different version is refused and nothing is copied. The first speech model imported is used right away. The user guides explain the offline path.

### Changed

- Desktop: the installer no longer includes a speech model or the speaker separation model (about 225 MB smaller). The Get started card and AI models › Speech to text offer the recommended model (about 190 MB); the first one downloaded is used right away. Recordings made before a model is ready wait and are transcribed once the download finishes. A download you started continues when Tawny reopens (a paused one stays paused). Turning on Separate speakers downloads its model (about 36 MB).
- Meeting language "Detect automatically" listens to the first 30 seconds of speech once, picks Vietnamese unless English is at least twice as likely, and keeps that language for the whole meeting, including later re-runs.
- Transcripts drop lines whisper.cpp invents on silence or noise: YouTube outros ("Thanks for watching", "Hãy đăng ký kênh"), sound labels like "[Music]", and punctuation-only lines.
- Desktop with whisper.cpp: the transcript appears while you record, segment by segment, with a grey preview of the sentence being spoken. Stopping only transcribes the last part before diarisation and the summary; if live transcription fails, the whole file is transcribed after stopping as before.
- The bundled whisper.cpp server no longer starts with the app: it starts on the first transcription (the processing bar shows "Loading model…" for about half a second) and stops after 10 minutes without use, so the 289–627 MB model is not kept in memory all day.
- The owl mascot no longer animates while idle (it blinks once on hover), and animations pause while the window is hidden or minimised, so an idle Tawny stops waking the GPU about 120 times a second.
- Linux installers are named `Tawny-<version>-linux-x64.AppImage` and `Tawny-<version>-linux-x64.deb`, as the install notes say (0.1.0 used `linux-x86_64` and `linux-amd64`). Updating from 0.1.0 is not affected.

### Fixed

- macOS and .deb: after the app showed a new version, later automatic checks no longer skip an even newer release; the notice and the Download button move to the newest version.

## [0.1.0]

First public release of **Tawny**: record a meeting, transcribe it on your computer with whisper.cpp and summarise it with a local or cloud model. Builds for macOS (Apple Silicon), Windows (x64) and Linux (x64, AppImage and deb). The interface is in English, with Vietnamese in Settings › Language. Installers are not signed with a paid certificate yet; the release notes say how to open them.

### Added

- **English interface** by default with Vietnamese in Settings › Language; dates, numbers and AI prompts follow the language, and summaries follow the language of the meeting.
- Apache-2.0 `LICENSE`, `NOTICE` and `THIRD_PARTY_NOTICES.md` listing every bundled binary, model, font and npm package (`npm run notices` regenerates it).
- Backup and restore of notes, folders, tags, templates and settings as one `.json` file (Settings › Data); subtitles (.srt) keep millisecond timing and the full Markdown export keeps owners, timestamps and tags.
- English README, user guide, architecture overview, contributing guide, security policy, code of conduct, and GitHub issue and pull request templates.
- The app is renamed **Tawny** (`productName`, `appId app.tawny.desktop`, installers `Tawny-<version>-<os>-<arch>.<ext>`). Internal identifiers follow the new name: `app://tawny`, `tawny:*` IPC, `TAWNY_*` variables, `tawny-helper`.
- Linux (AppImage, deb, x64) and Windows (NSIS installer, x64) builds with bundled whisper.cpp and speaker diarisation; macOS-only features (system audio via `tawny-helper`, Calendar, meeting app detection) are hidden there.
- Automatic updates from GitHub Releases (Settings › Updates): Windows and AppImage download in the background and ask before restarting, never while recording; macOS and .deb show a notice with a Download button.
- Release workflow: pushing a `v*` tag builds all three platforms and creates a draft GitHub Release with installers, update files and `SHA256SUMS.txt`. CI launches an unpacked build on macOS, Ubuntu and Windows.
- **Recording:** microphone recording with a pre-recording check (level meter, source, consent notice), pause, bookmarks, a recording bar that follows you across screens, crash recovery of unsaved audio, and audio file import (mp3, m4a, wav, webm, ogg, aac up to 500 MB).
- **System audio on macOS 14.2+:** the `tawny-helper` Swift helper captures system audio with a Core Audio tap, mixed with the microphone into two channels, so transcripts label "Me" and "Other side".
- **Local transcription:** whisper.cpp `whisper-server` bundled and started by the app on `127.0.0.1` with a random request path, Silero VAD to skip silence, and filters for hallucinated or repeated segments.
- **Speaker diarisation on device:** optional split of the other side into several speakers with sherpa-onnx (pyannote segmentation 3.0, 3D-Speaker CAM++), run as a separate process after transcription.
- **Summaries and Q&A:** with Ollama, LM Studio or cloud providers (OpenAI, Anthropic, Google Gemini). Long transcripts are split, summarised by part and merged. Summary versions, comparison of two versions or two models, action items, open questions and an AI folder suggestion.
- **Cloud provider keys** are encrypted with Electron `safeStorage` (macOS Keychain, Windows DPAPI, Linux libsecret) and used only by the main process; a **Local only** switch, on by default, blocks cloud providers.
- **Calendar:** meetings from the macOS Calendar app become notes, with a reminder before they start.
- **Meeting detection:** a prompt when Zoom, Teams, Slack, Webex, FaceTime or a browser starts using the microphone, a floating popup when the main window is hidden, and auto-stop when the meeting app releases the microphone.
- **Auto-stop** on long silence, after the calendar end time, at the maximum length, and when the Mac sleeps.
- **Menu bar icon** with recording state and start/stop; the window hides on close so recording continues.
- **Global shortcut** to start and stop recording, configurable in Settings.
- **Notes:** folders, tags with suggestions, note templates, search and a ⌘K command palette, keyboard shortcuts, light and dark themes.
- **Export:** copy for Slack, Markdown, full note, transcript (.txt), subtitles (.srt) and the audio file; export all notes as Markdown.
- **Data control:** sample data that can be removed in one click, auto-delete of recordings after 7, 30 or 90 days, delete all data.

### Security

- Electron fuses disable `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS` and `--inspect`; the packaged app loads code only from a hash-checked `app.asar` and ignores development switches and environment variables.
- Renderer messages are checked by sender; the renderer never receives API keys.
- File and model names are escaped in notifications.

[Unreleased]: https://github.com/quangphung218/tawny/compare/v0.5.1...HEAD
[0.5.1]: https://github.com/quangphung218/tawny/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/quangphung218/tawny/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/quangphung218/tawny/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/quangphung218/tawny/compare/v0.3.4...v0.4.0
[0.3.4]: https://github.com/quangphung218/tawny/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/quangphung218/tawny/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/quangphung218/tawny/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/quangphung218/tawny/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/quangphung218/tawny/compare/v0.2.2...v0.3.0
[0.2.2]: https://github.com/quangphung218/tawny/compare/v0.2.1...v0.2.2
[0.2.1]: https://github.com/quangphung218/tawny/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/quangphung218/tawny/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/quangphung218/tawny/releases/tag/v0.1.0
