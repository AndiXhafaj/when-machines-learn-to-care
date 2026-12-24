# Groq configuration

For the hosted Kreshnik assistant, see [the root README](README.md#kreshnik-and-groq).

## Standalone Flask app

Supply GROQ_API_KEY to the server process that launches app (1).py. For a one-time local Bash session, run the following from the Flask directory with the virtual environment active. Type the value only at the hidden terminal prompt.

```bash
(
  set +x
  read -rs -p 'Groq key (hidden) ' GROQ_API_KEY
  printf '\n'
  export GROQ_API_KEY
  python "app (1).py"
)
```

The optional GROQ_MODEL defaults to llama-3.3-70b-versatile. Flask also accepts GROQ_TIMEOUT_SECONDS. Keep .env.example blank for credentials. The Python script reads the process environment directly. Changing this process does not configure the hosted site.

Tests use mock responses. Run python -m unittest discover from the Flask folder and node source/test.mjs from the website folder. The public site uses a browser file or folder picker and the browser's print dialog for PDF export. History is per browser profile. There is no public server filesystem access, shared health database or administrative user management.
