# Tawny user guide

This guide shows you how to install Tawny, give it permissions, choose an AI model, and use each screen. It is for people who use Tawny to record and summarise meetings.

Tawny records meetings and turns speech into text. It summarises each meeting into key points, decisions, and action items. The Vietnamese version of this guide is [huong-dan-su-dung.md](huong-dan-su-dung.md).

> The interface is in Vietnamese or English. This guide gives button and menu names in English. The first time a name appears, the Vietnamese label follows in brackets, for example **Record** (*Ghi âm*). If your interface is in Vietnamese, use that label to find the item on screen.

## Contents

- [Install](#install)
- [Complete the first launch](#complete-the-first-launch)
- [Allow access to the microphone, system audio, and calendar](#allow-access-to-the-microphone-system-audio-and-calendar)
- [Choose and connect an AI model](#choose-and-connect-an-ai-model)
- [Use the Home screen](#use-the-home-screen)
- [Record a meeting](#record-a-meeting)
- [Calendar and meeting prompts](#calendar-and-meeting-prompts)
- [Import an existing recording](#import-an-existing-recording)
- [Use the meeting strip](#use-the-meeting-strip)
- [Use the transcript](#use-the-transcript)
- [Summarise a meeting](#summarise-a-meeting)
- [Track action items](#track-action-items)
- [Ask about a meeting](#ask-about-a-meeting)
- [Write a document](#write-a-document)
- [Send a note to a local agent](#send-a-note-to-a-local-agent)
- [Add images and diagrams to notes](#add-images-and-diagrams-to-notes)
- [Organise notes with folders, tags, and templates](#organise-notes-with-folders-tags-and-templates)
- [Find notes with search and Quick find (⌘K)](#find-notes-with-search-and-quick-find-k)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Export and delete data](#export-and-delete-data)
- [Settings](#settings)
- [Troubleshooting](#troubleshooting)

## Install

Tawny runs on a Mac with Apple silicon (M1 or later) and macOS 13 or later. For Windows and Linux, see the [README](../README.md#install).

1. Download [Tawny-mac-arm64.dmg](https://github.com/quangphung218/tawny/releases/latest/download/Tawny-mac-arm64.dmg).
2. Open the file and drag Tawny to **Applications**.
3. Open Tawny in **Applications**. macOS shows "“Tawny” Not Opened". Click **Done**, not **Move to Trash**. On macOS 13 and 14, the text is different: close the dialog, then do step 4.
4. Open **System Settings › Privacy & Security** and scroll down to **Security**. Click **Open Anyway**. In the next dialog, click **Open Anyway** again. Enter your password.

Apple has not verified Tawny, so macOS blocks the first launch. Do steps 3 and 4 again only if you install from a `.dmg` again. The [Vietnamese install page](install.md) gives the exact text of each dialog in Vietnamese and English.

## Complete the first launch

![Home: the next meeting, the day, the latest results and open tasks](media/en-home.png)

On first launch, the app uses the language of your Mac. If your Mac is in Vietnamese, the app and the meeting language are Vietnamese. For other languages, both are English. To change them later, see [Settings](#settings).

The app shows one welcome screen:

1. Type your name in **Your name** (*Tên của bạn*). This is optional.
2. Read the three main privacy points. To read the full policy, click **Read the full policy** (*Đọc chính sách đầy đủ*).
3. In **What language are your meetings in?** (*Bạn thường họp bằng tiếng gì?*), select the language of your meetings.
4. Look at the two status cards: speech to text and AI for summaries. The app checks them for you. If there is no speech model, the app starts to download the recommended model (about 190 MB).
5. Click **Start using Tawny** (*Bắt đầu dùng Tawny*). This click means that you agree to the privacy policy. You do not have to wait for the download.

Test the microphone on the pre-recording check screen. Choose an AI model in AI models, or in the "No AI set up" dialog when you summarise for the first time.

The Home screen opens with a few sample notes. The "Viewing … sample notes" banner has **Delete sample data** (*Xoá dữ liệu mẫu*). This button never removes the notes that you create.

If you do not have an AI model, Tawny makes a **quick summary** on your computer after each recording. The quick summary has key sentences, action items, and sentences that can be decisions. They come from the transcript. The note then says "No AI wrote these minutes". To get a better summary, choose an AI model (see [Choose and connect an AI model](#choose-and-connect-an-ai-model)). Then click **Summarize again with AI**.

## Allow access to the microphone, system audio, and calendar

### Microphone

The first time you record, macOS asks if the app can use the microphone. Click **Allow**.

macOS draws this dialog, so the screenshot script cannot capture it. The dialog looks like this:

> **"Tawny" would like to access the microphone.**
> Tawny uses the microphone to record your meetings. Recordings stay on this Mac.
> [ Don't Allow ]  [ Allow ]

The system audio and calendar dialogs have the same layout. Only the reason is different:

- System audio: "Tawny captures your Mac's audio (Zoom, Meet, Teams…) when you record with the source "Microphone and system audio"…"
- Calendar: "Tawny reads your calendars on this Mac to remind you to record upcoming meetings…"

If you clicked **Don't Allow**, do these steps:

1. Open **System Settings › Privacy & Security › Microphone**.
2. Turn the app on.
3. Quit the app with ⌘Q and open it again.

### System audio (Zoom, Meet, Teams…)

On a Mac, Tawny records your microphone and the other people in the meeting. For the other people, Tawny needs the system audio permission and macOS 14.2 or later.

The first time you record, Tawny shows **Record the other people too** (*Ghi cả giọng người khác*). Do these steps:

1. Click **Open Settings** (*Mở Cài đặt*). macOS opens **Screen & System Audio Recording**.
2. Turn Tawny on. If macOS shows a permission dialog, click **Allow**.
3. Go back to Tawny. When **System audio** shows **On**, click **Start recording**.

You do not have to open Tawny again. To record without the other people, click **Record only my voice** (*Chỉ ghi giọng tôi*). Tawny asks at most one time each day.

To check the sound before a meeting, open **Settings › Recording and microphone**. Click **10-second test** (*Ghi thử 10 giây*). Say a sentence, then play a video with sound. Both meters must move. Tawny does not keep the test sound.

For in-person meetings, open **Settings › Advanced › Audio processing**. Set **Source** (*Nguồn thu*) to **Microphone only** (*Chỉ micro*).

To see the current state of each permission, open **Settings › Advanced › App permissions**.

### Calendar

The first time you turn on **Settings › Calendar and auto-detect › Mac calendar** (*Lịch trên máy Mac*), macOS asks for calendar access. If you denied access, the line under the switch says that macOS blocks calendar access. To fix this, allow the app in **System Settings › Privacy & Security › Calendars**. Then come back to Tawny.

## Choose and connect an AI model

![Settings › AI models with Ollama connected](media/en-ai-models.png)

Open **Settings › AI models** (*Cài đặt › Model AI*). The section has two rows, each with one status: **Transcription** (the speech model and the meeting language) and **Summary and Q&A**. To choose a provider or enter an address or API key, click **Change provider** (*Đổi nhà cung cấp*). The **AI models** page opens with two blocks. The **Settings** link at the top goes back.

- **Speech to text:** whisper.cpp runs on your computer. The installer does not include a speech model. The welcome screen downloads the recommended model, **small-q5_1** (about 190 MB). You can also download a model from the list. The app uses the first model that you download immediately. You can pause and resume downloads. If you close Tawny during a download, the download continues when you open Tawny again. To change the balance of speed and quality, download a different model. Then click **Use this model**.
  - You can record before the speech model download is complete. The note has the status **Waiting for transcript** (*Chờ lời thoại*) and shows the download progress. When the download is complete, the app makes the transcript automatically.
  - If the app receives no data for 15 seconds, the note tells you that the download stopped. When the connection is back, the app continues from the same point. To try immediately, click **Try again** (*Thử lại*).
  - If the disk is full, make space on the disk. Then click **Try again**.
  - If Tawny cannot write to the models folder, correct the folder permissions. Then click **Try again**.
  - Tawny saves models in `~/Library/Application Support/Tawny/models/whisper`. Model sizes: tiny 75 MB, base 60 MB, small 190 MB, medium 540 MB, large-v3-turbo-q5_0 550 MB, large-v3-turbo 1.6 GB. To delete a model, click **Delete** in the list. If the model is in use, choose a different model first.
  - **No internet on this computer?** Do these steps:
    1. On a different computer, download the model file from the [whisper.cpp models page](https://huggingface.co/ggerganov/whisper.cpp/tree/main). An example is `ggml-small-q5_1.bin`.
    2. Copy the file to this computer, for example with a USB drive or a network share.
    3. Click **Import model file…** under the list.

    Tawny compares the file with the list (SHA-256) and copies it into the models folder. If the file is damaged or has a different version, Tawny refuses it and copies nothing. Tawny identifies a renamed file by its content. If no model is in use yet, Tawny uses the imported model immediately. Tawny also copies a `ggml-*.bin` model that is not in the list. Tawny uses that model only when no other model is selected.
- **Step 2 · Summary and Q&A:** You choose the model. The app does not choose a model for you.

<img src="media/en-whisper-models.png" width="390" alt="Desktop app, Step 1 › Model: the whisper models with size, quality, speed and a Download button">

| Provider | Runs where | You need |
| --- | --- | --- |
| Ollama | Your computer | The Ollama app and a downloaded model |
| LM Studio | Your computer | LM Studio, a model, and its local server turned on |
| Google (Gemini), OpenAI, Anthropic | Provider's servers | An API key from the provider |
| Claude Code (CLI) | Anthropic's servers | The desktop app on macOS or Linux, and Claude Code signed in on your computer |
| Codex (CLI) | OpenAI's servers | The desktop app on macOS or Linux, and Codex CLI signed in on your computer |

### Local and cloud models

- **Local models** (Ollama, LM Studio): Notes and transcripts stay on your computer. These models work offline. Your computer must be powerful enough for the model.
- **Cloud models**: Each summary or question sends the typed notes, the transcript, and the text in screenshots to the provider that you chose. The provider bills the account of your API key. Use cloud models only if you accept this, especially for sensitive meetings.

The model that you choose controls where your data goes. Tawny does not block cloud models.

### Connect Ollama (recommended)

1. Install Ollama from [ollama.com/download](https://ollama.com/download).
2. Download a model in Terminal, for example `ollama pull qwen2.5:7b`.
3. Keep the Ollama app running.
4. In **Settings › AI models › Change provider**, choose **Ollama** under Summary and Q&A. Click **Connect** (*Kết nối*). The label changes to "Connected · N models".
5. Select a model in **Model**. Click **Save** (*Lưu*).

LM Studio works the same way. Its default address is `http://localhost:1234/v1`.

### Connect Google Gemini, OpenAI, or Anthropic

1. Create an API key on the website of the provider.
2. Choose the provider.
3. Paste the key and click **Connect**.
4. Select a model and save.

Tawny encrypts the key in your system keychain. The key field always stays empty. A saved key shows as "Key saved ••••1234". To delete the key, click **Remove key**. Tawny splits long meetings into parts and merges the results, the same as with Ollama. The web build cannot use cloud providers.

### Use Claude Code instead of an API key

If Claude Code is installed and signed in on your computer, Tawny can use it for summaries, action items, titles, *Try another model*, and Q&A. You do not need an API key. This is only in the desktop app on macOS and Linux.

Claude Code sends the transcript to Anthropic.

1. In **Settings › AI models › Change provider**, choose **Claude Code** under Summary and Q&A. The card shows only when Tawny finds `claude` on your computer.
2. Click **Connect**. Tawny sends a short test prompt. When it works, the version of Claude Code shows.
3. Select a model, or **CLI default** to use the model that Claude Code uses by default. Click **Save**.

If Claude Code is not signed in, the error shows the command to run: `claude auth login`. Run it in Terminal, then click **Try again**.

Tawny runs Claude Code with no tools, in an empty temporary folder that it deletes after each run. Claude Code cannot read or change your files. The transcript goes to Claude Code through standard input, never on the command line. **Cancel** stops Claude Code and its child processes within 5 seconds.

Codex CLI works the same way. Choose the **Codex** card, which shows only when Tawny finds `codex` on your computer. Codex sends the transcript to OpenAI. If Codex is not signed in, run `codex login` in Terminal, then click **Try again**. Tawny runs Codex with no shell, web search, file edits, image viewer or sub-agents. Codex still reads your `~/.codex/AGENTS.md`. If that file tells Codex how to answer, your summaries follow it too.

**Advanced** in the Summary block has these options:

- Use a different model for Q&A.
- Set the creativity (temperature).
- Edit the summary prompt. To reset the prompt, click **Restore the original prompt**.

## Use the Home screen

Home shows the next meeting first. The colour of the top area shows the state:

| Colour | State |
| --- | --- |
| Yellow (purple in dark mode) | A meeting starts in 20 minutes or less, or is in progress |
| Blue | Tawny records a meeting |
| Lavender (purple in dark mode) | The next meeting is later, or there is no meeting |

The dotted line below this area is your day:

- A small wave is a finished meeting. A capsule with dots is a finished meeting without times in its transcript.
- An empty capsule is a meeting that is not finished.
- The owl stands at the current time. It sleeps when all meetings of the day are finished.
- To open a note, click its wave or capsule. To see the name, point to it.

**Latest results** (*Vừa họp xong*) shows the first decision of each finished meeting. If a meeting has only a quick summary, Home shows a sentence that is not in **Sentences that can be decisions**. If all its sentences can be decisions, Home shows **No minutes yet**. If a decision is long, point to it to read the full text. If a meeting has a recording, a transcript, or notes but no summary, Home shows **No minutes yet** (*Chưa có biên bản*). A meeting with no content shows only on the dotted line.

## Record a meeting

### Start a recording

You can start a recording in these ways:

- On Home, click **Record** (*Ghi âm*). If a meeting from your calendar is next, the app records into the note of that meeting. If not, the app makes a new note.
- On Home, click **Record another meeting** (*Ghi cuộc họp khác*). The app makes a new note and records into it.
- In a note, click **Record** in the toolbar, or press R.
- On the floating card that shows when a meeting starts, click **Record** (*Ghi lại*).
- Use the menu bar icon (**Start recording**).
- From any app, press the global shortcut that you set in **Settings › Shortcuts**.

The **Check before recording** dialog opens the first time. It also opens after you change the microphone. Do these steps in the dialog:

1. Select the microphone. Say something until the dialog shows a good level.
2. Choose **Microphone only** (in-person) or **Microphone and system audio** (online).
3. Tell the participants. **Copy this text** gives you a notice for the meeting chat.
4. Tick the box to confirm that the participants agreed.
5. Click **Start recording**. A 3-second countdown follows.

**Skip this step next time** hides the dialog.

The line under the notice shows the default quality, storage, transcript engine and auto-stop. To change them, click **Change**. It opens **Settings** › **Microphone and recording**.

### Control a recording

![The recording screen: earlier sentences, the live line with the owl, the last sentence in large text, and My notes](media/en-recording.png)

The recording screen shows these parts:

- The dotted line shows the sound. The label on the line shows who speaks: **You are speaking** or **Others are speaking**. It changes before the text is ready.
- The large text is the last sentence. The earlier sentences are above the line.
- When Tawny records both sides, the background and the name show who said the sentence. Purple is **You**. Blue is **Others**. The color and the name change only with a new sentence.
- Below the large text, each small row of dots is a turn that Tawny is transcribing. The row has a name and a time. It goes away when the text is ready. If there are more than 2 turns, Tawny shows the number of the other turns, for example **+1 turn to write**.
- When Tawny records only your voice, the sentence is gray and has no name.
- **My notes** is at the right. Type key points while you listen. To change its width, drag its left edge. Tawny remembers the width.
- In a narrow window, use the **Transcript** and **My notes** tabs.

To read the full transcript, scroll up, or press Page Up or ↑. Your position does not move when a new sentence arrives. To go back, click **Back to the live line**, press Esc, or scroll to the end. Point at a sentence to mark it or copy it.

To control the recording:

- A red dot and a timer show that the recording is in progress.
- **Stop recording** is the red button at the right end of the recording bar.
- Use the pause button to stop and continue the recording.
- To mark a moment, click the star or press M. The mark shows above your notes, for example "Marked at 00:03".
- To take a screenshot or record the screen, click **+**.
- To find or copy words in the transcript, click **+**. Then select **Find and replace in transcript** or **Copy transcript**.
- When Tawny records both sides, it detects the language of the other people. If they change to a different language during the meeting, each part keeps its own language. Your voice uses the meeting language. If you selected a meeting language yourself, Tawny uses it for both sides.
- To change a language during the recording, click **+** and open **Your language** or **Others' language**. Select **Vietnamese**, **English**, or **Japanese**. The change applies from the current sentence. This works when Tawny records both sides.
- To translate the other people, click **Translate**. See [Live translation](#live-translation).
- **Ask**, **Send minutes** (or **Export**), **Template** and **Summarize** are hidden during a recording. They come back when you stop.
- You can go to other screens. The recording bar at the bottom has **Back** and **Stop**.
- If the other side has no sound for 1 minute, Tawny tells you one time. Check the speaker or the meeting app.
- **Only your voice is recorded** (*Chỉ ghi giọng bạn*) shows when Tawny cannot record the other people. If **Turn on** (*Bật*) shows, click it. Tawny changes the source, and opens the permission if necessary. The change applies to the next recording.
- If system audio stops during a recording, Tawny continues to record your microphone.
- If you close the window (red button or ⌘W), the app only hides it. The recording continues. To show the window again, use the Dock or the menu bar.
- ⌘Q quits the app. During a recording, or while the app saves one, the app asks first.

### Use the menu bar icon

On macOS, an owl icon is in the menu bar, also when the window is closed. During a recording, the icon shows a dot and an `mm:ss` timer (⏸ when paused). The menu has these items:

- When you do not record: **Start recording**.
- During a recording: **Pause** (**Resume** when paused) and **Stop recording**.
- Always: **Open** and **Quit**.

The menu shortens long note titles to about 40 characters. The screenshot script cannot capture this native macOS menu. During a recording, the menu shows:

```text
🦉● 12:34
  Recording: Product team standup
  Pause
  Mark this moment
  Stop recording
  Hide the transcript window
  Open Tawny
  ─────────────
  Quit Tawny
```

**Start recording** in the menu records into the calendar meeting that happens now. If there is no meeting, it records into a new "Quick recording" note.

The menu also has the buttons of the [live transcript window](#live-transcript-window). For example, it shows **Record this meeting** while a card asks you.

### When recording stops by itself

The app stops the recording, saves it, and tells you the reason. It does not ask first. When a meeting app turns off the microphone, the app asks and does not stop. See [When the meeting app turns off the microphone](#when-the-meeting-app-turns-off-the-microphone). The recording stops by itself in these conditions:

| When | |
| --- | --- |
| No sound for the silence limit | 15 minutes by default |
| The Mac goes to sleep | desktop app |
| A calendar meeting is 5 minutes past its end and the last 2 minutes were silent | |
| The maximum length is reached | 3 hours by default |
| The microphone disconnects and Tawny does not record the other people | See [When the microphone disconnects](#when-the-microphone-disconnects) |

If you are in a different app when the recording stops, the [live transcript window](#live-transcript-window) shows the reason. The reason stays until you click **Open the note** or **Later**. If the transcription or the notes then fail, the window shows the error and **Try again**. When the microphone disconnects, the reason stays.

To change or turn off the limits, open **Settings › Advanced › Recording behaviour**.

The microphone can send pure silence during a recording. Possible causes are access given to the wrong app, a muted interface, or a USB mic that disconnected. In this case, a warning shows within 3 seconds: "The microphone is sending pure silence". The warning is below the note title, or above the recording bar on other screens.

- On macOS and Windows, the warning buttons open the microphone access settings and the sound settings of the system.
- **Change mic** opens **Settings › Recording and microphone**.
- After a minute of near silence, a softer note shows.
- The recording continues. The warning goes away when sound comes back.

![The silent-microphone warning below the note title while recording](media/en-mic-warning.png)

### When the microphone disconnects

If Tawny also records the other people, the recording continues with their sound. The main window and the live transcript window show "Microphone disconnected".

- To record your voice again, reconnect the same microphone. The message goes away. Tawny does not change to a different microphone.
- To hide the message, select **Close**. The recording continues.
- If the system audio also stops, Tawny stops the recording, saves it, and tells you the reason.

If Tawny records only your microphone, it stops the recording and saves it. The live transcript window shows the reason until you close it.

### Recover a recording after Tawny closes suddenly

Tawny saves the audio every 5 seconds during a recording. If the app or the Mac stops suddenly, open Tawny again. Tawny shows **Recover the unfinished recording?** and the length of the saved audio.

- To keep the audio, click **Recover**. The recording still separates your voice from the other side.
- If you added another audio file to the same note after Tawny closed, Tawny puts the recovered recording in a separate note.
- To delete the audio, click **Discard recording**.

You can lose up to about 5 seconds of audio before the stop.

After you recover the recording, Tawny makes the transcript and the summary automatically.

### If the disk is full

When less than 500 MB is free, the recording screen and the floating window show **The disk is almost full**. If Tawny cannot save, they show a warning until the save is complete.

1. Do not quit Tawny. It keeps the unsaved notes and audio in memory.
2. Free up disk space.
3. Wait for the warning to go away. Tawny tries to save again every 10 seconds.

If you quit before that, Tawny asks first. If you close the app, you lose the parts that are not saved.

### After you stop recording

By default, the app processes the recording. The bottom bar shows "Transcribing", then "Summarising".

In the desktop app, Tawny writes the transcript during the meeting, a few seconds after each sentence. If a person speaks without a pause, Tawny writes a part every 6 to 8 seconds. When you stop, the app transcribes only the last part. If your model is slower than the speech on this Mac, Tawny transcribes the full file again after you stop. This makes the transcript more accurate. The lines that you edited stay the same. **Transcribe again** transcribes the full file again.

You can continue to work, or click **Cancel**. If you have no summary model, the app asks you to choose one. The app still makes the transcript.

If you quit Tawny before the transcript is complete, Tawny continues when you open it again. If you click **Cancel**, Tawny does not continue automatically. To make the transcript, open the note and click **Transcribe** (*Tạo lời thoại*).

To review the recording first, turn off **Process after recording** in **Settings › Templates**. Then **Review recording** opens when you stop. Do these steps:

1. Name each speaker. Tawny suggests names from the calendar event and your other notes.
2. Choose **Keep file** or **Keep transcript only**.
3. Click **Save** or **Save and summarise**.

## Calendar and meeting prompts

### Connect the Mac calendar

Tawny reads the macOS Calendar app. This includes Google or Outlook accounts that you added to it. Calendar data stays on the computer.

1. Open **Settings › Calendar and auto-detect**.
2. Turn on **Mac calendar** and allow access.

Today's and tomorrow's meetings show as notes on Home and in Notes. Tawny skips all-day events.

Tawny reads the calendar again when the app opens, when you go back to its window, and every 10 minutes. The date and the time of a note follow the event:

- **The event moves today or to tomorrow.** The note gets the new date and time. This also applies if you typed text, or added a folder or a tag. Your text stays the same.
- **The event moves to a later day.** A note with text or a changed title stays on the old day.
- **You recorded or summarised the meeting.** The note keeps its date and time.
- **The event is cancelled.** Tawny removes the note only if the note is empty and you did not change the title.

If the calendar moves the end of a meeting to a later time, the recording does not stop at the old end time.

Tawny also keeps these changes:

- **A new title.** If you change the title of a calendar note, Tawny keeps your title. The time still follows the calendar.
- **A deleted note.** If you delete a calendar note, it does not come back. Other meetings of the same series stay.

When a calendar meeting starts, Tawny asks if you want to record. See [Floating card when a meeting starts](#floating-card-when-a-meeting-starts).

### Floating card when a meeting starts

<img src="media/en-meeting-popup.png" width="364" alt="Floating window: Record this meeting? Zoom, with Record, Dismiss and Always record">

A floating card shows when a meeting app turns on the microphone, or when a calendar meeting starts. Each meeting has only one card. If you do not answer the calendar card, Tawny asks one more time when the meeting app turns on the microphone.

The card is on the right side of the screen, above full-screen meeting apps. It does not take the keyboard from the meeting app. To move it, drag it.

- **Record** (*Ghi lại*) starts a recording immediately. Tawny opens its main window only if it needs a permission or a microphone check from you.
- **Dismiss** (*Bỏ qua*) closes the card. Tawny does not ask again for that meeting. It still asks for a different call in the same time slot.
- **Always record** (*Luôn ghi*) records this meeting. After that, Tawny records each time that app turns on the microphone.

While the card shows, you can also use the keyboard:

- ⌘⌥⇧R (the recording shortcut in **Settings › Shortcuts**) is **Record**.
- ⌘⌥⇧X is **Dismiss**.

The card closes after 10 seconds, unless the pointer is on it.

The meeting apps are Zoom, Microsoft Teams, Slack (huddles), Webex, FaceTime, and browsers. Tawny does not know which browser tab uses the microphone. Thus, the card shows "Google Meet" only if the calendar meeting has a Google Meet link. If not, the card shows the browser name and has no **Always record** button.

### Live translation

Tawny can translate the English and Japanese sentences of the other people to Vietnamese during a recording. The translation runs on your computer. Tawny does not send the text to a server.

1. Start a recording that has your microphone and the other people.
2. Click **Translate** (*Dịch*) in the recording bar. In a narrow window, click **+**, then **Translate to Vietnamese**.
3. The first time, Tawny asks to download the translation model (about 1.3 GB). Click **Download and turn on**. The button shows the progress.

The original sentence shows first. When the translation is ready, it replaces the sentence, and the original text moves above it in small letters. If a translation takes more than 8 seconds, Tawny keeps only the original sentence.

- To stop the translation, click **Translate** again. If you click it during the download, the download pauses. Click it again to continue.
- Tawny translates only the sentences that come after you turn it on.
- After the meeting, Tawny translates the full transcript again. Refer to [Translate the transcript](#translate-the-transcript).
- To cancel the download or to delete the model, open **Settings** › **AI models** › **Translation**.
- The button does not show if Tawny records only your microphone, or if there is no speech model.

### Translate the transcript

Tawny can translate the full transcript of a note after the meeting. English and Japanese become Vietnamese. Vietnamese becomes English. The translation runs on your computer.

- If **Translate** was on during the recording, the translation starts automatically when the transcript is ready.
- If not, open the **⋯** menu of the transcript and select **Translate the transcript** (*Dịch lời thoại*).

When the translation is ready, select a view above the transcript: **Original** (*Bản gốc*), **Translation** (*Bản dịch*), or **Side by side** (*Song song*). Copy and export use the selected view. In **Translation** and **Side by side**, **Find and replace in transcript** also finds text in the translation. **Replace** changes only the original text.

- A line with **Changed from the live caption** has a different translation than the caption that you saw during the meeting. The **Translation** and **Side by side** views show the number of these lines.
- If the network stops during the download of the translation model, the panel shows **Offline** (*Mất mạng*). The download continues when the network is back.
- If you edit a line, Tawny translates only that line again.
- If Tawny cannot translate a line, the line shows the original text.
- The translation waits while you record. If you quit Tawny, the translation continues the next time.
- The summary uses the original transcript. A translation can contain errors.

### Names and terms

Tawny does not translate the words in this list. The list has the names from the calendar event, the title, and your notes.

1. During a recording, click **+**, then **Names and terms** (*Tên và thuật ngữ*). After the meeting, open the **⋯** menu of the transcript.
2. To add a word, type it and click **Add**. To remove a word, click **×**.

If you change the list after the meeting, Tawny translates the lines with that word again.

The list also applies to names in Japanese text. If the list has "Lan", the translation of "ランさん" shows "Lan".

### Live transcript window

While you record, a small window shows the live transcript when another app is in front. It hides when you go back to Tawny. The window shows the time, who speaks, and the last sentence.

The name in the top row is the person who speaks now. The background color and the name above the sentence show who said that sentence. The two names can be different for some seconds, because the text comes after the sound.

- To move the window, drag it. It goes to the nearest corner, and Tawny remembers that corner.
- To read the earlier sentences, click the handle at the bottom. Click the handle again to close them.
- To mark a moment, click the star.
- To hide the window for this recording, point to the window and click the close button.

If nobody speaks for 12 seconds, the window becomes smaller. It opens again when there is a new sentence. If the microphone sends silence, the window shows a warning. Make sure that the microphone is not muted.

After you stop the recording from this window, it shows when the notes are ready. If Tawny cannot write the notes, click **Try again** (*Thử lại*).

The window does not take the keyboard. All its buttons are also in the menu of the Tawny icon in the menu bar.

### Choose what happens for each app

1. Open **Settings › Calendar and auto-detect**.
2. Turn on **Ask when a meeting starts** (*Hỏi khi có cuộc họp*).
3. Choose a value for each meeting app:
   - **Ask** (*Hỏi*) shows the floating card.
   - **Always record** (*Luôn ghi*) records without a card.
   - **Never record** (*Không ghi*) shows nothing.

**Always record** for **Calendar meetings** records only when a meeting app turns on the microphone. If no app does, Tawny still asks.

To get a macOS notification and not the floating card, choose **Show as › macOS notification**.

### When the meeting app turns off the microphone

When you leave a call, the meeting app turns off the microphone. After 3 seconds, the floating window asks "Did the meeting end?". The recording continues.

- **Stop recording** (*Dừng ghi*) stops the recording.
- **Keep recording** (*Ghi tiếp*) hides the question. If you then join a different meeting, Tawny asks again.

If a different meeting from your calendar starts and you join it, the question shows the name of that meeting:

- **Stop and record** (*Dừng và ghi*) stops this recording and records the new meeting in its own note.
- **Keep recording** hides the question until this recording ends.

If you do not answer, the note shows the time at which the new meeting may start.

If the app turns on the microphone again in 2 minutes, the question goes away. If you join a different meeting, the question stays. Click **Stop recording** to give the new meeting its own note. If you do not answer, the recording stops at the silence limit from Settings. An app that is set to **Never record** does not cause the question.

## Import an existing recording

1. Open **Notes** (*Ghi chú*) and click **Upload file** at the top of the screen.
2. Choose an `.mp3`, `.m4a`, `.wav`, `.webm`, `.ogg` or `.aac` file. The desktop app on Mac accepts up to 2 GB (`.webm`, `.ogg`: 500 MB). The web version accepts up to 500 MB.

Tawny makes a new note with the name of the file and transcribes it. A note without a transcript also has **Upload file** in its Transcript panel. If the note already has audio, the app asks before it replaces the audio.

Tawny checks the file first. If the file is empty or not complete, Tawny shows a message and makes no note. The audio and the transcript of an open note do not change. Copy the file from your phone again, then upload it.

Some files take longer to read. If you type or go to another screen during this time, Tawny stays on that screen. Tawny then makes the note and the transcript in the background.

While Tawny transcribes, the progress dialog shows the current part and the time left, for example "Part 37 of 141 · about 4 min left":

- To hide the dialog, click **Run in background**, press Esc, or click ×. The transcript continues, and the progress shows in the bar at the bottom of the window. You can open other notes or record while you wait.
- The Transcript panel of the note shows "Creating transcript… 37/141".
- To stop, click **Cancel** in the dialog, in the bottom bar, or in the Transcript panel of the note.
- If the bottom bar shows another task, Tawny tells you that this task waits. The bar shows it when the other task ends.

**Meeting videos** from Zoom, Teams, or Meet (`.mp4`, `.mov`) work the same way. The desktop app accepts videos up to 4 GB, the web version up to 1 GB. Tawny keeps only the sound and transcribes it. Tawny saves the sound as a WAV file, about 115 MB per hour. If a video has no sound, Tawny refuses it and shows a message.

**Existing transcripts**: Upload or drop a `.vtt` (Zoom, Teams, Meet), `.srt`, or `.txt` file. Each subtitle cue becomes one transcript line with its start and end time. Speaker names come from Teams voice tags (`<v Name>`) or from a `Name: text` prefix. Zoom uses this prefix, and so do `.srt` files that Tawny exports. A `.txt` file gives one transcript line for each text line, without times. Then the summary runs, the same as after a recording.

You can also drag files from Finder onto the Tawny window:

- On Home or the notes list, each file becomes a new note.
- If a note is open, Tawny attaches the file to that note.

On a Mac, you can also drop audio files on the Tawny icon in the Dock. Or choose **Open With › Tawny**.

### Import recordings from your phone

The desktop app can watch one folder and import each recording that you save there. This is off until you choose a folder.

1. Open **Settings › Recording and microphone**.
2. Under **Import folder**, click **Use iCloud Drive**. Tawny makes the folder `Tawny Inbox` in iCloud Drive. To use a different folder, click **Choose folder…**.
3. On your iPhone, open the recording in Voice Memos. Tap **Share › Save to Files**, then choose `Tawny Inbox`.

When the file is complete, Tawny makes a note with the date and time of the recording. The transcript and the summary then run in the background. Tawny moves the file to the subfolder `Imported` and never deletes it.

- Tawny imports audio and video files. It does not look in subfolders.
- If Tawny is closed, it imports the files the next time you open it.
- If you are recording, the import waits until you stop.
- If the same recording is already imported, Tawny moves the file and makes no second note.
- If Tawny cannot import a file, the file stays in the folder. **Settings** shows the reason.
- To stop, click **Turn off**. Your files stay where they are.

**Use iCloud Drive** shows only on a Mac with iCloud Drive. On Windows and Linux, choose a folder that your phone can sync to.

To see all notes with a recording, click the **With recording** (*Có ghi âm*) filter on the Notes screen. In a note, the recording strip has play, **Transcribe**, **Transcribe again**, **Download**, and **Delete recording**. **Delete recording** keeps the transcript and the note.

## Use the meeting strip

The meeting strip is the sound wave of the full meeting. It is below the title of the note. Each person has one color.

When you click **Stop recording**, the wave of the recording screen moves up and becomes this strip. You can click and type during this time. If **Reduce motion** is on, the strip shows in place immediately.

- **Bars**: a high bar means that people said more at that point. The row of dots is silence.
- **Color areas** below the wave show who spoke most in that part. **Discussion** shows a part where two or more people took turns.
- **Flags with a number** are decisions. A flag is at the original sentence of its decision. The minutes use the same numbers. A decision without an original sentence has no flag.
- **Stars** are the moments that you marked. **Small pictures** are the screenshots from the meeting.

To use the strip:

1. Click the strip, a flag, a star, or a picture. The recording plays from that point.
2. To play or pause, click the round button at the start of the strip.
3. To see who spoke and what they said, point at the strip.
4. To see only one person, click their name. To see everyone again, click the name again.

When you scroll down, the strip becomes a thin bar at the top of the window. You can play and move in the recording from this bar.

If the note has no recording, the strip has no play button. A click then opens the **Transcript** tab at that sentence. A text file without timestamps shows only the row of dots.

## Use the transcript

![The Transcript tab, one line per speaker](media/en-transcript.png)

Open a note, then click the **Transcript** tab next to the **Minutes** tab. The original sentence of a decision shows the number of that decision.

- Each segment shows the speaker and a timestamp. To play from a point, click its timestamp. Use the arrow keys to move between segments. Press Enter to play.
- The line above the transcript tells how Tawny made it. After whisper.cpp transcribes a recording, the line says "Transcribed".
- If Tawny recorded both sides, a line ends when that person stops and the other person speaks. If the Mac is busy and some seconds of sound are lost, Tawny puts silence there. Thus the times of the later lines stay correct.
- The panel has a copy button for the full transcript. The ⋯ menu has **Transcribe again**, **Playback speed** and **Download recording**.
- Under this line, the panel shows the language that whisper.cpp used. If you and the other people speak different languages, it shows both.
  - If you did not select a meeting language, Tawny detects only the language of the other people. If it hears too little speech, or a different language, it uses the meeting language.
  - With **Meeting language: Detect automatically**, Tawny listens to the first 30 seconds of speech one time.
  - Tawny selects Vietnamese, unless English or Japanese is clearly more probable.
  - If Tawny recorded both sides, it selects one language for you and one for the other people.
  - Tawny keeps that language until the speaker changes to a different one. When you transcribe again, Tawny uses the same languages.
  - If the language is wrong, open ⋯ and click **Transcribe again in** the correct language. If Tawny recorded both sides, these items use one language for both sides. To go back, click **Detect the language again**.
- Tawny removes lines that whisper often writes by mistake on silence or noise. These include YouTube outros ("Thanks for watching", "subscribe to the channel"), sound labels such as "[Music]", and lines with only punctuation.
- To rename speakers, open the **⋯** menu of the note and choose **Name speakers**. **Delete transcript** is in the same menu.
  - The name fields suggest the people in the calendar event first, then names from your other notes.
  - Press the down arrow key to open the list, or type to filter it. You can also type a new name.

### Speaker labels and separation

If you record with **Microphone and system audio**, Tawny splits the speakers automatically:

- The microphone is you: the name in **Settings › General**, or "Me".
- The system audio is "Other side". If the calendar event lists the attendees, "Other side" does not count as an attendee.

A call can have several people on the other side. To split them, turn on **Settings › AI models › Speaker separation** (off by default). After transcription, the bottom bar shows "Separating speakers". Then the other side becomes "Other side 1", "Other side 2", and so on.

Speaker separation runs on your computer. It adds a few minutes for long meetings. **Cancel** keeps the Me / Other side split. Tawny cannot split recordings from the microphone only in this way.

### Suggested names for people you met before

Tawny can recognize the voices of people that you named and suggest their names in later meetings. This feature is in the desktop app only, and it is off by default.

1. Turn on **Settings › AI models › Separate speakers**.
2. Turn on **Settings › Privacy › Recognize people you’ve named**.
3. After a meeting, name the speakers. Tawny saves a voice sample of each person.
4. In the next meeting, a name that Tawny recognized has the label "suggested". Click the name, then select **Yes, this is …** or **Not …**. If you click **Save** in the **Name speakers** dialog, you confirm all suggested names.

- If you type a name before Tawny separates the speakers, the name is a suggestion. Confirm it to save a voice sample.
- If you record over a note, Tawny removes the names of the other speakers in the old recording.
- Tawny suggests a name only for a clear match, and only if the person speaks for at least 6 seconds. If not, the label stays "Other side".
- Voice samples are biometric data. Tawny keeps them only on this computer. It does not send them, and it does not put them in backups. Tell the participants before you turn this on.
- To delete the samples of one person or of all people, use the list below the switch. If you turn off the switch, Tawny deletes all samples. Names in your notes stay.

## Summarise a meeting

![The Summary tab: overview, key points, decisions, action items and open questions](media/en-summary.png)

In a note, click **Summarise meeting** or press ⌘ Enter. The note must have typed notes or a transcript, and no recording in progress. The **Minutes** tab shows decisions, action items, the summary, key points, and open questions. If the meeting has no decisions, the summary is first. The action items are in groups, one group for each person.

While the model writes, the note shows **Writing the minutes…** and **Cancel**. You can continue to type notes. If the model cannot finish, click **Try again**. To get the main sentences from the transcript, click **Quick summary**.

- To edit text, click it. To hear a point or see the original transcript, click the timestamp next to it.
- To remove a decision, delete all its text. To get it back, click **Undo** in the message.
- To play, reassign or delete a task, point to it and click **⋯** after the due date. To remove the owner, select **Not assigned**.
- To change the due date, click the date next to the name. To remove it, delete the text.
- The sample data includes a summary marked "Sample result, not from a real model". To get a summary from your model, summarise again.
- Each run makes a new version. To see the versions, click ⋯ › **Summary versions**. The menus have these options:
  - Open an older version. Older versions are read-only.
  - **Use this version**.
  - **Compare** two versions side by side.
  - **Try another model**: one model, or two models in parallel to compare.

  The current version stays until you choose a different one.

**Original sentence of a decision:** Next to each decision, Tawny shows the sentence that it found in the transcript, with the speaker and the time.

- To hear the sentence, click the play button or the number of the decision.
- To see the sentence in the transcript, click the sentence.
- If Tawny is not sure, it shows **Original sentence not found**. To look for it yourself, click **Search the transcript**.
- A number on a yellow background is not in the original sentence. The transcript or the AI can be wrong. Listen to the sentence, then click **Edit** or **It’s correct**.
- When you edit a decision, the original sentence does not change.

**Minutes without AI:** If you did not choose an AI model, the **Minutes** tab shows sentences that can be decisions. Tawny copies them from the transcript or your notes. To get real minutes, click **Choose an AI**.

The **My notes** tab has the text that you typed. Click ⋯ › **Analysis** to see segments, words, speaking pace, who spoke most, and keywords. Tawny calculates these on your computer. If some meetings are not summarised yet, Action items shows **Summarise N pending meetings**.

## Track action items

![The Action items screen, grouped by meeting](media/en-tasks.png)

Each summary extracts action items. The **Action items** screen collects them by meeting. On this screen, you can do these tasks:

- Tick an item to complete it.
- Filter by **Open**, **Done**, or **All**.
- Delete an item with the bin. To undo, use the notification or press ⌘Z.

To add an item, click **Add item** in the **Minutes** tab. Home shows up to 5 open items, with the person who does each one.

### See the page of one person

Each person in your meetings has a page. The page shows the open action items of this person, the decisions from your shared meetings, and the list of these meetings. The newest is first.

To open the page, do one of these steps:

- In a transcript, click the speaker name. Then click **Open …’s page**.
- Press ⌘K and type the name. Select the name under **People**.

On the page, tick an item to complete it. The meeting note changes too. To open a meeting, click its row.

Tawny identifies a person by name. It ignores capital letters and extra spaces. Names with different accents are different people: "Thúy" and "Thùy". A name without accents, such as "Pham Lan", counts as "Phạm Lan" if only one person matches. "Lan" and "Phạm Lan" are two different people. Thus, use the same full name in each meeting. Labels such as "Other side 1" have no page. To give a speaker a page, name the speaker first.

### Open items from the last meeting

A meeting can repeat, for example a weekly sync. Tawny finds the last summarised note of the same meeting. A note matches when it comes from the same calendar event, or when it has the same title and most of the same attendees.

- Before the meeting, Home shows the card **Still open from last time** (*Còn mở từ lần trước*). It shows up to 3 open items. To open the earlier note, click the name of the card.
- Tick an item on Home to complete it in the earlier note.
- When you start to record the meeting, Tawny adds the open items to the new note under **From last time**. An item for another person shows the name of that person. Tawny adds the items one time only.

If no earlier note matches, or the earlier note has no open items, Home does not show the card.

### Send your tasks to Apple Reminders

This feature is in the Mac app and is off by default. Tawny sends only the tasks that are assigned to you.

1. Open **Settings › Calendar and auto-detect**.
2. Turn on **Send my tasks to Reminders** and allow access.
3. To use a different list, select it in **Reminders list**.

- **New tasks:** Tawny sends the tasks of new summaries automatically. To send an earlier task, click **Send to Reminders** next to it in **Action items**. If you share a task with another person, send it in the same way.
- **New summary of the same meeting:** if an earlier task is no longer in the summary, Tawny does not send the new tasks automatically. This prevents duplicates. Send them from **Action items**.
- **Completion:** tick a task in Tawny or in Reminders to complete it in both.
- **Text and due date:** a change in Tawny goes to Reminders. A change in Reminders stays only in Reminders.
- **Due date:** if the due date is not clear, for example "end of month", the reminder has no date.

If you delete a reminder, the task stays in Tawny, and Tawny does not create the reminder again. If you delete a task or a note in Tawny, Tawny asks whether to delete its reminders too. Tawny never changes reminders that it did not create.

A clock next to a task means that the task is waiting to be sent. If Tawny cannot send it, **Action items** shows the reason and a link to Settings.

If macOS blocks access, allow Tawny in **System Settings › Privacy & Security › Reminders**. Then come back to Tawny.

## Ask about a meeting

In a note, click **Ask about the meeting** or press C. The panel opens in the **Transcript** tab. Select a suggested question, or type your own question. Answers come from the notes and transcript of that meeting. Answers use the summary model. To go back to the transcript, close the panel with X.

To ask about many meetings, press ⌘K and type a question. Select **Ask Tawny: …** (*Hỏi Tawny*):

- The Ask Tawny screen searches all notes.
- You can type a Vietnamese question without accents. `bao gia` also finds `báo giá`.
- In Notes, select a folder or tag first. It then searches only the notes shown.

Answers name the source meetings with links. Sometimes not all meetings fit in the context of the model. Then Tawny searches the most relevant meetings, and the answer tells how many.

![Ask Tawny: the answer links to the source meetings](media/en-ask.png)

## Write a document

You can make a document from a meeting with a template. The templates are meeting minutes, a short spec/PRD, a decision record (ADR), a weekly report, and interview notes. Your own note templates also work.

1. In a note, open **⋯** › **Write document…** and select a template. You need typed notes or a transcript, and a summary model (**Settings › AI models**).
2. The model writes each section separately from your notes, the transcript, and the summary. If the meeting did not cover a section, the section shows "No information in the meeting." The model does not invent text.
3. The **Document** tab shows the result. To edit a section, click it. **Rewrite** next to a section writes only that section again. It keeps the other sections and your edits.
4. Export or remove the document:
   - **Export .md** downloads Markdown with a front-matter block (title, date, attendees, template, status, model).
   - **Print / PDF** opens the print dialog. You can save a PDF there.
   - **Write again…** starts again with a template.
   - The bin removes the document.

To guide the AI, edit a template in **Settings › Templates**. In **Sections**, add `|` and an instruction after a section name. For example: `Decisions | one bullet per decision, who decided and why`. **Writing style for documents** sets the tone for the full document. Words in **AI models › Advanced › Custom vocabulary** are spelled as you wrote them.

## Send a note to a local agent

This feature is in the desktop app on macOS and Linux. You can have a coding agent on your computer, such as Claude Code, Codex CLI, Gemini CLI, or Aider. Tawny can then give the agent a meeting note. For example, the agent can turn the action items into tasks in a project folder. The agent runs on your computer with its own sign-in. Tawny never reads that sign-in.

<img src="media/en-agents.png" width="460" alt="AI models › Local agents: Claude Code found with its version, the others not found with their install command">

1. Open **Settings › AI models › Local agents** and click **Manage**. The list shows the agents found, with their version.
   - A missing agent shows **Not found** and the command to install it.
   - After you install an agent, click **Detect again**.
   - To add your own command, click **Add command**. An example is `claude --model sonnet -p {prompt}`.
   - `{prompt}` becomes the request and the note. `{cwd}` becomes the working folder. Without `{prompt}`, Tawny sends the note on standard input.
   - Tawny shows the exact command and asks you to confirm it before it saves the command.
2. In a note, open **⋯** › **Send to agent…**. Then set these items:
   - Select the agent.
   - Click **Choose folder…** to set the working folder. Tawny remembers it for the folder of the note.
   - Select the task: draft a document, create tasks or issues from the action items, or your own request.
   - **Include the transcript** is off by default. Tawny always sends the summary, the action items, and your notes.
3. The first time, Tawny shows a warning. The agent can read and change files in that folder and run commands there. It can also send content to its own cloud provider. Agents run in their default, safest mode. Tawny never adds flags that skip their permission checks.
4. The output of the agent shows while it works. **Stop** stops the agent and keeps the output so far. When the agent ends, you see the files that it changed in the folder (**Show in folder**). **Save to note** adds the answer to the end of your notes under "Agent: <name>".

An agent can send the note to its own cloud service. This feature is not available on Windows yet.

## Add images and diagrams to notes

![A note with a pasted whiteboard image and a mermaid diagram drawn under it](media/en-media.png)

- To add an image, paste (⌘V) or drag a PNG or JPEG into **My notes**. You can also use **⋯** › **Insert image…**. Tawny stores the image on this computer. The note gets a line such as `![whiteboard](media:m-…)`. Tawny scales down images larger than 2560 px.
- During a recording, click **+** › **Screenshot** in the recording bar to capture a screen or window.
  - The browser asks which one. The desktop app shows a list of screens and windows.
  - In the desktop app, ⌘⌥⇧S captures the same screen or window until the recording ends.
  - Tawny links each screenshot to the current recording time. To play from that time, click the time under the screenshot.
  - On Mac, the desktop app reads the Vietnamese and English text in each screenshot, on your computer.
    - Summaries, Ask and search use that text. A number that is only on a slide can then get into the summary.
    - Tawny never sends the image. If you use an online provider, Tawny sends the text to it with the transcript.
    - The quick summary does not use this text. Tawny does not read screen recordings.
    - When you delete the screenshots or the note, Tawny also deletes the text.
  - To delete one screenshot, click the trash button under it.
- To capture slides without clicking, click **+** › **Capture slides automatically…** during a recording (desktop app). Then choose the meeting window.
  - Tell everyone before you capture what they share.
  - Tawny keeps an image when the slide changes and stays still for about 4 seconds. If a slide shows its lines one by one, Tawny keeps only the fullest version.
  - Tawny captures only the window that you chose. If the window closes, the capture stops and the recording continues. While the window is minimized, Tawny waits.
  - The recording bar shows the status and the number of images. To stop, click that button.
  - Tawny ignores moving areas, such as the video of the speakers. If no one shares a screen, it keeps only a few images.
  - When the button shows **Skipping camera video**, the window looks like video without slides. Tawny continues when a slide appears.
  - Tawny can keep the same slide twice after you resize the meeting window. Delete the extra image.
  - If only one small number on a slide changes, Tawny can miss the change. Click **+** › **Screenshot** to keep it.
  - Each recording keeps up to 100 images or 80 MB.
  - To delete all automatic images of a note, click **Delete all** above them. The screenshots that you took stay.
  - To get the window question at the start of every recording, turn on **Settings › Recording and microphone › Capture slides automatically**. This setting is off by default.
- A block that starts with ` ```mermaid ` shows as a diagram, for example:

  ````text
  ```mermaid
  graph TD
    Idea --> Plan --> Ship
  ```
  ````

- Images, screenshots, and diagrams show under the note. **Send minutes** › **Other files** › **Markdown with images (.zip)** downloads `note.md` with an `assets/` folder.
- Tawny deletes an image when no note uses it any more. Notes in the trash keep their images. A duplicated note shares the images of the original note.
- **Settings › Data and backup › Images in notes** shows the number of images and deletes them all. Backups (**Settings › Data and backup › Back up**) do not include images yet.

## Organise notes with folders, tags, and templates

![Settings › Templates](media/en-templates.png)

**Folders.**

- To make a folder, click **New folder** under **Folders** in the sidebar. The name can have up to 30 characters and must be unique.
- To rename or delete a folder, use the **…** menu next to the folder. You can also double-click the name.
- When you delete a folder, its notes stay and become unfiled. The app offers undo.
- To move a note, use **…** › **Move to folder** in the note toolbar. You can also use the folder picker under the title.
- When the model summarises an unfiled note, it can suggest a folder. **Accept** moves the note and makes the folder if necessary. **Dismiss** hides the suggestion.

**Tags.**

- Tags are lowercase, with up to 20 characters.
- To add a tag, click **Add tag** in a note. Type the tag and press Enter. Suggestions come from tags in other notes.
- To remove a tag, click the X on the tag.
- In **Notes**, the **Tags** list on the left filters notes by tag. This filter works together with the folder, status, and search filters.

**Templates.** A template has sections to fill in during a meeting, for example "Daily standup". In **Settings › Templates**, you can create, edit, and delete templates, and set the default. To insert a template in a note, use **Template**.

New notes select their template in this order:

1. A template that matches the title or the folder of the note:
   - The title contains the words in **Use automatically when the title contains**. Accents and case are not important, so "phong van" matches "Phỏng vấn".
   - The folder of the template matches. If you move a blank note into that folder, the note also gets the template of the folder.
2. The template that you chose last time for a meeting with the same title. When you change the template of a recurring meeting, Tawny asks whether to use it next time.
3. The default template.

The **Template** button in the note shows the template and the reason for the choice. For example: "Template: 1:1 meeting · from title". To change the template, click the button. If the note has a transcript or minutes, click ⋯ › **Template**.

## Find notes with search and Quick find (⌘K)

The **Notes** screen searches titles, content, participants, and tags. Its filters are All, Not summarised, Summarised, Has open items, folder, and tag. The search does not include deleted notes. To search them, click the **Trash** filter first.

To open Quick find, press ⌘K or click **Quick find** in the sidebar. Quick find shows notes, people, action items, and commands. Use the arrow keys to move, Enter to open, and Esc to close.

- Quick find shows six notes at most, each with its date. Matches in titles come first, then people, notes and minutes, then transcripts.
- If there are more notes, click **All N results**. The Notes screen opens with the same search.
- When you open a result, Tawny goes to the matching text in **My notes**, **Minutes**, or the transcript.
- The two ways to type a Vietnamese tone mark give the same results. For example, "Thuỳ" and "Thùy". Straight and curly apostrophes also give the same results.

## Keyboard shortcuts

To see the shortcuts, press `?` at any time.

| Action | Keys |
| --- | --- |
| New note | N |
| Quick find and commands | ⌘ K |
| Start / stop recording | R |
| Bookmark while recording | M |
| Summarise meeting | ⌘ Enter |
| Ask about the meeting | C |
| Jump between notes and transcript | ⌘ J |
| Meeting strip: back / forward 5 seconds | ← / → |
| Meeting strip: previous / next decision | Shift ← / Shift → |
| Meeting strip: play / pause | Space |
| Undo the last delete | ⌘ Z |
| Home / Notes / Action items / Notes with recording / Settings › AI models | G then H / N / T / R / A |
| Show shortcuts | ? |
| Close a dialog | Esc |

## Export and delete data

Tawny stores all notes, transcripts, and recordings on this computer.

**Send the minutes:** When a note has a summary, click **Send minutes**. The parts that go to the file stay bright. The rest of the window becomes dim. At first, only the title, the date, the attendees, and the summary go to the file. Choose one of these options:

- **PDF**: downloads the PDF immediately (desktop app only).
- **Web page**: downloads one `.html` file immediately. It opens in a browser.
- **Copy to paste**: copies the summary. Slack, email, and Docs keep the format. A plain text field gets Markdown.
- **Choose the parts…**: turns each part on or off before you send. Refer to the steps below.
- **Other files**:
  - Download the summary (.md)
  - Download the full note (.md: summary, notes, and transcript)
  - Download Markdown with images (.zip)
  - Download the transcript (.txt with timestamps)
  - Download subtitles (.srt)
  - Download the audio file

To close the menu and go back to your previous view, press Esc. When a note has no summary, the button is **Export** and shows these files directly.

Unavailable items are grey and show the reason.

Each task in the summary shows the person who must do it. The AI can give a task to two or more people, or to a person who is not an attendee. The file then shows the names that the AI gave. If the AI gives no name, the file shows **Not assigned**. The task stays in your **Tasks**. To give the task to a person, click **Not assigned** below the task in the **Minutes** tab. Then select a person.

**Choose what to send:**

1. Click **Send minutes** › **Choose the parts…**. A panel with switches opens next to the note.
2. Turn on the parts to send: summary, original sentences of decisions, transcript, My notes, images, recording, and folder and tags. The original sentences are always off at first. The bright area changes immediately. Tawny does not keep these choices for the next time.
3. To replace the names of speakers, attendees, and task owners with "Person 1", "Person 2", turn on **Hide names**. Tawny replaces these names in the title, the summary, the notes, and the transcript. Tawny leaves out tags and image captions. In the text, a one-word name is replaced only when it starts with a capital letter. In the title and folder name, a one-word name is also replaced when it is written exactly as you typed it. Tawny also replaces a full name that is written as one word in a link, an email address, or an account name. For example, "carlosvega". Names of other people, nicknames, and misspelled names can remain. Short account names such as "cvega" can also remain, and so can account names with more letters after the name, such as "trandungit". Read the file before you send it.
4. Click **Save page** or **Save PDF**.

The page shows the shape of the meeting at the top: a high bar means many words, dots mean silence. There is one flag for each decision that has a time. Below it are the decisions, the tasks of each person with due dates, the summary, the details, and the open questions. If there are no decisions, the summary is at the top. The labels and dates use the language of the summary (Vietnamese, English, or Japanese), not the language of the app. In a PDF, the bottom of each page shows the title, the date, and the page number.

The page is one file. It opens in a browser without Tawny and without the internet. The reader can search the transcript. If you include the recording, the reader can click a time to play from that point.

- The panel shows the size of the web page. One hour at Standard quality is about 37 MB.
- Safari cannot play some recordings, for example recordings longer than about 100 minutes. The page then shows a message. Open the file in Chrome or Firefox to listen.
- A PDF does not include the recording.

**Send minutes to Slack or Notion (desktop):** Tawny sends nothing until you click a send button.

To connect Slack:

1. In Slack, create an app and turn on **Incoming Webhooks**. Select a channel and copy its webhook URL.
2. In Tawny, open **Settings › Integrations** and click **Connect Slack**.
3. Enter a channel name, paste the URL, and click **Connect Slack**. Each webhook sends to one channel.

To connect Notion:

1. In Notion, create an internal connection that can read, insert, and update content. Copy its token.
2. In Notion, open the page or database for your minutes. Select **••• › Connections** and add your connection.
3. In Tawny, open **Settings › Integrations** and click **Connect Notion**. Paste the token, then select the page or database.

To make sure that a connection works, click **Send a test**. In Slack, a short message shows in the channel. In Notion, Tawny creates a test page and moves it to the trash.

To send the minutes:

1. Click **Send minutes** › **Choose the parts…** and turn on the parts to send.
2. Click **Send to Slack** or **Send to Notion**. The first time, Tawny shows what it will send and who can see it. To continue, click **Send**.

- Tawny does not send images or the recording to Slack or Notion.
- In Notion, each task is a checkbox with the name of the person.
- When you send the same note to Notion again, Tawny updates the same page. The text that you added and the tasks that you ticked stay. If you change the words of a ticked task in Tawny, the old task stays on the page and the new one is not ticked.
- Tawny also keeps text, colors, columns, and the page title that you changed in Notion. A message then shows the number of parts that Tawny kept.
- If you turn on **Hide names** after the first send, read the page again. Parts that you edited or moved can still show names. The Notion page history and the options of the attendees column also keep the old names.
- In Slack, each send adds new messages.
- If a send stops before the end, send again. Tawny sends only the missing parts. For Slack, this works until you quit Tawny.
- To remove a webhook or token from this computer, click **Disconnect**. The minutes in Slack and Notion stay.

**Export everything:** Use **Settings › Data and backup › Export Markdown**. The result is one file to read. You cannot restore data from it.

**Backup and restore:** **Settings › Data and backup › Backup** downloads a `.json` file. The file has your notes, the notes in the trash, folders, tags, templates, and settings. It does not include audio files, API keys, webhooks, or tokens. **Restore…** reads that file back. Tawny asks before it replaces your current data. If the file is damaged or comes from a newer version, Tawny does not change your data.

**Markdown copy in a folder (desktop):** Open **Settings › Data and backup › Markdown copy in a folder › Choose folder…**. Select a folder, for example an Obsidian vault. Tawny then keeps one `.md` file for each note in that folder.

- Each file starts with front matter (title, date, attendees, tags, folder, source). The summary, your notes, and the transcript follow.
- Tawny writes the file about 5 seconds after a change.
- When you rename a note, Tawny renames the file. When you delete a note, Tawny moves its file to `.trash/` in that folder. When you restore the note, Tawny writes the file again.
- You can rename a file or move it to a subfolder of that folder. Tawny keeps your file name and location, and continues to update the file.
- Edit notes in Tawny, not in these files. Tawny overwrites the files.
- Tawny does not write sample notes to the folder.
- If many notes disappear at the same time, Tawny asks before it moves their files. This can occur after you restore an older backup.
- **Turn off** stops writing and keeps the files in the folder.

**Delete:**

- To delete a note, use its **⋯** menu. The note moves to the trash with its transcript, summary, images, and recording. To undo, click **Undo** in the notification or press ⌘Z.
- To see deleted notes, click the **Trash** filter on the Notes screen. This filter shows only when the trash has notes.
  - Click a title to read the note, copy its transcript, or play its recording.
  - To put a note back in its folder, click **Restore**.
  - To delete a note permanently, click **Delete now**. To delete all of them, click **Empty trash**. You cannot undo this.
  - Tawny permanently deletes a note 30 days after you move it to the trash.
- To delete all recordings, use **Settings › Data and backup › Delete all**. Notes and transcripts stay.
- To delete everything, use **Settings › Data and backup › Delete everything**.
  - To also remove the files that Tawny wrote in the Markdown folder, tick **Also delete the Markdown copies**.
  - Your other files in that folder stay.
- To delete voice samples, use **Settings › Privacy › Recognize people you’ve named**. If you delete a note, its voice samples stay.
- **Settings › Privacy › Auto-delete recordings** removes audio after 7, 30, or 90 days. Tawny keeps a recording that has no transcript yet, unless it found no speech in it.

## Settings

The **Settings** screen has these sections:

| Section | Contains |
| --- | --- |
| General | Display name, interface language, color mode (light, dark or system). When you change the interface language, the meeting language changes too, unless you selected a meeting language yourself. A note that waits for its transcript keeps the language from the time of the recording. To change it, open the note and select **Use English** or **Use Vietnamese**. On a Mac, **View › Toggle Light/Dark Appearance** switches quickly. |
| Recording and microphone | Microphone, test, source, quality, import folder (desktop) |
| AI models | Speech model and meeting language (Vietnamese, English, Japanese, auto), summary and Q&A model, speaker separation, local agents, **Change provider** |
| Templates | Templates, default template, process after recording |
| Calendar and auto-detect | Mac calendar, send tasks to Reminders (Mac), **Ask when a meeting starts** and the choice for each meeting app, switch to a newly connected microphone |
| Integrations | Desktop: connect, test, and disconnect Slack and Notion |
| Privacy | Reminder to tell participants, notice text, auto-delete recordings, **Recognize people you’ve named** (desktop), privacy policy |
| Data and backup | Backup, restore, export, delete recordings, delete everything |
| Shortcuts (Other) | Shortcut list and the global recording shortcut |
| Updates (Other) | Desktop: check for and install new versions |
| Advanced (Other) | App permissions, noise suppression, echo cancellation, auto gain, pre-recording check, countdown, silence auto-stop, maximum length, speaker labels, storage |

## Troubleshooting

**macOS will not open the app.** Do steps 3 and 4 in [Install](#install). If **Open Anyway** is not there, open Tawny again: macOS shows the button for about one hour after each try. Delete all older "Tawny" apps.

**Microphone blocked.** Turn the app on in **System Settings › Privacy & Security › Microphone**. Then open the app again. After you install a new version, macOS can forget the permission. If this occurs, turn the app off and on again in the same place.

**Only my voice is recorded in an online meeting.** In **Settings › Advanced › Audio processing**, set **Source** to **Microphone and system audio**. Then allow system audio (see [System audio](#system-audio-zoom-meet-teams)).

**After an update, system audio or calendar stopped working.** In Privacy & Security, open **Screen & System Audio Recording** or **Calendars**. Turn the app off and on again. Then quit (⌘Q) and open the app again.

**No floating card when a meeting starts.** The card shows only when you do not record. In **Settings › Calendar and auto-detect**, make sure that **Ask when a meeting starts** is on. Set the meeting app to **Ask**, and set **Show as** to **Floating card**. If the switch shows an error, turn it off and on.

**The app keeps running after you close the window.** This is intentional, so that the app can show prompts and record. To quit, press ⌘Q or click **Quit** in the menu bar.

**"The speaker separation model isn’t downloaded yet".** When you turn on **Separate speakers** in Settings, Tawny downloads its model one time. The model is about 36 MB. Tawny saves it in `~/Library/Application Support/Tawny/models/diarize`. If you turned on the switch in an older version, click **Download** under the switch. Until the download is complete, the transcript still splits Me and Other side.

**Speaker separation on a computer without internet.** Do these steps:

1. On a different computer, download the two model files: [pyannote segmentation 3.0](https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx) and [3D-Speaker CAM++](https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/a8055d6daef723a6a4ecf4de233708575bf4994f/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx).
2. Copy the files to this computer.
3. Click **Import files…** under the **Separate speakers** switch. Choose the two files.

Tawny identifies each file by its content (SHA-256), whatever its name. Tawny refuses all other files.

**No transcript; "the bundled whisper.cpp is not running".** Quit with ⌘Q and open the app again. For a saved recording, open the note and click **Transcribe** in its recording strip.

**"No summary model selected".** Follow the steps in [Choose and connect an AI model](#choose-and-connect-an-ai-model).

**Cannot reach `http://localhost:11434`.** Ollama is not running. Open Ollama and try again. If Ollama has no model, run `ollama pull <model>`.

**The model returned an invalid format.** Tawny keeps the previous summary. Try a larger model, or lower the creativity in **Settings › AI models › Change provider › Advanced**.

**Cloud provider: invalid key, quota exceeded, cannot reach, overloaded, or content too long.** Tawny always keeps the previous summary. Do the fix for your error:

- Invalid key: Paste a valid key and click **Reconnect**.
- Quota exceeded: Wait, or top up the quota.
- Cannot reach: Check the network and click **Retry**.
- Overloaded: Wait a few minutes, or select a lighter model.
- Content too long: Shorten the typed notes. Tawny already splits long transcripts.
