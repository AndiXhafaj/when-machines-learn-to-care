# EEG and body analysis

This version adds an independent EEG Isolation Forest to the Flask app. Keep eeg_agent.py, coordinator.py and the static directory beside app (1).py. Install the dependencies in a Python 3.10+ virtual environment and run locally.

```sh
python -m pip install -r requirements.txt
python "app (1).py"
```

Open http://127.0.0.1:5000 and select Upload. The development server is intended for local use.

## Experiment mode and 3D body

Open http://127.0.0.1:5000/#lab or choose **Experiment mode**. Click **Play synthetic demo** for a 60-second replay without a device. Drag the model or use the left and right keys to turn it. Select the forehead, heart or either hand for details. Jump to either phase or scrub through the recording. The dashboard also offers **3D replay** from the selected interval.

The forehead glow follows relative alpha power. The heart pulses at the average rate for each five-second interval, scaled by playback speed. Both hand markers represent one EDA channel, with color scaled to its observed range. Gray indicates unavailable readings. Sensor positions are schematic. The mannequin source and license are in static/mesh-license.txt.

### Run a guided minute

1. Select eyes open vs. closed, arithmetic, Stroop, guided breathing, reaction time or music. For music, select a local file lasting at least 30 seconds. Turn on audio. The music stays in the browser.
2. Start recording separately in OpenSignals. Press **Start guided session** and note the delay since recording began. Keep the tab visible. Switching away stops the guide. The guide does not stream PLUX data. One tone marks the task change and two tones mark completion.
3. Stop recording after the double tone. Export one continuous OpenSignals TXT file with any combination of labeled EEG, ECG and EDA channels. Use the same task selection when importing. Enter the start delay in seconds, then choose **Analyze recording**. For an example file, extract synthetic_timeline.txt from static/Timeline-demo.zip and enter zero delay.
4. Compare the first 30 seconds with the last 30 seconds and choose **Save CSV** to keep the phase averages and individual window values. The server uses a temporary file for this comparison and does not add it to analysis history.

The app compares means of usable five-second windows. It reports a change when each phase has at least three usable windows. EEG differences are in percentage points. EDA levels are raw ADC counts. Reaction times are approximate browser timings. Eye movements, muscle activity, tapping and recording delays can affect comparisons. A phase difference cannot establish a mental state or explain why a signal changed.

## Brain and body dashboard

Select **View dashboard demo** for an interactive 60-second synthetic example. It displays precomputed results from the upload pipeline without saving a session. For a fresh run, extract static/Timeline-demo.zip and upload all four text files together. Select Resting / calm and age 25. Pick synthetic_timeline.txt in the recording menu.

The dashboard presents each recording separately. Choose a time on the plots, drag the slider, use its arrow keys or select a change to jump to that interval. The sample illustrates EEG changes at 15 seconds, a pulse increase at 25 seconds, and a change in skin conductance at 30 seconds. Overlapping intervals count once even if multiple EEG bands change. The coordinator describes timing and model votes. It cannot establish a cause, mental state or medical condition.

Each complete five-second interval keeps its original position. Heart rate uses at least two valid beat intervals wholly inside the window. The skin trace uses median raw ADC counts and the selected interval shows its response count. EEG shows alpha and beta power relative to total analyzed power. Gaps mean excluded or unavailable measurements. Timing assumes continuous samples at the declared rate.

Sustained changes need two consecutive intervals beyond the same side of a threshold. Matching references contribute equal numbers of observations. Without references, at least four usable intervals are needed, and the baseline is the session median. The threshold uses three times 1.4826 times the median absolute deviation. Within a session, we also estimate spread from consecutive absolute differences divided by the square root of two and use the smaller estimate when at least three differences are available. Minimum changes are 8 percentage points, 8 bpm or 12 ADC counts. These unvalidated demo settings are independent of the whole-recording models. Timing is descriptive, including on reference files.

## First comparison

