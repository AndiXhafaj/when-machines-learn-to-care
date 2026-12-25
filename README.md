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
- **Medaur** answers project questions through Groq and offers built-in recording tips.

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

## Run the website locally

Install Node.js 24. From the repository root run

```sh
cd website
node source/dev.mjs
```

Open [localhost on port 4173](http://localhost:4173). Press Ctrl+C to stop. The development server listens on all network interfaces, so use a trusted network. The first full analysis needs internet access to load Python and scientific packages. This preview serves the interface and browser analysis. Production sign-in, encrypted storage and Groq chat require the hosted environment.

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

Open [localhost on port 5000](http://127.0.0.1:5000). Flask has its own database and account flow. It uses a different chat interface from the hosted Medaur version. See [Flask chat setup](GROQ.md) for environment variables. The example file lists variable names only. Keep real secrets outside the project.

## Medaur and Groq

The [existing owner setup page](https://when-machines-learn-to-care.balancedclef8.chatgpt.site/setup) manages the published site. Downloading this folder does not change that connection. The archive contains no production key, owner authorization, database or visitor history.

The website Worker handles `/setup`, `/chat/status` and `/chat`. Signed-in users confirm each message before it goes to Groq. Medaur receives the question and assistant instructions. He cannot read the recording or previous messages. Signed-in visitors share the owner’s quota, so set provider limits.

For a separate deployment, copy `website/.openai/hosting.example.json` to `website/.openai/hosting.json` and supply your Sites project ID. Keep your local hosting file out of Git. Preserve trusted Sites authentication and the D1 binding named `DB`. The schema is in `website/drizzle/`. Never trust client-provided identity headers on an unprotected server.

- For owner setup, sign in at the new deployment’s `/setup`. An administrator must verify the owner's setup ID and set it as `CARE_OWNER_ID`. Set `CARE_VAULT_KEY` to a securely generated 32-byte random value encoded as Base64. Store both as production secrets and redeploy. Keep the vault key stable to decrypt saved credentials.
- Use the approved setup page to verify a fresh Groq key. The Worker stores the key and selected model encrypted after a successful test reply.
- Alternatively, provision `GROQ_API_KEY` directly as a server secret. It takes precedence over owner setup. `GROQ_MODEL` optionally pins a model. Never paste credentials into chat, browser developer tools or source files.

## Build and test

From `website/` with Python 3.12 and Node.js 24 installed, run

```sh
python source/adapt.py
python source/page.py
python source/build.py
node source/test.mjs
```

Use `python3` if required by your system. The first two scripts regenerate the web engine and page from the Flask files at the repository root. Edit their inputs before regenerating. The build packs the page and static files into `dist/server/index.js`. Website tests simulate Groq and use in-memory SQLite.

From the repository root with the Python environment active, run

```sh
python -m unittest discover
node test_live.js
node test_trend_charts.js
```

For the bridge on Linux or macOS, install `live/requirements.txt` with pip and run `python live/test_bridge.py`. Rebuild the bridge archive with `python live/build_bridge.py`.

## Data and credits

Use only recordings you have permission to process. The hosted site runs signal analysis in the browser and stores derived history in that browser profile. The standalone Flask app stores results on its server. Keep shared devices, downloaded TXT files and database backups private.

See [3D mesh credits and license](website/source/static/mesh-license.txt). The project is an exploratory research demo and has no clinical validation.
