import importlib.util
import json
import os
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

    def test_sends_chat_to_openrouter_with_server_side_authorization(self):
        module = self.app_module
        response = MagicMock()
        response.read.return_value = json.dumps({
            "choices": [{"message": {"content": "Hello there."}}],
        }).encode("utf-8")
        response.__enter__.return_value = response

        with patch.object(module, "OPENROUTER_API_KEY", "test-server-key"):
            with patch.object(module.urllib.request, "urlopen", return_value=response) as urlopen:
                answer = module.generate_chatbot_response("Say hello")

        request = urlopen.call_args.args[0]
        self.assertEqual(answer, "Hello there.")
        self.assertEqual(request.full_url, "https://openrouter.ai/api/v1/chat/completions")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-server-key")
        self.assertEqual(json.loads(request.data)["messages"][-1]["content"], "Say hello")

    def test_requires_api_key_without_making_a_request(self):
        module = self.app_module
        with patch.object(module, "OPENROUTER_API_KEY", ""):
            with patch.object(module.urllib.request, "urlopen") as urlopen:
                with self.assertRaises(module.ChatbotProviderError):
                    module.generate_chatbot_response("Tell me a joke")
        urlopen.assert_not_called()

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
