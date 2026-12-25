import importlib.util
import json
import os
import secrets
import urllib.error
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch


class ChatbotApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.previous_db_path = os.environ.get("DB_PATH")
        cls.previous_database_url = os.environ.pop("DATABASE_URL", None)
        os.environ["DB_PATH"] = str(Path(cls.temp_dir.name) / "chatbot.db")
        module_path = Path(__file__).with_name("app (1).py")
        spec = importlib.util.spec_from_file_location("chatbot_api_test_app", module_path)
        cls.app_module = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = cls.app_module
        with patch.dict(os.environ, OPENAI_API_KEY="", OPENAI_MODEL="test-model", OPENAI_TIMEOUT_SECONDS="12"):
            spec.loader.exec_module(cls.app_module)

    @classmethod
    def tearDownClass(cls):
        sys.modules.pop("chatbot_api_test_app", None)
        if cls.previous_db_path is None:
            os.environ.pop("DB_PATH", None)
        else:
            os.environ["DB_PATH"] = cls.previous_db_path
        if cls.previous_database_url is not None:
            os.environ["DATABASE_URL"] = cls.previous_database_url
        cls.temp_dir.cleanup()

    def test_sends_chat_to_openai_with_server_side_authorization(self):
        module = self.app_module
        response = MagicMock()
        response.read.return_value = json.dumps({
            "status": "completed",
            "output": [{"type": "reasoning"}, {"type": "message", "role": "assistant",
                        "content": [{"type": "output_text", "text": "Hello there."}]}],
        }).encode("utf-8")
        response.__enter__.return_value = response

        token = secrets.token_hex(24)
        with patch.dict(os.environ, OPENAI_API_KEY=token):
            with patch.object(module.urllib.request, "urlopen", return_value=response) as urlopen:
                answer = module.generate_chatbot_response("Say hello")

        request = urlopen.call_args.args[0]
        self.assertEqual(answer, "Hello there.")
        self.assertEqual(request.full_url, "https://api.openai.com/v1/responses")
        self.assertTrue(request.get_header("Authorization") == "Bearer " + token)
        body = json.loads(request.data)
        self.assertIs(body["store"], False)
        self.assertEqual(body["reasoning"], {"effort": "low"})
        self.assertEqual(body["text"], {"verbosity": "low"})
        self.assertFalse(token.encode() in request.data)
        self.assertEqual(json.loads(request.data)["model"], "test-model")
        self.assertEqual(urlopen.call_args.kwargs["timeout"], 12)
        self.assertEqual(json.loads(request.data)["input"][-1]["content"], "Say hello")

    def test_requires_api_key_without_making_a_request(self):
        module = self.app_module
        with patch.dict(os.environ, OPENAI_API_KEY=" "):
            with patch.object(module.urllib.request, "urlopen") as urlopen:
                with self.assertRaises(module.ChatbotProviderError):
                    module.generate_chatbot_response("Tell me a joke")
        urlopen.assert_not_called()

    def test_provider_errors_are_sanitized(self):
        module = self.app_module
        token = secrets.token_hex(24)
        payload = {"person": "test", "message": "Say hello", "consent_to_external_processing": True}
        for failure in (urllib.error.HTTPError("https://api.openai.com", 429, token, {}, None),
                        urllib.error.URLError(token), TimeoutError(token), ValueError(token)):
            with patch.dict(os.environ, OPENAI_API_KEY=token), module.app.test_client() as client, \
                    patch.object(module.urllib.request, "urlopen", side_effect=failure), \
                    patch.object(module, "save_chat_message") as save, self.assertLogs(module.app.logger) as logs:
                response = client.post("/chat", json=payload)
                self.assertEqual(response.status_code, 503)
                self.assertFalse(token.encode() in response.data or token in str(logs.output))
                save.assert_not_called()

    def test_malformed_or_secret_echo_responses_are_rejected(self):
        module = self.app_module
        token = secrets.token_hex(24)
        with patch.dict(os.environ, OPENAI_API_KEY=token), patch.object(module.urllib.request, "urlopen") as send:
            for value in (b"invalid", b"{}", b'{"status":"completed","output":[]}', json.dumps({"status":"completed","output":[
                    {"type":"message","role":"assistant","content":[{"type":"output_text","text":token}]}]}).encode()):
                send.return_value.__enter__.return_value.read.return_value = value
                with self.assertRaises(module.ChatbotProviderError):
                    module.generate_chatbot_response("Say hello")

    def test_blocks_pasted_keys_before_local_answers(self):
        module = self.app_module
        with patch.object(module.urllib.request, "urlopen") as send:
            with self.assertRaises(module.ChatbotProviderError):
                module.generate_chatbot_response("Check my ECG sk-" + secrets.token_hex(24))
            send.assert_not_called()

    def test_local_safety_answers_do_not_contact_openai(self):
        with patch.object(self.app_module.urllib.request, "urlopen") as send:
            for message in ("I have chest pain", "What medication?", "Check my ECG"):
                self.assertTrue(self.app_module.generate_chatbot_response(message))
            send.assert_not_called()

    def test_chat_requires_explicit_consent_and_private_responses_are_not_cached(self):
        module = self.app_module
        with module.app.test_client() as client, patch.object(module, "generate_chatbot_response", return_value="Hello") as provider:
            payload = {"person": "test", "message": "Say hello"}
            rejected = client.post("/chat", json=payload)
            self.assertEqual(rejected.status_code, 400)
            self.assertEqual(rejected.headers["Cache-Control"], "no-store")
            self.assertEqual(client.post("/clear-history", headers={"Sec-Fetch-Site": "cross-site"}).status_code, 403)
            provider.assert_not_called()
            allowed = client.post("/chat", json={**payload, "consent_to_external_processing": True})
            self.assertEqual(allowed.status_code, 200)
            provider.assert_called_once_with("Say hello")


if __name__ == "__main__":
    unittest.main()
