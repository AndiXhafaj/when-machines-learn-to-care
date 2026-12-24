"""Run on Linux or macOS with the dependencies in live/requirements.txt."""
import json
import logging
import os
import select
import threading
import unittest
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from unittest.mock import patch
import bridge
from websockets.sync.client import connect
from websockets.exceptions import InvalidStatus
from websockets.sync.server import serve


@unittest.skipUnless(hasattr(os,'openpty'),'needs a pseudo-terminal')
class Bridge(unittest.TestCase):
    def test_stream(self):
        master,slave = os.openpty()
        self.addCleanup(os.close,master)
        self.addCleanup(os.close,slave)
        with TemporaryDirectory() as temp:
            with ZipFile(Path(__file__).resolve().parents[1]/'static/BITalino-Bridge.zip') as z:
                z.extractall(temp)
            with patch.object(bridge,'__file__',temp+'/bridge.py'), serve(
                bridge.handler(os.ttyname(slave),'test-code'),bridge.HOST,0,
                origins=bridge.ORIGINS,process_request=bridge.request,logger=logging.Logger('bridge-test',logging.CRITICAL),close_timeout=1) as server:
                port=server.socket.getsockname()[1]
                with patch.object(bridge,'PORT',port):
                    th=threading.Thread(target=server.serve_forever,daemon=True)
                    th.start()
                    self.exercise(master,port)
                    server.shutdown()
                    th.join(3)

    def exercise(self,master,port):
        def read():
            self.assertTrue(select.select([master],[],[],3)[0])
            return os.read(master,1)[0]
        origin=f'http://127.0.0.1:{port}'
        url=f'ws://127.0.0.1:{port}/live'
        with urllib.request.urlopen(origin,timeout=3) as res:
            self.assertIn(b'lvStart',res.read())
        with urllib.request.urlopen(origin+'/static/live.js',timeout=3) as res:
            self.assertIn(b'BITalinoStream',res.read())
        with self.assertRaises(InvalidStatus):
            connect(url,origin='https://untrusted.invalid')
        with connect(url,origin=bridge.SITE) as client:
            client.send(json.dumps(dict(key='bad',rate=100)))
            self.assertIn('pairing',client.recv(timeout=2))
        self.assertFalse(select.select([master],[],[],.2)[0])
        for rate in (100,1000):
            with connect(url,origin=bridge.SITE) as client:
                client.send(json.dumps(dict(key='test-code',rate=rate)))
                self.assertEqual(read(),7)
                os.write(master,b'BITalino_v5.2\n')
                self.assertEqual(read(),131 if rate==100 else 195)
                self.assertEqual(read(),61)
                data=bytes(range(28))
                os.write(master,data)
                self.assertEqual(client.recv(timeout=2),data)
                with connect(url,origin=bridge.SITE) as other:
                    other.send(json.dumps(dict(key='test-code',rate=rate)))
                    self.assertIn('Another tab',other.recv(timeout=2))
            self.assertEqual(read(),0)

if __name__=='__main__':
    unittest.main()
