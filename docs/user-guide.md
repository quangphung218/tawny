# Tawny user guide

Tawny records meetings, turns speech into text and summarises them into key points, decisions and action items. This guide covers installing the app, permissions, choosing an AI model and each screen. The Vietnamese version is [huong-dan-su-dung.md](huong-dan-su-dung.md).

> The interface is in Vietnamese for now. Button and menu names below are given in English with the Vietnamese label in brackets the first time, e.g. **Record now** (*Ghi âm ngay*), so you can find them on screen.

## Contents

- [Install](#install)
- [First launch](#first-launch)
- [Permissions: microphone, system audio, calendar](#permissions-microphone-system-audio-calendar)
- [Choose and connect an AI model](#choose-and-connect-an-ai-model)
- [Record a meeting](#record-a-meeting)
- [Calendar and meeting prompts](#calendar-and-meeting-prompts)
- [Import an existing recording](#import-an-existing-recording)
- [Transcript](#transcript)
- [Summary](#summary)
- [Action items](#action-items)
- [Ask about a meeting](#ask-about-a-meeting)
- [Write a document](#write-a-document)
- [Send a note to a local agent](#send-a-note-to-a-local-agent)
- [Images and diagrams in notes](#images-and-diagrams-in-notes)
- [Folders, tags and templates](#folders-tags-and-templates)
- [Search and Quick find (⌘K)](#search-and-quick-find-k)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Export and delete data](#export-and-delete-data)
- [Settings](#settings)
- [Troubleshooting](#troubleshooting)

## Install

Download the build for your system from the project's GitHub Releases page and follow the steps in the [README](../README.md#install). Builds are not signed with a paid certificate yet, so the first launch needs one extra confirmation (macOS: **System Settings › Privacy & Security › Open Anyway**; Windows: **More info › Run anyway**).


## First launch

![Home: today’s meetings, recent notes and open action items](media/en-home.png)

1. **Step 1 of 4:** type the name the app should call you (optional) and click **Continue** (*Tiếp tục*).
2. **Step 2 of 4:** "Where your data lives". Read the seven privacy points, tick **I have read and agree** (*Tôi đã đọc và đồng ý*) and click **Agree and continue** (*Đồng ý và tiếp tục*).
3. **Step 3 of 4:** test the microphone. Click **Test microphone** and say a few words. If access is blocked, the app tells you where to turn it on. **Later** (*Để sau*) skips this step.
4. **Step 4 of 4:** AI for summaries. The app looks for Ollama or LM Studio on this computer; click a model to use it. Click **Start using Tawny**, or **Later, start using Tawny** to choose a model later.

Steps you skipped stay on the "Get started" card until you finish them.

The Home screen opens with a few sample notes. The "Viewing sample data" banner has **Delete sample data** (*Xoá dữ liệu mẫu*); notes you create yourself are never removed by it. The "Get started" card walks you through three steps: record a test, summarise it, look at the action items. **Hide guide** (*Ẩn hướng dẫn*) dismisses it.

Without an AI model, Tawny makes a **quick summary** on your computer after each recording: key sentences, decisions and action items picked from the transcript, labelled "Quick on-device summary, no AI used". For a better summary, choose an AI model ([Choose and connect an AI model](#choose-and-connect-an-ai-model)) and click **Summarize again with AI**.

## Permissions: microphone, system audio, calendar

### Microphone

The first time you record, macOS asks whether the app may use the microphone. Click **Allow**.

macOS draws this dialog itself, so it cannot be captured by the screenshot script. It looks like this:

> **"Tawny" would like to access the microphone.**
> Tawny uses the microphone to record your meetings. Recordings stay on this Mac.
> [ Don't Allow ]  [ Allow ]

The system audio and calendar dialogs have the same layout, with the reasons "Tawny captures your Mac's audio (Zoom, Meet, Teams…) when you record with the source "Microphone and system audio"…" and "Tawny reads your calendars on this Mac to remind you to record upcoming meetings…". If you clicked Don't Allow: open **System Settings › Privacy & Security › Microphone**, turn the app on, then quit it with ⌘Q and open it again.

### System audio (Zoom, Meet, Teams…)

By default only the microphone is recorded. For online meetings you can also capture what the other people say through your speakers or headphones (macOS 14.2 or later):

1. **Settings › Microphone and recording › Source** (*Cài đặt › Micro và ghi âm › Nguồn thu*): choose **Microphone and system audio** (*Micro và âm thanh của máy*). You can also pick it in the pre-recording check.
2. The first recording with this source asks for permission to capture system audio. Click **Allow**.
3. When it works, the app says "Started recording microphone and system audio".

If the app says it could not capture system audio and records the microphone only: open **System Settings › Privacy & Security › Screen & System Audio Recording**, turn the app on (check Microphone too), quit with ⌘Q and reopen. If system audio drops during a recording, the app keeps recording from the microphone and tells you.

**Settings › Advanced › App permissions** shows the current state of each permission.

### Calendar

The first time you turn on **Settings › Calendar › Mac calendar** (*Lịch trên máy Mac*), macOS asks for calendar access. If you denied it, the line under the switch says macOS is blocking calendar access: allow the app in **System Settings › Privacy & Security › Calendars** and come back.

## Choose and connect an AI model

![AI models screen with Ollama connected](media/en-ai-models.png)

Open **AI models** (*Model AI*) in the sidebar. It has two blocks:

- **Step 1 · Speech to text:** whisper.cpp runs on your computer. The installer has no speech model: download one once from the list (**small-q5_1**, about 190 MB, is recommended; the Get started card on Home offers it too). The first model you download is used right away. Downloads can be paused and resumed, and a download you started continues when you reopen Tawny. To trade speed for quality, download another model, then click **Use this model**.
  - You can record before a model is downloaded: the note waits ("Waiting for speech model") and the transcript is created on its own once the download finishes.
  - Models are saved in `~/Library/Application Support/Tawny/models/whisper` (sizes: tiny 75 MB, base 60 MB, small 190 MB, medium 540 MB, large-v3-turbo-q5_0 550 MB, large-v3-turbo 1.6 GB). Delete one with **Delete** in the list; choose another model first if it is in use.
  - **No internet on this computer?** Download the model file on another computer from the [whisper.cpp models page](https://huggingface.co/ggerganov/whisper.cpp/tree/main) (for example `ggml-small-q5_1.bin`), copy it over (USB drive, network share), then click **Import model file…** under the list. Tawny checks the file against the list (SHA-256) and copies it into the models folder; a damaged file or a different version is refused and nothing is copied. A file renamed on the way is recognised by its content. If no model is in use yet, the imported one is used right away. A `ggml-*.bin` model that is not in the list is copied too and used only when no other model is chosen.
- **Step 2 · Summary and Q&A:** you choose. The app does not pick a model for you.

<img src="media/en-whisper-models.png" width="390" alt="Desktop app, Step 1 › Model: the whisper models with size, quality, speed and a Download button">

| Provider | Runs where | You need |
| --- | --- | --- |
| Ollama | Your computer | The Ollama app and a downloaded model |
| LM Studio | Your computer | LM Studio, a model, and its local server turned on |
| Google (Gemini), OpenAI, Anthropic | Provider's servers | An API key from the provider |

### Local or cloud

- **Local models** (Ollama, LM Studio): notes and transcripts never leave your computer and work offline. Your computer needs to be powerful enough for the model.
- **Cloud models**: every summary or question sends the meeting's typed notes and transcript to the provider you chose, billed to the account behind your API key. Only use them if you accept that, especially for sensitive meetings.

The **Local only** switch (*Chỉ trên máy*) at the top of the screen is on by default and locks cloud providers.

### Ollama (recommended)

1. Install Ollama from [ollama.com/download](https://ollama.com/download).
2. Download a model in Terminal, for example `ollama pull qwen2.5:7b`.
3. Keep the Ollama app running.
4. In **AI models**, choose **Ollama** under Summary and Q&A and click **Connect** (*Kết nối*). The label changes to "Connected · N models".
5. Pick a model in **Model** and click **Save** (*Lưu*).

LM Studio works the same way; the default address is `http://localhost:1234/v1`.

### Google Gemini, OpenAI or Anthropic

1. Create an API key on the provider's website.
2. Turn off **Local only**, choose the provider, paste the key and click **Connect**.
3. Pick a model and save.

The key is encrypted in your system keychain. The key field always stays empty; a saved key shows as "Key saved ••••1234", and **Remove key** deletes it. Long meetings are split into parts and merged, as with Ollama. The web build cannot use cloud providers.

**Advanced** in the Summary block lets you use a different model for Q&A, set the creativity (temperature) and edit the summary prompt (**Restore the original prompt** resets it).

## Record a meeting

### Start

- Home: **Record now** (*Ghi âm ngay*) creates a note and records into it.
- In a note: **Record** in the toolbar, or press R.
- An upcoming meeting card on Home, the "meeting app is using the microphone" prompt, or the menu bar icon (**Start recording**).
- The global shortcut set in **Settings › Shortcuts**, from any app.

The first time (or after changing microphone) the **Check before recording** dialog appears: pick the microphone and say something until it reports a good level, choose **Microphone only** (in-person) or **Microphone and system audio** (online), tell the participants (**Copy this text** gives you a notice for the meeting chat) and tick that they agreed, then **Start recording**. A 3-second countdown follows. **Skip this step next time** hides the dialog.

### While recording

![A note while recording: timer, Pause, Bookmark, Screenshot and the live transcript](media/en-recording.png)

- A red dot and a timer show the recording. **Pause** / **Resume**, **Bookmark** (M) marks a moment.
- Type key points into the note while you listen.
- You can move to other screens; the recording bar at the bottom has **Back** and **Stop**.
- Closing the window (red button or ⌘W) only hides it and the recording continues. Reopen from the Dock or the menu bar. ⌘Q quits; while recording, the app asks first.

### Menu bar icon

On macOS an owl icon sits in the menu bar even when the window is closed. While recording it shows a dot and an `mm:ss` timer (⏸ when paused). The menu has **Start recording**, or while recording **Pause** (**Resume** when paused) and **Stop recording**, plus **Open** and **Quit**. Long note titles are shortened to about 40 characters. The menu is a native macOS menu that the screenshot script cannot capture; while recording it reads:

```text
🦉● 12:34
  Recording: Product team standup
  Pause
  Stop recording
  Open Tawny
  ─────────────
  Quit Tawny
```
 Start recording from the menu records into the calendar meeting happening now, or into a new "Quick recording" note.

### When recording stops by itself

The app stops, saves and tells you why, without asking:

| When | |
| --- | --- |
| The meeting app releases the microphone (you left the call) and no other meeting app uses it | after 3 seconds; needs **Meeting app uses microphone** turned on |
| No sound for the silence limit | 15 minutes by default |
| The Mac goes to sleep | desktop app |
| A calendar meeting is 5 minutes past its end and the last 2 minutes were silent | |
| The maximum length is reached | 3 hours by default |

Change or turn off the limits in **Settings › Advanced › Recording behaviour**.

If the microphone sends pure silence while recording (access given to the wrong app, a muted interface, a USB mic that dropped out), a warning appears within 3 seconds above the transcript, or above the recording bar on other screens: "The microphone is sending pure silence". On macOS and Windows its buttons open the system's microphone access and sound settings; **Change mic** opens **Settings › Microphone and recording**. A softer note appears after a minute of near silence. Recording keeps going, and the warning goes away as soon as sound comes back.

![The silent-microphone warning above the transcript while recording](media/en-mic-warning.png)

### After stopping

By default the app processes the recording: the bottom bar shows "Transcribing", then "Summarising". In the desktop app the transcript is written during the meeting, a few seconds after each sentence (a grey line shows the sentence being spoken), so stopping only transcribes the last part; **Transcribe again** re-runs the whole file. You can keep working or click **Cancel**. Without a summary model the app asks you to choose one; the transcript is still made.

To review first, turn off **Process after recording** in **Settings › Notes**. Stopping then opens **Review recording**: name each speaker, choose **Keep file** or **Keep transcript only**, then **Save** or **Save and summarise**.

## Calendar and meeting prompts

### Mac calendar

Tawny reads the macOS Calendar app, including Google or Outlook accounts added to it. Calendar data never leaves the computer.

1. **Settings › Calendar**, turn on **Mac calendar** and allow access.
2. Today's and tomorrow's meetings appear as notes on Home and in Notes. All-day events are skipped.

The calendar is re-read when the app opens, when you return to its window and every 10 minutes. Notes you have written, recorded or summarised are never changed or removed when an event moves or is cancelled. To be reminded before meetings, turn on **Settings › Auto-detect › Calendar meetings** and choose 1, 5 or 15 minutes.

### Meeting app is using the microphone

Turn on **Settings › Auto-detect › Meeting app uses microphone** (macOS 14+). When Zoom, Microsoft Teams, Slack (huddles), Webex, FaceTime or a browser (Chrome, Edge, Safari, Arc, Firefox, Brave; usually Google Meet) starts using the microphone, a prompt appears:

- **Record** starts recording, into the current calendar meeting's note if there is one.
- **Dismiss** closes it until the app uses the microphone again.
- **Don't ask for <app>** stops prompts for that app, including the auto-stop. Undo it in **Settings › Auto-detect › Don't ask for › Ask again**.

No prompt appears while you are recording, or for apps that are not meeting apps.

### Floating popup

<img src="media/en-meeting-popup.png" width="370" alt="Floating popup: Zoom is using the mic, with Record, Dismiss and Don't ask for Zoom">

When the Tawny window is closed or behind another app, the prompts also appear as a small popup in the top-right corner, above full-screen meeting apps. It does not take keyboard focus; click it, then Enter records and Esc dismisses. It hides after 15 seconds unless the pointer is over it. Turn it off with **Settings › Auto-detect › Floating popup when a meeting starts**.

## Import an existing recording

**Recordings** (*Ghi âm*) › **Upload file**: choose an `.mp3`, `.m4a`, `.wav`, `.webm`, `.ogg` or `.aac` file up to 500 MB. A new note named after the file is created and transcribed. A note without a transcript also has **Upload file** in its Transcript panel; if the note already has audio, the app asks before replacing it.

**Meeting videos** from Zoom, Teams or Meet (`.mp4`, `.mov`, up to 1 GB) work the same way. Tawny keeps only the sound (as a WAV file, about 115 MB per hour) and transcribes it. A video without sound is refused with a message.

**Existing transcripts**: upload or drop a `.vtt` (Zoom, Teams, Meet), `.srt` or `.txt` file. Each subtitle cue becomes one transcript line with its start and end time. Speaker names come from Teams voice tags (`<v Name>`) or a `Name: text` prefix (Zoom, and `.srt` files exported by Tawny). A `.txt` file gives one line per text line, without times. The summary then runs as after a recording.

You can also drag files from Finder onto the Tawny window. On Home, Recordings or the notes list each file becomes a new note; with a note open, the file is attached to that note. On a Mac you can also drop audio files on the Tawny icon in the Dock, or choose **Open With › Tawny**.

The Recordings screen lists every file: play, **Transcribe** or **Transcribe again**, **Download**, **Delete file** (the transcript and note stay).

## Transcript

![A note with the transcript on the right, one line per speaker](media/en-transcript.png)

Open a note; the **Transcript** panel is on the right (on narrow windows, switch with the **Transcript** button).

- Each segment shows the speaker and a timestamp; click a timestamp to play from there. Arrow keys move between segments, Enter plays.
- "Source" says how the transcript was made, e.g. "whisper.cpp on this computer".
- **Transcribe again**, **Download recording**, and a copy button for the whole transcript.
- Under "Source", the language whisper.cpp used. With **Meeting language: Detect automatically**, Tawny listens to the first 30 seconds of speech once, picks Vietnamese unless English is clearly more likely, and keeps that language for the whole meeting (also when you transcribe it again). If it is wrong, click **Transcribe again in English** or **Transcribe again in Vietnamese**.
- Lines whisper often invents on silence or noise are dropped: YouTube outros ("Thanks for watching", "subscribe to the channel"), sound labels like "[Music]", and lines with only punctuation.
- Rename speakers: the note's **⋯** menu › **Name speakers**. **Delete transcript** is in the same menu.

### Who said what

With **Microphone and system audio**, speakers are split automatically: the microphone is you (the name in **Settings › Account**, or "Me"), the system audio is "Other side". For calls with several people on the other side, turn on **Settings › Transcript › Speaker separation** (off by default). After transcription the bottom bar shows "Separating speakers" and the other side becomes "Other side 1", "Other side 2"… It runs on your computer and adds a few minutes for long meetings; **Cancel** keeps the Me / Other side split. Microphone-only recordings cannot be split this way.

## Summary

![The Summary tab: overview, key points, decisions, action items and open questions](media/en-summary.png)

In a note, click **Summarise meeting** or press ⌘ Enter. It needs typed notes or a transcript, and no recording in progress. The **Summary** tab shows an overview, key points, decisions, action items and open questions.

- Click text to edit it. Click a timestamp next to a point to hear it or see the original transcript.
- A summary marked "Sample result, not from a real model" comes with the sample data. Summarise again to get one from your model.
- Each run creates a version. The version bar lets you go back and forth (older versions are read-only), **Use this version**, **Compare** two versions side by side, or **Try another model** (one model, or two in parallel and compare). The current version stays until you choose another.

The **My notes** tab holds what you typed. **Analysis** shows segments, words, speaking pace, who spoke most and keywords, computed on your computer. Home and Action items offer **Summarise N pending meetings** when some are not summarised yet.

## Action items

![The Action items screen, grouped by meeting](media/en-tasks.png)

Every summary extracts action items; the **Action items** screen gathers them by meeting. Tick to complete, filter **Open**, **Done**, **All**, delete with the bin (undo from the notification or ⌘Z), and add items in the Summary tab with **Add item**. Home shows open items on the right.

## Ask about a meeting

In a note, click **Ask about the meeting** or press C. Pick a suggested question or type your own; answers are based on that meeting's notes and transcript and use the summary model. Close the panel with X to return to the transcript.

To ask across meetings, use **Ask across meetings** on Home (all notes) or in Notes after picking a folder or tag (only the notes shown). Answers name the source meetings with links; when not every meeting fits in the model's context, the answer says how many were searched.

![Ask across meetings on Home: the answer links to the source meetings](media/en-ask.png)

## Write a document

Turn a meeting into a document that follows a template: meeting minutes, a short spec/PRD, a decision record (ADR), a weekly report or interview notes. Your own note templates work too.

1. In a note, open **⋯** › **Write document…** and pick a template. It needs typed notes or a transcript, and a summary model (**AI models**).
2. The model writes each section separately, from your notes, the transcript and the summary. A section the meeting did not cover shows "No information in the meeting." instead of invented text.
3. The **Document** tab shows the result. Click a section to edit it. **Rewrite** next to a section redoes only that section and keeps the others, including your edits.
4. **Export .md** downloads Markdown with a front-matter block (title, date, attendees, template, status, model). **Print / PDF** opens the print dialog, where you can save a PDF. **Write again…** starts over with a template; the bin removes the document.

To guide the AI, edit a template in **Templates**: in **Sections**, add `|` and an instruction after a section name, for example `Decisions | one bullet per decision, who decided and why`. **Writing style for documents** sets the tone for the whole document. Words in **AI models › Advanced › Custom vocabulary** are spelled as written.

## Send a note to a local agent

Desktop app on macOS and Linux. If a coding agent such as Claude Code, Codex CLI, Gemini CLI or Aider is installed on your computer, Tawny can hand it a meeting note, for example to turn the action items into tasks in a project folder. The agent runs on your computer with its own sign-in; Tawny never reads it.

<img src="media/en-agents.png" width="460" alt="AI models › Local agents: Claude Code found with its version, the others not found with their install command">

1. **AI models** › **Local agents** lists the agents found, with their version. An agent that is missing shows **Not found** and the command to install it. **Detect again** looks again after you install one. **Add command** adds your own command, for example `claude --model sonnet -p {prompt}`: `{prompt}` becomes the request and the note, `{cwd}` the working folder; without `{prompt}` the note is sent on standard input. Tawny shows the exact command and asks you to confirm before saving it.
2. In a note, open **⋯** › **Send to agent…**. Pick the agent, **Choose folder…** for the working folder (remembered for the note's folder), and the task: draft a document, create tasks or issues from the action items, or your own request. **Include the transcript** is off by default; the summary, action items and your notes are always sent.
3. The first time, Tawny warns that the agent can read and change files in that folder, run commands there and send content to its own cloud provider. Agents run in their default, safest mode; Tawny never adds flags that skip their permission checks.
4. The agent's output appears as it works. **Stop** interrupts it and keeps the output so far. When it ends you see the files it changed in the folder (**Show in folder**) and **Save to note**, which adds the answer to the end of your notes under "Agent: <name>".

Agents are off while **Local only** is on, because they may send the note out. On Windows this feature is not available yet.

## Images and diagrams in notes

![A note with a pasted whiteboard image and a mermaid diagram drawn under it](media/en-media.png)

- **Paste** (⌘V) or **drag** a PNG or JPEG into **My notes**, or use **⋯** › **Insert image…**. The image is stored on this computer and the note gets a line like `![whiteboard](media:m-…)`. Images larger than 2560 px are scaled down.
- **Screenshot** in the toolbar while recording captures a screen or window (the browser asks which one; the desktop app shows a picker of screens and windows, and ⌘⌥⇧S captures the same one until the recording ends) and links it to the current recording time. Click the time under a screenshot to play from there.
- A block that starts with ` ```mermaid ` is drawn as a diagram, for example:

  ````text
  ```mermaid
  graph TD
    Idea --> Plan --> Ship
  ```
  ````

- Images, screenshots and diagrams appear under the note. **Export** › **Markdown with images (.zip)** downloads `note.md` with an `assets/` folder.
- An image is deleted when no note uses it any more (a duplicated note shares the images of the original). **Settings › Data › Images in notes** shows how many there are and deletes them all. Backups (**Settings › Data › Back up**) do not include images yet.

## Folders, tags and templates

![The Templates screen](media/en-templates.png)

**Folders.** Create them under **Folders** in the sidebar with **New folder** (up to 30 characters, unique). Rename or delete from the **…** menu next to a folder, or double-click the name. Deleting a folder keeps its notes (they become unfiled; undo is offered). Move a note from its toolbar **…** › **Move to folder**, or with the folder picker under the title. When the model summarises an unfiled note it may suggest a folder: **Accept** moves the note (creating the folder if needed), **Dismiss** hides the suggestion.

**Tags.** Lowercase, up to 20 characters. In a note, **Add tag**, type and press Enter; suggestions come from tags used elsewhere. Remove with the X on the tag. In **Notes**, the **Tags** list on the left filters by tag, combined with folder, status and search.

**Templates.** Sections to fill in during a meeting, e.g. "Daily standup". The **Templates** screen creates, edits, deletes and sets the default; **Template** in a note inserts one.

New notes pick their template in this order:

1. A template whose **Use automatically when the title contains** words appear in the title (accents and case don't matter, so "phong van" matches "Phỏng vấn"), or whose folder matches. A blank note moved into that folder also gets the folder's template.
2. The template you chose last time for a meeting with the same title. When you change the template of a recurring meeting, Tawny asks whether to use it next time.
3. The default template.

The **Template** button in the note shows the template and why it was picked, for example "Template: 1:1 meeting · from title". Click it to change.

## Search and Quick find (⌘K)

The **Notes** screen searches titles, content, participants and tags, with filters for All, Not summarised, Summarised, Has open items, folder and tag. ⌘K (or **Quick find** in the sidebar) opens a palette for notes, action items and commands; arrows to move, Enter to open, Esc to close.

## Keyboard shortcuts

Press `?` at any time to see them.

| Action | Keys |
| --- | --- |
| New note | N |
| Quick find and commands | ⌘ K |
| Start / stop recording | R |
| Bookmark while recording | M |
| Summarise meeting | ⌘ Enter |
| Ask about the meeting | C |
| Jump between notes and transcript | ⌘ J |
| Undo the last delete | ⌘ Z |
| Home / Notes / Action items / Recordings / AI models | G then H / N / T / R / A |
| Show shortcuts | ? |
| Close a dialog | Esc |

## Export and delete data

All notes, transcripts and recordings are stored only on this computer.

**Export a note:** **Export** in the note: copy for Slack (formatted), copy Markdown, download the summary (.md), the full note (.md: summary, notes and transcript), the transcript (.txt with timestamps), subtitles (.srt) or the audio file. Unavailable items are greyed out with the reason. **Export everything:** **Settings › Data › Export Markdown** (one file to read, not to restore).

**Backup and restore:** **Settings › Data › Backup** downloads a `.json` file with your notes, folders, tags, templates and settings. It does not include audio files or API keys. **Restore…** reads that file back; Tawny asks before replacing what you have, and keeps your data untouched if the file is damaged or comes from a newer version.

**Markdown copy in a folder (desktop):** **Settings › Data › Markdown copy in a folder › Choose folder…** keeps one `.md` file per note in a folder you pick, such as an Obsidian vault. Each file starts with front matter (title, date, attendees, tags, folder, source) followed by the summary, your notes and the transcript. Tawny writes about 5 seconds after a change, renames the file when you rename the note, and moves the file of a deleted note to `.trash/` inside that folder. Tawny overwrites these files, so edit notes in Tawny. Sample notes are not written. If many notes disappear at once (for example after restoring an older backup), Tawny asks before moving their files. A warning appears when the folder is synced by iCloud Drive, Dropbox, Google Drive or OneDrive. **Turn off** stops writing and leaves the files in place.

**Delete:** a note from its **⋯** menu (with its transcript, audio and summary; cannot be undone); all recordings from **Settings › Data › Delete all** (notes and transcripts stay); everything from **Settings › Data › Delete everything** (tick **Also delete the Markdown copies** to remove the files Tawny wrote in the Markdown folder; your other files there stay). **Settings › Privacy › Auto-delete recordings** removes audio after 7, 30 or 90 days.

## Settings

| Section | Contains |
| --- | --- |
| Account | Display name |
| Appearance | Light, dark or system. The button at the bottom of the sidebar switches quickly. |
| Microphone and recording | Microphone, test, source, quality |
| Auto-detect | Calendar reminders, meeting app prompts, floating popup (desktop), switch to a newly connected microphone |
| Transcript | Meeting language (Vietnamese, English, auto), recognition model, speaker separation |
| Privacy | Local only, reminder to tell participants, notice text, auto-delete recordings, privacy policy |
| Calendar | Mac calendar |
| Notes | Default template, summary model, process after recording |
| Shortcuts | Shortcut list and the global recording shortcut |
| Data | Export, delete recordings, delete everything |
| Advanced | App permissions, noise suppression, echo cancellation, auto gain, pre-recording check, countdown, silence auto-stop, maximum length, speaker labels, storage |

## Troubleshooting

**macOS will not open the app.** Use **System Settings › Privacy & Security › Open Anyway** once (see [Install](#install)). Delete any older "Tawny" app.

**Microphone blocked.** Turn the app on in **System Settings › Privacy & Security › Microphone** and reopen it. After installing a new version macOS may forget the permission: turn the app off and on again there.

**Only my voice is recorded in an online meeting.** Choose **Microphone and system audio** and allow system audio capture ([System audio](#system-audio-zoom-meet-teams)).

**After an update, system audio or calendar stopped working.** Turn the app off and on again under **Screen & System Audio Recording** or **Calendars** in Privacy & Security, then quit (⌘Q) and reopen.

**No "meeting app is using the microphone" prompt.** Check that **Meeting app uses microphone** is on and says "watching", and the app is not in **Don't ask for**. If it reports an error, turn the switch off and on.

**The app keeps running after closing the window.** That is intended so it can prompt and record. Quit with ⌘Q or **Quit** in the menu bar.

**"The speaker separation model isn’t downloaded yet".** Turning on **Separate speakers** in Settings downloads its model once (about 36 MB, saved in `~/Library/Application Support/Tawny/models/diarize`). If you turned it on in an older version, click **Download** under the switch. Until then the transcript still splits Me and Other side.

**Speaker separation on a computer without internet.** Download the two model files on another computer: [pyannote segmentation 3.0](https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx) and [3D-Speaker CAM++](https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx). Copy them over, then click **Import files…** under the **Separate speakers** switch and choose both. Tawny recognises each file by its content (SHA-256), whatever its name, and refuses any other file.

**No transcript; "the bundled whisper.cpp is not running".** Quit with ⌘Q and reopen. For a saved recording, open **Recordings** and click **Transcribe**.

**"No summary model selected".** Follow [Choose and connect an AI model](#choose-and-connect-an-ai-model).

**Cannot reach `http://localhost:11434`.** Ollama is not running: open it and try again. If it has no model, run `ollama pull <model>`.

**The model returned an invalid format.** The previous summary is kept. Try a larger model or lower the creativity in AI models › Advanced.

**Cloud provider: invalid key, quota exceeded, cannot reach, overloaded, or content too long.** Paste a valid key and **Reconnect**; wait or top up for quota; check the network and **Retry**; for overload, wait a few minutes or pick a lighter model; for content too long, shorten the typed notes (long transcripts are already split). The previous summary is always kept.