1. Configure the actual EEG sensor in OpenSignals. Check that its exported sensor name contains EEG, for example EEGBIT. Use one device and one EEG channel. When several EEG channels are labeled, only the first is analyzed. Label ECG and EDA too. Legacy RAW channel guesses are unreliable.
2. Record at 100 Hz or higher for at least 10 seconds per file. Use consistent placement, eye condition, activity and recording duration. Keep still and relax the jaw. Longer recordings and multiple sessions are preferable.
3. Upload three distinct reference recordings named alex_calm_1.txt, alex_calm_2.txt and alex_calm_3.txt together with alex_test.txt. Replace alex consistently. The filename before the first underscore identifies the person. Any tag containing calm marks a reference. Avoid that substring on test recordings.
4. For a combined comparison include the EEG and body channels in the same export. The joint report needs at least two same-person calm files with the same usable body channels for body scoring. Separate recordings get separate cards even if their timestamps overlap. Body-only files also require two distinct matching calm files. Only files with the same sampling rate and person label are matched. Renamed copies of the same measured channels do not qualify as new references.
5. A single usable EEG file can show relative power. Repeat the reference upload each time you want EEG scoring. History stores the interpretation and overall status. EEG features and trained models are not persisted. The saved ECG/EDA trend baseline is separate.

## How to read the output

Basic checks reject nonfinite samples, flat windows, extreme impulses and suspected clipping. At least two windows and half of the complete windows must pass. The filter covers 0.5–45 Hz. Welch power is normalized across delta, theta, alpha, beta and low gamma. The dashboard shows average percentages over accepted five-second windows. Incomplete trailing windows are discarded.

The EEG model trains on equal numbers of windows from each same-person, same-rate reference, up to 100 per recording. Identical EEG copies count once. A negative median Isolation Forest decision score flags a file. Each model makes its own decision. Either flag triggers the combined flag. An unavailable model contributes no vote. The scores are not probabilities.

These are exploratory thresholds. Three recordings are a software minimum, not evidence of sufficient accuracy. Forehead EEG is especially sensitive to blinks and muscle activity. Basic checks cannot reliably remove those effects. A flag cannot establish a mental or medical state. Evaluate false alarms on held-out sessions before relying on the detector.

Run the tests with `python -m unittest discover` and `node test_trend_charts.js`. EEG fixtures are synthetic.

## Signal replay

Choose Remix to cycle through a musical recap, measurement details and recording tips. The EEG tab plots the first usable five-second segment in filtered ADC counts, with times relative to the start of the file. For display only, sampling rates above 200 Hz are resampled to 200 Hz with anti-alias filtering. The band percentages cover all accepted windows at the original sample rate. When EEG is absent, the tab gives setup instructions.

For presentations, the forehead EEG card always displays the same fictional overthinking line when EEG is detected, even if quality checks fail. Expand the EEG details for the actual recording or the reason it could not be analyzed. The scripted text never contributes to model scores, history or PDF results.

## Brain–Body Synchronization
Analyze one continuous file with usable EEG and ECG or EDA together. The dashboard compares sustained shifts in five-second windows. Select a sensor's first shift to move the timeline and 3D replay starting point. The lag plot compares adjacent changes at offsets from −10 to +10 seconds. Positive offsets place the body later. The chart needs at least eight paired changes, 70% coverage at each offset and variation in both series. A highlighted peak requires at least two valid lags, absolute correlation of 0.4 and a 0.1 lead over the runner-up. These display rules are exploratory. The chart cannot identify thoughts, diagnoses or causes.

## Personal Physiological Fingerprint
Use a consistent anonymous filename prefix (for example alex_session1.txt) and select the same activity, sport and sample rate for comparable recordings. Keep placement consistent. Use Saved fingerprint in the History controls. The website keeps measurements and channel hashes for deduplication in the current browser. The Flask version saves them in analysis history for that user. Clear history to remove these entries. Older results without channel hashes are excluded. Reanalyze source files to add them.

The current file stays out of its own comparison. Other calm files from this upload and previous analyses can supply up to 30 distinct usable references per sensor. Three observations per measurement unlock a median-based band. With eight complete, varying references, a separate Isolation Forest can flag unusual combinations. Pulse return requires a sustained rise followed by two in-band windows. A missing return is left blank. This profile describes typical recordings, including any prior activity or artifacts that passed the quality checks.
