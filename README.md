# When Machines Learn to Care

A BITalino research demo for exploring how brain, heart and skin signals change over time. **Medaur** is the website’s AI guide. His name is inspired by Medaurus, the Illyrian guardian deity of ancient Rhizon.

[Open the website](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/) · [Analyze a session](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/#analyze) · [Try the live simulator](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/#live)

<img src="assets/Medaur.svg" width="88" alt="Medaur, a smiling robot with the Albanian double-headed eagle">

**Release 19** includes the hosted interface, the standalone Flask application, and the live BITalino bridge. Clone the repository or download and extract the ZIP before following the instructions.

## What you can explore

- **Brain and body dashboard** compares EEG frequency bands, heartbeat timing and skin conductance over a session.
- **Experiment mode** guides a timed activity and replays it with a 3D human model.
- **Live BITalino** streams from a compatible board or a simulator and exports TXT files.
- **Pattern analysis** compares sessions against a personal baseline. Sports mode adds activity context.
- **Medaur** answers project questions through OpenAI and offers built-in recording tips.

## Start here

| Goal | Where to start |
| --- | --- |
| Show the project without hardware | On the website choose **Analyze Sessions → Instant demo**. Choose **Run sample analysis** to run the engine on synthetic recordings. |
| Run the published interface locally | Use the Node steps below. The compiled website is included. |
| Work on Python signal processing | Start with `app (1).py`, `eeg_agent.py`, `coordinator.py` and `fingerprint.py` in the repository root. Regenerate the website after changing shared code. |
| Change Medaur | Edit `website/source/policy.js` for his voice, `website/source/page.py` for his dialog and `website/source/static/local.js` for the chat interaction. |
| Find the logos | Open `assets/` for the project logo and Medaur in PNG and SVG. |

## Get the code

```sh
git clone https://github.com/AndiXhafaj/when-machines-learn-to-care.git
cd when-machines-learn-to-care
```

## Install Medaur on a phone

Open the [mobile website](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/) in your phone browser or scan the code below. Tap **Install app** on the home page. On desktop, this opens a QR code for your phone.

<img src="website/source/static/mobile-qr.png" width="164" alt="Scan to open Medaur">

- **iPhone and iPad** — In Safari, choose Share → Add to Home Screen → Add. Enable Open as Web App if offered.
- **Android** — In Chrome, confirm the installation prompt when available, or choose ⋮ → Add to Home screen → Install.

The installed web app uses the same accounts and requires an internet connection. A separate browser or installed app can have its own local storage. Saved analyses do not automatically transfer between devices. Use TXT import or the simulator if your browser lacks direct serial support. The service worker handles offline home navigation only and does not cache account data, API responses or recordings. The QR image points to the published project. Regenerate it and update the host check in mobile.js for a different deployment.

## Sign in on the hosted website

Choose [Log in](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/login) or [Sign up](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/signup) directly from the homepage. Neither requires a recording, a demo or owner activation. Sign up with a unique username (3–32 letters, digits or underscores) and a password of at least 12 characters and at most 72 UTF-8 bytes. Usernames are case-insensitive. The server stores salted bcrypt hashes, limits repeated attempts and uses a Secure, HttpOnly cookie for 12-hour sessions.

**Already have a profile?** Before owner activation, choose **Use my previous account**. After activation, request a private link code from the owner instead of creating another account. Select **Link an old account or reset a password** and enter the code, a username and a new password. Linking preserves the original member ID, shared results, profile and friendships. For a reset, use your existing username. Codes expire after 15 minutes and work once. Changing or resetting your password invalidates previous sessions.

Guest analysis remains available. Sign-in enables access to configured AI chat and does not sync or isolate the browser's local analysis history. Use separate browser profiles on shared computers. Sign in before starting a session to avoid losing unsaved work.

### Account security

- From **Account**, use **Log out** for this browser or **Log out everywhere** to revoke all current sessions for the username. Clear local history separately on shared devices. Previously displayed or downloaded data cannot be recalled.
- The server checks incoming request sizes in bytes before parsing and limits Medaur to 20 external requests per account per 15-minute window. A temporary counter uses a hashed identifier and contains no prompts. For a spending cap across accounts, configure limits with your AI provider.
- Friends pages require authentication, prevent framing and request that browsers avoid caching. The app reloads restored Friends tabs to recheck access.

## Owner dashboard and shared results

**App installs** counts anonymous browser installation events from this release onward. **First app opens** counts standalone launches once per local storage area, including previously installed apps and iPhones. Clearing data can cause a repeat count. Blocked storage or requests can cause undercounts. Both totals can include the same device, so do not add them or interpret them as unique users. Install button clicks do not count.

The [dashboard](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/admin) checks the owner on every request. It shows user totals, daily activity, anonymous event counts and the number of shared results. Search by username or legacy email and sort by username, signup date, last login or status. Unlinked accounts display their old email when available. After activation, the owner can suspend or re-enable members and issue link or reset codes. Verify identity privately before issuing a code. Suspension invalidates sessions and outstanding codes.

- From History, review the measurements before sharing. Each account can share up to 100 distinct summaries. The server keeps those values until withdrawn. The dashboard only shows the count.
- Use **Privacy & data → Manage shared results** to withdraw a summary. Clearing local history leaves server copies in place.
- Guest visits count signed-out homepage loads, including reloads, from the date shown on the dashboard. They are included in all visits and never added to the account total. No guest identifier or tracking cookie is created. Anonymous counters record visits, demo clicks, completed analyses and upload error categories separately from member identities. Daily activity markers are pruned on signed-in visits after 30 days.

### Activate username sign-in on an existing Sites deployment

1. Back up the database. Apply the numbered migrations in `website/drizzle` in order to the existing D1 binding `DB`. Keep the original `CARE_OWNER_ID` pairing and ensure the original owner has visited the account page. This migration requires an existing paired owner.
2. Log out of any new username account and open `/owner-setup` in the owner's browser. Approve only the request ID from that browser via the private Sites setting `CARE_BOOTSTRAP_ID` and redeploy. Never publish cookies, credentials or reset codes.
3. In the same browser, check approval and choose private credentials. Activation ends legacy sign-in and closes owner enrollment. New username accounts keep working. Public signup cannot grant admin rights. Remove the bootstrap setting after activation. The previous dashboard password is obsolete.

## Run the website locally

Install Node.js 24. From the repository root run

```sh
cd website
node source/dev.mjs
```

Open [localhost on port 4173](http://localhost:4173). Press Ctrl+C to stop. The development server listens on all network interfaces, so use a trusted network. The first full analysis needs internet access to load Python and scientific packages. This preview serves the interface and browser analysis. Production sign-in and OpenAI chat require the hosted environment.

## Try your BITalino recording

1. Export raw TXT in PLUX OpenSignals. Keep the header so the importer can read the sampling rate, sensor labels and resolution.
2. In **Analyze Sessions**, choose **Upload TXT** or **Paste TXT**. For pasted text, click **Add pasted TXT**.
3. Check the channel preview and choose **Analyze files**. A single recording is enough for a summary. Session details are optional.

| Default pin | Signal | What it records |
| --- | --- | --- |
| A1 | ECG | Electrical activity of the heart |
| A2 | EDA | Changes in skin conductance |
| A3 | EEG | Electrical activity measured at the scalp |

Confirm the actual wiring before using a manual layout. For raw rows without a header, select the recording rate and use spaces or tabs. The importer accepts one column with a selected input, three analog columns, or the five board columns `nSeq I1 I2 O1 O2` followed by A1–A3 or A1–A6. A1–A4 use 10-bit counts and A5–A6 use 6-bit counts on the supported Revolution layout.

**Raw only** means you can inspect the trace even though the signal failed checks for further analysis. Repeated readings near the input limits can indicate clipping. Check contact and wiring before recording again. Personal comparisons require suitable reference recordings. Isolation Forest flags unusual patterns relative to those examples. A flag cannot establish a mood, diagnosis or cause.

For a local example, extract `static/Timeline-demo.zip` and select its four synthetic TXT files together. The dashboard shows signal summaries, timing and comparisons. Use simultaneous signals for timing comparisons. Experiment mode guides tasks and shows a 3D replay. Sports and Pattern Analysis add context across sessions.

## Body comparisons with two reference files

Use two distinct calm recordings and a separate test file from the same person, with matching usable body channels and sampling rate. With exactly two references, every Isolation Forest tree would give all inputs the same path length. The app instead checks the observed range of heart rate, SDNN, RMSSD, mean skin level and responses per minute where available. It extends each end by the larger of half the observed span or an exploratory minimum (8 bpm, 5 ms, 5 ms, 12 ADC counts and 1 response/min respectively).

A negative margin indicates at least one measurement outside that range. This margin is kept out of historical forest score averages. The dashboard identifies the comparison method. Three or more matching body references use the existing Isolation Forest. With fewer than two, measurements and within-file summaries remain available. These comparisons have no established clinical accuracy.

## Personal baseline and change points

Open **Analyze Sessions → Instant demo** to explore an example. Choose **0:25** under Change points to see a simulated heart-rate increase on the timeline. The demo uses three synthetic recordings as earlier history.

For comparisons across visits, turn on **Privacy & data → Remember my sessions** before importing files. Keep the nickname, activity, sport, sampling rate and sensor placement consistent. Use the same browser profile on the hosted site. The dashboard compares each metric with up to 30 distinct, usable prior recordings, excluding the current signal and using only history saved before this batch. Three earlier recordings unlock a weighted median, with weight halving every five readings in upload order. After six, the trend compares the median of the latest three prior readings with the three before them. Band changes are in percentage points. The separate fingerprint panel still shows its unweighted reference range.

Change points use five-second windows for heart rate, skin level and EEG alpha and beta shares. The detector compares adjacent 15-second medians and requires a sustained step above a noise-adjusted threshold. Minimum differences are 8 bpm, 12 device counts or 8 percentage points. Missing windows interrupt the comparison. Readings with identical timestamps appear together. Changes are approximate and can reflect movement or sensor contact. Gradual trends and brief spikes may be missed. These exploratory comparisons have no validated clinical interpretation.

## Live recording

Start with **Live BITalino → Try simulator**. For hardware, pair a compatible Bluetooth Classic serial board, close OpenSignals, and open desktop Chrome or Edge. Check the layout, switch unused sensors off and choose **Connect board**. Stop before sending a recording to analysis or downloading TXT.

See [live setup and safety](live/README.txt) for the optional Python bridge and Windows launcher. The packaged bridge is in `static/BITalino-Bridge.zip`. Follow PLUX instructions and never charge the board while wearing electrodes.

## Run the standalone Flask app

Use Python 3.12. From the repository root, open Windows PowerShell and run

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe "app (1).py"
```

On macOS or Linux use

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python "app (1).py"
```

Open [localhost on port 5000](http://127.0.0.1:5000). Flask has its own database and account flow. It uses a different chat interface from the hosted Medaur version. See [Flask chat setup](OPENAI.md) for environment variables. The example file lists variable names only. Keep real secrets outside the project.

## Medaur and OpenAI

Set `OPENAI_API_KEY` as a production secret for the Sites Worker before deploying this version. See [OpenAI setup](OPENAI.md) for setup and testing. The previous setup form is retired. The Worker ignores legacy encrypted credentials.

Signed-in visitors share the owner’s quota. OpenAI receives the current question, Medaur’s instructions and any analysis summary or saved memory you explicitly attach for that question. The app does not automatically send recordings or conversation history.

### Medaur memory

Memory is optional and starts empty. Sign in, open **Medaur memory**, choose a reply style, interest or favorite challenge and select **Save changes**. After a non-demo challenge, choose **Remember this activity**, rate it and select **Save experiment**. Medaur keeps up to five recent ratings.

Review the preview in chat and select **Use saved memory for one question**. You can remove the attachment before sending. If the account or saved memory changes, review it again before sending.

Preferences and ratings persist across devices on your account, separately from local analysis history and chat. Memory excludes recordings, measurements, state labels, chat transcripts and free text. Open **Privacy & data → Manage memory** to edit preferences, remove entries and save changes, or select **Forget all**.

For self-hosting, apply `website/drizzle/0005_memory.sql` before deploying the updated website.

For another deployment, copy `website/.openai/hosting.example.json` to `website/.openai/hosting.json` and supply your Sites project ID. Keep this file out of Git. Keep the trusted Sites gateway in place during migration. Never trust client-provided identity headers on an unprotected server.

## Build and test

From `website/` with Python 3.12 and Node.js 24 installed, run

```sh
python source/adapt.py
python source/page.py
python source/build.py
node source/test.mjs
```

Use `python3` if required by your system. The first two scripts regenerate the web engine and page from the Flask files at the repository root. Edit their inputs before regenerating. The build packs the page and static files into `dist/server/index.js`. Website tests simulate OpenAI.

From the repository root with the Python environment active, run

```sh
python -m unittest discover
node test_live.js
node test_trend_charts.js
```

For the bridge on Linux or macOS, install `live/requirements.txt` with pip and run `python live/test_bridge.py`. Rebuild the bridge archive with `python live/build_bridge.py`.

## Data and credits

Use only recordings you have permission to process. The hosted website processes recordings in the browser. New browser profiles start in **Session only**. Results and profile details disappear on reload or close. Browsers with existing saved history keep their previous behavior until you change the setting.

- **Remember my sessions** stores measurements, filenames, timestamps, names, optional profile details, goals and baseline data in this browser. Anyone with access to the same browser profile can see them. Changing modes reloads the page. Turning saving off leaves older records on the device.
- **Allow Medaur AI chat** controls external chat in this browser. Turning it off keeps built-in answers available. Each AI question requires confirmation. To discuss a recording, select **Ask Medaur about this recording**, review the summary, check **Include this summary with one question** and confirm. The attachment excludes raw samples, filenames, profiles and history. Sharing resets after each question. The live site currently uses Groq. The GitHub build uses OpenAI. Clearing chat removes the draft and conversation in this tab and cannot recall messages sent to the provider.
- **Delete local data** removes this site's saved analysis database and profile details after confirmation. Close other tabs using this site first. Downloaded files, privacy preferences and account sign-in are separate.

The standalone Flask app stores results on its server. Keep shared devices, downloaded TXT files and database backups private.

See [3D mesh credits and license](website/source/static/mesh-license.txt). The project is an exploratory research demo and has no clinical validation.

### Experiment challenges after analysis

Open a recording’s results and choose **Start challenge** under the signal label. Switching the recording changes the suggestion. The instant demo also works. If the signal is insufficient, check contact and record a longer sample.

| Demo label | Optional activity |
| --- | --- |
| Calm | Match symbols in eight rounds |
| Active | Unwind for 30 seconds |
| Stress | Follow four gentle breaths over 40 seconds |
| Possible risk | Notice sights, sounds and textures for 35 seconds |
| High risk | Take a quiet seated minute if you feel well |

Choose **Play music** in a timed activity to load the optional YouTube player. Pause, completion and closing the activity stop the embedded track. Select Play music again after resuming. If playback is blocked, the direct YouTube link opens separately and its playback is independent.

Timed activities pause when the tab is hidden. Choose **Resume** to continue or **Close** to stop. Closing early leaves the experiment unfinished.

### Adaptive challenges and before-and-after results

1. Analyze a recording, then finish its suggested challenge. The completed activity and the selected result stay paired in this tab.
2. Choose **Compare before & after**. Record a new 30–60 second sample separately with the same participant, sensor placement and sampling rate. The activity itself does not record the sensors.
3. Use **Choose follow-up TXT**, verify the upload settings and choose **Analyze files**. You can also select another analyzed recording or reopen a dashboard from the library. Confirm that it was measured after the activity.
4. Review the medians, differences and matched-window counts. **View paired charts** opens the timeline comparison. **Next** starts the suggested activity with the second recording as the new starting point.
5. **Clear experiment** or reload to forget the pairing. The normal history preference governs the individual analyses. No paired measurements go to the chatbot.

To preview without hardware, complete a challenge in the [instant demo](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/#dashboard) and choose another synthetic sample. Those samples illustrate the interface and cannot show an effect of the exercise.

The coach runs local decision rules. It compares matching five-second intervals with at least four usable pairs per metric. It excludes unreliable signals and rejects inconsistent participant names, sample rates, known gaps and identical matched values. EEG changes are in percentage points. The spread measure is median absolute deviation. The largest spread change relative to the coordinator’s display floors guides the suggestion, using exploratory cutoffs of 2 bpm, 3 ADC counts or 2 percentage points. Large follow-up shifts take priority. The rules use the completed activity to vary suggestions when patterns stay similar. They do not train a new model, determine health risk or establish that an activity caused a change.

### Recording card demo labels

The card uses sustained changes from the coordinator (at least two consecutive five-second windows). Calm means no sustained change, Active means a change, and Stress means changes overlap across distinct sensors. Larger changes take priority. Possible risk starts at twice a metric’s change threshold and High risk at three times. These illustrative labels describe signal deviations only. They cannot determine mental state, activity, or medical risk. Insufficient signal appears when the data cannot support a comparison.

### Profile and friends

On the hosted site, sign in and choose **Account → Profile & friends**. Choose a nickname and optional picture. The browser crops a square 144 px JPEG thumbnail before saving. Exchange friend codes privately, then accept a request to start a one-to-one text chat. The open page checks for changes every five seconds.

Messages are stored on the server without end-to-end encryption. The app restricts chat access to the two friends. Friend chat does not send anything to the AI assistant or automatically share measurements. Removing a friend deletes the conversation for both people. Under **Edit**, deleting a social profile removes its friendships, messages, and pending requests. Rotating the friend code prevents new requests with the old code.

The hosted Worker requires the D1 DB binding with the numbered migrations in website/drizzle applied. Use only a gateway that strips client-supplied identity headers. The local Flask analysis app does not host friend chat.

## EEG and ECG research models

[Training, evaluation and exported models](ml/eegmat/README.md) for background versus mental arithmetic on PhysioNet EEGMAT. Training runs offline. The website runs the exported CNN and logistic regression in the browser on usable simultaneous EEG and ECG windows of 10 seconds. These experimental scores are separate from personal Isolation Forest comparisons. Accuracy on BITalino recordings is unknown.
