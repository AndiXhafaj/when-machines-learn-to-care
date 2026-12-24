@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv || python -m venv .venv || goto fail
)
.venv\Scripts\python.exe -m pip install -r requirements.txt || goto fail
.venv\Scripts\python.exe bridge.py
pause
exit /b
:fail
echo Check that Python 3.10 or newer is installed and the ZIP is extracted.
pause
