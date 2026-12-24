WHEN MACHINES LEARN TO CARE  /  BITalino Live

Use a charged, battery-powered BITalino with its manufacturer-approved leads and accessories.
Follow PLUX instructions for body-connected sensors. Never charge the board while wearing
electrodes. This is a research demonstration. Never use it to monitor a medical condition.
Only use recordings you have permission to process.

EASIEST OPTION  /  No Python needed
1. Power on your BITalino and pair it in your computer's Bluetooth settings.
   Use a model exposing Bluetooth Classic serial (SPP). BLE-only boards are unsupported.
2. Close OpenSignals and any other app using the board. Open desktop Chrome or Edge at
   https://when-machines-learn-to-care.balancedclef8.chatgpt.site/#live
3. Check the input mapping. The defaults are ECG A1, EDA A2, EEG A3 and 100 Hz.
   Set unused channels to Off. Choose Connect board and select ONLY the paired BITalino.
   Choose the outgoing serial port when multiple COM ports are listed.
4. Record a continuous minute. Stop, then choose Send to analysis or Download TXT.
   Select age and activity on Analyze Sessions, then Analyze files. Keep sensor placement,
   person label, sample rate and activity consistent across reference recordings.

PYTHON BRIDGE  /  For a paired serial port missing from the browser picker
Extract the entire ZIP. Python 3.10+ and internet access for installing packages are needed.
Windows: double-click start-windows.cmd. It creates a private .venv and installs the two
packages in requirements.txt. Enter the outgoing Bluetooth COM port (e.g. COM5).
macOS / Linux: open a terminal in the extracted folder and run
  python3 -m venv .venv
  .venv/bin/python -m pip install -r requirements.txt
  .venv/bin/python bridge.py
Use the paired serial device such as /dev/cu.BITalino... or an existing /dev/rfcomm0.
If no serial port is available, use direct connection with a paired SPP board in desktop Chrome.
A BLE-only or Wi-Fi device requires a different driver.

Leave the terminal running. Choose Python bridge on the Live tab. Enter its temporary pairing
code there and connect. Allow local network access only for the trusted app if asked. If your
browser blocks the connection, open http://127.0.0.1:8765 on that same computer, enter the
code and record locally. Download TXT there, then choose the file in Analyze Sessions.
The desktop helper listens only on loopback. It accepts one active board connection and
provides no arbitrary serial commands. Keep the code private. Stop, then press Ctrl+C in
the terminal to exit. Restarting generates a new code.

LIMITS
The selected board must speak BITalino serial protocol at 115200 baud. Hardware samples
A1-A4 together. Only configured channels are retained in the tab. Up to 10 minutes per run.
Live markers and waves show relative raw signal changes. They do not identify thoughts or
medical conditions. Keep this tab open in the foreground. Switching sections stops the stream.
A checksum error or unexpected counter stops the session without filling the gap. A 4-bit
counter cannot detect every possible loss. If the link drops, check power and distance,
close competing apps, power cycle if needed, then start a new recording.
Live readings remain in memory until replaced, cleared or the tab closes. Downloads are
unprotected TXT files. Analysis saves derived results in your browser on the public site.
The separate Flask app sends selected files to its configured server when you analyze them.
TXT export uses the project's OpenSignals-compatible text format and omits board identifiers.
