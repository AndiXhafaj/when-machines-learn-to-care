# Medaur with OpenAI

## ChatGPT Sites

The production Worker reads the secret `OPENAI_API_KEY` from the Sites project environment. Use the OpenAI Developers plugin in Codex to approve key provisioning, then configure the secret and deploy the matching version. A local environment variable or a GitHub Actions secret does not configure Sites. The old `/setup` page redirects home.

Sign in, open Medaur and ask “How do I import a BITalino recording?” Confirm the prompt and check for a reply. The status endpoint reports configuration presence only. If the key is missing, quick answers and signal analysis remain available. Check project billing, model access and usage limits before sharing access. Retire the previous provider key after confirming the switch.

## Flask on your computer

Set `OPENAI_API_KEY` in the environment of the Python process that runs `app (1).py`. The app does not automatically load a .env file. For a temporary Bash session, after configuring the other settings in the README, run

```bash
read -rsp 'OpenAI API key: ' OPENAI_API_KEY
echo
export OPENAI_API_KEY
python 'app (1).py'
unset OPENAI_API_KEY
```

Both servers use the OpenAI Responses API with `gpt-6-luna` by default. Set `OPENAI_MODEL` to another model that supports low reasoning effort and low text verbosity if needed. Flask also accepts `OPENAI_TIMEOUT_SECONDS` (default 60). The Worker waits up to 30 seconds.

Both send the current question and assistant instructions with `store: false`. OpenAI's data retention policies still apply. Flask saves successful conversations in its own database. The hosted version keeps conversation turns in the current tab. Never enter API keys in chat, source files or the browser console.
