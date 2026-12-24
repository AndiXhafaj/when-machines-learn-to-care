"""Local-only BITalino serial bridge for When Machines Learn to Care."""
import argparse
import json
import secrets
import threading
import time
from pathlib import Path

import serial
from serial.tools import list_ports
from websockets.exceptions import ConnectionClosed
from websockets.sync.server import serve
from websockets.http11 import Response
from websockets.datastructures import Headers

HOST, PORT = '127.0.0.1', 8765
SITE = 'https://when-machines-learn-to-care.balancedclef8.chatgpt.site'
LOCAL = f'http://{HOST}:{PORT}'
ORIGINS = [SITE, LOCAL, 'http://127.0.0.1:5000', 'http://localhost:5000']
MIME = {'.js':'text/javascript', '.css':'text/css', '.bin':'application/octet-stream', '.html':'text/html'}
FILES = {'/static/'+name for name in ('lab.css','live.css','bitalino.js','live.js','mannequin.js','mannequin.bin')}


def request(connection, req):
    # Never expose the serial device or arbitrary local files via HTTP.
    if req.headers.get('Host') != f'{HOST}:{PORT}':
        return connection.respond(403, 'Use the loopback address.')
    if req.path == '/live':
        return None
    if req.path != '/' and req.path not in FILES:
        return connection.respond(404, 'Not found')
    file = Path(__file__).parent / ('index.html' if req.path=='/' else req.path[1:])
    if not file.is_file():
        return connection.respond(404, 'Extract the complete bridge ZIP first.')
    body = file.read_bytes()
    headers = Headers([('Content-Type',MIME[file.suffix]), ('Content-Length',str(len(body))),
                       ('Cache-Control','no-store'), ('X-Frame-Options','DENY'),
                       ('Content-Security-Policy',"default-src 'self'; connect-src 'self' ws://127.0.0.1:8765; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")])
    return Response(200, 'OK', headers, body)


def handler(port, key):
    busy = threading.Lock()

    def handle(ws):
        try:
            try:
                hello = json.loads(ws.recv(timeout=8))
                if not isinstance(hello,dict): raise ValueError()
                code, rate = hello.get('key'), hello.get('rate')
                if not isinstance(code,str) or not secrets.compare_digest(code.encode(),key.encode()) or rate not in (100,1000):
                    raise ValueError()
            except (ValueError, AssertionError, AttributeError, TypeError, TimeoutError):
                ws.send('Check the pairing code shown in the bridge terminal.')
                return
            if not busy.acquire(blocking=False):
                ws.send('Another tab is recording. Stop it first.')
                return
            try:
                stream(ws,port,rate)
            except (serial.SerialException,OSError):
                ws.send('Cannot read the serial port. Close OpenSignals, check pairing and restart the bridge.')
            finally:
                busy.release()
        except ConnectionClosed:
            pass
    return handle


def stream(ws,port,rate):
    with serial.Serial(port,115200,timeout=.1,write_timeout=2) as board:
        time.sleep(.12)
        board.write(b'\x07')
        version = bytearray()
        deadline = time.monotonic()+4
        while time.monotonic()<deadline and len(version)<256 and not version.endswith(b'\n'):
            version += board.read(1)
        if b'bitalino' not in version.lower() or not version.endswith(b'\n'):
            ws.send('The selected serial port did not identify as BITalino. Check the port and power.')
            return
        time.sleep(.11)
        board.write(bytes([195 if rate==1000 else 131]))
        time.sleep(.11)
        board.write(bytes([61]))  # A1 through A4 in ascending hardware order.
        try:
            last = time.monotonic()
            end = last + 605
            while time.monotonic()<end:
                try:
                    ws.recv(timeout=0)
                    return  # The only accepted client message is the initial pairing request.
                except TimeoutError:
                    pass
                data = board.read(7*(rate//25))
                if data:
                    last = time.monotonic()
                    ws.send(data)
                elif time.monotonic()-last > 4:
                    ws.send('No serial data for four seconds. Check the board and reconnect.')
                    return
        finally:
            board.write(b'\x00')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port',help='Paired BITalino serial port, e.g. COM5 or /dev/rfcomm0')
    args = parser.parse_args()
    port = args.port
    if not port:
        for item in list_ports.comports():
            print(item.device, item.description)
        port = input('BITalino outgoing serial port (for example COM5): ').strip()
    if not port:
        parser.error('Select your BITalino serial port.')
    key = secrets.token_hex(8)
    with serve(handler(port,key),HOST,PORT,origins=ORIGINS,compression=None,max_size=512,
               process_request=request,close_timeout=2,server_header=None) as server:
        print('Open',SITE+'/#live','and select Python bridge.')
        print('Local fallback:',LOCAL)
        print('Pairing code for this run:',key,flush=True)
        print('Keep this window open. Stop the recording before pressing Ctrl+C.')
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__=='__main__':
    main()
